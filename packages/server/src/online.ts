/**
 * Online song search: the operator types a title and gets the song with
 * chords and parts, ready to show, without pasting anything.
 *
 * Sources (see packages/core/src/online/songs.ts):
 *  - Adhurojmë së Bashku: the whole catalog is downloaded (it is small) and
 *    refreshed every few hours, so search is instant and works offline.
 *  - Open Worship Songs: the GitHub collection is downloaded as one zip and
 *    refreshed weekly; also searched offline.
 *  - LRCLIB: searched live (lyrics only), used when the others have nothing.
 *
 * Each found song is saved into the church's library the first time it is
 * used, so after that it is a normal library song.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  ASB_COLUMNS,
  ONLINE_SOURCES,
  asbEntries,
  entryToSong,
  fold,
  importFiles,
  lrclibHits,
  owsEntriesFromZip,
  searchCatalog,
  sourceName,
  toHit,
  type AsbRow,
  type CatalogEntry,
  type LrclibItem,
  type OnlineHit,
  type OnlineSource,
  type Role,
  type Song,
} from '@hosanna/core';
import type { Library } from './db.js';
import { addStarterSongs, starterLanguages } from './starterLibrary.js';

export interface OnlineSettings {
  asb: { enabled: boolean; url: string; key: string };
  ows: { enabled: boolean; zip: string };
  lrclib: { enabled: boolean; url: string };
}

/**
 * The Adhurojmë së Bashku site's public (read-only, "anon") database key,
 * the same one its web pages use. Changeable in Settings if the site changes it.
 */
const ASB_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRhc29kdGlpY21sZGN6Z3FzZ25yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM1MjUwNTUsImV4cCI6MjA4OTEwMTA1NX0.2CKKmI8hQCkiS5-ZPHrGfq2VD_Q1PxVFZZmo1-E5hcg';

export const DEFAULT_ONLINE_SETTINGS: OnlineSettings = {
  asb: { enabled: true, url: 'https://dasodtiicmldczgqsgnr.supabase.co', key: ASB_ANON_KEY },
  ows: { enabled: true, zip: 'https://codeload.github.com/MarceloRemeseiro/open-worship-songs/zip/refs/heads/main' },
  lrclib: { enabled: true, url: 'https://lrclib.net' },
};

/** Sites the desktop app can open in its song browser; downloads from them are imported. */
export const SONG_SITES: Record<string, string> = {
  worshiptogether: 'https://www.worshiptogether.com/songs/',
  asb: 'https://unclekraken.github.io/-Adhurojm-Se-Bashku/',
};

export type SourceStatus = 'ok' | 'offline' | 'off' | 'loading';

const ASB_MAX_AGE = 6 * 3600 * 1000;
const OWS_MAX_AGE = 7 * 24 * 3600 * 1000;
const USER_AGENT = 'Hosanna Live (https://github.com/UncleKraken/hosanna-live)';

type Fetch = typeof fetch;

interface Cached {
  fetchedAt: number;
  entries: CatalogEntry[];
}

/** The songs found online, cached on disk. No Fastify here, so tests can use it directly. */
export class OnlineSongs {
  private catalogs: Partial<Record<'asb' | 'ows', Cached>> = {};
  private loading: Partial<Record<'asb' | 'ows', Promise<void>>> = {};
  private failed: Partial<Record<OnlineSource, number>> = {};
  /** Recent LRCLIB results, so opening one needs no second request. */
  private recent = new Map<string, CatalogEntry>();

  constructor(
    private dir: string,
    private settings: () => OnlineSettings,
    private fetchFn: Fetch = fetch,
  ) {
    mkdirSync(dir, { recursive: true });
  }

  async search(query: string, sources: OnlineSource[] = ONLINE_SOURCES, limit = 15): Promise<{ hits: OnlineHit[]; status: Record<OnlineSource, SourceStatus> }> {
    const cfg = this.settings();
    const status = {} as Record<OnlineSource, SourceStatus>;
    const results: Partial<Record<OnlineSource, CatalogEntry[]>> = {};
    await Promise.all(
      ONLINE_SOURCES.map(async (s) => {
        if (!sources.includes(s) || !cfg[s].enabled) {
          status[s] = 'off';
          return;
        }
        try {
          if (s === 'lrclib') {
            results[s] = fold(query).length >= 3 ? await this.searchLrclib(query, limit) : [];
          } else {
            const entries = await this.catalog(s);
            results[s] = searchCatalog(entries, query, limit);
          }
          status[s] = 'ok';
        } catch {
          status[s] = 'offline';
        }
      }),
    );
    // Songs with chords first: the church's own site, then the collection,
    // then lyrics-only results that the others do not already have.
    const hits: OnlineHit[] = [...(results.asb ?? []), ...(results.ows ?? [])].map(toHit);
    const have = new Set(hits.map((h) => fold(h.title)));
    for (const e of results.lrclib ?? []) if (!have.has(fold(e.title))) hits.push(toHit(e));
    return { hits, status };
  }

