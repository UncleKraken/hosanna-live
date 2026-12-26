/**
 * Drag-and-drop import from other presenter apps (FreeShow, ProPresenter,
 * OpenLP, OpenSong, SongSelect, ChordPro, EasyWorship, PowerPoint, PDF,
 * Keynote). The core reads the files; this module stores pictures, keeps
 * files that still need drawing (PDF, office files), checks for duplicates
 * and saves what is clearly fine, so a whole library moves over in one drop.
 */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fastifyMultipart from '@fastify/multipart';
import {
  fold,
  importFiles,
  stripChords,
  type ImportedItem,
  type ImportedPresentation,
  type ImportedSong,
  type InputFile,
  type Presentation,
  type PresentationSlide,
  type Role,
  type SlideDesign,
  type SlideElement,
  type Song,
  type SqliteDb,
} from '@hosanna/core';
import type { Library } from './db.js';
import type { PresentationStore } from './presentations.js';
import { convertToPdf, findSoffice } from './convert.js';
import type { MediaStore } from './media.js';

export interface ImportContext {
  app: FastifyInstance;
  library: Library;
  presentations: PresentationStore;
  mediaDir: string;
  /** The media library: videos and music from imported slides go here. */
  media?: MediaStore;
  dataDir: string;
  require(req: FastifyRequest, reply: FastifyReply, roles: Role[]): unknown;
  changed(what: 'songs' | 'presentations', ids?: { songId?: string }): void;
}

export interface ImportItemView {
  key: string;
  file: string;
  format: ImportedItem['format'];
  kind: 'song' | 'presentation';
  song?: Song;
  presentation?: Presentation;
  confidence?: number;
  needsReview: boolean;
  issues?: ImportedSong['issues'];
  orderSource?: ImportedSong['orderSource'];
  /** Token for GET /api/import/render/:token, which returns a PDF to draw into slide pictures. */
  render?: string;
  alternative?: Omit<ImportItemView, 'key' | 'file' | 'format' | 'saved' | 'alternative' | 'duplicateOf'>;
  /** Pictures and videos the slides use that were not among the files. */
  missing?: string[];
  saved: boolean;
  duplicateOf?: { id: string; title: string };
}

const PICTURE_TYPES: Record<string, string> = { png: 'png', jpg: 'jpg', jpeg: 'jpg', gif: 'gif', webp: 'webp' };
const PLAYABLE_TYPES: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', aac: 'audio/aac', flac: 'audio/flac',
};

/** Swap "import:<path>" placeholders in a design for stored media URLs; parts whose file is missing are dropped. */
export function resolveDesign(design: SlideDesign, refs: Map<string, string>): SlideDesign {
  const fix = (u: string): string | null => (u.startsWith('import:') ? (refs.get(u) ?? null) : u);
  const elements = design.elements.flatMap((e): SlideElement[] => {
    if (e.kind !== 'image' && e.kind !== 'video') return [e];
    const url = fix(e.url);
    return url ? [{ ...e, url }] : [];
  });
  const out: SlideDesign = { ...design, elements };
  if (design.background?.kind === 'media') {
    const url = fix(design.background.url);
    if (url) out.background = { ...design.background, url };
    else delete out.background;
  }
  if (design.audio) {
    const url = fix(design.audio.url);
    if (url) out.audio = { ...design.audio, url };
    else delete out.audio;
  }
  return out;
}
const TMP_MAX_AGE = 6 * 3600 * 1000;
const EDIT: Role[] = ['admin', 'editor', 'operator'];

