/**
 * EasyWorship 6 and 7 song databases (Songs.db + SongWords.db, SQLite).
 * The host opens the databases (core has no SQLite) and passes the rows here.
 * Older EasyWorship (2009 and before) used Paradox files we cannot read:
 * those users export the songs from EasyWorship first.
 */
import { rtfToText } from '../rtf.js';
import { guessLanguage } from '../build.js';
import { importLyrics, type LyricsImportResult } from '../lyrics.js';
import { newId, nowIso } from '../../ids.js';
import type { PresentationSlide } from '../../model.js';
import type { SqliteDb } from '../files.js';
import type { ImportedPresentation, ImportedSong } from '../types.js';

export interface EasyWorshipSongRow {
  id: number;
  title: string;
  author?: string | null;
  copyright?: string | null;
  administrator?: string | null;
  reference_number?: string | null;
  vendor_id?: number | string | null;
  description?: string | null;
}

export function easyWorshipToSong(row: EasyWorshipSongRow, wordsRtf: string): LyricsImportResult {
  return songFromText(row, rtfToText(wordsRtf));
}

function songFromText(row: EasyWorshipSongRow, words: string): LyricsImportResult {
  const text = words
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
  // Put the title first so the lyrics reader never mistakes a lyric for it.
  const result = importLyrics(`${row.title}\n\n${text}`, { fallbackTitle: row.title, language: guessLanguage(text.split('\n')) });
  const song = result.song;
  song.title = row.title.trim() || song.title;
  if (row.author?.trim()) song.authors = row.author.split(/\s*[;,]\s*|\s+&\s+/).filter(Boolean);
  if (row.copyright?.trim()) song.copyright = /^©/.test(row.copyright.trim()) ? row.copyright.trim() : `© ${row.copyright.trim()}`;
  const ccli = String(row.vendor_id ?? '').match(/^\d{3,8}$/) ? String(row.vendor_id) : row.reference_number?.match(/^\d{3,8}$/)?.[0];
  if (ccli) song.ccliNumber = ccli;
  if (row.description?.trim()) song.notes = row.description.trim();
  return result;
}

const SONG = 6;
/** Theme pages that EasyWorship keeps in every schedule; they hold no content. */
const THEME_TYPES = new Set([11, 13]);

const text = (v: unknown): string => (typeof v === 'string' ? v : v instanceof Uint8Array ? new TextDecoder().decode(v) : v == null ? '' : String(v));

/**
 * EasyWorship 6/7 schedules (.ewsx): a ZIP with a SQLite database. Songs in it
 * become songs; sermon slides and announcements become slides with their text.
 */
export function easyWorshipSchedule(db: SqliteDb, file: string): Array<{ title: string; item: ImportedSong | ImportedPresentation }> {
  const tables = db.tables();
  if (!['presentation', 'slide', 'element', 'resource_text'].every((t) => tables.includes(t))) return [];
  const rows = db.all(
    'SELECT s.presentation_id AS pres, s.rowid AS slide, e.element_uid AS uid, t.rtf AS rtf FROM slide s ' +
      'JOIN element e ON e.slide_id = s.rowid JOIN resource_text t ON t.resource_id = e.foreground_resource_id ' +
      'ORDER BY s.presentation_id, s.order_index, e.order_index',
  );
  const out: Array<{ title: string; item: ImportedSong | ImportedPresentation }> = [];
  for (const p of db.all('SELECT rowid AS id, * FROM presentation ORDER BY order_index, rowid')) {
    const type = Number(p.presentation_type);
    if (THEME_TYPES.has(type)) continue;
    const slides = new Map<number, string[]>();
    for (const r of rows) {
      if (Number(r.pres) !== Number(p.id) || text(r.uid) === 'COPYRIGHT') continue;
      const words = rtfToText(text(r.rtf)).trim();
      if (words) slides.set(Number(r.slide), [...(slides.get(Number(r.slide)) ?? []), words]);
    }
    if (!slides.size) continue;
    const title = text(p.title).trim();
    if (type === SONG) {
      const row: EasyWorshipSongRow = {
        id: Number(p.id),
        title,
        author: text(p.author),
        copyright: text(p.copyright),
        administrator: text(p.administrator),
        reference_number: text(p.reference_number),
        vendor_id: text(p.vendor_id),
        description: text(p.description),
      };
      out.push({ title, item: { kind: 'song', ...songFromText(row, [...slides.values()].map((s) => s.join('\n')).join('\n\n')) } });
      continue;
    }
    const now = nowIso();
    const list = [...slides.values()].map((s): PresentationSlide => ({ id: newId(), lines: s.join('\n').split('\n').map((l) => l.trim()).filter(Boolean) }));
    out.push({
      title,
      item: { kind: 'presentation', media: [], presentation: { id: newId(), version: 1, createdAt: now, updatedAt: now, title, slides: list, source: 'easyworship', fileName: file, tags: [] } },
    });
  }
  return out;
}