  /** Find one song by source and id. */
  async entry(source: OnlineSource, id: string): Promise<CatalogEntry | null> {
    if (source === 'lrclib') {
      const hit = this.recent.get(id);
      if (hit) return hit;
      if (!/^\d{1,12}$/.test(id)) return null;
      const res = await this.get(`${this.settings().lrclib.url}/api/get/${id}`);
      return lrclibHits([(await res.json()) as LrclibItem])[0] ?? null;
    }
    const entries = await this.catalog(source);
    return entries.find((e) => e.id === id) ?? null;
  }

  /** Catalog of a downloaded source; refreshed in the background when old. */
  async catalog(source: 'asb' | 'ows'): Promise<CatalogEntry[]> {
    let cached = this.catalogs[source] ?? this.readCache(source);
    if (cached) this.catalogs[source] = cached;
    const maxAge = source === 'asb' ? ASB_MAX_AGE : OWS_MAX_AGE;
    const stale = !cached || Date.now() - cached.fetchedAt > maxAge;
    // Don't hammer a site that just failed: wait a minute before trying again.
    const recentlyFailed = Date.now() - (this.failed[source] ?? 0) < 60_000;
    if (stale && !recentlyFailed) {
      const p = (this.loading[source] ??= this.refresh(source).finally(() => {
        delete this.loading[source];
      }));
      if (!cached) {
        await p;
        cached = this.catalogs[source];
      } else {
        p.catch(() => {});
      }
    }
    if (!cached) throw new Error('offline');
    return cached.entries;
  }

  /** Download a catalog now (also used by "Update song sources" in Settings). */
  async refresh(source: 'asb' | 'ows'): Promise<void> {
    try {
      const entries = source === 'asb' ? await this.downloadAsb() : await this.downloadOws();
      const cached: Cached = { fetchedAt: Date.now(), entries };
      this.catalogs[source] = cached;
      writeFileSync(join(this.dir, `${source}.json`), JSON.stringify(cached));
      delete this.failed[source];
    } catch (err) {
      this.failed[source] = Date.now();
      throw err;
    }
  }

  /** Counts and dates for Settings. */
  info(): Record<'asb' | 'ows', { songs: number; updated?: string }> {
    const one = (s: 'asb' | 'ows') => {
      const c = this.catalogs[s] ?? this.readCache(s);
      return { songs: c?.entries.length ?? 0, updated: c ? new Date(c.fetchedAt).toISOString() : undefined };
    };
    return { asb: one('asb'), ows: one('ows') };
  }

  private readCache(source: 'asb' | 'ows'): Cached | undefined {
    const file = join(this.dir, `${source}.json`);
    if (!existsSync(file)) return undefined;
    try {
      const c = JSON.parse(readFileSync(file, 'utf8')) as Cached;
      return Array.isArray(c.entries) ? c : undefined;
    } catch {
      return undefined;
    }
  }

