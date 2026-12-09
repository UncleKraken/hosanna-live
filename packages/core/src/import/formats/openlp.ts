/** OpenLP's own song database (songs.sqlite), read through the host's SQLite. */
import { buildSong, type PartInput } from '../build.js';
import type { LyricsImportResult } from '../lyrics.js';
import { attr, descendants, parseXml, textOf } from '../xml.js';

export interface OpenLpSongRow {
  id: number;
  title: string;
  alternate_title?: string | null;
  lyrics: string;
  verse_order?: string | null;
  copyright?: string | null;
  ccli_number?: string | null;
  comments?: string | null;
}

export function openLpRowToSong(row: OpenLpSongRow, authors: string[]): LyricsImportResult {
  const parts: PartInput[] = [];
  try {
    const root = parseXml(row.lyrics);
    for (const v of descendants(root, 'verse')) {
      const type = (attr(v, 'type') ?? 'v').toLowerCase();
      const label = attr(v, 'label') ?? '1';
      const text = textOf(v).replace(/\[---\]|\[--}{--\]/g, '\n');
      parts.push({ key: `${type}${label}`, label: `${type}${label}`, lines: text.split(/\r?\n/) });
    }
  } catch {
    parts.push({ lines: row.lyrics.split(/\r?\n/) });
  }
  const result = buildSong({
    title: row.title,
    authors,
    copyright: row.copyright ? (/^©/.test(row.copyright) ? row.copyright : `© ${row.copyright}`) : undefined,
    ccliNumber: row.ccli_number ?? undefined,
    notes: row.comments ?? undefined,
    parts,
    order: (row.verse_order ?? '').toLowerCase().split(/\s+/).filter(Boolean),
  });
  if (row.alternate_title?.trim()) result.song.alternateTitles.push(row.alternate_title.trim());
  return result;
}
