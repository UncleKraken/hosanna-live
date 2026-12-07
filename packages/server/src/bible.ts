/**
 * Bible storage: one SQLite file per translation in <data>/bibles/<id>.db,
 * added or removed independently (design doc section 6). Books use standard
 * USFM codes so parallel display and cross-language references work.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  BOOKS,
  fold,
  parseUsfm,
  type PassageTranslation,
  type ScriptureRef,
  type UsfmVerse,
} from '@hosanna/core';

export interface BibleMeta {
  id: string;
  name: string;
  abbreviation: string;
  /** BCP-47, e.g. "en", "sq". */
  language: string;
  license: string;
  source?: string;
  versification?: string;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS verses (
  book TEXT NOT NULL,
  chapter INTEGER NOT NULL,
  verse INTEGER NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (book, chapter, verse)
) WITHOUT ROWID;
CREATE VIRTUAL TABLE IF NOT EXISTS verses_fts USING fts5(ref UNINDEXED, text, tokenize = 'unicode61 remove_diacritics 2');
`;

/** Longest passage shown at once, to keep a typo like "ps 1-150" from freezing a phone. */
const MAX_VERSES = 200;

export class BibleStore {
  private open = new Map<string, { db: DatabaseSync; meta: BibleMeta }>();

  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true });
    for (const f of readdirSync(dir)) if (f.endsWith('.db')) this.load(basename(f, '.db'));
  }

  private load(id: string): void {
    const db = new DatabaseSync(join(this.dir, `${id}.db`));
    db.exec(SCHEMA);
    const rows = db.prepare('SELECT key, value FROM meta').all() as Array<{ key: string; value: string }>;
    const m = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const meta: BibleMeta = {
      id,
      name: m.name ?? id,
      abbreviation: m.abbreviation ?? id,
      language: m.language ?? 'und',
      license: m.license ?? 'unknown',
      source: m.source,
      versification: m.versification,
    };
    this.open.set(id, { db, meta });
  }

  list(): BibleMeta[] {
    return [...this.open.values()].map((b) => b.meta);
  }

  has(id: string): boolean {
    return this.open.has(id);
  }

  getPassage(ref: ScriptureRef, translations: string[]): PassageTranslation[] {
    const out: PassageTranslation[] = [];
    for (const id of translations) {
      const b = this.open.get(id);
      if (!b) continue;
      out.push({ id, abbreviation: b.meta.abbreviation, language: b.meta.language, verses: queryPassage(b.db, ref) });
    }
    return out;
  }

  /** Full-text search inside one translation, ignoring accents. */
  search(id: string, query: string, limit = 30): Array<{ book: string; chapter: number; verse: number; text: string }> {
    const b = this.open.get(id);
    const q = fold(query);
    if (!b || !q) return [];
    const match = q.split(' ').map((w) => `"${w.replace(/"/g, '')}"`).join(' ');
    const rows = b.db
      .prepare('SELECT ref FROM verses_fts WHERE verses_fts MATCH ? ORDER BY rank LIMIT ?')
      .all(match, limit) as Array<{ ref: string }>;
    const get = b.db.prepare('SELECT book, chapter, verse, text FROM verses WHERE book = ? AND chapter = ? AND verse = ?');
    return rows.map((r) => {
      const [book, chapter, verse] = r.ref.split('.');
      return get.get(book!, Number(chapter), Number(verse)) as { book: string; chapter: number; verse: number; text: string };
    });
  }

  /** Create or replace a translation from parsed verses. */
  importVerses(meta: BibleMeta, verses: UsfmVerse[]): number {
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(meta.id)) throw new Error('invalid bible id');
    this.remove(meta.id);
    const db = new DatabaseSync(join(this.dir, `${meta.id}.db`));
    db.exec(SCHEMA);
    db.exec('BEGIN');
    const setMeta = db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)');
    for (const [k, v] of Object.entries(meta)) if (v !== undefined && k !== 'id') setMeta.run(k, String(v));
    const ins = db.prepare('INSERT OR REPLACE INTO verses (book, chapter, verse, text) VALUES (?, ?, ?, ?)');
    const fts = db.prepare('INSERT INTO verses_fts (ref, text) VALUES (?, ?)');
    let n = 0;
    for (const v of verses) {
      if (!BOOKS[v.book]) continue;
      ins.run(v.book, v.chapter, v.verse, v.text);
      fts.run(`${v.book}.${v.chapter}.${v.verse}`, fold(v.text));
      n++;
    }
    db.exec('COMMIT');
    db.close();
    this.load(meta.id);
    return n;
  }

  /** Import a folder or list of USFM files (one book per file). */
  importUsfm(meta: BibleMeta, files: Array<{ name: string; content: string }>): number {
    const verses = files.flatMap((f) => parseUsfm(f.content));
    return this.importVerses(meta, verses);
  }

  /** The database file of a translation, for backups and sync. */
  fileOf(id: string): string | undefined {
    return this.open.has(id) ? join(this.dir, `${id}.db`) : undefined;
  }

  /**
   * Add a translation from a database file another computer made (backup or
   * sync folder). Kept as is when this computer already has that translation.
   */
  adopt(id: string, file: string): boolean {
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(id) || this.open.has(id)) return false;
    const dest = join(this.dir, `${id}.db`);
    copyFileSync(file, `${dest}.tmp`);
    renameSync(`${dest}.tmp`, dest);
    try {
      this.load(id);
      return true;
    } catch {
      this.remove(id);
      return false;
    }
  }

  remove(id: string): void {
    const b = this.open.get(id);
    if (b) {
      b.db.close();
      this.open.delete(id);
    }
    const file = join(this.dir, `${id}.db`);
    for (const f of [file, `${file}-wal`, `${file}-shm`]) if (existsSync(f)) rmSync(f);
  }

  close(): void {
    for (const b of this.open.values()) b.db.close();
    this.open.clear();
  }
}

function queryPassage(db: DatabaseSync, ref: ScriptureRef) {
  const endChapter = ref.chapterEnd ?? ref.chapter;
  const start = ref.verseStart ?? 1;
  const end = ref.verseEnd ?? (ref.verseStart !== undefined && ref.chapterEnd === undefined ? ref.verseStart : 999);
  const rows = db
    .prepare(
      `SELECT chapter, verse, text FROM verses
       WHERE book = ? AND (chapter > ? OR (chapter = ? AND verse >= ?)) AND (chapter < ? OR (chapter = ? AND verse <= ?))
       ORDER BY chapter, verse LIMIT ?`,
    )
    .all(ref.book, ref.chapter, ref.chapter, start, endChapter, endChapter, end, MAX_VERSES) as Array<{
    chapter: number;
    verse: number;
    text: string;
  }>;
  return rows.map((r) => ({ chapter: r.chapter, verse: r.verse, text: r.text }));
}