  private async get(url: string, headers: Record<string, string> = {}, timeoutMs = 15_000): Promise<Response> {
    const res = await this.fetchFn(url, { headers: { 'user-agent': USER_AGENT, ...headers }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  }

  private async downloadAsb(): Promise<CatalogEntry[]> {
    const { url, key } = this.settings().asb;
    const rows: AsbRow[] = [];
    // PostgREST pages; 1000 rows per page is the Supabase default cap.
    for (let from = 0; from < 20_000; from += 1000) {
      const res = await this.get(`${url.replace(/\/+$/, '')}/rest/v1/songs?select=${ASB_COLUMNS}&order=id`, {
        apikey: key,
        authorization: `Bearer ${key}`,
        range: `${from}-${from + 999}`,
      });
      const page = (await res.json()) as AsbRow[];
      rows.push(...page);
      if (page.length < 1000) break;
    }
    return asbEntries(rows);
  }

  private async downloadOws(): Promise<CatalogEntry[]> {
    const res = await this.get(this.settings().ows.zip, {}, 60_000);
    const entries = await owsEntriesFromZip(new Uint8Array(await res.arrayBuffer()));
    if (!entries.length) throw new Error('empty');
    return entries;
  }

  private async searchLrclib(query: string, limit: number): Promise<CatalogEntry[]> {
    const res = await this.get(`${this.settings().lrclib.url}/api/search?q=${encodeURIComponent(query)}`, {}, 8_000);
    const hits = lrclibHits((await res.json()) as LrclibItem[], limit);
    for (const h of hits) {
      this.recent.set(h.id, h);
      if (this.recent.size > 300) this.recent.delete(this.recent.keys().next().value!);
    }
    return hits;
  }
}

// ---- HTTP ----------------------------------------------------------------------

export interface OnlineContext {
  app: FastifyInstance;
  library: Library;
  dataDir: string;
  require(req: FastifyRequest, reply: FastifyReply, roles: Role[]): unknown;
  changed(what: 'songs', ids?: { songId?: string }): void;
  /** Opens a song site in the desktop app's browser; absent when headless. */
  openBrowser?: () => ((url: string) => void) | null;
  fetchFn?: Fetch;
  /** The host's copy of a picture, as a path the clients can load. */
  artworkPath?: (url: string | undefined) => string | undefined;
}

const READ: Role[] = ['admin', 'operator', 'editor'];

function isSource(s: unknown): s is OnlineSource {
  return typeof s === 'string' && (ONLINE_SOURCES as string[]).includes(s);
}

/** A library song with the same title (and first line, when both have one). */
export function findInLibrary(library: Library, song: Pick<Song, 'title'>): { id: string; title: string } | undefined {
  const title = fold(song.title);
  if (!title) return undefined;
  try {
    const found = library.searchSongs(song.title.replace(/["*()^:]/g, ' '), 20);
    const hit = found.find((s) => fold(s.title) === title);
    return hit ? { id: hit.id, title: hit.title } : undefined;
  } catch {
    return undefined;
  }
}

export function registerOnlineRoutes(ctx: OnlineContext): OnlineSongs {
  const { app, library } = ctx;
  const settings = (): OnlineSettings => {
    const saved = library.getSetting<Partial<OnlineSettings>>('online', {});
    const d = DEFAULT_ONLINE_SETTINGS;
    return {
      asb: { ...d.asb, ...saved.asb },
      ows: { ...d.ows, ...saved.ows },
      lrclib: { ...d.lrclib, ...saved.lrclib },
    };
  };
  const online = new OnlineSongs(join(ctx.dataDir, 'online'), settings, ctx.fetchFn);

  app.get<{ Querystring: { q?: string; sources?: string } }>('/api/online/search', async (req, reply) => {
    if (!ctx.require(req, reply, READ)) return;
    const q = (req.query.q ?? '').slice(0, 120);
    const sources = req.query.sources ? req.query.sources.split(',').filter(isSource) : ONLINE_SOURCES;
    const { hits, status } = await online.search(q, sources);
    return {
      hits: hits.map(({ image, ...h }) => ({ ...h, artwork: ctx.artworkPath?.(image), inLibrary: findInLibrary(library, h) })),
      status,
      canBrowse: !!ctx.openBrowser?.(),
    };
  });

  app.get<{ Querystring: { source?: string; id?: string } }>('/api/online/song', async (req, reply) => {
    if (!ctx.require(req, reply, READ)) return;
    const { source, id } = req.query;
    if (!isSource(source) || !id) return reply.code(400).send({ error: 'bad-request' });
    const entry = await online.entry(source, id).catch(() => null);
    if (!entry) return reply.code(404).send({ error: 'not-found' });
    const result = entryToSong(entry);
    return { ...result, source, sourceName: sourceName(source), duplicateOf: findInLibrary(library, result.song) };
  });

  // Save into the library (or return the copy already there) so it can be shown or planned.
  app.post<{ Body: { source?: string; id?: string } }>('/api/online/save', async (req, reply) => {
    if (!ctx.require(req, reply, READ)) return;
    const { source, id } = req.body ?? {};
    if (!isSource(source) || typeof id !== 'string' || !id) return reply.code(400).send({ error: 'bad-request' });
    const entry = await online.entry(source, id).catch(() => null);
    if (!entry) return reply.code(404).send({ error: 'not-found' });
    const { song } = entryToSong(entry);
    const existing = findInLibrary(library, song);
    if (existing) return { song: library.getSong(existing.id), existing: true };
    const saved = library.saveSong(song);
    ctx.changed('songs', { songId: saved.id });
    return { song: saved, existing: false };
  });

  // A ready library: whole languages of the Open Worship Songs collection.
  app.get('/api/online/starter', async (req, reply) => {
    if (!ctx.require(req, reply, READ)) return;
    try {
      return { languages: starterLanguages(library, await online.catalog('ows')) };
    } catch {
      return { languages: [], offline: true };
    }
  });

  app.post<{ Body: { languages?: unknown } }>('/api/online/starter', async (req, reply) => {
    if (!ctx.require(req, reply, ['admin', 'editor'])) return;
    const langs = Array.isArray(req.body?.languages) ? req.body.languages.filter((l): l is string => typeof l === 'string').slice(0, 10) : [];
    if (!langs.length) return reply.code(400).send({ error: 'bad-request' });
    const entries = await online.catalog('ows').catch(() => null);
    if (!entries) return reply.code(503).send({ error: 'offline' });
    const r = addStarterSongs(library, entries, langs);
    if (r.added) ctx.changed('songs');
    return { ...r, languages: starterLanguages(library, entries) };
  });

  app.get('/api/online/settings', async (req, reply) => {
    if (!ctx.require(req, reply, READ)) return;
    const s = settings();
    return {
      asb: { enabled: s.asb.enabled, url: s.asb.url, custom: s.asb.key !== ASB_ANON_KEY },
      ows: { enabled: s.ows.enabled },
      lrclib: { enabled: s.lrclib.enabled },
      info: online.info(),
      canBrowse: !!ctx.openBrowser?.(),
    };
  });

  app.put<{ Body: { asb?: { enabled?: boolean; url?: string; key?: string }; ows?: { enabled?: boolean }; lrclib?: { enabled?: boolean } } }>(
    '/api/online/settings',
    async (req, reply) => {
      if (!ctx.require(req, reply, ['admin'])) return;
      const body = req.body ?? {};
      const saved = library.getSetting<Partial<OnlineSettings>>('online', {});
      const next: Record<string, Record<string, unknown>> = { asb: { ...saved.asb }, ows: { ...saved.ows }, lrclib: { ...saved.lrclib } };
      for (const s of ONLINE_SOURCES) {
        const b = body[s];
        if (b && typeof b.enabled === 'boolean') next[s]!.enabled = b.enabled;
      }
      if (body.asb?.url !== undefined) {
        if (body.asb.url && !/^https:\/\/[\w.-]+(?::\d+)?\/?$/.test(body.asb.url)) return reply.code(400).send({ error: 'bad-url' });
        next.asb!.url = body.asb.url || undefined;
      }
      if (body.asb?.key !== undefined) next.asb!.key = body.asb.key.trim() || undefined;
      library.setSetting('online', next);
      return { ok: true };
    },
  );

  app.post<{ Body: { source?: string } }>('/api/online/refresh', async (req, reply) => {
    if (!ctx.require(req, reply, ['admin', 'editor'])) return;
    const src = req.body?.source;
    const which: Array<'asb' | 'ows'> = src === 'asb' || src === 'ows' ? [src] : ['asb', 'ows'];
    const result: Record<string, string> = {};
    for (const s of which) result[s] = await online.refresh(s).then(() => 'ok', () => 'offline');
    return { result, info: online.info() };
  });

  // Desktop only: open a song site; files downloaded there are imported.
  app.post<{ Body: { site?: string } }>('/api/online/browse', async (req, reply) => {
    if (!ctx.require(req, reply, READ)) return;
    const url = SONG_SITES[req.body?.site ?? ''];
    const open = ctx.openBrowser?.();
    if (!url) return reply.code(400).send({ error: 'bad-request' });
    if (!open) return reply.code(501).send({ error: 'no-browser' });
    open(url);
    return { ok: true };
  });

  return online;
}

/**
 * Import a file downloaded in the desktop song browser (ChordPro, SongSelect,
 * OpenLyrics...). Songs are saved straight into the library unless already there.
 */
export async function importDownloadedSong(
  library: Library,
  name: string,
  data: Uint8Array,
): Promise<Array<{ title: string; id: string; existing: boolean }>> {
  const outcome = await importFiles([{ name, data }]);
  const out: Array<{ title: string; id: string; existing: boolean }> = [];
  for (const it of outcome.items) {
    if (it.kind !== 'song') continue;
    const existing = findInLibrary(library, it.song);
    if (existing) {
      out.push({ ...existing, existing: true });
      continue;
    }
    const saved = library.saveSong(it.song);
    out.push({ title: saved.title, id: saved.id, existing: false });
  }
  return out;
}
