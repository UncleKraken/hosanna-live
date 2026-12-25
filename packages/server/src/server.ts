/**
 * The host server: HTTP for pages, media and the library API; WebSocket for
 * live commands and state updates (design doc sections 3, 5 and 10).
 *
 * Runs inside the Electron main process, or headless from the CLI. Nothing in
 * here depends on Electron.
 */
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import type { Readable } from 'node:stream';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import type { WebSocket } from 'ws';
import QRCode from 'qrcode';
import {
  Engine,
  PROTOCOL_VERSION,
  importLyrics,
  parseReference,
  refToString,
  formatReference,
  guessBibleLanguage,
  BIBLE_TOPICS,
  findBook,
  findTopics,
  fold,
  suggestBooks,
  topicName,
  type ScriptureRef,
  newId,
  nowIso,
  parseClock,
  sanitizeMediaRef,
  type ClientMessage,
  type Command,
  type Plan,
  type Role,
  type ServerMessage,
  type Song,
  type Background,
  type SlideDesign,
  designText,
  sanitizeDesign,
  type Look,
  type StreamLook,
  type Presentation,
  type StageLayout,
} from '@hosanna/core';
import { Auth, type Principal } from './auth.js';
import { BibleStore } from './bible.js';
import { ConflictError, Library } from './db.js';
import { seedLibrary } from './seed.js';
import { bundledBibleIds, installBundledBibles } from './bundled.js';
import { BackupManager, type RestoreResult } from './backup.js';
import { registerBackupRoutes, type HostDialogs } from './backupRoutes.js';
import type { LibraryParts, RecordKind } from './records.js';
import { FolderSync } from './sync.js';
import { PresentationStore } from './presentations.js';
import { registerImportRoutes } from './importer.js';
import { EXT_TYPES, FILE_RE, MEDIA_TYPES, MediaStore, TooLargeError, parseRange } from './media.js';
import { BibleImportError, readBibleUpload } from './bibleImport.js';
import { importDownloadedSong, registerOnlineRoutes, type OnlineSongs } from './online.js';
import { installBundledSongbooks } from './songbooks.js';
import { syncSiteSongbook } from './siteSongbook.js';
import { UsageLog } from './usage.js';
import { registerUpdateRoutes, UpdateManager } from './updates.js';
import { ArtworkStore, ARTWORK_FILE_RE, ARTWORK_TYPES } from './artwork.js';

export interface HostOptions {
  dataDir: string;
  /** Built web clients (packages/web/dist). */
  webRoot?: string;
  port?: number;
  /** Bind address. Default 0.0.0.0 so phones on the LAN can connect. */
  host?: string;
  /** Allow output and stage pages without pairing (read-only). Default true. */
  publicOutputs?: boolean;
  /** Folder with bundled Bibles and songbooks (resources/bibles, resources/songbooks), installed on first start. */
  resourcesDir?: string;
  /** Seed demo content into an empty library. Default true. */
  seed?: boolean;
  logger?: boolean;
  /** App version, written into backups. */
  appVersion?: string;
  /** Run automatic backups and folder sync on timers. Default true (tests turn it off). */
  timers?: boolean;
  /**
   * Keep the Adhurojmë së Bashku songbook in the library from the song site
   * (siteSongbook.ts). The desktop app and CLI turn it on; tests leave it off.
   */
  siteSongbook?: boolean;
  /** Network access for online song search (tests pass a fake). */
  fetch?: typeof fetch;
}

/** A physical screen, as the desktop shell sees it. */
export interface DisplayInfo {
  id: string;
  name: string;
  width: number;
  height: number;
  primary: boolean;
}

export type OutputRole = 'audience' | 'stage';

/** Stage preferences kept between restarts (not the running timer or messages). */
type StageSaved = { layout?: StageLayout; timerSec?: number; timerLabel?: string };

/**
 * Lets the desktop shell (Electron) offer its screens to the Settings page.
 * Headless hosts have none: the page then explains how to open outputs in a browser.
 */
export interface DisplayHost {
  list(): DisplayInfo[];
  assignments(): Record<OutputRole, string>;
  /** value: "auto", "off", "window" or a display id. */
  assign(role: OutputRole, value: string): void;
  /** Flash each screen's number for a few seconds. */
  identify?(): void;
  /** Show or hide the audience output on the operator's own screen (one-screen setups). */
  toggleSingleScreen?(): void;
}

/** First-launch setup progress and other host-wide choices. */
export interface SetupState {
  done: boolean;
  /** Show the inline first-time hints in the operator screen. */
  hints: boolean;
}

interface Client {
  ws: WebSocket;
  principal: Principal | null;
  kind: 'controller' | 'output' | 'stage' | 'api';
  alive: boolean;
}

const EDIT_ROLES: Role[] = ['admin', 'editor'];
const READ_ROLES: Role[] = ['admin', 'operator', 'editor'];

export class HostServer {
  readonly app: FastifyInstance;
  readonly library: Library;
  readonly bibles: BibleStore;
  readonly presentations: PresentationStore;
  readonly engine: Engine;
  readonly auth: Auth;
  private clients = new Set<Client>();
  private heartbeat?: NodeJS.Timeout;
  private _port = 0;
  readonly mediaDir: string;
  readonly media: MediaStore;
  /** Which songs went on screen and when (Settings › Song usage, CCLI reports). */
  readonly usage: UsageLog;
  private lastLiveItem: string | null = null;
  readonly artwork: ArtworkStore;
  private artworkTimer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private ticker?: NodeJS.Timeout;
  /** Set by the desktop shell; null when headless. */
  displayHost: DisplayHost | null = null;
  /** Native open/save/folder dialogs, set by the desktop shell; null when headless. */
  dialogs: HostDialogs | null = null;
  readonly backups: BackupManager;
  readonly sync: FolderSync;
  /** App versions; the desktop shell attaches what can download and install them. */
  readonly updates: UpdateManager;
  readonly parts: LibraryParts;
  /** Set by the desktop shell: opens a song website in the app's own browser. */
  songBrowser: ((url: string) => void) | null = null;
  /** Online song search (Adhurojmë së Bashku, Open Worship Songs, LRCLIB). */
  online!: OnlineSongs;
  private songbookTimer?: ReturnType<typeof setInterval>;

