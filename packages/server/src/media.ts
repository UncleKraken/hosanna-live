/**
 * The media library: pictures, videos and music the church adds once and
 * uses in many services. Files are content-addressed (the same file added
 * twice is stored once) in data/media; names, lengths and video posters are
 * kept in data/media/index.json so the files themselves stay untouched.
 *
 * Uploads are streamed to disk, so a 2 GB video never sits in memory.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream, existsSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import type { MediaInfo, MediaType } from '@hosanna/core';

export const MEDIA_TYPES: Record<string, { ext: string; kind: MediaType }> = {
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/png': { ext: 'png', kind: 'image' },
  'image/webp': { ext: 'webp', kind: 'image' },
  'image/gif': { ext: 'gif', kind: 'image' },
  'video/mp4': { ext: 'mp4', kind: 'video' },
  'video/webm': { ext: 'webm', kind: 'video' },
  // H.264 .mov files from phones and Macs play in Chromium.
  'video/quicktime': { ext: 'mov', kind: 'video' },
  'audio/mpeg': { ext: 'mp3', kind: 'audio' },
  'audio/mp4': { ext: 'm4a', kind: 'audio' },
  'audio/x-m4a': { ext: 'm4a', kind: 'audio' },
  'audio/aac': { ext: 'aac', kind: 'audio' },
  'audio/wav': { ext: 'wav', kind: 'audio' },
  'audio/x-wav': { ext: 'wav', kind: 'audio' },
  'audio/wave': { ext: 'wav', kind: 'audio' },
  'audio/ogg': { ext: 'ogg', kind: 'audio' },
  'audio/flac': { ext: 'flac', kind: 'audio' },
  'audio/x-flac': { ext: 'flac', kind: 'audio' },
};

/** Content type to serve for each stored extension. */
export const EXT_TYPES: Record<string, { type: string; kind: MediaType }> = {};
for (const [type, v] of Object.entries(MEDIA_TYPES)) if (!EXT_TYPES[v.ext]) EXT_TYPES[v.ext] = { type, kind: v.kind };

/** Biggest file accepted (a long sermon video in 1080p). */
export const MAX_UPLOAD = 4 * 1024 * 1024 * 1024;

export const FILE_RE = /^[A-Za-z0-9._-]+$/;

interface Meta {
  name?: string;
  duration?: number;
  poster?: string;
  addedAt?: string;
}

export class TooLargeError extends Error {}

export class MediaStore {
  private meta: Record<string, Meta> = {};
  private readonly indexFile: string;

  private indexMtime = -1;

  constructor(readonly dir: string) {
    this.indexFile = join(dir, 'index.json');
    this.refresh();
  }

  /** Re-read index.json when something else (a backup restore, folder sync) changed it. */
  private refresh() {
    const m = statSync(this.indexFile, { throwIfNoEntry: false })?.mtimeMs ?? 0;
    if (m === this.indexMtime) return;
    this.indexMtime = m;
    try {
      const raw = JSON.parse(readFileSync(this.indexFile, 'utf8')) as unknown;
      if (raw && typeof raw === 'object') this.meta = raw as Record<string, Meta>;
    } catch {
      /* first start */
    }
  }

