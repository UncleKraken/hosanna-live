/**
 * EasyWorship 6 and 7 song databases (Songs.db + SongWords.db, SQLite).
 * The host opens the databases (core has no SQLite) and passes the rows here.
 * Older EasyWorship (2009 and before) used Paradox files we cannot read:
 * those users export the songs from EasyWorship first.
 */
import { rtfToText } from '../rtf.js';
import { guessLanguage } from '../build.js';
import { importLyrics, type LyricsImportResult } from '../lyrics.js';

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
  const text = rtfToText(wordsRtf)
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