  constructor(private opts: HostOptions) {
    this.library = new Library(opts.dataDir);
    this.bibles = new BibleStore(join(opts.dataDir, 'bibles'));
    if (opts.resourcesDir) installBundledBibles(this.bibles, join(opts.resourcesDir, 'bibles'));
    if (opts.seed !== false) seedLibrary(this.library);
    if (opts.resourcesDir) installBundledSongbooks(this.library, join(opts.resourcesDir, 'songbooks'));
    this.auth = new Auth(this.library);
    this.presentations = new PresentationStore(join(opts.dataDir, 'presentations'));

    const settings = this.library.getSetting('live', {
      languages: [] as string[],
      maxLines: 4,
      translations: this.bibles.list().slice(0, 1).map((b) => b.id),
    });
    const saved = this.library.getSetting<{ look?: Partial<Look>; background?: Background }>('look', {});
    this.mediaDir = join(opts.dataDir, 'media');
    mkdirSync(this.mediaDir, { recursive: true });
    this.media = new MediaStore(this.mediaDir);
    this.usage = new UsageLog(opts.dataDir);
    this.artwork = new ArtworkStore(join(opts.dataDir, 'artwork'), opts.fetch ?? fetch);
    this.engine = new Engine(
      {
        getPlan: (id) => this.library.getPlan(id),
        getSong: (id) => this.library.getSong(id),
        getPassage: (ref, translations) => this.bibles.getPassage(ref, this.defaultTranslations(translations)),
        getPresentation: (id) => this.presentations.get(id),
      },
      { ...settings, look: saved.look, background: saved.background, stream: this.library.getSetting<Partial<StreamLook>>('stream', {}), stage: this.library.getSetting<StageSaved>('stage', {}) },
    );
    this.engine.subscribe((patch, state) => {
      this.broadcast({ t: 'patch', rev: patch.rev, baseRev: patch.baseRev, changes: patch.changes, serverTime: Date.now() });
      if (patch.changes.settings) {
        this.library.setSetting('live', state.settings);
        this.sync?.nudge();
      }
      if (patch.changes.stream) this.library.setSetting('stream', state.stream);
      if (patch.changes.look || patch.changes.layers) {
        this.library.setSetting('look', { look: state.look, background: state.layers.background });
        if (patch.changes.look) this.sync?.nudge();
      }
      if (patch.changes.live && state.live.itemId && state.live.itemId !== this.lastLiveItem && !state.practice) {
        const ref = this.engine.itemRef(state.live.itemId);
        const song = ref?.type === 'song' && ref.refId ? this.library.getSong(ref.refId) : undefined;
        if (song) this.usage.record({ at: Date.now(), songId: song.id, title: song.title, ...(song.ccliNumber ? { ccli: song.ccliNumber } : {}) });
      }
      if (patch.changes.live) this.lastLiveItem = state.live.itemId;
      // Reopen the same service after a restart or a crash (this computer only).
      if ('plan' in patch.changes && (state.plan?.id ?? null) !== this.library.getSetting<string | null>('lastPlan', null)) {
        this.library.setSetting('lastPlan', state.plan?.id ?? null);
      }
      if (patch.changes.stage) {
        const { layout, timer } = state.stage;
        this.library.setSetting('stage', { layout, timerSec: timer.durationSec, timerLabel: timer.label });
      }
    });

    const lastPlan = this.library.getSetting<string | null>('lastPlan', null);
    if (lastPlan && this.library.getPlan(lastPlan)) this.engine.dispatch({ type: 'plan.load', planId: lastPlan }, 'admin');

    this.parts = {
      library: this.library,
      presentations: this.presentations,
      bibles: this.bibles,
      mediaDir: this.mediaDir,
      bundledBibles: new Set(opts.resourcesDir ? bundledBibleIds(join(opts.resourcesDir, 'bibles')) : []),
    };
    this.backups = new BackupManager(this.parts, join(opts.dataDir, 'backups'), opts.appVersion ?? '');
    this.sync = new FolderSync(this.parts, join(opts.dataDir, 'sync-state.json'), opts.appVersion ?? '', (kinds, settings) =>
      this.libraryArrived(kinds, settings),
    );

    this.updates = new UpdateManager({
      library: this.library,
      current: opts.appVersion ?? '0.0.0',
      fetch: opts.fetch ?? fetch,
      backup: () => this.backups.beforeUpdate(),
      changed: () => this.broadcast({ t: 'library', what: 'updates' }),
    });

    this.app = Fastify({ logger: opts.logger ?? false, bodyLimit: 20 * 1024 * 1024 });
    this.routes();
  }

  /**
   * Songs, services or settings arrived from a backup or the sync folder:
   * refresh what is on screen and tell every open controller.
   */
  private libraryArrived(kinds: RecordKind[], settings: string[]): void {
    this.engine.refresh();
    if (kinds.includes('songs')) this.fetchArtworkSoon();
    for (const k of kinds) {
      if (k === 'settings') this.broadcast({ t: 'library', what: 'bibles' });
      else this.broadcast({ t: 'library', what: k });
    }
    // Pictures, videos and music may have arrived too.
    this.broadcast({ t: 'library', what: 'media' });
    if (settings.includes('look')) {
      const v = this.library.getSetting<{ look?: Partial<Look>; background?: Background }>('look', {});
      if (v.look) this.engine.dispatch({ type: 'look.set', look: v.look }, 'admin');
      if (v.background) this.engine.dispatch({ type: 'background.set', background: v.background }, 'admin');
    }
    if (settings.includes('live')) {
      const v = this.library.getSetting<{ languages?: string[]; maxLines?: number; translations?: string[] }>('live', {});
      if (Array.isArray(v.languages)) this.engine.dispatch({ type: 'settings.languages', languages: v.languages }, 'admin');
      if (typeof v.maxLines === 'number') this.engine.dispatch({ type: 'settings.maxLines', maxLines: v.maxLines }, 'admin');
      if (Array.isArray(v.translations) && v.translations.length) {
        this.engine.dispatch({ type: 'settings.translations', translations: v.translations }, 'admin');
      }
    }
  }

