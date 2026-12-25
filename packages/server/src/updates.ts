/**
 * App versions (Settings › Updates): what is out on GitHub Releases, which one
 * this computer runs, and moving to another one.
 *
 * Rules, because this runs on the church computer during services:
 *  - The person chooses. By default a new version is only announced. It
 *    downloads by itself only when they picked "Update by itself".
 *  - Nothing ever restarts on its own: a chosen version installs when they press
 *    "Restart now" or when they close the app.
 *  - Going back to an older version turns on "Stay on this version", or the next
 *    check would offer (or install) the one they just left.
 *  - The library is backed up before every version change.
 *  - No internet is normal at church: automatic checks fail silently.
 *
 * Downloading and installing is the desktop shell's job (UpdateHost). Where the
 * app cannot replace itself (portable .exe, unsigned Mac app, headless host) the
 * page links to the right file instead.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Role } from '@hosanna/core';
import type { Principal } from './auth.js';
import type { Library } from './db.js';

export const RELEASES_API = 'https://api.github.com/repos/UncleKraken/hosanna-live/releases?per_page=50';
const FIRST_CHECK_MS = 15_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const NOTES_MAX = 1500;

/** ask: tell me, I choose. auto: download and install when the app closes. stay: never look by itself. */
export type UpdateMode = 'ask' | 'auto' | 'stay';
const MODES: UpdateMode[] = ['ask', 'auto', 'stay'];

export type UpdateKind = 'installer' | 'portable' | 'mac' | 'linux';

export interface Release {
  version: string;
  tag: string;
  date: string;
  /** A test build (GitHub pre-release), not a finished version. */
  test: boolean;
  notes: string;
  /** Release page on GitHub. */
  page: string;
  /** The file for this kind of computer. */
  file: { url: string; size: number };
}

/** Offered by the desktop shell. */
export interface UpdateHost {
  kind: UpdateKind;
  /** Can this copy of the app replace itself? */
  canInstall: boolean;
  /** Download a version, ready to install. Must not install anything yet. Rejects on failure or cancel. */
  download(release: Release, onPercent: (percent: number) => void): Promise<void>;
  cancelDownload(): void;
  /** Install the downloaded version when the app is closed (or not). */
  setInstallOnQuit(on: boolean): void;
  /** Close the app, install the downloaded version and open it again. */
  installNow(): void;
}

export type UpdatePhase = 'idle' | 'downloading' | 'ready' | 'installing';
export type UpdateError = 'offline' | 'download' | 'backup';

export interface UpdateStatus {
  current: string;
  mode: UpdateMode;
  tests: boolean;
  canInstall: boolean;
  checking: boolean;
  checkedAt: number | null;
  /** The newest version, when it is newer than this one. */
  newer: string | null;
  releases: Release[];
  phase: UpdatePhase;
  target: string | null;
  percent: number;
  error: UpdateError | null;
}

/** Compare two versions by the semver rules ("0.4.0-test.8" < "0.4.0"). */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [main = '', ...pre] = v.replace(/^v/, '').split('+')[0]!.split('-');
    return { nums: main.split('.').map((n) => Number(n) || 0), pre: pre.join('-') };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d) return Math.sign(d);
  }
  if (!x.pre || !y.pre) return x.pre === y.pre ? 0 : x.pre ? -1 : 1;
  const p = x.pre.split('.');
  const q = y.pre.split('.');
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    const m = p[i];
    const n = q[i];
    if (m === undefined || n === undefined) return m === undefined ? -1 : 1;
    if (m === n) continue;
    const mn = /^\d+$/.test(m);
    const nn = /^\d+$/.test(n);
    if (mn && nn) return Math.sign(Number(m) - Number(n));
    if (mn !== nn) return mn ? -1 : 1;
    return m < n ? -1 : 1;
  }
  return 0;
}

