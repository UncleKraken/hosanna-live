/**
 * Folder sync: keep the library the same on the church computer and at home
 * through any folder both can see, usually one that Google Drive, OneDrive,
 * Dropbox or iCloud already keeps in step. No server of ours is involved.
 *
 * The folder holds one small file per song, service, presentation and shared
 * setting (see records.ts), so a cloud client copies only what changed and two
 * computers rarely touch the same file. Each computer remembers what every item
 * looked like after its last sync (the "base"), which tells apart:
 *   - changed here only      -> copy to the folder
 *   - changed there only     -> copy from the folder
 *   - deleted on one side    -> delete on the other, unless the other side changed it
 *   - changed on both sides  -> the newer edit wins and the older one is kept as
 *                               a copy titled with its date, so no work is lost.
 * Settings that only make sense on one computer (screens, first-launch) stay local.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, hostname, platform } from 'node:os';
import { copyFile, rename } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { newId } from '@hosanna/core';
import { mergeMediaIndex } from './media.js';
import {
  BIBLE_FILE,
  RECORD_ID,
  RECORD_KINDS,
  SETTING_KEY,
  applyRecord,
  collectRecords,
  copyWithSuffix,
  hashOf,
  keyOf,
  listMediaFiles,
  listOwnBibles,
  makeRecord,
  removeRecord,
  validRecord,
  type LibRecord,
  type LibraryParts,
  type RecordKind,
} from './records.js';

export const SYNC_DIR_NAME = 'Hosanna Live Library';
const MANIFEST = 'library.json';
const FORMAT = 'hosanna-live-library';

export interface SyncSettings {
  /** The folder the person chose (a Google Drive folder, say). Empty: sync is off. */
  folder: string;
  /** Sync every minute and shortly after each change. */
  auto: boolean;
  /** How this computer appears to the others. */
  name: string;
}

export interface SyncConflict {
  kind: RecordKind;
  title: string;
  /** Title of the copy that keeps the older edit; absent for settings. */
  copyTitle?: string;
  /** Which side's edit was newer and won. */
  winner: 'here' | 'there';
}

export interface SyncResult {
  at: string;
  pulled: number;
  pushed: number;
  removedHere: number;
  removedThere: number;
  mediaIn: number;
  mediaOut: number;
  biblesIn: number;
  biblesOut: number;
  conflicts: SyncConflict[];
}

export interface SyncStatus {
  configured: boolean;
  folder: string;
  root: string;
  auto: boolean;
  name: string;
  running: boolean;
  lastSync: string | null;
  lastResult: SyncResult | null;
  error: { code: string; count?: number; message?: string } | null;
  computers: Array<{ name: string; lastSync: string; thisComputer: boolean }>;
}

export class SyncError extends Error {
  constructor(
    public code: 'not-configured' | 'folder-missing' | 'mass-delete' | 'too-new' | 'busy',
    public count?: number,
  ) {
    super(code);
  }
}

interface RemoteCache {
  m: number;
  s: number;
  h: string;
}

interface SyncState {
  computerId: string;
  libraryId?: string;
  root?: string;
  base: Record<string, string>;
  remote: Record<string, RemoteCache>;
  lastSync?: string;
  lastResult?: SyncResult;
}

interface RemoteItem {
  kind: RecordKind;
  id: string;
  path: string;
  hash: string;
  /** Parsed lazily: most files are unchanged and only need their cached hash. */
  load(): LibRecord;
}

/** Folders the person probably wants to sync through, found on this computer. */
export function cloudFolderSuggestions(home = homedir()): Array<{ name: string; path: string }> {
  const out: Array<{ name: string; path: string }> = [];
  const add = (name: string, path: string) => {
    if (!out.some((o) => o.path === path) && existsSync(path) && statSync(path, { throwIfNoEntry: false })?.isDirectory()) out.push({ name, path });
  };
  const list = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []);
  // macOS File Provider (current Google Drive, OneDrive, Dropbox, Box)
  const cs = join(home, 'Library', 'CloudStorage');
  for (const d of list(cs)) {
    const label = d.startsWith('GoogleDrive') ? 'Google Drive' : d.startsWith('OneDrive') ? 'OneDrive' : d.startsWith('Dropbox') ? 'Dropbox' : d.startsWith('Box') ? 'Box' : d;
    const myDrive = join(cs, d, 'My Drive');
    add(label, existsSync(myDrive) ? myDrive : join(cs, d));
  }
  add('iCloud Drive', join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs'));
  // Home-folder clients (Windows, older macOS, Linux)
  for (const d of list(home)) {
    if (d === 'Dropbox' || d.startsWith('Dropbox (')) add('Dropbox', join(home, d));
    else if (d === 'OneDrive' || d.startsWith('OneDrive - ') || d.startsWith('OneDrive-')) add(d.replace(/^OneDrive[ -]+/, 'OneDrive · ').replace(/^OneDrive$/, 'OneDrive'), join(home, d));
    else if (d === 'Google Drive' || d === 'My Drive' || d === 'GoogleDrive') add('Google Drive', existsSync(join(home, d, 'My Drive')) ? join(home, d, 'My Drive') : join(home, d));
    else if (d === 'iCloudDrive') add('iCloud Drive', join(home, d));
  }
  // Google Drive for desktop on Windows mounts a drive letter (G: by default).
  if (platform() === 'win32') {
    for (const letter of 'GHIJKLMNOPQRSTUVWXYZDEF') {
      add('Google Drive', `${letter}:\\My Drive`);
      add('Google Drive', `${letter}:\\Meine Ablage`);
    }
  }
  return out;
}