  /** Fall back to the first installed Bible when none is chosen yet. */
  private defaultTranslations(ids: string[]): string[] {
    const installed = ids.filter((id) => this.bibles.has(id));
    return installed.length ? installed : this.bibles.list().slice(0, 1).map((b) => b.id);
  }

  get port(): number {
    return this._port;
  }

  /** URLs a phone can open, best first. */
  get urls(): string[] {
    return lanAddresses().map((ip) => `http://${ip}:${this._port}`);
  }

  async start(): Promise<void> {
    await this.app.listen({ port: this.opts.port ?? 7070, host: this.opts.host ?? '0.0.0.0' });
    const addr = this.app.server.address();
    this._port = typeof addr === 'object' && addr ? addr.port : (this.opts.port ?? 7070);
    // Phones sleep and Wi-Fi drops: ping every 15 s and drop dead sockets so
    // reconnecting clients get a fresh snapshot.
    this.heartbeat = setInterval(() => {
      for (const c of this.clients) {
        if (!c.alive) {
          c.ws.terminate();
          this.clients.delete(c);
          continue;
        }
        c.alive = false;
        c.ws.ping();
      }
    }, 15_000);
    // Announcement loops, videos reaching their end, music fading out.
    this.ticker = setInterval(() => this.engine.tick(), 200);
    if (this.opts.timers !== false) {
      this.backups.start();
      this.sync.start();
    }
    // The Adhurojmë së Bashku songbook comes from the church's song site:
    // fill the library as soon as we are online, then keep it current.
    if (this.opts.siteSongbook) {
      void this.syncSongbook();
      this.songbookTimer = setInterval(() => void this.syncSongbook(), 6 * 3600 * 1000);
    }
  }

  /** Add new and changed songs from the song site's catalog (see siteSongbook.ts). */
  async syncSongbook(): Promise<void> {
    const saved = this.library.getSetting<{ asb?: { enabled?: boolean } }>('online', {});
    if (saved.asb?.enabled === false) return;
    try {
      const entries = await this.online.catalog('asb');
      const r = syncSiteSongbook(this.library, entries);
      if (r.added.length || r.updated.length) this.libraryChanged('songs');
    } catch {
      // Offline: try again on the next start or timer.
    }
  }

  async stop(): Promise<void> {
    clearInterval(this.heartbeat);
    clearInterval(this.ticker);
    clearInterval(this.songbookTimer);
    clearTimeout(this.artworkTimer);
    this.stopped = true;
    this.backups.stop();
    this.sync.stop();
    this.updates.stop();
    // Last sync on the way out, so home has today's changes (best effort).
    if (this.opts.timers !== false && this.sync.settings.folder) await this.sync.run().catch(() => {});
    for (const c of this.clients) c.ws.close();
    await this.app.close();
    this.bibles.close();
    this.library.close();
  }

  /** QR code (SVG) that opens the controller and pairs with the current PIN. */
  async pairingQr(): Promise<{ url: string; pin: string; svg: string }> {
    const base = this.urls[0] ?? `http://localhost:${this._port}`;
    const url = `${base}/#pair=${this.auth.currentPin}`;
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    return { url, pin: this.auth.currentPin, svg };
  }

  // ---------------------------------------------------------------------

  /** A song file downloaded in the desktop song browser: save it to the library. */
  async importDownloadedSong(name: string, data: Uint8Array): Promise<Array<{ title: string; id: string; existing: boolean }>> {
    const songs = await importDownloadedSong(this.library, name, data);
    const added = songs.find((s) => !s.existing);
    if (added) this.libraryChanged('songs', { songId: added.id });
    return songs;
  }

  private broadcast(msg: ServerMessage): void {
    const data = JSON.stringify(msg);
    for (const c of this.clients) {
      if (c.principal && c.ws.readyState === c.ws.OPEN) c.ws.send(data);
    }
  }

  private principalOf(req: FastifyRequest): Principal | null {
    const h = req.headers.authorization;
    const token = h?.startsWith('Bearer ') ? h.slice(7) : undefined;
    return this.auth.resolve(token);
  }

  private require(req: FastifyRequest, reply: FastifyReply, roles: Role[]): Principal | null {
    const p = this.principalOf(req);
    if (!p) {
      reply.code(401).send({ error: 'unauthorized' });
      return null;
    }
    if (!roles.includes(p.role)) {
      reply.code(403).send({ error: 'forbidden' });
      return null;
    }
    return p;
  }

  private libraryChanged(what: 'songs' | 'plans' | 'bibles' | 'presentations', ids: { songId?: string; planId?: string; presentationId?: string } = {}): void {
    this.engine.refresh(ids);
    this.broadcast({ t: 'library', what });
    this.sync.nudge();
    if (what === 'songs') this.fetchArtworkSoon();
  }

  /** Keep a copy of song pictures that are not here yet; lists show them once they arrive. */
  private fetchArtworkSoon(): void {
    clearTimeout(this.artworkTimer);
    if (this.stopped) return;
    this.artworkTimer = setTimeout(() => {
      if (this.stopped) return;
      const urls = this.library.allSongs().map((s) => s.artwork);
      void this.artwork.fetchMissing(urls).then((n) => {
        if (n && !this.stopped) this.broadcast({ t: 'library', what: 'songs' });
      });
    }, 1000);
    this.artworkTimer.unref?.();
  }

  /** Song list rows with the host's copy of each picture, if it has one. */
  private withArtwork<T extends { artwork?: string }>(rows: T[]): T[] {
    return rows.map((r) => {
      const file = this.artwork.file(r.artwork);
      const { artwork: _a, ...rest } = r;
      return (file ? { ...rest, artwork: `/artwork/${file}` } : rest) as T;
    });
  }

