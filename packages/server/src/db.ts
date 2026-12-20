/**
 * Library storage: songs, plans, devices and settings in one SQLite file
 * (library.db). Uses node:sqlite, which ships inside Node 22 and Electron, so
 * there is no native module to rebuild per platform.
 *
 * Schema changes are numbered migrations; a backup copy is taken before any
 * migration runs (design doc section 12).
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fold, newId, nowIso, stripChords, type Plan, type Song } from '@hosanna/core';

const MIGRATIONS: string[] = [
  // 1: initial schema
  `
  CREATE TABLE songs (
    id TEXT PRIMARY KEY,
    version INTEGER NOT NULL,
    title TEXT NOT NULL,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE VIRTUAL TABLE songs_fts USING fts5(id UNINDEXED, title, body, tokenize = 'unicode61 remove_diacritics 2');
  CREATE TABLE plans (
    id TEXT PRIMARY KEY,
    version INTEGER NOT NULL,
    name TEXT NOT NULL,
    is_template INTEGER NOT NULL DEFAULT 0,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE devices (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    last_seen TEXT
  );
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
];

export class ConflictError extends Error {
  constructor(public current: unknown) {
    super('version conflict');
  }
}

export interface SongSummary {
  id: string;
  title: string;
  version: number;
  songbooks: Song['songbooks'];
  languages: string[];
  firstLine?: string;
  /** Picture address (the host swaps in its own copy before sending). */
  artwork?: string;
}

export interface DeviceRow {
  id: string;
  name: string;
  role: string;
  created_at: string;
  last_seen: string | null;
}

