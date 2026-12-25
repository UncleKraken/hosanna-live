/**
 * One-file backups (.hosanna): a zip with the whole library, laid out like
 * a sync folder (see records.ts) plus manifest.json. Made by hand ("Save a
 * backup file"), automatically on a timer, and always right before a restore
 * so that a restore can itself be undone.
 */
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, copyFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import yazl from 'yazl';
import { mergeMediaIndex } from './media.js';
import {
  BIBLE_FILE,
  MEDIA_FILE,
  RECORD_ID,
  SETTING_KEY,
  applyRecord,
  collectRecords,
  fingerprint,
  listMediaFiles,
  listOwnBibles,
  removeRecord,
  validRecord,
  type LibraryParts,
  type RecordKind,
} from './records.js';

export const BACKUP_EXT = '.hosanna';
const FORMAT = 'hosanna-live-backup';
const FORMAT_VERSION = 1;

export interface BackupManifest {
  format: typeof FORMAT;
  formatVersion: number;
  app: string;
  createdAt: string;
  computer: string;
  videos: boolean;
  counts: { songs: number; plans: number; presentations: number; media: number; bibles: number };
}

export type BackupKind = 'manual' | 'auto' | 'before-restore' | 'before-update';

export interface BackupFile {
  name: string;
  size: number;
  createdAt: string;
  kind: BackupKind;
  counts?: BackupManifest['counts'];
  computer?: string;
}

export type RestoreMode = 'merge' | 'replace';

export interface RestoreResult {
  added: number;
  updated: number;
  kept: number;
  removed: number;
  media: number;
  bibles: number;
  kinds: RecordKind[];
  safetyBackup?: string;
}

export class BackupError extends Error {
  constructor(public code: 'not-a-backup' | 'too-new' | 'not-found' | 'busy') {
    super(code);
  }
}

/** Write a backup of the whole library to `file` (written to a .part file first, then renamed). */
export async function writeBackup(parts: LibraryParts, file: string, opts: { videos?: boolean; app?: string } = {}): Promise<BackupManifest> {
  const videos = opts.videos !== false;
  const records = collectRecords(parts);
  const media = listMediaFiles(parts.mediaDir, { videos });
  const bibles = listOwnBibles(parts);
  const count = (k: RecordKind) => [...records.values()].filter((r) => r.kind === k).length;
  const manifest: BackupManifest = {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    app: opts.app ?? '',
    createdAt: new Date().toISOString(),
    computer: hostname(),
    videos,
    counts: { songs: count('songs'), plans: count('plans'), presentations: count('presentations'), media: media.length, bibles: bibles.length },
  };
  const zip = new yazl.ZipFile();
  zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2)), 'manifest.json');
  for (const r of records.values()) zip.addBuffer(Buffer.from(JSON.stringify(r.data)), `${r.kind}/${r.id}.json`);
  // Pictures and videos are already compressed: storing them is much faster.
  for (const m of media) zip.addFile(m.path, `media/${m.name}`, { compress: false });
  // Names, lengths and posters of the media library.
  const mediaIndex = join(parts.mediaDir, 'index.json');
  if (existsSync(mediaIndex)) zip.addFile(mediaIndex, 'media/index.json');
  for (const b of bibles) zip.addFile(b.path, `bibles/${b.id}.db`);
  zip.end();
  const part = `${file}.part`;
  await pipeline(zip.outputStream, createWriteStream(part));
  renameSync(part, file);
  return manifest;
}

interface ZipItem {
  name: string;
  read(): Promise<Buffer>;
  extractTo(path: string): Promise<void>;
}

