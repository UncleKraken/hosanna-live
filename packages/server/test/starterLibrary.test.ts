import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { owsEntry, type CatalogEntry } from '@hosanna/core';
import { Library } from '../src/db.js';
import { addStarterSongs, starterLanguages } from '../src/starterLibrary.js';

// Made-up songs in the collection's ChordPro format.
const cho = (title: string) => `{title: ${title}}\n{key: G}\n\n{start_of_verse}\n[G]First line of ${title}\n{end_of_verse}\n\n{start_of_chorus}\n[C]Chorus of ${title}\n{end_of_chorus}\n`;
const entries = [
  owsEntry('en/popular/song-one.cho', cho('Song One')),
  owsEntry('en/hymns/song-two.cho', cho('Song Two')),
  owsEntry('es/popular/cancion.cho', cho('Canción')),
].filter(Boolean) as CatalogEntry[];

let dir: string;
let library: Library;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hosanna-starter-'));
  library = new Library(join(dir, 'data'));
});
afterEach(() => {
  library.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('ready song library', () => {
  it('counts songs per language and adds a whole language with chords, once', () => {
    expect(starterLanguages(library, entries)).toEqual([
      { language: 'en', songs: 2, added: 0 },
      { language: 'es', songs: 1, added: 0 },
    ]);
    expect(addStarterSongs(library, entries, ['en'])).toEqual({ added: 2, skipped: 0 });
    const [hit] = library.searchSongs('song one');
    const song = library.getSong(hit!.id)!;
    expect(song.tags).toContain('Open Worship Songs');
    expect(song.sections[0]!.lines.en![0]).toBe('[G]First line of Song One');
    expect(addStarterSongs(library, entries, ['en', 'es'])).toEqual({ added: 1, skipped: 2 });
    expect(starterLanguages(library, entries).map((l) => l.added)).toEqual([2, 1]);
  });

  it('does not add a song the church already has under the same title', () => {
    library.saveSong({ ...library.getSong(addOne())!, id: 'mine', title: 'Canción' });
    expect(addStarterSongs(library, entries, ['es'])).toEqual({ added: 0, skipped: 1 });
  });
});

function addOne(): string {
  addStarterSongs(library, entries, ['en']);
  return library.searchSongs('song two')[0]!.id;
}
