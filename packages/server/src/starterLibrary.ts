/**
 * A ready song library for a new church: every song of the Open Worship
 * Songs collection in the languages the church picks (English, Spanish,
 * Portuguese), with parts, arrangement and chords. Nothing is shipped in the
 * app: the collection is downloaded when the church asks for it, the same
 * catalog online search already uses.
 */
import { entryToSong, type CatalogEntry } from '@hosanna/core';
import type { Library } from './db.js';
import { findInLibrary } from './online.js';
import { songbookSongId } from './songbooks.js';

export const STARTER_BOOK = { id: 'open-worship-songs', name: 'Open Worship Songs' } as const;

export interface StarterLanguage {
  language: string;
  songs: number;
  /** Already in the library (added before). */
  added: number;
}

export function starterId(e: CatalogEntry): string {
  return songbookSongId(STARTER_BOOK.id, e.id);
}

export function starterLanguages(library: Library, entries: CatalogEntry[]): StarterLanguage[] {
  const by = new Map<string, StarterLanguage>();
  for (const e of entries) {
    if (e.source !== 'ows' || !e.language) continue;
    const row = by.get(e.language) ?? { language: e.language, songs: 0, added: 0 };
    row.songs++;
    if (library.getSong(starterId(e))) row.added++;
    by.set(e.language, row);
  }
  return [...by.values()].sort((a, b) => b.songs - a.songs);
}

/** Add every song in these languages that the library does not have yet. */
export function addStarterSongs(library: Library, entries: CatalogEntry[], languages: string[]): { added: number; skipped: number } {
  let added = 0;
  let skipped = 0;
  for (const e of entries) {
    if (e.source !== 'ows' || !e.language || !languages.includes(e.language)) continue;
    const id = starterId(e);
    if (library.getSong(id) || findInLibrary(library, { title: e.title })) {
      skipped++;
      continue;
    }
    try {
      const song = entryToSong(e).song;
      song.id = id;
      song.tags = [...new Set([...song.tags, STARTER_BOOK.name])];
      library.saveSong(song);
      added++;
    } catch {
      skipped++;
    }
  }
  return { added, skipped };
}