/** Walk a zip one entry at a time (backups can be gigabytes with videos). */
async function eachEntry(file: string, fn: (item: ZipItem) => Promise<void>): Promise<void> {
  const zip = await new Promise<yauzl.ZipFile>((res, rej) =>
    yauzl.open(file, { lazyEntries: true, autoClose: true }, (err, z) => (err || !z ? rej(err ?? new Error('zip')) : res(z))),
  ).catch(() => {
    throw new BackupError('not-a-backup');
  });
  const stream = (entry: yauzl.Entry) =>
    new Promise<NodeJS.ReadableStream>((res, rej) => zip.openReadStream(entry, (err, s) => (err || !s ? rej(err) : res(s))));
  await new Promise<void>((resolve, reject) => {
    zip.on('error', reject);
    zip.on('end', () => resolve());
    zip.on('entry', (entry: yauzl.Entry) => {
      if (entry.fileName.endsWith('/')) return zip.readEntry();
      const item: ZipItem = {
        name: entry.fileName,
        read: async () => {
          const chunks: Buffer[] = [];
          for await (const c of (await stream(entry)) as AsyncIterable<Buffer>) chunks.push(c);
          return Buffer.concat(chunks);
        },
        extractTo: async (path) => {
          await pipeline((await stream(entry)) as NodeJS.ReadableStream, createWriteStream(path));
        },
      };
      fn(item).then(
        () => zip.readEntry(),
        (err) => {
          zip.close();
          reject(err);
        },
      );
    });
    zip.readEntry();
  });
}

export async function readManifest(file: string): Promise<BackupManifest> {
  let manifest: BackupManifest | undefined;
  await eachEntry(file, async (item) => {
    if (item.name === 'manifest.json') manifest = JSON.parse((await item.read()).toString('utf8')) as BackupManifest;
  });
  if (!manifest || manifest.format !== FORMAT) throw new BackupError('not-a-backup');
  return manifest;
}

/**
 * Restore a backup into the running library.
 *  - merge:   add what is missing; where both have an item, keep the newer one.
 *  - replace: the library becomes exactly the backup (songs, services,
 *             presentations and shared settings). Media and Bibles are only
 *             ever added, never removed.
 */