/** Open SQLite bytes read-only through a temporary file. */
function sqliteOpener(tmpDir: string) {
  return (data: Uint8Array): SqliteDb | null => {
    if (data.length < 100 || new TextDecoder().decode(data.subarray(0, 15)) !== 'SQLite format 3') return null;
    const file = join(tmpDir, `db-${randomBytes(6).toString('hex')}.sqlite`);
    writeFileSync(file, data);
    let db: DatabaseSync;
    try {
      db = new DatabaseSync(file, { readOnly: true });
    } catch {
      unlinkSync(file);
      return null;
    }
    return {
      all: (sql) => {
        // EasyWorship keeps revision numbers and dates too large for a plain number.
        const query = db.prepare(sql);
        query.setReadBigInts(true);
        return (query.all() as Array<Record<string, unknown>>).map((row) => {
          for (const [k, v] of Object.entries(row)) {
            if (typeof v === 'bigint') row[k] = v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : String(v);
          }
          return row;
        });
      },
      tables: () => (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((r) => r.name),
      close: () => {
        db.close();
        try {
          unlinkSync(file);
        } catch {
          /* ignore */
        }
      },
    };
  };
}

function firstLine(song: Song): string {
  const lang = song.languages[0] ?? 'und';
  const order = song.arrangements[0]?.order ?? [];
  const sec = song.sections.find((s) => s.id === order[0]) ?? song.sections[0];
  return stripChords(sec?.lines[lang]?.[0] ?? '');
}

export function registerImportRoutes(ctx: ImportContext): void {
  const { app } = ctx;
  const tmpDir = join(ctx.dataDir, 'import-tmp');
  mkdirSync(tmpDir, { recursive: true });
  const openSqlite = sqliteOpener(tmpDir);

  app.register(fastifyMultipart, { limits: { fileSize: 400 * 1024 * 1024, files: 500, fields: 20 } });

  const cleanTmp = () => {
    const now = Date.now();
    for (const f of readdirSync(tmpDir)) {
      try {
        if (now - statSync(join(tmpDir, f)).mtimeMs > TMP_MAX_AGE) unlinkSync(join(tmpDir, f));
      } catch {
        /* ignore */
      }
    }
  };

  const storePicture = (name: string, data: Uint8Array): string | null => {
    const ext = PICTURE_TYPES[name.split('.').pop()?.toLowerCase() ?? ''];
    if (!ext || data.length === 0) return null;
    const file = `slide-${createHash('sha256').update(data).digest('hex').slice(0, 24)}.${ext}`;
    const path = join(ctx.mediaDir, file);
    if (!existsSync(path)) writeFileSync(path, data);
    return `/media/${file}`;
  };

  const keepForRender = (file: string, data: Uint8Array, kind: 'pdf' | 'office'): string => {
    const ext = kind === 'pdf' ? 'pdf' : (file.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin');
    const token = `${randomBytes(12).toString('hex')}.${ext}`;
    writeFileSync(join(tmpDir, token), data);
    return token;
  };

  const duplicateOf = (song: Song): { id: string; title: string } | undefined => {
    const title = fold(song.title);
    if (!title) return undefined;
    let found: Array<{ id: string; title: string; firstLine?: string }> = [];
    try {
      found = ctx.library.searchSongs(song.title.replace(/["*()^:]/g, ' '), 20);
    } catch {
      return undefined;
    }
    const line = fold(firstLine(song));
    const hit = found.find((s) => fold(s.title) === title && (!s.firstLine || !line || fold(s.firstLine) === line));
    return hit ? { id: hit.id, title: hit.title } : undefined;
  };

  /** Videos and music from a deck join the media library, so they can be used again. */
  const storePlayable = async (name: string, data: Uint8Array): Promise<string | null> => {
    const type = PLAYABLE_TYPES[name.split('.').pop()?.toLowerCase() ?? ''];
    if (!type || !ctx.media || data.length === 0) return null;
    try {
      const info = await ctx.media.add(Readable.from(Buffer.from(data)), type, { name });
      return info.url;
    } catch {
      return null;
    }
  };

  const view = async (
    item: ImportedSong | ImportedPresentation,
    file: string,
    canConvert: boolean,
  ): Promise<Omit<ImportItemView, 'key' | 'file' | 'format' | 'saved'>> => {
    if (item.kind === 'song') {
      return { kind: 'song', song: item.song, confidence: item.confidence, needsReview: item.needsReview, issues: item.issues, orderSource: item.orderSource };
    }
    const refs = new Map<string, string>();
    for (const m of item.media) {
      const url = storePicture(m.name, m.data) ?? (await storePlayable(m.name, m.data));
      if (url) refs.set(m.ref, url);
    }
    const presentation: Presentation = {
      ...item.presentation,
      slides: item.presentation.slides.map((s): PresentationSlide => {
        let out = s.design ? { ...s, design: resolveDesign(s.design, refs) } : s;
        if (!out.image?.startsWith('import:')) return out;
        const url = refs.get(out.image);
        const { image: _drop, ...rest } = out;
        out = url ? { ...out, image: url } : rest;
        return out;
      }),
    };
    let render: string | undefined;
    const data = item.renderData;
    if (data && (item.render === 'pdf' || (item.render === 'office' && canConvert))) render = keepForRender(file, data, item.render);
    return { kind: 'presentation', presentation, needsReview: !!item.needsReview, ...(render ? { render } : {}), ...(item.missing ? { missing: item.missing } : {}) };
  };

  // ---- POST /api/import/files (multipart) -------------------------------
  app.post<{ Querystring: { save?: string; language?: string } }>('/api/import/files', async (req, reply) => {
    if (!ctx.require(req, reply, EDIT)) return;
    if (!req.isMultipart()) return reply.code(400).send({ error: 'bad-request' });
    cleanTmp();
    const files: InputFile[] = [];
    for await (const part of req.parts()) {
      if (part.type !== 'file') continue;
      const name = (part.filename || 'file').replace(/\\/g, '/').split('/').pop()!;
      files.push({ name, data: new Uint8Array(await part.toBuffer()) });
    }
    if (!files.length) return reply.code(400).send({ error: 'bad-request' });
    const language = req.query.language && /^[a-z]{2,3}$/.test(req.query.language) ? req.query.language : undefined;
    const outcome = await importFiles(files, { openSqlite, language });
    const canConvert = !!findSoffice();
    const auto = req.query.save === 'auto';
    const items: ImportItemView[] = [];
    const problems = [...outcome.problems];
    let savedSongs = false;
    let savedPres = false;
    for (const it of outcome.items) {
      const v = await view(it, it.file, canConvert);
      // Closed formats that need drawing but cannot be converted here.
      if (v.kind === 'presentation' && !v.render && !v.presentation!.slides.length) {
        problems.push({
          file: it.file,
          code: 'needs-export',
          format: it.format,
          hint: it.format === 'keynote' ? 'importFiles.hint.keynote' : 'importFiles.hint.office',
        });
        continue;
      }
      const alt = it.alternative ? await view(it.alternative, it.file, canConvert) : undefined;
      const out: ImportItemView = { key: randomBytes(6).toString('hex'), file: it.file, format: it.format, ...v, saved: false };
      if (alt) out.alternative = alt;
      if (out.kind === 'song') {
        out.duplicateOf = duplicateOf(out.song!);
        if (auto && !out.needsReview && !out.duplicateOf) {
          out.song = ctx.library.saveSong(out.song!);
          out.saved = true;
          savedSongs = true;
        }
      } else if (auto && !out.needsReview && (!out.render || out.presentation!.slides.some((s) => s.design))) {
        // Editable slides are kept straight away; `render` stays so an exact copy can still be drawn.
        out.presentation = ctx.presentations.save(out.presentation!);
        out.saved = true;
        savedPres = true;
      }
      items.push(out);
    }
    if (savedSongs) ctx.changed('songs');
    if (savedPres) ctx.changed('presentations');
    return { items, problems, canConvert };
  });

  // ---- GET /api/import/render/:token -> PDF ------------------------------
  app.get<{ Params: { token: string } }>('/api/import/render/:token', async (req, reply) => {
    if (!ctx.require(req, reply, EDIT)) return;
    const token = req.params.token;
    if (!/^[a-f0-9]{24}\.[a-z0-9]{1,8}$/.test(token)) return reply.code(404).send({ error: 'not-found' });
    const path = join(tmpDir, token);
    if (!existsSync(path)) return reply.code(404).send({ error: 'not-found' });
    const data = new Uint8Array(readFileSync(path));
    if (token.endsWith('.pdf')) return reply.header('content-type', 'application/pdf').send(Buffer.from(data));
    if (!findSoffice()) return reply.code(501).send({ error: 'no-converter' });
    try {
      const pdf = await convertToPdf(token, data);
      return reply.header('content-type', 'application/pdf').send(Buffer.from(pdf));
    } catch (err) {
      req.log.warn({ err }, 'office conversion failed');
      return reply.code(422).send({ error: 'conversion-failed' });
    }
  });
}