export class Library {
  readonly db: DatabaseSync;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    const file = join(dataDir, 'library.db');
    const existed = existsSync(file);
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.migrate(existed ? file : null, dataDir);
  }

  private migrate(file: string | null, dataDir: string): void {
    const row = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    const current = row.user_version;
    if (current >= MIGRATIONS.length) return;
    if (file && current > 0) {
      const dir = join(dataDir, 'backups');
      mkdirSync(dir, { recursive: true });
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      copyFileSync(file, join(dir, `library-before-v${current + 1}-${Date.now()}.db`));
    }
    for (let v = current; v < MIGRATIONS.length; v++) {
      this.db.exec('BEGIN');
      try {
        this.db.exec(MIGRATIONS[v]!);
        this.db.exec(`PRAGMA user_version = ${v + 1}`);
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
    }
  }

  close(): void {
    this.db.close();
  }

  // ---- songs -------------------------------------------------------------

  getSong(id: string): Song | undefined {
    const row = this.db.prepare('SELECT data FROM songs WHERE id = ?').get(id) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as Song) : undefined;
  }

  /**
   * Insert or update a song. When `expectedVersion` is given and does not
   * match the stored version, throws ConflictError so the editor can show
   * both versions instead of losing work.
   */
  saveSong(song: Song, expectedVersion?: number): Song {
    const existing = this.getSong(song.id);
    if (existing && expectedVersion !== undefined && existing.version !== expectedVersion) {
      throw new ConflictError(existing);
    }
    const now = nowIso();
    const saved: Song = {
      ...song,
      id: song.id || newId(),
      version: existing ? existing.version + 1 : Math.max(1, song.version || 1),
      createdAt: existing?.createdAt ?? song.createdAt ?? now,
      updatedAt: now,
    };
    const body = saved.sections
      .flatMap((s) => Object.values(s.lines).flat())
      .map(stripChords)
      .join('\n');
    const titles = [saved.title, ...saved.alternateTitles, ...saved.songbooks.map((b) => `${b.book} ${b.number}`)].join(' ');
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          `INSERT INTO songs (id, version, title, data, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET version = excluded.version, title = excluded.title, data = excluded.data, updated_at = excluded.updated_at`,
        )
        .run(saved.id, saved.version, saved.title, JSON.stringify(saved), saved.updatedAt);
      this.db.prepare('DELETE FROM songs_fts WHERE id = ?').run(saved.id);
      this.db.prepare('INSERT INTO songs_fts (id, title, body) VALUES (?, ?, ?)').run(saved.id, fold(titles), fold(body));
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return saved;
  }

  deleteSong(id: string): boolean {
    const r = this.db.prepare('DELETE FROM songs WHERE id = ?').run(id);
    this.db.prepare('DELETE FROM songs_fts WHERE id = ?').run(id);
    return Number(r.changes) > 0;
  }

  /** Search by title, songbook number or any line of lyrics, ignoring ë/e and ç/c. */
  searchSongs(query: string, limit = 50): SongSummary[] {
    const q = fold(query);
    let rows: Array<{ data: string }>;
    if (!q) {
      rows = this.db.prepare('SELECT data FROM songs ORDER BY title COLLATE NOCASE LIMIT ?').all(limit) as Array<{ data: string }>;
    } else {
      const number = q.match(/^#?\s*(\d{1,4}[a-z]?)$/)?.[1];
      // Each word is a prefix match; title hits rank above lyric hits.
      const match = q
        .split(' ')
        .filter(Boolean)
        .map((w) => `"${w.replace(/"/g, '')}"*`)
        .join(' ');
      rows = this.db
        .prepare(
          `SELECT s.data FROM songs_fts f JOIN songs s ON s.id = f.id
           WHERE songs_fts MATCH ? ORDER BY bm25(songs_fts, 0, 10.0, 1.0) LIMIT ?`,
        )
        .all(number ? `title : "${number}"` : match, limit) as Array<{ data: string }>;
    }
    return rows.map((r) => summarize(JSON.parse(r.data) as Song));
  }

  /** Every song as stored, for backups and sync. */
  allSongs(): Song[] {
    return (this.db.prepare('SELECT data FROM songs').all() as Array<{ data: string }>).map((r) => JSON.parse(r.data) as Song);
  }

  /**
   * Store a song exactly as given (version and dates kept), for restore and
   * sync: a copy pulled from another computer must hash the same here.
   */
  putSongRaw(song: Song): void {
    const body = song.sections
      .flatMap((s) => Object.values(s.lines).flat())
      .map(stripChords)
      .join('\n');
    const titles = [song.title, ...(song.alternateTitles ?? []), ...(song.songbooks ?? []).map((b) => `${b.book} ${b.number}`)].join(' ');
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          `INSERT INTO songs (id, version, title, data, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET version = excluded.version, title = excluded.title, data = excluded.data, updated_at = excluded.updated_at`,
        )
        .run(song.id, song.version || 1, song.title, JSON.stringify(song), song.updatedAt || nowIso());
      this.db.prepare('DELETE FROM songs_fts WHERE id = ?').run(song.id);
      this.db.prepare('INSERT INTO songs_fts (id, title, body) VALUES (?, ?, ?)').run(song.id, fold(titles), fold(body));
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  countSongs(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM songs').get() as { n: number }).n;
  }

  // ---- plans -------------------------------------------------------------

  getPlan(id: string): Plan | undefined {
    const row = this.db.prepare('SELECT data FROM plans WHERE id = ?').get(id) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as Plan) : undefined;
  }

  listPlans(): Array<Pick<Plan, 'id' | 'name' | 'date' | 'version' | 'isTemplate' | 'updatedAt'>> {
    const rows = this.db.prepare('SELECT data FROM plans ORDER BY updated_at DESC').all() as Array<{ data: string }>;
    return rows.map((r) => {
      const p = JSON.parse(r.data) as Plan;
      return { id: p.id, name: p.name, date: p.date, version: p.version, isTemplate: p.isTemplate, updatedAt: p.updatedAt };
    });
  }

  savePlan(plan: Plan, expectedVersion?: number): Plan {
    const existing = this.getPlan(plan.id);
    if (existing && expectedVersion !== undefined && existing.version !== expectedVersion) {
      throw new ConflictError(existing);
    }
    const now = nowIso();
    const saved: Plan = {
      ...plan,
      id: plan.id || newId(),
      version: existing ? existing.version + 1 : 1,
      createdAt: existing?.createdAt ?? plan.createdAt ?? now,
      updatedAt: now,
      items: plan.items.map((i) => ({ ...i, id: i.id || newId() })),
    };
    this.db
      .prepare(
        `INSERT INTO plans (id, version, name, is_template, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET version = excluded.version, name = excluded.name, is_template = excluded.is_template,
           data = excluded.data, updated_at = excluded.updated_at`,
      )
      .run(saved.id, saved.version, saved.name, saved.isTemplate ? 1 : 0, JSON.stringify(saved), saved.updatedAt);
    return saved;
  }

  /** Every plan as stored, templates included. */
  allPlans(): Plan[] {
    return (this.db.prepare('SELECT data FROM plans').all() as Array<{ data: string }>).map((r) => JSON.parse(r.data) as Plan);
  }

  /** Store a plan exactly as given (see putSongRaw). */
  putPlanRaw(plan: Plan): void {
    this.db
      .prepare(
        `INSERT INTO plans (id, version, name, is_template, data, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET version = excluded.version, name = excluded.name, is_template = excluded.is_template,
           data = excluded.data, updated_at = excluded.updated_at`,
      )
      .run(plan.id, plan.version || 1, plan.name, plan.isTemplate ? 1 : 0, JSON.stringify(plan), plan.updatedAt || nowIso());
  }

  deletePlan(id: string): boolean {
    return Number(this.db.prepare('DELETE FROM plans WHERE id = ?').run(id).changes) > 0;
  }

  // ---- devices -----------------------------------------------------------

  addDevice(name: string, role: string, tokenHash: string): DeviceRow {
    const row: DeviceRow = { id: newId(), name: name.slice(0, 80), role, created_at: nowIso(), last_seen: null };
    this.db
      .prepare('INSERT INTO devices (id, name, role, token_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(row.id, row.name, row.role, tokenHash, row.created_at);
    return row;
  }

  findDeviceByTokenHash(hash: string): DeviceRow | undefined {
    return this.db
      .prepare('SELECT id, name, role, created_at, last_seen FROM devices WHERE token_hash = ?')
      .get(hash) as DeviceRow | undefined;
  }

  touchDevice(id: string): void {
    this.db.prepare('UPDATE devices SET last_seen = ? WHERE id = ?').run(nowIso(), id);
  }

  listDevices(): DeviceRow[] {
    return this.db.prepare('SELECT id, name, role, created_at, last_seen FROM devices ORDER BY created_at').all() as unknown as DeviceRow[];
  }

  removeDevice(id: string): boolean {
    return Number(this.db.prepare('DELETE FROM devices WHERE id = ?').run(id).changes) > 0;
  }

  removeAllDevices(): void {
    this.db.exec('DELETE FROM devices');
  }

  // ---- settings ----------------------------------------------------------

  getSetting<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row ? (JSON.parse(row.value) as T) : fallback;
  }

  /** All settings as key -> value. */
  allSettings(): Record<string, unknown> {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
    return Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value)]));
  }

  deleteSetting(key: string): void {
    this.db.prepare('DELETE FROM settings WHERE key = ?').run(key);
  }

  setSetting(key: string, value: unknown): void {
    this.db
      .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, JSON.stringify(value));
  }
}

function summarize(song: Song): SongSummary {
  const first = song.sections[0];
  const lang = song.languages[0];
  const line = first && lang ? first.lines[lang]?.[0] : undefined;
  return {
    id: song.id,
    title: song.title,
    version: song.version,
    songbooks: song.songbooks,
    languages: song.languages,
    firstLine: line ? stripChords(line) : undefined,
    ...(song.artwork ? { artwork: song.artwork } : {}),
  };
}
