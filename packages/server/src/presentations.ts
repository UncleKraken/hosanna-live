/**
 * Imported presentations (PowerPoint, PDF, Keynote, ProPresenter slides).
 * Stored as one JSON file each in <data>/presentations, next to the library
 * database, so they need no schema change; pictures live in the media folder.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fold, newId, nowIso, type Presentation, type PresentationSlide } from '@hosanna/core';
import { ConflictError } from './db.js';

export interface PresentationSummary {
  id: string;
  title: string;
  version: number;
  slideCount: number;
  source?: string;
  updatedAt: string;
  /** First slide picture, for the library list. */
  thumb?: string;
  /** The first slide, so lists can draw designed slides too. */
  first?: PresentationSlide;
}

const ID_RE = /^[A-Za-z0-9-]{8,64}$/;

export class PresentationStore {
  private cache = new Map<string, Presentation>();

  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }

  private file(id: string): string {
    return join(this.dir, `${id}.json`);
  }

  get(id: string): Presentation | undefined {
    if (!ID_RE.test(id)) return undefined;
    const hit = this.cache.get(id);
    if (hit) return hit;
    if (!existsSync(this.file(id))) return undefined;
    try {
      const p = JSON.parse(readFileSync(this.file(id), 'utf8')) as Presentation;
      this.cache.set(id, p);
      return p;
    } catch {
      return undefined;
    }
  }

  save(p: Presentation, expectedVersion?: number): Presentation {
    const id = p.id && ID_RE.test(p.id) ? p.id : newId();
    const existing = this.get(id);
    if (existing && expectedVersion !== undefined && existing.version !== expectedVersion) throw new ConflictError(existing);
    const now = nowIso();
    const saved: Presentation = {
      ...p,
      id,
      title: (p.title ?? '').trim() || 'Untitled',
      slides: Array.isArray(p.slides) ? p.slides : [],
      tags: Array.isArray(p.tags) ? p.tags : [],
      version: existing ? existing.version + 1 : 1,
      createdAt: existing?.createdAt ?? p.createdAt ?? now,
      updatedAt: now,
    };
    // Write then rename, so a crash never leaves half a file.
    const tmp = `${this.file(id)}.tmp`;
    writeFileSync(tmp, JSON.stringify(saved));
    renameSync(tmp, this.file(id));
    this.cache.set(id, saved);
    return saved;
  }

  /** Ids of every stored presentation. */
  ids(): string[] {
    return readdirSync(this.dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -5))
      .filter((id) => ID_RE.test(id));
  }

  /** Store exactly as given (version and dates kept), for restore and sync. */
  putRaw(p: Presentation): void {
    if (!ID_RE.test(p.id)) throw new Error('bad presentation id');
    const tmp = `${this.file(p.id)}.tmp`;
    writeFileSync(tmp, JSON.stringify(p));
    renameSync(tmp, this.file(p.id));
    this.cache.set(p.id, p);
  }

  delete(id: string): boolean {
    if (!ID_RE.test(id) || !existsSync(this.file(id))) return false;
    unlinkSync(this.file(id));
    this.cache.delete(id);
    return true;
  }

  list(query = '', limit = 200): PresentationSummary[] {
    const q = fold(query);
    const out: PresentationSummary[] = [];
    for (const f of readdirSync(this.dir)) {
      if (!f.endsWith('.json')) continue;
      const p = this.get(f.slice(0, -5));
      if (!p) continue;
      if (q && !fold(`${p.title} ${p.fileName ?? ''} ${p.slides.map((s) => s.lines.join(' ')).join(' ')}`).includes(q)) continue;
      out.push({
        id: p.id,
        title: p.title,
        version: p.version,
        slideCount: p.slides.length,
        source: p.source,
        updatedAt: p.updatedAt,
        thumb: p.slides.find((s) => s.image)?.image,
        first: p.slides[0],
      });
    }
    out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return out.slice(0, limit);
  }
}