  private routes(): void {
    const app = this.app;
    const { webRoot } = this.opts;

    app.register(fastifyWebsocket, { options: { maxPayload: 1024 * 1024 } });
    app.register(async (scoped) => {
      scoped.get('/ws', { websocket: true }, (socket) => this.onSocket(socket));
    });

    if (webRoot && existsSync(webRoot)) {
      app.register(fastifyStatic, { root: webRoot, index: ['index.html'], cacheControl: true, maxAge: 0 });
      const page = (file: string) => (_req: FastifyRequest, reply: FastifyReply) => reply.sendFile(file);
      app.get('/output/:role', page('output.html'));
      app.get('/stage', page('stage.html'));
    } else {
      app.get('/', async () => ({ name: 'Hosanna Live', note: 'web clients not built: run npm run build' }));
    }

    app.get('/api/info', async () => ({
      name: 'Hosanna Live',
      version: '0.1.0',
      protocol: PROTOCOL_VERSION,
      publicOutputs: this.opts.publicOutputs !== false,
      serverTime: Date.now(),
    }));

    app.post<{ Body: { pin?: string; deviceName?: string } }>('/api/pair', async (req, reply) => {
      const { pin, deviceName } = req.body ?? {};
      if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) return reply.code(400).send({ error: 'bad-request' });
      const r = this.auth.pair(pin, typeof deviceName === 'string' ? deviceName : 'Device', req.ip);
      if (r === 'rate-limited') return reply.code(429).send({ error: 'rate-limited' });
      if (!r) return reply.code(403).send({ error: 'wrong-pin' });
      return r;
    });

    app.get('/api/me', async (req, reply) => {
      const p = this.principalOf(req);
      if (!p) return reply.code(401).send({ error: 'unauthorized' });
      return p;
    });

    // ---- live state and the public command API ---------------------------
    app.get('/api/state', async (req, reply) => {
      if (!this.require(req, reply, ['admin', 'operator', 'editor', 'stage', 'viewer'])) return;
      return this.engine.state;
    });

    app.post<{ Body: { cmd?: Command } | Command }>('/api/command', async (req, reply) => {
      const p = this.principalOf(req);
      if (!p) return reply.code(401).send({ error: 'unauthorized' });
      const body = req.body as { cmd?: Command } & Partial<Command>;
      const cmd = (body?.cmd ?? body) as Command;
      const r = this.engine.dispatch(cmd, p.role);
      if (!r.ok) return reply.code(r.code === 'forbidden' ? 403 : r.code === 'not-found' ? 404 : 400).send(r);
      return r;
    });