export async function restoreBackup(parts: LibraryParts, file: string, mode: RestoreMode): Promise<RestoreResult> {
  const manifest = await readManifest(file);
  if (manifest.formatVersion > FORMAT_VERSION) throw new BackupError('too-new');
  const local = collectRecords(parts);
  const seen = new Set<string>();
  const result: RestoreResult = { added: 0, updated: 0, kept: 0, removed: 0, media: 0, bibles: 0, kinds: [] };
  const kinds = new Set<RecordKind>();
  const tmp = mkdtempSync(join(tmpdir(), 'hosanna-restore-'));
  try {
    await eachEntry(file, async (item) => {
      const [dir, name, extra] = item.name.split('/');
      if (!dir || !name || extra !== undefined) return;
      if (dir === 'songs' || dir === 'plans' || dir === 'presentations' || dir === 'settings') {
        if (!name.endsWith('.json')) return;
        const id = name.slice(0, -5);
        if (!(dir === 'settings' ? SETTING_KEY : RECORD_ID).test(id)) return;
        let data: unknown;
        try {
          data = JSON.parse((await item.read()).toString('utf8'));
        } catch {
          return;
        }
        if (!validRecord(dir, id, data)) return;
        const key = `${dir}/${id}`;
        seen.add(key);
        const mine = local.get(key);
        if (!mine) result.added++;
        else if (mode === 'merge' && dir !== 'settings' && mine.updatedAt >= String((data as { updatedAt?: string }).updatedAt ?? '')) {
          result.kept++;
          return;
        } else if (mode === 'merge' && dir === 'settings') {
          // Merging keeps this computer's own settings.
          result.kept++;
          return;
        } else result.updated++;
        applyRecord(parts, dir, id, data);
        kinds.add(dir);
      } else if (dir === 'media' && name === 'index.json') {
        const path = join(tmp, 'media-index.json');
        await item.extractTo(path);
        mergeMediaIndex(join(parts.mediaDir, 'index.json'), path);
      } else if (dir === 'media' && MEDIA_FILE.test(name)) {
        const dest = join(parts.mediaDir, name);
        if (existsSync(dest)) return;
        await item.extractTo(`${dest}.part`);
        renameSync(`${dest}.part`, dest);
        result.media++;
      } else if (dir === 'bibles') {
        const id = BIBLE_FILE.exec(name)?.[1];
        if (!id || parts.bibles.has(id)) return;
        const path = join(tmp, name);
        await item.extractTo(path);
        if (parts.bibles.adopt(id, path)) {
          result.bibles++;
          kinds.add('settings');
        }
      }
    });
    if (mode === 'replace') {
      for (const [key, r] of local) {
        if (seen.has(key) || r.kind === 'settings') continue;
        removeRecord(parts, r.kind, r.id);
        kinds.add(r.kind);
        result.removed++;
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  result.kinds = [...kinds];
  return result;
}

// ---- backup folder and automatic backups ---------------------------------

export interface BackupSettings {
  /** Make a backup automatically while the app runs. */
  auto: boolean;
  everyHours: number;
  /** Automatic backups to keep (older ones are deleted; hand-made ones never are). */
  keep: number;
  /** Where backups go. Empty: <data>/backups. A Google Drive or USB folder keeps them off this computer. */
  folder: string;
}

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = { auto: true, everyHours: 24, keep: 10, folder: '' };

const KIND_SUFFIX: Record<BackupKind, string> = { manual: '', auto: ' (auto)', 'before-restore': ' (before restore)', 'before-update': ' (before update)' };

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`;
}

export function backupName(kind: BackupKind, d = new Date()): string {
  return `Hosanna Live ${stamp(d)}${KIND_SUFFIX[kind]}${BACKUP_EXT}`;
}

function kindOf(name: string): BackupKind {
  if (name.includes('(auto)')) return 'auto';
  if (name.includes('(before restore)')) return 'before-restore';
  if (name.includes('(before update)')) return 'before-update';
  return 'manual';
}

/** A plain file name inside the backup folder (no folders, no tricks). */
export function safeBackupName(name: string): boolean {
  return name.endsWith(BACKUP_EXT) && name === basename(name) && !name.startsWith('.') && !/[\\/:*?"<>|\0]/.test(name);
}

export class BackupManager {
  private timer?: NodeJS.Timeout;
  private busy = false;
  private updateFingerprint: string | null = null;
  private manifests = new Map<string, { mtime: number; manifest?: BackupManifest }>();
  lastError: string | null = null;
  lastAuto: string | null = null;

  constructor(
    private parts: LibraryParts,
    private defaultDir: string,
    private appVersion: string,
  ) {}

  get settings(): BackupSettings {
    return { ...DEFAULT_BACKUP_SETTINGS, ...this.parts.library.getSetting<Partial<BackupSettings>>('backup', {}) };
  }

  saveSettings(next: Partial<BackupSettings>): BackupSettings {
    const cur = this.settings;
    const merged: BackupSettings = {
      auto: typeof next.auto === 'boolean' ? next.auto : cur.auto,
      everyHours: Number.isFinite(next.everyHours) ? Math.min(24 * 30, Math.max(1, Number(next.everyHours))) : cur.everyHours,
      keep: Number.isFinite(next.keep) ? Math.min(200, Math.max(1, Math.round(Number(next.keep)))) : cur.keep,
      folder: typeof next.folder === 'string' ? next.folder.trim() : cur.folder,
    };
    this.parts.library.setSetting('backup', merged);
    return merged;
  }

  get dir(): string {
    const f = this.settings.folder;
    return f && existsSync(f) ? f : this.defaultDir;
  }

  /** True when a chosen folder is gone (USB stick out, cloud drive signed out). */
  get folderMissing(): boolean {
    const f = this.settings.folder;
    return !!f && !existsSync(f);
  }

  async create(kind: BackupKind, opts: { videos?: boolean; to?: string } = {}): Promise<{ name: string; path: string; manifest: BackupManifest }> {
    if (this.busy) throw new BackupError('busy');
    this.busy = true;
    try {
      const dir = this.dir;
      mkdirSync(dir, { recursive: true });
      let name = backupName(kind);
      for (let n = 2; existsSync(join(dir, name)); n++) name = backupName(kind).replace(BACKUP_EXT, ` ${n}${BACKUP_EXT}`);
      const path = opts.to ?? join(dir, name);
      // Automatic backups skip videos: they are large and rarely change.
      const manifest = await writeBackup(this.parts, path, { videos: opts.videos ?? kind !== 'auto', app: this.appVersion });
      if (kind === 'auto') this.prune();
      return { name: basename(path), path, manifest };
    } finally {
      this.busy = false;
    }
  }

  list(): BackupFile[] {
    const dir = this.dir;
    if (!existsSync(dir)) return [];
    const out: BackupFile[] = [];
    for (const name of readdirSync(dir)) {
      if (!safeBackupName(name)) continue;
      const st = statSync(join(dir, name), { throwIfNoEntry: false });
      if (!st?.isFile()) continue;
      const cached = this.manifests.get(name);
      out.push({
        name,
        size: st.size,
        createdAt: (cached?.mtime === st.mtimeMs ? cached.manifest?.createdAt : undefined) ?? st.mtime.toISOString(),
        kind: kindOf(name),
        counts: cached?.mtime === st.mtimeMs ? cached.manifest?.counts : undefined,
        computer: cached?.mtime === st.mtimeMs ? cached.manifest?.computer : undefined,
      });
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** list() with what each backup holds (reads each file's manifest once). */
  async listDetailed(): Promise<BackupFile[]> {
    for (const b of this.list()) {
      const path = join(this.dir, b.name);
      const mtime = statSync(path).mtimeMs;
      if (this.manifests.get(b.name)?.mtime === mtime) continue;
      const manifest = await readManifest(path).catch(() => undefined);
      this.manifests.set(b.name, { mtime, manifest });
    }
    return this.list();
  }

  pathOf(name: string): string {
    if (!safeBackupName(name)) throw new BackupError('not-found');
    const path = join(this.dir, name);
    if (!existsSync(path)) throw new BackupError('not-found');
    return path;
  }

  delete(name: string): void {
    unlinkSync(this.pathOf(name));
    this.manifests.delete(name);
  }

  /** Restore, after saving the current library as a "(before restore)" backup. */
  async restore(file: string, mode: RestoreMode): Promise<RestoreResult> {
    await readManifest(file); // fail before touching anything when the file is not a backup
    const safety = await this.create('before-restore', { videos: false });
    if (this.busy) throw new BackupError('busy');
    this.busy = true;
    try {
      return { ...(await restoreBackup(this.parts, file, mode)), safetyBackup: safety.name };
    } finally {
      this.busy = false;
    }
  }

  /** Save the library before the app changes version (skipped when nothing changed since the last time). */
  async beforeUpdate(): Promise<void> {
    const fp = fingerprint(this.parts);
    if (this.updateFingerprint === fp) return;
    // Another backup (automatic, or by hand) may be running: wait for it.
    for (let i = 0; this.busy && i < 120; i++) await new Promise((r) => setTimeout(r, 500));
    await this.create('before-update', { videos: false });
    this.updateFingerprint = fp;
    this.prune();
  }

  /** Copy a backup somewhere else (a USB stick), for the desktop app's "Save as". */
  copyTo(name: string, dest: string): void {
    copyFileSync(this.pathOf(name), dest);
  }

  private prune(): void {
    const keep = this.settings.keep;
    const autos = this.list().filter((b) => b.kind !== 'manual');
    for (const kind of ['auto', 'before-restore', 'before-update'] as const) {
      for (const b of autos.filter((x) => x.kind === kind).slice(keep)) {
        try {
          unlinkSync(join(this.dir, b.name));
        } catch {
          /* in use or already gone */
        }
      }
    }
  }

  /** Make an automatic backup when one is due and the library changed since the last one. */
  async tick(now = Date.now()): Promise<boolean> {
    const s = this.settings;
    if (!s.auto || this.busy || this.folderMissing) return false;
    const newest = this.list().find((b) => b.kind === 'auto');
    if (newest && now - Date.parse(newest.createdAt) < s.everyHours * 3600_000) return false;
    const fp = fingerprint(this.parts);
    if (newest && this.parts.library.getSetting<string>('backup.fingerprint', '') === fp) return false;
    try {
      const made = await this.create('auto');
      this.parts.library.setSetting('backup.fingerprint', fp);
      this.lastAuto = made.name;
      this.lastError = null;
      return true;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return false;
    }
  }

  start(firstDelayMs = 120_000, everyMs = 15 * 60_000): void {
    const run = () => void this.tick();
    const first = setTimeout(() => {
      run();
      this.timer = setInterval(run, everyMs);
      this.timer.unref?.();
    }, firstDelayMs);
    first.unref?.();
    this.timer = first;
  }

  stop(): void {
    clearTimeout(this.timer);
    clearInterval(this.timer);
  }
}