  private save() {
    const tmp = `${this.indexFile}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.meta, null, 1));
    renameSync(tmp, this.indexFile);
    this.indexMtime = statSync(this.indexFile, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  }

  /** Library files, newest first. Slide pictures and posters are internal and left out. */
  list(): MediaInfo[] {
    this.refresh();
    const out: MediaInfo[] = [];
    for (const f of readdirSync(this.dir)) {
      const info = this.info(f);
      if (info) out.push(info);
    }
    return out.sort((a, b) => b.addedAt.localeCompare(a.addedAt) || a.name.localeCompare(b.name));
  }

  info(file: string): MediaInfo | null {
    this.refresh();
    const ext = EXT_TYPES[file.split('.').pop() ?? ''];
    if (!ext || !FILE_RE.test(file) || file.startsWith('slide-') || file.startsWith('poster-')) return null;
    let st;
    try {
      st = statSync(join(this.dir, file));
    } catch {
      return null;
    }
    const m = this.meta[file] ?? {};
    return {
      url: `/media/${file}`,
      mediaType: ext.kind,
      name: m.name ?? file.replace(/\.[^.]+$/, ''),
      size: st.size,
      ...(m.duration ? { duration: m.duration } : {}),
      ...(m.poster && existsSync(join(this.dir, m.poster.slice('/media/'.length))) ? { poster: m.poster } : {}),
      addedAt: m.addedAt ?? st.mtime.toISOString(),
    };
  }

  /**
   * Store an upload. `prefix` keeps internal pictures (imported slides,
   * video posters) out of the library list.
   */
  async add(body: Readable, contentType: string, opts: { prefix?: '' | 'slide-' | 'poster-'; name?: string; duration?: number } = {}): Promise<MediaInfo | { url: string; mediaType: MediaType }> {
    const type = MEDIA_TYPES[contentType];
    if (!type) throw new Error('type');
    const tmp = join(this.dir, `.upload-${randomUUID()}`);
    const hash = createHash('sha256');
    let size = 0;
    const counter = new Transform({
      transform(chunk: Buffer, _enc, done) {
        size += chunk.length;
        if (size > MAX_UPLOAD) return done(new TooLargeError('too large'));
        hash.update(chunk);
        done(null, chunk);
      },
    });
    try {
      await pipeline(body, counter, createWriteStream(tmp));
    } catch (err) {
      try {
        unlinkSync(tmp);
      } catch {
        /* ignore */
      }
      throw err;
    }
    if (size === 0) {
      unlinkSync(tmp);
      throw new Error('empty');
    }
    const prefix = opts.prefix ?? '';
    const file = `${prefix}${hash.digest('hex').slice(0, 24)}.${type.ext}`;
    const dest = join(this.dir, file);
    if (existsSync(dest)) unlinkSync(tmp);
    else renameSync(tmp, dest);
    if (prefix) return { url: `/media/${file}`, mediaType: type.kind };
    const m = (this.meta[file] ??= {});
    if (!m.addedAt) m.addedAt = new Date().toISOString();
    if (opts.name?.trim() && !m.name) m.name = cleanName(opts.name);
    if (opts.duration && Number.isFinite(opts.duration) && opts.duration > 0) m.duration = Math.round(opts.duration * 100) / 100;
    this.save();
    return this.info(file)!;
  }

  update(file: string, change: { name?: unknown; duration?: unknown; poster?: unknown }): MediaInfo | null {
    if (!this.info(file)) return null;
    const m = (this.meta[file] ??= {});
    if (typeof change.name === 'string' && change.name.trim()) m.name = cleanName(change.name);
    if (typeof change.duration === 'number' && Number.isFinite(change.duration) && change.duration > 0) m.duration = Math.round(change.duration * 100) / 100;
    if (typeof change.poster === 'string' && /^\/media\/poster-[a-f0-9]{24}\.jpg$/.test(change.poster)) m.poster = change.poster;
    this.save();
    return this.info(file);
  }

  remove(file: string): boolean {
    if (!this.info(file)) return false;
    const poster = this.meta[file]?.poster;
    unlinkSync(join(this.dir, file));
    // A poster may be shared by two copies of the same video only if they are the same file, so it can go too.
    if (poster) {
      try {
        unlinkSync(join(this.dir, poster.slice('/media/'.length)));
      } catch {
        /* already gone */
      }
    }
    delete this.meta[file];
    this.save();
    return true;
  }
}

/** "My Video_final.MP4" -> "My Video_final" */
export function cleanName(name: string): string {
  const base = name.replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]{2,4}$/, '');
  return base.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 120) || 'Media';
}

/** Parse a single "bytes=a-b" range against a file size. null = not satisfiable. */
export function parseRange(header: string, size: number): { start: number; end: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start: number;
  let end: number;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start > end || start >= size) return null;
  return { start, end };
}

/**
 * Bring names, lengths and posters from another computer's media index
 * (a backup or the sync folder) into `targetIndex`. Entries this side already
 * has win, so a rename here is never undone. Returns true when it changed.
 */
export function mergeMediaIndex(targetIndex: string, fromIndex: string): boolean {
  const read = (f: string): Record<string, Meta> => {
    try {
      const raw = JSON.parse(readFileSync(f, 'utf8')) as unknown;
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, Meta>) : {};
    } catch {
      return {};
    }
  };
  const target = read(targetIndex);
  const from = read(fromIndex);
  let changed = false;
  for (const [file, meta] of Object.entries(from)) {
    if (!FILE_RE.test(file) || !meta || typeof meta !== 'object') continue;
    const cur = (target[file] ??= {});
    for (const k of ['name', 'duration', 'poster', 'addedAt'] as const) {
      if (cur[k] === undefined && meta[k] !== undefined) {
        (cur as Record<string, unknown>)[k] = meta[k];
        changed = true;
      }
    }
  }
  if (changed) {
    const tmp = `${targetIndex}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(target, null, 1));
    renameSync(tmp, targetIndex);
  }
  return changed;
}
