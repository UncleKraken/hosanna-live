/**
 * The Adhurojmë së Bashku songbook, kept in the library from the church's
 * song site instead of being shipped inside the app.
 *
 * The site publishes the songs already; the app downloads its catalog (see
 * online.ts) and puts every song in the library, so a fresh install has the
 * whole songbook as soon as it has been online once. Later fixes on the site
 * reach the library too, but only for songs the church has not edited:
 *
 *  - a new site song is added;
 *  - a changed site song replaces the library copy if that copy is still
 *    exactly what was installed (same library version);
 *  - a song the church edited or deleted is left alone;
 *  - a song the church already had (same title, e.g. imported by hand) is not
 *    added a second time.
 */
import { createHash } from 'node:crypto';
import { entryToSong, type CatalogEntry, type Song } from '@hosanna/core';
import type { Library } from './db.js';
import { findInLibrary } from './online.js';
import { songbookSongId } from './songbooks.js';

export const SITE_BOOK = { id: 'adhurojme-se-bashku', name: 'Adhurojmë së bashku' } as const;

const STATE = 'songbooks.site';

interface Installed {
  /** Hash of the site's text when the song was installed or last updated. */
  hash: string;
  /** Library version right after that, to tell whether the church edited it. */
  version: number;
}

export interface SiteSyncResult {
  added: string[];
  updated: string[];
  kept: number;
}

/**
 * Bump when the app reads site songs differently (chords, English lines), so
 * library copies the church has not edited are rebuilt with the better reading.
 */
const READER_VERSION = 2;

function hashEntry(e: CatalogEntry): string {
  return createHash('sha1')
    .update(JSON.stringify([READER_VERSION, e.title, e.artist, e.key, e.alt, e.text, e.image, e.youtube]))
    .digest('hex');
}

/** The library song for one site row: stable id, songbook tag, site metadata. */
export function siteSong(e: CatalogEntry): Song {
  const song = entryToSong(e).song;
  song.id = songbookSongId(SITE_BOOK.id, e.id);
  song.tags = [...new Set([...song.tags, SITE_BOOK.name])];
  song.license = 'permission';
  return song;
}

export function syncSiteSongbook(library: Library, entries: CatalogEntry[]): SiteSyncResult {
  const state = library.getSetting<Record<string, Installed>>(STATE, {});
  const result: SiteSyncResult = { added: [], updated: [], kept: 0 };
  for (const e of entries) {
    if (e.source !== 'asb') continue;
    const id = songbookSongId(SITE_BOOK.id, e.id);
    const hash = hashEntry(e);
    const known = state[id];
    const current = library.getSong(id);
    if (known && known.hash === hash) {
      result.kept++;
      continue;
    }
    if (!known) {
      if (current || findInLibrary(library, { title: e.title })) {
        // Already there (an earlier install, or the church imported it).
        state[id] = { hash, version: current?.version ?? -1 };
        result.kept++;
        continue;
      }
      const saved = library.saveSong(siteSong(e));
      state[id] = { hash, version: saved.version };
      result.added.push(saved.id);
      continue;
    }
    // The site changed this song since we installed it.
    if (!current || current.version !== known.version) {
      // Deleted or edited by the church: theirs wins. Remember the new text
      // so we do not check again until the site changes it once more.
      state[id] = { hash, version: known.version };
      result.kept++;
      continue;
    }
    const next = siteSong(e);
    const saved = library.saveSong({ ...next, createdAt: current.createdAt, themeId: current.themeId });
    state[id] = { hash, version: saved.version };
    result.updated.push(saved.id);
  }
  library.setSetting(STATE, state);
  return result;
}
