/**
 * The host server: HTTP for pages, media and the library API; WebSocket for
 * live commands and state updates (design doc sections 3, 5 and 10).
 *
 * Runs inside the Electron main process, or headless from the CLI. Nothing in
 * here depends on Electron.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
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
  newId,
  nowIso,
  type ClientMessage,
  type Command,
  type Plan,
  type Role,
  type ServerMessage,
  type Song,
  type Background,
  type Look,
  type Presentation,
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

export interface HostOptions {
  dataDir: string;
  /** Built web clients (packages/web/dist). */
  webRoot?: string;
  port?: number;
  /** Bind address. Default 0.0.0.0 so phones on the LAN can connect. */
  host?: string;
  /** Allow output and stage pages without pairing (read-only). Default true. */
  publicOutputs?: boolean;
  /** Folder with bundled Bibles (resources/bibles), installed on first start. */
  resourcesDir?: string;
  /** Seed demo content into an empty library. Default true. */
  seed?: boolean;
  logger?: boolean;
  /** App version, written into backups. */
  appVersion?: string;
  /** Run automatic backups and folder sync on timers. Default true (tests turn it off). */
  timers?: boolean;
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
  /** Set by the desktop shell; null when headless. */
  displayHost: DisplayHost | null = null;
  /** Native open/save/folder dialogs, set by the desktop shell; null when headless. */
  dialogs: HostDialogs | null = null;
  readonly backups: BackupManager;
  readonly sync: FolderSync;
  readonly parts: LibraryParts;

  constructor(private opts: HostOptions) {
    this.library = new Library(opts.dataDir);
    this.bibles = new BibleStore(join(opts.dataDir, 'bibles'));
    if (opts.resourcesDir) installBundledBibles(this.bibles, join(opts.resourcesDir, 'bibles'));
    if (opts.seed !== false) seedLibrary(this.library);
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
    this.engine = new Engine(
      {
        getPlan: (id) => this.library.getPlan(id),
        getSong: (id) => this.library.getSong(id),
        getPassage: (ref, translations) => this.bibles.getPassage(ref, this.defaultTranslations(translations)),
        getPresentation: (id) => this.presentations.get(id),
      },
      { ...settings, look: saved.look, background: saved.background },
    );
    this.engine.subscribe((patch, state) => {
      this.broadcast({ t: 'patch', rev: patch.rev, baseRev: patch.baseRev, changes: patch.changes, serverTime: Date.now() });
      if (patch.changes.settings) {
        this.library.setSetting('live', state.settings);
        this.sync?.nudge();
      }
      if (patch.changes.look || patch.changes.layers) {
        this.library.setSetting('look', { look: state.look, background: state.layers.background });
        if (patch.changes.look) this.sync?.nudge();
      }
    });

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

    this.app = Fastify({ logger: opts.logger ?? false, bodyLimit: 20 * 1024 * 1024 });
    this.routes();
  }

  /**
   * Songs, services or settings arrived from a backup or the sync folder:
   * refresh what is on screen and tell every open controller.
   */
  private libraryArrived(kinds: RecordKind[], settings: string[]): void {
    this.engine.refresh();
    for (const k of kinds) {
      if (k === 'settings') this.broadcast({ t: 'library', what: 'bibles' });
      else this.broadcast({ t: 'library', what: k });
    }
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
    if (this.opts.timers !== false) {
      this.backups.start();
      this.sync.start();
    }
  }

  async stop(): Promise<void> {
    clearInterval(this.heartbeat);
    this.backups.stop();
    this.sync.stop();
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

  private libraryChanged(what: 'songs' | 'plans' | 'bibles' | 'presentations', ids: { songId?: string; planId?: string } = {}): void {
    this.engine.refresh(ids);
    this.broadcast({ t: 'library', what });
    this.sync.nudge();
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
      return this.library.searchSongs(req.query.q ?? '', Math.min(200, Number(req.query.limit) || 50));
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
        }));
      try {
        const saved = this.presentations.save({ ...body, slides, id: req.params.id }, body.expectedVersion);
        this.libraryChanged('presentations');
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

    // ---- plans -----------------------------------------------------------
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
        const saved = this.library.savePlan({ ...body, id: req.params.id }, body.expectedVersion);
        this.libraryChanged('plans', { planId: saved.id });
        return saved;
      } catch (err) {
        if (err instanceof ConflictError) return reply.code(409).send({ error: 'conflict', current: err.current });
        throw err;
      }
    });

    app.post<{ Body: { name?: string; fromTemplate?: string } }>('/api/plans', async (req, reply) => {
      if (!this.require(req, reply, ['admin', 'editor', 'operator'])) return;
      const template = req.body?.fromTemplate ? this.library.getPlan(req.body.fromTemplate) : undefined;
      const now = nowIso();
      const plan: Plan = {
        id: newId(),
        version: 1,
        createdAt: now,
        updatedAt: now,
        name: req.body?.name?.trim() || template?.name || 'Service',
        items: (template?.items ?? []).map((i) => ({ ...i, id: newId() })),
      };
      const saved = this.library.savePlan(plan);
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

    // ---- media (backgrounds) ----------------------------------------------
    const MEDIA_TYPES: Record<string, { ext: string; kind: 'image' | 'video' }> = {
      'image/jpeg': { ext: 'jpg', kind: 'image' },
      'image/png': { ext: 'png', kind: 'image' },
      'image/webp': { ext: 'webp', kind: 'image' },
      'image/gif': { ext: 'gif', kind: 'image' },
      'video/mp4': { ext: 'mp4', kind: 'video' },
      'video/webm': { ext: 'webm', kind: 'video' },
    };
    const EXT_TYPES = Object.fromEntries(Object.entries(MEDIA_TYPES).map(([type, v]) => [v.ext, { type, kind: v.kind }]));
    app.addContentTypeParser(Object.keys(MEDIA_TYPES), { parseAs: 'buffer', bodyLimit: 300 * 1024 * 1024 }, (_req, body, done) =>
      done(null, body),
    );
    const listMedia = () =>
      readdirSync(this.mediaDir)
        // Slide pictures from imported presentations are not backgrounds.
        .filter((f) => EXT_TYPES[f.split('.').pop() ?? ''] && !f.startsWith('slide-'))
        .map((f) => ({ url: `/media/${f}`, mediaType: EXT_TYPES[f.split('.').pop()!]!.kind, size: statSync(join(this.mediaDir, f)).size }));

    app.get('/api/media', async (req, reply) => {
      if (!this.require(req, reply, READ_ROLES)) return;
      return listMedia();
    });

    app.post<{ Querystring: { use?: string } }>('/api/media', async (req, reply) => {
      if (!this.require(req, reply, ['admin', 'editor', 'operator'])) return;
      const type = MEDIA_TYPES[(req.headers['content-type'] ?? '').split(';')[0]!.trim()];
      const body = req.body;
      if (!type || !Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: 'bad-request' });
      // Content-addressed: the same file uploaded twice is stored once.
      const prefix = req.query.use === 'slide' ? 'slide-' : '';
      const name = `${prefix}${createHash('sha256').update(body).digest('hex').slice(0, 24)}.${type.ext}`;
      const file = join(this.mediaDir, name);
      if (!existsSync(file)) writeFileSync(file, body);
      return { url: `/media/${name}`, mediaType: type.kind };
    });

    app.get<{ Params: { file: string } }>('/media/:file', async (req, reply) => {
      const f = req.params.file;
      const info = EXT_TYPES[f.split('.').pop() ?? ''];
      if (!/^[A-Za-z0-9._-]+$/.test(f) || !info || !existsSync(join(this.mediaDir, f))) return reply.code(404).send({ error: 'not-found' });
      return reply.header('content-type', info.type).header('cache-control', 'public, max-age=31536000, immutable').send(createReadStream(join(this.mediaDir, f)));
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