    // ---- songs -----------------------------------------------------------
    app.get<{ Querystring: { q?: string; limit?: string } }>('/api/songs', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      // The whole library when browsing (no search words); the best 200 when searching.
      const q = req.query.q ?? '';
      const max = q.trim() ? 200 : 100_000;
      return this.withArtwork(this.library.searchSongs(q, Math.min(max, Number(req.query.limit) || max)));
    });

    app.get<{ Params: { id: string } }>('/api/songs/:id', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      const song = this.library.getSong(req.params.id);
      return song ?? reply.code(404).send({ error: 'not-found' });
    });

    app.put<{ Params: { id: string }; Body: Song & { expectedVersion?: number } }>('/api/songs/:id', async (req, reply) => {
      // Operators may add a new song mid-service (paste lyrics, show in a minute);
      // changing an existing song needs an editor.
      const exists = !!this.library.getSong(req.params.id);
      if (!this.require(req, reply, exists ? EDIT_ROLES : ['admin', 'editor', 'operator'])) return;
      const body = req.body;
      if (!body || typeof body.title !== 'string' || !Array.isArray(body.sections)) {
        return reply.code(400).send({ error: 'bad-request' });
      }
      try {
        const saved = this.library.saveSong({ ...body, id: req.params.id }, body.expectedVersion);
        this.libraryChanged('songs', { songId: saved.id });
        return saved;
      } catch (err) {
        if (err instanceof ConflictError) return reply.code(409).send({ error: 'conflict', current: err.current });
        throw err;
      }
    });

    app.delete<{ Params: { id: string } }>('/api/songs/:id', async (req, reply) => {
      if (!this.require(req, reply, EDIT_ROLES)) return;
      const ok = this.library.deleteSong(req.params.id);
      if (ok) this.libraryChanged('songs');
      return { ok };
    });

    // Zero-effort import: analyse pasted text; save straight away when confident.
    app.post<{ Body: { text?: string; title?: string; language?: string; songbook?: string; save?: boolean | 'auto' } }>(
      '/api/import/lyrics',
      async (req, reply) => {
        // Operators may import too: during a service a song can be pasted and live in a minute.
        if (!this.require(req, reply, ['admin', 'editor', 'operator'])) return;
        const { text, title, language, songbook, save } = req.body ?? {};
        if (typeof text !== 'string' || !text.trim()) return reply.code(400).send({ error: 'bad-request' });
        const result = importLyrics(text, { fallbackTitle: title, language: language ?? 'und', songbook });
        if (title) result.song.title = title;
        const shouldSave = save === true || (save === 'auto' && !result.needsReview);
        if (shouldSave) {
          result.song = this.library.saveSong(result.song);
          this.libraryChanged('songs', { songId: result.song.id });
        }
        return { ...result, saved: shouldSave };
      },
    );

    // ---- presentations (imported slides) ---------------------------------
    app.get<{ Querystring: { q?: string } }>('/api/presentations', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      return this.presentations.list(req.query.q ?? '');
    });

    app.get<{ Params: { id: string } }>('/api/presentations/:id', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      return this.presentations.get(req.params.id) ?? reply.code(404).send({ error: 'not-found' });
    });

    app.put<{ Params: { id: string }; Body: Presentation & { expectedVersion?: number } }>('/api/presentations/:id', async (req, reply) => {
      if (!this.require(req, reply, ['admin', 'editor', 'operator'])) return;
      const body = req.body;
      if (!body || typeof body.title !== 'string' || !Array.isArray(body.slides)) return reply.code(400).send({ error: 'bad-request' });
      const slides = body.slides
        .filter((s) => s && typeof s === 'object' && Array.isArray(s.lines))
        .map((s) => ({
          id: typeof s.id === 'string' && s.id ? s.id : newId(),
          lines: s.lines.filter((l): l is string => typeof l === 'string').slice(0, 60),
          ...(typeof s.image === 'string' && /^\/media\/[A-Za-z0-9._-]+$/.test(s.image) ? { image: s.image, textOnImage: !!s.textOnImage } : {}),
          ...(typeof s.notes === 'string' && s.notes ? { notes: s.notes } : {}),
          ...(typeof s.label === 'string' && s.label ? { label: s.label } : {}),
          ...((): { design?: SlideDesign } => {
            const design = sanitizeDesign(s.design);
            return design ? { design } : {};
          })(),
        }))
        // Text boxes are the slide's text: mirror them in `lines` for remotes, stage view and search.
        .map((s) => {
          const text = designText(s.design);
          return text.length ? { ...s, lines: text } : s;
        })
        .slice(0, 1000);
      try {
        const saved = this.presentations.save({ ...body, slides, id: req.params.id }, body.expectedVersion);
        this.libraryChanged('presentations', { presentationId: saved.id });
        return saved;
      } catch (err) {
        if (err instanceof ConflictError) return reply.code(409).send({ error: 'conflict', current: err.current });
        throw err;
      }
    });

    app.delete<{ Params: { id: string } }>('/api/presentations/:id', async (req, reply) => {
      if (!this.require(req, reply, EDIT_ROLES)) return;
      const ok = this.presentations.delete(req.params.id);
      if (ok) this.libraryChanged('presentations');
      return { ok };
    });

    registerImportRoutes({
      app,
      library: this.library,
      presentations: this.presentations,
      mediaDir: this.mediaDir,
      media: this.media,
      dataDir: this.opts.dataDir,
      require: (req, reply, roles) => this.require(req, reply, roles),
      changed: (what, ids) => this.libraryChanged(what, ids),
    });

    registerBackupRoutes({
      app,
      parts: this.parts,
      backups: this.backups,
      sync: this.sync,
      appVersion: this.opts.appVersion ?? '',
      dialogs: () => this.dialogs,
      require: (req, reply, roles) => this.require(req, reply, roles),
      restored: (r: RestoreResult) => this.libraryArrived(['songs', 'plans', 'presentations', ...r.kinds], r.kinds.includes('settings') ? ['look', 'live'] : []),
    });

    registerUpdateRoutes({ app, updates: this.updates, require: (req, reply, roles) => this.require(req, reply, roles) });

    this.online = registerOnlineRoutes({
      app,
      library: this.library,
      dataDir: this.opts.dataDir,
      require: (req, reply, roles) => this.require(req, reply, roles),
      changed: (what, ids) => this.libraryChanged(what, ids),
      openBrowser: () => this.songBrowser,
      fetchFn: this.opts.fetch,
      artworkPath: (url) => {
        const f = this.artwork.file(url);
        return f ? `/artwork/${f}` : undefined;
      },
    });

    // ---- plans -----------------------------------------------------------
    // ---- song usage (CCLI report) ------------------------------------------
    app.get<{ Querystring: { from?: string; to?: string } }>('/api/usage', async (req, reply) => {
      if (!this.require(req, reply, ['admin', 'editor', 'operator'])) return;
      const to = Number(req.query.to) || Date.now();
      const from = Number(req.query.from) || to - 90 * 86_400_000;
      return this.usage.report(from, to);
    });

    app.get('/api/plans', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      return this.library.listPlans();
    });

    app.get<{ Params: { id: string } }>('/api/plans/:id', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      return this.library.getPlan(req.params.id) ?? reply.code(404).send({ error: 'not-found' });
    });

    app.put<{ Params: { id: string }; Body: Plan & { expectedVersion?: number } }>('/api/plans/:id', async (req, reply) => {
      // Operators edit the plan during a service (add a requested song).
      if (!this.require(req, reply, ['admin', 'editor', 'operator'])) return;
      const body = req.body;
      if (!body || typeof body.name !== 'string' || !Array.isArray(body.items)) return reply.code(400).send({ error: 'bad-request' });
      try {
        const { expectedVersion, ...plan } = body;
        const saved = this.library.savePlan(cleanPlan({ ...plan, id: req.params.id }), expectedVersion);
        this.libraryChanged('plans', { planId: saved.id });
        return saved;
      } catch (err) {
        if (err instanceof ConflictError) return reply.code(409).send({ error: 'conflict', current: err.current });
        throw err;
      }
    });

    app.post<{ Body: { name?: string; fromTemplate?: string; date?: string; isTemplate?: boolean } }>('/api/plans', async (req, reply) => {
      if (!this.require(req, reply, ['admin', 'editor', 'operator'])) return;
      const body = req.body ?? {};
      const template = body.fromTemplate ? this.library.getPlan(body.fromTemplate) : undefined;
      if (body.fromTemplate && !template) return reply.code(404).send({ error: 'not-found' });
      const now = nowIso();
      const plan: Plan = {
        id: newId(),
        version: 1,
        createdAt: now,
        updatedAt: now,
        name: (typeof body.name === 'string' && body.name.trim()) || template?.name || 'Service',
        ...(template?.startTime ? { startTime: template.startTime } : {}),
        ...(template?.notes ? { notes: template.notes } : {}),
        ...(typeof body.date === 'string' ? { date: body.date } : {}),
        ...(body.isTemplate ? { isTemplate: true } : {}),
        items: (template?.items ?? []).map((i) => ({ ...i, id: newId() })),
      };
      const saved = this.library.savePlan(cleanPlan(plan));
      this.libraryChanged('plans');
      return saved;
    });

    app.delete<{ Params: { id: string } }>('/api/plans/:id', async (req, reply) => {
      if (!this.require(req, reply, EDIT_ROLES)) return;
      const ok = this.library.deletePlan(req.params.id);
      if (ok) this.sync.nudge();
      return { ok };
    });

    app.get<{ Params: { id: string; itemId: string } }>('/api/plans/:id/items/:itemId/slides', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      const slides = this.engine.slidesForPlanItem(req.params.id, req.params.itemId);
      return slides ?? reply.code(404).send({ error: 'not-found' });
    });

    // ---- media library (pictures, videos, music) ------------------------------
    // Uploads arrive as the raw file body and are streamed to disk.
    app.addContentTypeParser(Object.keys(MEDIA_TYPES), (_req, payload, done) => done(null, payload));

    app.get('/api/media', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      return this.media.list();
    });

    app.post<{ Querystring: { use?: string; name?: string; duration?: string } }>('/api/media', async (req, reply) => {
      if (!this.require(req, reply, ['admin', 'editor', 'operator'])) return;
      const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
      const body = req.body as Readable | undefined;
      if (!MEDIA_TYPES[type] || !body || typeof (body as Readable).pipe !== 'function') return reply.code(400).send({ error: 'bad-request' });
      const prefix = req.query.use === 'slide' ? 'slide-' : req.query.use === 'poster' ? 'poster-' : '';
      if (prefix === 'poster-' && type !== 'image/jpeg') return reply.code(400).send({ error: 'bad-request' });
      try {
        const added = await this.media.add(body, type, { prefix, name: req.query.name, duration: Number(req.query.duration) || undefined });
        if (!prefix) this.broadcast({ t: 'library', what: 'media' });
        return added;
      } catch (err) {
        if (err instanceof TooLargeError) return reply.code(413).send({ error: 'too-large' });
        if (err instanceof Error && (err.message === 'empty' || err.message === 'type')) return reply.code(400).send({ error: 'bad-request' });
        throw err;
      }
    });

    app.patch<{ Params: { file: string }; Body: { name?: unknown; duration?: unknown; poster?: unknown } }>('/api/media/:file', async (req, reply) => {
      if (!this.require(req, reply, ['admin', 'editor', 'operator'])) return;
      const updated = this.media.update(req.params.file, req.body ?? {});
      if (!updated) return reply.code(404).send({ error: 'not-found' });
      this.broadcast({ t: 'library', what: 'media' });
      return updated;
    });

    app.delete<{ Params: { file: string } }>('/api/media/:file', async (req, reply) => {
      if (!this.require(req, reply, EDIT_ROLES)) return;
      if (!this.media.remove(req.params.file)) return reply.code(404).send({ error: 'not-found' });
      this.broadcast({ t: 'library', what: 'media' });
      return { ok: true };
    });

    // Song pictures: public like /media, so <img> tags need no token.
    app.get<{ Params: { file: string } }>('/artwork/:file', async (req, reply) => {
      const f = req.params.file;
      const path = join(this.artwork.dir, f);
      if (!ARTWORK_FILE_RE.test(f) || !existsSync(path)) return reply.code(404).send({ error: 'not-found' });
      reply.header('content-type', ARTWORK_TYPES[f.split('.').pop()!]!).header('cache-control', 'public, max-age=31536000, immutable');
      return reply.send(createReadStream(path));
    });

    // Byte ranges let videos seek and let Safari play them at all.
    app.get<{ Params: { file: string } }>('/media/:file', async (req, reply) => {
      const f = req.params.file;
      const info = EXT_TYPES[f.split('.').pop() ?? ''];
      const path = join(this.mediaDir, f);
      if (!FILE_RE.test(f) || !info || !existsSync(path)) return reply.code(404).send({ error: 'not-found' });
      const size = statSync(path).size;
      reply.header('content-type', info.type).header('accept-ranges', 'bytes').header('cache-control', 'public, max-age=31536000, immutable');
      const range = req.headers.range;
      if (range) {
        const r = parseRange(range, size);
        if (!r) return reply.code(416).header('content-range', `bytes */${size}`).send();
        return reply
          .code(206)
          .header('content-range', `bytes ${r.start}-${r.end}/${size}`)
          .header('content-length', String(r.end - r.start + 1))
          .send(createReadStream(path, { start: r.start, end: r.end }));
      }
      return reply.header('content-length', String(size)).send(createReadStream(path));
    });

    // ---- bible -----------------------------------------------------------
    app.get('/api/bibles', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      return this.bibles.list();
    });

    app.get<{ Querystring: { ref?: string; t?: string; lang?: string } }>('/api/bible/lookup', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      const parsed = parseReference(req.query.ref ?? '');
      if (!parsed.ref) return reply.code(400).send({ error: 'bad-reference', candidates: parsed.candidates ?? [] });
      const translations = (req.query.t ?? '').split(',').filter(Boolean);
      const ids = this.defaultTranslations(translations.length ? translations : this.engine.state.settings.translations);
      return {
        reference: refToString(parsed.ref),
        display: formatReference(parsed.ref, req.query.lang ?? 'en'),
        passage: this.bibles.getPassage(parsed.ref, ids),
      };
    });

    app.get<{ Querystring: { q?: string; t?: string } }>('/api/bible/search', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      const id = req.query.t ?? this.engine.state.settings.translations[0] ?? '';
      return this.bibles.search(id, req.query.q ?? '');
    });

    app.get<{ Querystring: { t?: string } }>('/api/bible/structure', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      const id = req.query.t || this.defaultTranslations(this.engine.state.settings.translations)[0] || '';
      return this.bibles.structure(id);
    });

    // Everything the operator might mean while typing in the Bible box: a
    // reference (typos and both languages allowed), book names to complete,
    // ready-made topics, and verses containing the words.
    app.get<{ Querystring: { q?: string; t?: string; lang?: string } }>('/api/bible/suggest', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      const lang = req.query.lang ?? 'en';
      const q = (req.query.q ?? '').trim().slice(0, 200);
      const wanted = (req.query.t ?? '').split(',').filter(Boolean);
      const ids = this.defaultTranslations(wanted.length ? wanted : this.engine.state.settings.translations);
      const preview = (ref: ScriptureRef, max = 3) => {
        const p = this.bibles.getPassage(ref, ids.slice(0, 1))[0];
        return p ? p.verses.slice(0, max).map((v) => v.text).join(' ') : '';
      };
      const item = (ref: ScriptureRef, text?: string) => ({
        reference: refToString(ref),
        display: formatReference(ref, lang),
        text: text ?? preview(ref),
      });
      if (!q) return { books: [], topics: BIBLE_TOPICS.map((t) => ({ id: t.id, name: topicName(t, lang) })), verses: [] };

      const parsed = parseReference(q);
      const hasDigit = /\d/.test(q.replace(/^\s*[1-3]\s*(?=\p{L})/u, ''));
      // "joni 3:16": offer books for the name part, keeping the numbers.
      const bookPart = q.replace(/\s*\d[\d\s:.,\-–]*$/u, '');
      const books = parsed.ref ? [] : suggestBooks(hasDigit ? bookPart : q, lang, 6);
      const topics = hasDigit || fold(q).split(' ').length > 2 ? [] : findTopics(q);
      const verses: Array<ReturnType<typeof item> & { translation?: string }> = [];
      for (const t of topics.slice(0, 2))
        for (const r of t.refs) {
          const ref = parseReference(r).ref;
          if (ref) verses.push(item(ref));
        }
      // A book name alone ("Gjoni", "psalm") opens the chapter picker instead of a word search.
      const isBook = !hasDigit && !!findBook(q).code;
      if (!hasDigit && !isBook && fold(q).length >= 3) {
        // Search the Bibles on screen first, then any other installed one (an
        // Albanian word typed while only KJV is selected still finds verses).
        const order = [...ids, ...this.bibles.list().map((b) => b.id).filter((id) => !ids.includes(id))];
        let found = order.map((id) => ({ id, hits: this.bibles.search(id, q, 25, { loose: false }) })).find((r) => r.hits.length);
        if (!found && !verses.length) found = { id: ids[0] ?? '', hits: this.bibles.search(ids[0] ?? '', q, 25) };
        for (const { id, hits } of found ? [found] : []) {
          for (const h of hits) {
            const ref = { book: h.book as ScriptureRef['book'], chapter: h.chapter, verseStart: h.verse };
            if (!verses.some((v) => v.reference === refToString(ref))) verses.push({ ...item(ref, h.text), translation: id });
          }
        }
      }
      return {
        reference: parsed.ref ? item(parsed.ref) : undefined,
        books,
        topics: topics.map((t) => ({ id: t.id, name: topicName(t, lang) })),
        verses: verses.slice(0, 30),
      };
    });

    // Import a Bible file: OSIS, USFX, Zefania, OpenSong, Beblia, USFM (also a
    // zip of books), FreeShow/JSON, CSV/TSV, or an OpenLP Bible database.
    app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: 120 * 1024 * 1024 }, (_req, body, done) =>
      done(null, body),
    );
    app.post<{
      Querystring: { filename?: string; id?: string; name?: string; abbreviation?: string; language?: string; replace?: string };
    }>('/api/bibles/import', async (req, reply) => {
      if (!this.require(req, reply, ['admin', 'editor'])) return;
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: 'bad-request' });
      const q = req.query;
      let parsed;
      try {
        parsed = readBibleUpload(body, q.filename ?? '');
      } catch (e) {
        const code = e instanceof BibleImportError ? e.message : 'unreadable';
        return reply.code(422).send({ error: code });
      }
      if (parsed.verses.length === 0) return reply.code(422).send({ error: 'no-verses' });
      const stem = (q.filename ?? '').replace(/\.[^.]*$/, '').replace(/\.(xml|osis|usfx|zefania)$/i, '');
      const name = q.name?.trim() || parsed.name || stem || 'Bible';
      // "Bible.en.kjv" (OSIS work ids) -> "KJV".
      let abbreviation = (q.abbreviation?.trim() || parsed.abbreviation?.split('.').pop() || initials(name)).slice(0, 16);
      if (abbreviation === abbreviation.toLowerCase()) abbreviation = abbreviation.toUpperCase();
      let id = (q.id?.trim() || abbreviation).toUpperCase().replace(/[^A-Z0-9_-]+/g, '').slice(0, 24) || 'BIBLE';
      if (q.replace !== '1') {
        const base = id;
        for (let n = 2; this.bibles.has(id); n++) id = `${base}-${n}`;
      }
      const language = q.language?.trim() || parsed.language || guessBibleLanguage(parsed.verses) || 'und';
      const count = this.bibles.importVerses(
        { id, name, abbreviation, language, license: 'imported', source: parsed.copyright },
        parsed.verses,
      );
      this.libraryChanged('bibles');
      return { id, name, abbreviation, language, format: parsed.format, verses: count };
    });

    app.delete<{ Params: { id: string } }>('/api/bibles/:id', async (req, reply) => {
      if (!this.require(req, reply, ['admin'])) return;
      if (!this.bibles.has(req.params.id)) return reply.code(404).send({ error: 'not-found' });
      this.bibles.remove(req.params.id, { forget: true });
      this.libraryChanged('bibles');
      return { ok: true };
    });

    // ---- admin -----------------------------------------------------------
    app.get('/api/setup', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      return this.library.getSetting<SetupState>('setup', { done: false, hints: true });
    });

    app.put<{ Body: Partial<SetupState> }>('/api/setup', async (req, reply) => {
      if (!this.require(req, reply, ['admin'])) return;
      const cur = this.library.getSetting<SetupState>('setup', { done: false, hints: true });
      const b = req.body ?? {};
      const next: SetupState = {
        done: typeof b.done === 'boolean' ? b.done : cur.done,
        hints: typeof b.hints === 'boolean' ? b.hints : cur.hints,
      };
      this.library.setSetting('setup', next);
      return next;
    });

    app.get('/api/displays', async (req, reply) => {
      if (!this.require(req, reply, ['admin'])) return;
      const h = this.displayHost;
      if (!h) return { available: false, displays: [], assignments: { audience: 'auto', stage: 'off' }, outputs: this.engine.state.outputs };
      return { available: true, displays: h.list(), assignments: h.assignments(), outputs: this.engine.state.outputs, canIdentify: !!h.identify };
    });

    app.put<{ Body: { role?: string; value?: string } }>('/api/displays', async (req, reply) => {
      if (!this.require(req, reply, ['admin'])) return;
      const h = this.displayHost;
      const { role, value } = req.body ?? {};
      if (!h) return reply.code(409).send({ error: 'no-displays' });
      if ((role !== 'audience' && role !== 'stage') || typeof value !== 'string') return reply.code(400).send({ error: 'bad-request' });
      const ok = ['auto', 'off', 'window'].includes(value) || h.list().some((d) => d.id === value);
      if (!ok) return reply.code(400).send({ error: 'unknown-display' });
      h.assign(role, value);
      return { ok: true, assignments: h.assignments() };
    });

    app.post('/api/displays/identify', async (req, reply) => {
      if (!this.require(req, reply, ['admin'])) return;
      this.displayHost?.identify?.();
      return { ok: !!this.displayHost?.identify };
    });

    app.post('/api/displays/single-screen', async (req, reply) => {
      if (!this.require(req, reply, ['admin'])) return;
      this.displayHost?.toggleSingleScreen?.();
      return { ok: !!this.displayHost?.toggleSingleScreen };
    });

    app.get('/api/pairing', async (req, reply) => {
      if (!this.require(req, reply, ['admin'])) return;
      return { ...(await this.pairingQr()), urls: this.urls };
    });

    app.post('/api/pairing/rotate', async (req, reply) => {
      if (!this.require(req, reply, ['admin'])) return;
      this.auth.rotatePin();
      return { ...(await this.pairingQr()), urls: this.urls };
    });

    app.get('/api/devices', async (req, reply) => {
      if (!this.require(req, reply, ['admin'])) return;
      return this.library.listDevices();
    });

    app.delete<{ Params: { id: string } }>('/api/devices/:id', async (req, reply) => {
      if (!this.require(req, reply, ['admin'])) return;
      const ok = this.library.removeDevice(req.params.id);
      this.dropRevokedClients();
      return { ok };
    });

    app.delete('/api/devices', async (req, reply) => {
      if (!this.require(req, reply, ['admin'])) return;
      this.library.removeAllDevices();
      this.dropRevokedClients();
      return { ok: true };
    });
  }

  /** Phones and tablets (paired devices) currently connected. */
  private countDevices(): void {
    let n = 0;
    for (const c of this.clients) if (c.kind === 'controller' && c.principal?.deviceId) n++;
    this.engine.setDevices(n);
  }

  private dropRevokedClients(): void {
    for (const c of this.clients) {
      if (c.principal?.deviceId && !this.library.listDevices().some((d) => d.id === c.principal!.deviceId)) {
        c.ws.close(4001, 'revoked');
      }
    }
  }

  private onSocket(ws: WebSocket): void {
    const client: Client = { ws, principal: null, kind: 'controller', alive: true };
    this.clients.add(client);
    const send = (m: ServerMessage) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(m));
    ws.on('pong', () => (client.alive = true));
    ws.on('close', () => {
      this.clients.delete(client);
      this.countDevices();
    });
    ws.on('message', (raw) => {
      client.alive = true;
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return send({ t: 'error', code: 'bad-request' });
      }
      switch (msg.t) {
        case 'hello': {
          if (msg.protocol !== PROTOCOL_VERSION) return send({ t: 'error', code: 'protocol-mismatch' });
          client.kind = msg.client;
          let principal = this.auth.resolve(msg.token);
          if (!principal && this.opts.publicOutputs !== false && (msg.client === 'output' || msg.client === 'stage')) {
            principal = { role: msg.client === 'stage' ? 'stage' : 'viewer', name: msg.client };
          }
          if (!principal) {
            send({ t: 'error', code: 'unauthorized' });
            return ws.close(4001, 'unauthorized');
          }
          client.principal = principal;
          this.countDevices();
          return send({ t: 'welcome', protocol: PROTOCOL_VERSION, role: principal.role, state: this.engine.state, serverTime: Date.now() });
        }
        case 'snapshot':
          if (!client.principal) return send({ t: 'error', code: 'unauthorized' });
          return send({ t: 'snapshot', state: this.engine.state, serverTime: Date.now() });
        case 'ping':
          return send({ t: 'pong', at: msg.at, serverTime: Date.now() });
        case 'cmd': {
          if (!client.principal) return send({ t: 'error', id: msg.id, code: 'unauthorized' });
          const r = this.engine.dispatch(msg.cmd, client.principal.role);
          return r.ok ? send({ t: 'ack', id: msg.id, ok: true, rev: r.rev }) : send({ t: 'error', id: msg.id, code: r.code, message: r.message });
        }
        default:
          return send({ t: 'error', code: 'bad-request' });
      }
    });
  }
}

