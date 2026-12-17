import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Library } from '../src/db.js';
import { installBundledSongbooks, readSongbook, songbookSongId } from '../src/songbooks.js';

const fixtures = join(import.meta.dirname, 'fixtures/songbooks');
let dir: string;
let library: Library;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hosanna-songbooks-'));
  library = new Library(join(dir, 'data'));
});
afterEach(() => {
  library.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('bundled songbooks', () => {
  it('reads parts, chords and numbers from plain text', () => {
    const { songs } = readSongbook(join(fixtures, 'sample-sq'));
    expect(songs.map((s) => [s.title, s.songbooks[0]?.number])).toEqual([
      ['Kënga e parë', '1'],
      ['Kënga e dytë', '2'],
    ]);
    const first = songs[0]!;
    expect(first.sections.map((s) => s.kind)).toEqual(['verse', 'chorus', 'verse']);
    expect(first.sections[0]!.lines.sq![0]).toBe('[G]Rresht një i [C]strofës');
    expect(first.license).toBe('own-work');
    expect(first.copyright).toBe('© Test');
  });

  it('reads ChordPro directives', () => {
    const [song] = readSongbook(join(fixtures, 'sample-en')).songs;
    expect(song!.title).toBe('Chord Song');
    expect(song!.key).toBe('G');
    expect(song!.authors).toEqual(['Test Writer']);
    expect(song!.songbooks).toEqual([{ book: 'Sample Book', number: '7' }]);
    expect(song!.sections.map((s) => s.kind)).toEqual(['verse', 'chorus', 'verse']);
    const order = song!.arrangements[0]!.order.map((id) => song!.sections.find((s) => s.id === id)!.kind);
    expect(order).toEqual(['verse', 'chorus', 'verse', 'chorus']);
  });

  it('installs once, keeps edits, and adds new songs on a version bump', () => {
    const res = join(dir, 'songbooks');
    cpSync(fixtures, res, { recursive: true });
    expect(installBundledSongbooks(library, res).map((r) => r.added).sort()).toEqual([1, 2]);
    expect(library.countSongs()).toBe(3);
    expect(library.searchSongs('Libër provë 2')[0]?.title).toBe('Kënga e dytë');

    const id = songbookSongId('sample-sq', '1');
    const edited = { ...library.getSong(id)!, title: 'Edited' };
    library.saveSong(edited);
    expect(installBundledSongbooks(library, res)).toEqual([]);

    writeFileSync(join(res, 'sample-sq/songs/003.txt'), 'Kënga e tretë\n\nNjë rresht\nDy rreshta\n');
    writeFileSync(
      join(res, 'sample-sq/songbook.json'),
      JSON.stringify({ id: 'sample-sq', name: 'Libër provë', language: 'sq', version: 2 }),
    );
    expect(installBundledSongbooks(library, res)).toEqual([{ id: 'sample-sq', added: 1, skipped: 2 }]);
    expect(library.getSong(id)!.title).toBe('Edited');
    expect(library.countSongs()).toBe(4);
  });

  it('ignores a missing folder', () => {
    expect(installBundledSongbooks(library, join(dir, 'nope'))).toEqual([]);
  });
});