/** The library folder inside the chosen folder (or the chosen folder itself when it already is one). */
export function syncRoot(folder: string): string {
  if (basename(folder) === SYNC_DIR_NAME || existsSync(join(folder, MANIFEST))) return folder;
  return join(folder, SYNC_DIR_NAME);
}

function writeAtomic(path: string, data: string | Buffer): void {
  const tmp = join(path, '..', `.${basename(path)}.${process.pid}.tmp`);
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}

/** Media can be large videos: copy without blocking the live output. */
async function copyAtomic(from: string, to: string): Promise<void> {
  const tmp = join(to, '..', `.${basename(to)}.${process.pid}.tmp`);
  await copyFile(from, tmp);
  await rename(tmp, to);
}

function dateLabel(iso: string): string {
  const d = new Date(iso || Date.now());
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`;
}

export class FolderSync {
  private state: SyncState;
  private running = false;
  private timer?: NodeJS.Timeout;
  private nudgeTimer?: NodeJS.Timeout;
  private error: SyncStatus['error'] = null;

  constructor(
    private parts: LibraryParts,
    private stateFile: string,
    private appVersion: string,
    /** Called after items arrived from the folder, so open screens refresh. */
    private onChange: (kinds: RecordKind[], settings: string[]) => void = () => {},
  ) {
    this.state = this.loadState();
  }

  private loadState(): SyncState {
    try {
      const s = JSON.parse(readFileSync(this.stateFile, 'utf8')) as SyncState;
      if (s && typeof s.computerId === 'string') return { ...s, base: s.base ?? {}, remote: s.remote ?? {} };
    } catch {
      /* first run */
    }
    return { computerId: randomUUID(), base: {}, remote: {} };
  }

  private saveState(): void {
    writeAtomic(this.stateFile, JSON.stringify(this.state));
  }

  get settings(): SyncSettings {
    const s = this.parts.library.getSetting<Partial<SyncSettings>>('sync', {});
    return { folder: s.folder ?? '', auto: s.auto ?? true, name: s.name || hostname() };
  }

  configure(next: Partial<SyncSettings>): SyncSettings {
    const cur = this.settings;
    const merged: SyncSettings = {
      folder: typeof next.folder === 'string' ? next.folder.trim() : cur.folder,
      auto: typeof next.auto === 'boolean' ? next.auto : cur.auto,
      name: typeof next.name === 'string' && next.name.trim() ? next.name.trim().slice(0, 60) : cur.name,
    };
    this.parts.library.setSetting('sync', merged);
    if (merged.folder !== cur.folder) {
      // A different folder is a different shared library: start from scratch
      // (nothing is deleted on a first sync, items are only added both ways).
      this.state = { computerId: this.state.computerId, base: {}, remote: {} };
      this.error = null;
      this.saveState();
    }
    return merged;
  }

  status(): SyncStatus {
    const s = this.settings;
    const root = s.folder ? syncRoot(s.folder) : '';
    const computers: SyncStatus['computers'] = [];
    if (root && existsSync(join(root, 'computers'))) {
      for (const f of readdirSync(join(root, 'computers'))) {
        if (!f.endsWith('.json')) continue;
        try {
          const c = JSON.parse(readFileSync(join(root, 'computers', f), 'utf8')) as { name: string; lastSync: string };
          computers.push({ name: String(c.name), lastSync: String(c.lastSync), thisComputer: f === `${this.state.computerId}.json` });
        } catch {
          /* half-synced file */
        }
      }
    }
    computers.sort((a, b) => Number(b.thisComputer) - Number(a.thisComputer) || b.lastSync.localeCompare(a.lastSync));
    return {
      configured: !!s.folder,
      folder: s.folder,
      root,
      auto: s.auto,
      name: s.name,
      running: this.running,
      lastSync: this.state.lastSync ?? null,
      lastResult: this.state.lastResult ?? null,
      error: this.error,
      computers,
    };
  }

  start(everyMs = 60_000): void {
    const tick = () => {
      if (this.settings.folder && this.settings.auto) void this.run().catch(() => {});
    };
    const first = setTimeout(tick, 3_000);
    first.unref?.();
    this.timer = setInterval(tick, everyMs);
    this.timer.unref?.();
  }

  stop(): void {
    clearInterval(this.timer);
    clearTimeout(this.nudgeTimer);
  }

  /** Something changed here: sync soon (debounced), when automatic sync is on. */
  nudge(delayMs = 10_000): void {
    if (!this.settings.folder || !this.settings.auto) return;
    clearTimeout(this.nudgeTimer);
    this.nudgeTimer = setTimeout(() => void this.run().catch(() => {}), delayMs);
    this.nudgeTimer.unref?.();
  }

  /**
   * Sync once. `force` applies a sync that would delete many items here, after
   * the person confirmed it (the safety stop below).
   */
  async run(opts: { force?: boolean } = {}): Promise<SyncResult> {
    if (this.running) throw new SyncError('busy');
    this.running = true;
    try {
      const result = await this.syncNow(!!opts.force);
      this.error = null;
      return result;
    } catch (err) {
      this.error =
        err instanceof SyncError
          ? { code: err.code, count: err.count }
          : { code: 'failed', message: err instanceof Error ? err.message : String(err) };
      throw err;
    } finally {
      this.running = false;
    }
  }

  private async syncNow(force: boolean): Promise<SyncResult> {
    const settings = this.settings;
    if (!settings.folder) throw new SyncError('not-configured');
    // A cloud drive that is signed out or a USB stick that is out: never read
    // that as "everything was deleted".
    if (!existsSync(settings.folder)) throw new SyncError('folder-missing');
    const root = syncRoot(settings.folder);
    mkdirSync(root, { recursive: true });
    for (const d of [...RECORD_KINDS, 'media', 'bibles', 'computers']) mkdirSync(join(root, d), { recursive: true });

    // Which shared library is this? A new or different one resets the base.
    const manifestPath = join(root, MANIFEST);
    let manifest: { format: string; version: number; id: string } | undefined;
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch {
      manifest = undefined;
    }
    const joining = !!manifest && this.state.libraryId !== manifest.id;
    if (manifest && manifest.version > 1) throw new SyncError('too-new');
    if (!manifest) {
      manifest = { format: FORMAT, version: 1, id: randomUUID() };
      writeAtomic(manifestPath, JSON.stringify(manifest, null, 2));
    }
    if (this.state.libraryId !== manifest.id || this.state.root !== root) {
      this.state = { computerId: this.state.computerId, libraryId: manifest.id, root, base: {}, remote: {} };
    }
    const base = this.state.base;

    const local = collectRecords(this.parts);
    const remote = this.readRemote(root);
    const result: SyncResult = {
      at: new Date().toISOString(),
      pulled: 0,
      pushed: 0,
      removedHere: 0,
      removedThere: 0,
      mediaIn: 0,
      mediaOut: 0,
      biblesIn: 0,
      biblesOut: 0,
      conflicts: [],
    };

    // Joining a library another computer already filled: leave this
    // computer's untouched demo song and service out of it.
    if (joining && remote.size > 0) {
      const demo = this.parts.library.getSetting<string[]>('demoIds', []);
      for (const [key, rec] of local) {
        const v = (rec.data as { version?: number }).version;
        if (demo.includes(rec.id) && v === 1 && !remote.has(key) && rec.kind !== 'settings') {
          removeRecord(this.parts, rec.kind, rec.id);
          local.delete(key);
        }
      }
      this.parts.library.setSetting('demoIds', []);
    }

    type Action =
      | { op: 'pull'; key: string }
      | { op: 'push'; key: string }
      | { op: 'delHere'; key: string }
      | { op: 'delThere'; key: string }
      | { op: 'conflict'; key: string }
      | { op: 'same'; key: string };
    const actions: Action[] = [];
    for (const key of new Set([...local.keys(), ...remote.keys(), ...Object.keys(base)])) {
      const L = local.get(key)?.hash;
      const R = remote.get(key)?.hash;
      const B = base[key];
      if (L === R) actions.push({ op: 'same', key });
      else if (L && !R) actions.push({ op: B === L ? 'delHere' : 'push', key });
      else if (!L && R) actions.push({ op: B === R ? 'delThere' : 'pull', key });
      else if (B === L) actions.push({ op: 'pull', key });
      else if (B === R) actions.push({ op: 'push', key });
      else actions.push({ op: 'conflict', key });
    }

    // Safety stop: a sync that would empty much of either side is more likely
    // a broken cloud folder than a person deleting dozens of songs at once.
    if (!force) {
      const isItem = (k: string) => !k.startsWith('settings/');
      const here = actions.filter((a) => a.op === 'delHere' && isItem(a.key)).length;
      const there = actions.filter((a) => a.op === 'delThere' && isItem(a.key)).length;
      const nLocal = [...local.keys()].filter(isItem).length;
      const nRemote = [...remote.keys()].filter(isItem).length;
      if (here >= 10 && here > nLocal * 0.25) throw new SyncError('mass-delete', here);
      if (there >= 10 && there > nRemote * 0.25) throw new SyncError('mass-delete', there);
    }

    const changedKinds = new Set<RecordKind>();
    const changedSettings: string[] = [];
    const pulled = (rec: LibRecord) => {
      applyRecord(this.parts, rec.kind, rec.id, rec.data);
      changedKinds.add(rec.kind);
      if (rec.kind === 'settings') changedSettings.push(rec.id);
      result.pulled++;
    };
    const push = (rec: LibRecord) => {
      this.writeRemote(root, rec);
      result.pushed++;
    };

    for (const a of actions) {
      const [kind, id] = a.key.split('/') as [RecordKind, string];
      switch (a.op) {
        case 'same':
          if (local.has(a.key)) base[a.key] = local.get(a.key)!.hash;
          else delete base[a.key];
          break;
        case 'pull': {
          const rec = remote.get(a.key)!.load();
          pulled(rec);
          base[a.key] = rec.hash;
          break;
        }
        case 'push': {
          const rec = local.get(a.key)!;
          push(rec);
          base[a.key] = rec.hash;
          break;
        }
        case 'delHere':
          removeRecord(this.parts, kind, id);
          changedKinds.add(kind);
          delete base[a.key];
          result.removedHere++;
          break;
        case 'delThere': {
          const path = remote.get(a.key)!.path;
          try {
            unlinkSync(path);
          } catch {
            /* already gone */
          }
          delete this.state.remote[this.rel(root, path)];
          delete base[a.key];
          result.removedThere++;
          break;
        }
        case 'conflict': {
          const mine = local.get(a.key)!;
          const theirs = remote.get(a.key)!.load();
          if (kind === 'settings') {
            // Shared settings: whichever computer synced first wins.
            pulled(theirs);
            base[a.key] = theirs.hash;
            result.conflicts.push({ kind, title: id, winner: 'there' });
            break;
          }
          const hereWins = mine.updatedAt > theirs.updatedAt;
          const [winner, loser] = hereWins ? [mine, theirs] : [theirs, mine];
          if (hereWins) push(mine);
          else pulled(theirs);
          base[a.key] = winner.hash;
          // Keep the other edit as its own item, on both computers.
          const copyId = newId();
          const copy = makeRecord(kind, copyId, copyWithSuffix(loser, copyId, dateLabel(loser.updatedAt)));
          applyRecord(this.parts, kind, copyId, copy.data);
          changedKinds.add(kind);
          this.writeRemote(root, copy);
          base[keyOf(kind, copyId)] = copy.hash;
          result.conflicts.push({ kind, title: winner.label, copyTitle: copy.label, winner: hereWins ? 'here' : 'there' });
          break;
        }
      }
    }

    // Songs and services are agreed now: remember that before the slower file copies.
    this.saveState();
    await this.syncMedia(root, result);
    await this.syncBibles(root, result);
    if (result.biblesIn) changedKinds.add('settings');

    result.at = new Date().toISOString();
    writeAtomic(
      join(root, 'computers', `${this.state.computerId}.json`),
      JSON.stringify({ name: settings.name, lastSync: result.at, app: this.appVersion }, null, 2),
    );
    this.state.lastSync = result.at;
    this.state.lastResult = result;
    this.saveState();
    if (changedKinds.size || result.mediaIn || result.biblesIn) this.onChange([...changedKinds], changedSettings);
    return result;
  }

  private rel(root: string, path: string): string {
    return path.slice(root.length + 1).replace(/\\/g, '/');
  }

  private readRemote(root: string): Map<string, RemoteItem> {
    const out = new Map<string, RemoteItem>();
    const seen = new Set<string>();
    for (const kind of RECORD_KINDS) {
      const dir = join(root, kind);
      for (const name of readdirSync(dir)) {
        if (!name.endsWith('.json')) continue;
        const id = name.slice(0, -5);
        // Cloud "conflicted copy" files and temp files do not match and are left alone.
        if (!(kind === 'settings' ? SETTING_KEY : RECORD_ID).test(id)) continue;
        const path = join(dir, name);
        const st = statSync(path, { throwIfNoEntry: false });
        if (!st?.isFile() || st.size === 0) continue;
        const rel = `${kind}/${name}`;
        seen.add(rel);
        let parsed: LibRecord | undefined;
        const load = (): LibRecord | undefined => {
          if (parsed) return parsed;
          try {
            const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
            if (!validRecord(kind, id, raw)) return undefined;
            const data = kind === 'settings' ? { value: (raw as { value: unknown }).value } : raw;
            parsed = makeRecord(kind, id, data);
            return parsed;
          } catch {
            return undefined; // still downloading, or not ours
          }
        };
        const cached = this.state.remote[rel];
        let hash: string;
        if (cached && cached.m === st.mtimeMs && cached.s === st.size) hash = cached.h;
        else {
          const rec = load();
          if (!rec) continue;
          hash = rec.hash;
          this.state.remote[rel] = { m: st.mtimeMs, s: st.size, h: hash };
        }
        out.set(keyOf(kind, id), {
          kind,
          id,
          path,
          hash,
          load: () => {
            const rec = load();
            if (!rec) throw new Error(`Could not read ${rel}`);
            return rec;
          },
        });
      }
    }
    for (const rel of Object.keys(this.state.remote)) if (!seen.has(rel)) delete this.state.remote[rel];
    return out;
  }

  private writeRemote(root: string, rec: LibRecord): void {
    const path = join(root, rec.kind, `${rec.id}.json`);
    const data = rec.kind === 'settings' ? { ...(rec.data as object), updatedAt: new Date().toISOString(), computer: this.settings.name } : rec.data;
    writeAtomic(path, JSON.stringify(data));
    const st = statSync(path);
    this.state.remote[`${rec.kind}/${rec.id}.json`] = { m: st.mtimeMs, s: st.size, h: rec.hash };
  }

  /** Pictures and videos have content-hash names: copy whatever either side lacks. */
  private async syncMedia(root: string, result: SyncResult): Promise<void> {
    const dir = join(root, 'media');
    const here = new Map(listMediaFiles(this.parts.mediaDir).map((f) => [f.name, f]));
    const there = new Map(listMediaFiles(dir).map((f) => [f.name, f]));
    for (const [name, f] of here) {
      if (there.get(name)?.size === f.size) continue;
      await copyAtomic(f.path, join(dir, name));
      result.mediaOut++;
    }
    for (const [name, f] of there) {
      if (here.has(name) || f.size === 0) continue;
      try {
        await copyAtomic(f.path, join(this.parts.mediaDir, name));
        result.mediaIn++;
      } catch {
        /* still downloading: next time */
      }
    }
    // Names, lengths and posters travel both ways; what each side already has wins.
    const hereIndex = join(this.parts.mediaDir, 'index.json');
    const thereIndex = join(dir, 'index.json');
    if (existsSync(thereIndex)) mergeMediaIndex(hereIndex, thereIndex);
    if (existsSync(hereIndex)) mergeMediaIndex(thereIndex, hereIndex);
  }

  private async syncBibles(root: string, result: SyncResult): Promise<void> {
    const dir = join(root, 'bibles');
    const there = new Set(readdirSync(dir).filter((f) => BIBLE_FILE.test(f)));
    for (const b of listOwnBibles(this.parts)) {
      if (there.has(`${b.id}.db`)) continue;
      await copyAtomic(b.path, join(dir, `${b.id}.db`));
      result.biblesOut++;
    }
    for (const f of there) {
      const id = BIBLE_FILE.exec(f)![1]!;
      if (this.parts.bibles.has(id) || this.parts.bundledBibles.has(id)) continue;
      if (this.parts.bibles.adopt(id, join(dir, f))) result.biblesIn++;
    }
  }

  /** For tests: what this computer last agreed with the folder. */
  get baseSize(): number {
    return Object.keys(this.state.base).length;
  }
}

export { hashOf };