/** Release text for people: the "what is new" part, without Markdown marks or the download table. */
export function plainNotes(body: string): string {
  const text = body
    .replace(/\r/g, '')
    .split(/^(?:## (?:Download|Before you install)\b|\*\*Full Changelog\*\*)/m)[0]!
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[ \t]*[-*][ \t]+/gm, '• ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > NOTES_MAX ? `${text.slice(0, NOTES_MAX).trimEnd()}…` : text;
}

const FILES: Record<UpdateKind, RegExp> = {
  installer: /^Hosanna-Live-Setup-.*\.exe$/,
  portable: /^Hosanna-Live-Portable-.*\.exe$/,
  mac: /-mac\.dmg$/,
  linux: /\.AppImage$/,
};
/** An installed copy also needs the update file next to the installer. */
const FEEDS: Partial<Record<UpdateKind, string>> = { installer: 'latest.yml', linux: 'latest-linux.yml' };
const DOWNLOADS = 'https://github.com/UncleKraken/hosanna-live/releases/';

/** Read GitHub's release list: only versions with a file for this kind of computer, newest first. */
export function parseReleases(json: unknown, kind: UpdateKind, canInstall: boolean): Release[] {
  if (!Array.isArray(json)) return [];
  const out: Release[] = [];
  for (const r of json as Array<Record<string, unknown>>) {
    const tag = String(r?.tag_name ?? '');
    if (r?.draft || !/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(tag)) continue;
    const assets = (Array.isArray(r.assets) ? r.assets : []) as Array<{ name?: string; size?: number; browser_download_url?: string }>;
    const file = assets.find((a) => FILES[kind].test(a.name ?? ''));
    if (!file?.browser_download_url?.startsWith(DOWNLOADS)) continue;
    // A release still being uploaded has no update file yet: offer it once it is complete.
    const feed = canInstall && FEEDS[kind];
    if (feed && !assets.some((a) => a.name === feed)) continue;
    const version = tag.slice(1);
    out.push({
      version,
      tag,
      date: String(r.published_at ?? ''),
      test: r.prerelease === true || version.includes('-'),
      notes: plainNotes(String(r.body ?? '')),
      page: `${DOWNLOADS}tag/${tag}`,
      file: { url: file.browser_download_url, size: Number(file.size) || 0 },
    });
  }
  return out.sort((a, b) => compareVersions(b.version, a.version));
}

function defaultKind(): UpdateKind {
  return process.platform === 'darwin' ? 'mac' : process.platform === 'linux' ? 'linux' : 'installer';
}

interface Deps {
  library: Library;
  current: string;
  fetch: typeof fetch;
  /** Save the library before a version change. */
  backup: () => Promise<unknown>;
  /** Something the page or the "new version" chip shows changed. */
  changed: () => void;
}

export class UpdateRefused extends Error {
  constructor(public code: 'busy' | 'unknown-version' | 'cannot-install' | 'not-ready') {
    super(code);
  }
}

export class UpdateManager {
  private host: UpdateHost | null = null;
  private all: Release[] = [];
  private checking: Promise<void> | null = null;
  private checkedAt: number | null = null;
  private phase: UpdatePhase = 'idle';
  private target: Release | null = null;
  private percent = 0;
  private error: UpdateError | null = null;
  /** Mode to go back to when a chosen older version is cancelled. */
  private modeBefore: UpdateMode | null = null;
  /** The running download was started by "Update by itself", not by a person. */
  private byItself = false;
  /** Raised by cancel, so a finishing download knows it is no longer wanted. */
  private job = 0;
  private timers: NodeJS.Timeout[] = [];

  constructor(private deps: Deps) {}

  get mode(): UpdateMode {
    const m = this.saved.mode;
    if (m && MODES.includes(m)) return m;
    // 0.4 had one switch, on by default. Someone who turned it off wants to be left alone.
    return this.deps.library.getSetting('autoUpdate', true) ? 'ask' : 'stay';
  }

  /** Offer test builds? By default only to people who already run one. */
  get tests(): boolean {
    return this.saved.tests ?? this.deps.current.includes('-');
  }

  private get saved(): { mode?: UpdateMode; tests?: boolean } {
    return this.deps.library.getSetting<{ mode?: UpdateMode; tests?: boolean }>('updates', {});
  }

  private saveMode(mode: UpdateMode): void {
    this.deps.library.setSetting('updates', { ...this.saved, mode });
    // Versions before this page read this switch: going back to one must not update again by itself.
    this.deps.library.setSetting('autoUpdate', mode === 'auto');
  }

  /** The desktop shell is ready: start looking for new versions. */
  attach(host: UpdateHost, timers = true): void {
    this.host = host;
    if (!timers) return;
    this.timers.push(
      setTimeout(() => this.tick(), FIRST_CHECK_MS),
      setInterval(() => this.tick(), CHECK_EVERY_MS),
    );
    for (const t of this.timers) t.unref();
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
  }

  private tick(): void {
    if (this.mode !== 'stay' && this.phase === 'idle') void this.check(false);
  }

  private get releases(): Release[] {
    return this.tests ? this.all : this.all.filter((r) => !r.test || r.version === this.deps.current);
  }

  private get newest(): Release | null {
    const top = this.releases[0];
    return top && compareVersions(top.version, this.deps.current) > 0 ? top : null;
  }

  status(): UpdateStatus {
    return {
      current: this.deps.current,
      mode: this.mode,
      tests: this.tests,
      canInstall: !!this.host?.canInstall,
      checking: !!this.checking,
      checkedAt: this.checkedAt,
      newer: this.newest?.version ?? null,
      releases: this.releases,
      phase: this.phase,
      target: this.target?.version ?? null,
      percent: this.percent,
      error: this.error,
    };
  }

  /** Look for versions. `asked`: a person pressed the button, so say when it did not work. */
  async check(asked: boolean): Promise<void> {
    this.checking ??= this.load().finally(() => {
      this.checking = null;
    });
    try {
      await this.checking;
      if (this.error === 'offline') this.error = null;
    } catch {
      if (asked) this.error = 'offline';
    }
    this.deps.changed();
    this.autoStart();
  }

  private async load(): Promise<void> {
    const res = await this.deps.fetch(RELEASES_API, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'Hosanna-Live' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    this.all = parseReleases(await res.json(), this.host?.kind ?? defaultKind(), !!this.host?.canInstall);
    this.checkedAt = Date.now();
  }

  private autoStart(): void {
    const next = this.newest;
    if (this.mode === 'auto' && this.phase === 'idle' && this.host?.canInstall && next) void this.fetchVersion(next, true);
  }

  setMode(mode: UpdateMode): void {
    if (!MODES.includes(mode)) throw new UpdateRefused('not-ready');
    this.modeBefore = null;
    this.saveMode(mode);
    // An update that started by itself stops when the person no longer wants that.
    if (mode !== 'auto' && this.byItself) this.cancel();
    // Going back to an older version and then updating by itself would undo each other.
    else if (mode !== 'stay' && this.target && compareVersions(this.target.version, this.deps.current) < 0) this.cancel();
    this.deps.changed();
    if (mode === 'auto') void this.check(false);
  }

  setTests(on: boolean): void {
    this.deps.library.setSetting('updates', { ...this.saved, tests: on });
    this.deps.changed();
    this.autoStart();
  }

  /** A person chose a version, newer or older. Downloads it; installing waits for a restart. */
  install(version: string): void {
    if (this.phase === 'installing') throw new UpdateRefused('busy');
    if (!this.host?.canInstall) throw new UpdateRefused('cannot-install');
    const release = this.releases.find((r) => r.version === version);
    if (!release || version === this.deps.current) throw new UpdateRefused('unknown-version');
    if (this.target?.version === version && this.phase !== 'idle') {
      this.byItself = false;
      return;
    }
    if (this.phase !== 'idle') this.cancel();
    void this.fetchVersion(release, false);
  }

  private async fetchVersion(release: Release, byItself: boolean): Promise<void> {
    const host = this.host!;
    const job = ++this.job;
    this.phase = 'downloading';
    this.target = release;
    this.percent = 0;
    this.error = null;
    this.byItself = byItself;
    host.setInstallOnQuit(false);
    this.deps.changed();
    let failed: UpdateError = 'download';
    try {
      await host.download(release, (p) => {
        if (job === this.job) this.percent = Math.max(0, Math.min(100, Math.round(p)));
      });
      if (job !== this.job) return;
      failed = 'backup';
      await this.deps.backup();
      if (job !== this.job) return;
      if (compareVersions(release.version, this.deps.current) < 0) {
        this.modeBefore = this.mode;
        this.saveMode('stay');
      }
      this.phase = 'ready';
      host.setInstallOnQuit(true);
    } catch {
      if (job !== this.job) return;
      this.reset();
      // Automatic downloads try again later without bothering anyone.
      if (!byItself || failed === 'backup') this.error = failed;
    }
    this.deps.changed();
  }

  private reset(): void {
    this.phase = 'idle';
    this.target = null;
    this.percent = 0;
    this.byItself = false;
  }

  /** Changed my mind: keep the version that is running. */
  cancel(): void {
    if (this.phase !== 'downloading' && this.phase !== 'ready') return;
    this.job++;
    this.host?.setInstallOnQuit(false);
    if (this.phase === 'downloading') this.host?.cancelDownload();
    if (this.modeBefore) this.saveMode(this.modeBefore);
    this.modeBefore = null;
    this.reset();
    this.deps.changed();
  }

  /** Close, install and open again. Saves the library once more: it may have changed since the download. */
  async restart(): Promise<void> {
    if (this.phase !== 'ready') throw new UpdateRefused('not-ready');
    this.phase = 'installing';
    this.deps.changed();
    try {
      await this.deps.backup();
    } catch {
      this.phase = 'ready';
      this.error = 'backup';
      this.deps.changed();
      return;
    }
    // Let the answer reach the page before the app closes.
    setTimeout(() => this.host?.installNow(), 400);
  }
}

interface RouteCtx {
  app: FastifyInstance;
  updates: UpdateManager;
  require: (req: FastifyRequest, reply: FastifyReply, roles: Role[]) => Principal | null;
}

export function registerUpdateRoutes({ app, updates, require }: RouteCtx): void {
  const ADMIN: Role[] = ['admin'];
  const fail = (reply: FastifyReply, err: unknown) => {
    if (!(err instanceof UpdateRefused)) throw err;
    return reply.code(err.code === 'unknown-version' ? 404 : 409).send({ error: err.code });
  };

  app.get('/api/updates', async (req, reply) => {
    if (!require(req, reply, ADMIN)) return;
    return updates.status();
  });

  app.post('/api/updates/check', async (req, reply) => {
    if (!require(req, reply, ADMIN)) return;
    await updates.check(true);
    return updates.status();
  });

  app.put<{ Body: { mode?: UpdateMode; tests?: boolean } }>('/api/updates', async (req, reply) => {
    if (!require(req, reply, ADMIN)) return;
    const { mode, tests } = req.body ?? {};
    if (mode !== undefined && !MODES.includes(mode)) return reply.code(400).send({ error: 'bad-request' });
    if (typeof tests === 'boolean') updates.setTests(tests);
    if (mode) updates.setMode(mode);
    return updates.status();
  });

  app.post<{ Body: { version?: string } }>('/api/updates/install', async (req, reply) => {
    if (!require(req, reply, ADMIN)) return;
    try {
      updates.install(String(req.body?.version ?? ''));
      return updates.status();
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post('/api/updates/cancel', async (req, reply) => {
    if (!require(req, reply, ADMIN)) return;
    updates.cancel();
    return updates.status();
  });

  app.post('/api/updates/restart', async (req, reply) => {
    if (!require(req, reply, ADMIN)) return;
    try {
      await updates.restart();
      return updates.status();
    } catch (err) {
      return fail(reply, err);
    }
  });
}
