import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { asbEntries, type AsbRow } from '@hosanna/core';
import { Library } from '../src/db.js';
import { syncSiteSongbook } from '../src/siteSongbook.js';
import { songbookSongId } from '../src/songbooks.js';

// Made-up rows in the site's format (not real songs).
const row = (id: number, title: string, extra = ''): AsbRow => ({
  id,
  title,
  original: '( Test Original )',
  artist: 'Test Artist',
  key: 'G',
  lyrics_piano: `[V1]\nG        C\nRresht një${extra}\n(Line one)\nD\nRresht dy\n(Line two)\n\n[CH]\nC     G\nRefren një\n(Chorus one)\nD\nRefren dy\n(Chorus two)\n\n[V2]\nRresht tre\nRresht katër`,
});

let dir: string;
let library: Library;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hosanna-site-'));
  library = new Library(join(dir, 'data'));
});
afterEach(() => {
  library.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('site songbook', () => {
  it('adds every site song with parts, chords, both languages and the songbook tag', () => {
    const r = syncSiteSongbook(library, asbEntries([row(1, 'Kënga një'), row(2, 'Kënga dy')]));
    expect(r.added).toHaveLength(2);
    const song = library.getSong(songbookSongId('adhurojme-se-bashku', '1'))!;
    expect(song.title).toBe('Kënga një');
    expect(song.key).toBe('G');
    expect(song.tags).toContain('Adhurojmë së bashku');
    expect(song.sections.map((s) => s.kind)).toEqual(['verse', 'chorus', 'verse']);
    expect(song.sections[0]!.lines.sq![0]).toBe('[G]Rresht nj[C]ë');
    expect(song.sections[0]!.lines.en?.[0]).toBe('Line one');
  });

  it('updates unedited songs, keeps edited and deleted ones, adds new ones', () => {
    syncSiteSongbook(library, asbEntries([row(1, 'A'), row(2, 'B'), row(3, 'C')]));
    const id = (n: number) => songbookSongId('adhurojme-se-bashku', String(n));
    library.saveSong({ ...library.getSong(id(2))!, title: 'B edited by church' });
    library.deleteSong(id(3));

    const r = syncSiteSongbook(library, asbEntries([row(1, 'A', '!'), row(2, 'B', '!'), row(3, 'C', '!'), row(4, 'D')]));
    expect(r.updated).toEqual([id(1)]);
    expect(r.added).toEqual([id(4)]);
    expect(library.getSong(id(1))!.sections[0]!.lines.sq![0]).toMatch(/^\[G\]Rresht nj.*!$/);
    expect(library.getSong(id(2))!.title).toBe('B edited by church');
    expect(library.getSong(id(3))).toBeUndefined();

    expect(syncSiteSongbook(library, asbEntries([row(1, 'A', '!'), row(4, 'D')]))).toEqual({ added: [], updated: [], kept: 2 });
  });

  it('does not add a song the church already has under the same title', () => {
    syncSiteSongbook(library, asbEntries([row(1, 'Same title')]));
    const other = new Library(join(dir, 'other'));
    try {
      other.saveSong({ ...library.getSong(songbookSongId('adhurojme-se-bashku', '1'))!, id: 'f0f0f0f0-0000-4000-8000-000000000000' });
      expect(syncSiteSongbook(other, asbEntries([row(1, 'Same title')])).added).toEqual([]);
      expect(other.countSongs()).toBe(1);
    } finally {
      other.close();
    }
  });
});