/** Private IPv4 addresses of this computer, Wi-Fi/Ethernet first. */
export function lanAddresses(): string[] {
  const out: Array<{ ip: string; score: number }> = [];
  for (const [name, addrs] of Object.entries(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const lname = name.toLowerCase();
      if (/(vbox|vmware|docker|veth|br-|utun|tailscale|zerotier|hyper-v|wsl)/.test(lname)) continue;
      const priv = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address);
      const score = (priv ? 10 : 0) + (/^192\.168\./.test(a.address) ? 2 : 0) + (/(wi-?fi|wlan|en0|eth|ethernet)/.test(lname) ? 1 : 0);
      out.push({ ip: a.address, score });
    }
  }
  return out.sort((a, b) => b.score - a.score).map((x) => x.ip);
}

/** "King James Version" -> "KJV"; a one-word name is shortened. */
function initials(name: string): string {
  const words = name.split(/[\s_-]+/).filter((w) => /\p{L}/u.test(w));
  return words.length > 1 ? words.map((w) => w[0]!.toUpperCase()).join('') : name.slice(0, 6).toUpperCase();
}

/** Keep only well-formed planner fields (dates, times, lengths, media links). */
export function cleanPlan(plan: Plan): Plan {
  const out: Plan = { ...plan, name: String(plan.name ?? '').slice(0, 200) };
  if (out.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(out.date))) delete out.date;
  if (out.startTime !== undefined && parseClock(out.startTime) === undefined) delete out.startTime;
  if (out.notes !== undefined && typeof out.notes !== 'string') delete out.notes;
  out.items = plan.items.map((raw) => {
    const i = { ...raw };
    if (i.minutes !== undefined && !(typeof i.minutes === 'number' && i.minutes >= 0 && i.minutes <= 600)) delete i.minutes;
    if (i.media !== undefined) {
      const media = sanitizeMediaRef(i.media);
      if (media) i.media = media;
      else delete i.media;
    }
    return i;
  });
  return out;
}
