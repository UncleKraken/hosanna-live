import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { asbEntries, entryToSong, lrclibHits, owsEntriesFromZip, owsEntry, searchCatalog, toHit } from '../src/online/songs.js';
import type { Song } from '../src/model.js';
import { makeZip } from './helpers/fixtures.js';

const WAY_MAKER = readFileSync(join(__dirname, 'fixtures/online/way-maker.cho'), 'utf8');

function order(song: Song): string[] {
  const byId = new Map(song.sections.map((s) => [s.id, s]));
  return song.arrangements[0]!.order.map((id) => {
    const s = byId.get(id)!;
    return s.label ?? `${s.kind}${s.number ?? ''}`;
  });
}

// As the Adhurojmë së Bashku site stores a song: chord lines, [V1]/[CH] tags,
// English under each line in brackets.
const ASB_ROW = {
  id: 42,
  title: 'Kush është si Ti',
  original: 'Who Is Like You',
  artist: 'Adhurojmë së Bashku',
  key: 'G',
  capo: 2,
  lyrics_guitar: [
    '[INTRO]',
    'Em  C  G  D',
    '',
    '[V1]',
    'Em        C',
    'Kush është si Ti?',
    '(Who is like You?)',
    'G         D',
    'Askush në tokë',
    '(No one on earth)',
    '',
    '[CH]',
    'G  D  Em  C',
    "T'lavdëroj Adonai",
    '(I praise You Adonai)',
    '',
    '[V2]',
    'Em        C',
    'Ti je Mbreti im',
    '(You are my King)',
    '',
    '[INST]',
    'Em C G D',
  ].join('\n'),
};

describe('Adhurojmë së Bashku', () => {
  const [entry] = asbEntries([ASB_ROW, { id: 7, title: '', lyrics_guitar: 'x' }]);

  it('turns rows into searchable entries', () => {
    expect(entry).toMatchObject({ source: 'asb', id: '42', title: 'Kush është si Ti', key: 'G', language: 'sq', hasChords: true });
    expect(entry!.firstLine).toBe('Kush është si Ti?');
    expect(toHit(entry!)).not.toHaveProperty('text');
  });

  it('finds songs without typing the Albanian letters, and by the English title', () => {
    expect(searchCatalog([entry!], 'kush eshte')[0]?.id).toBe('42');
    expect(searchCatalog([entry!], 'who is like')[0]?.id).toBe('42');
    expect(searchCatalog([entry!], 'adonai')[0]?.id).toBe('42');
    expect(searchCatalog([entry!], 'hallelujah')).toEqual([]);
  });

  it('builds a bilingual, arranged song with chords', () => {
    const { song } = entryToSong(entry!);
    expect(song.title).toBe('Kush është si Ti');
    expect(song.alternateTitles).toContain('Who Is Like You');
    expect(song.languages).toEqual(['sq', 'en']);
    expect(song.key).toBe('G');
    expect(song.notes).toContain('Capo 2');
    expect(song.tags).toContain('online:asb');
    const v1 = song.sections.find((s) => s.kind === 'verse' && s.number === 1)!;
    expect(v1.lines.sq![0]).toBe('[Em]Kush është[C] si Ti?');
    expect(v1.lines.en![0]).toBe('Who is like You?');
    // Chord-only parts are not projected; the chorus comes back after each verse.
    expect(order(song)).toEqual(['verse1', 'chorus', 'verse2', 'chorus']);
  });

  it('reads hand-typed tags: a space before the number, a bare [V]', () => {
    const text = ['[V]', 'Rreshti i parë', '[CH]', 'Refreni ynë', '[V]', 'Rreshti i dytë', '[BR 1]', 'Ura e parë', '[BR2]', 'Ura e dytë'].join('\n');
    const [e] = asbEntries([{ id: 1, title: 'Kënga', lyrics_piano: text }]);
    const { song } = entryToSong(e!);
    const parts = song.sections.map((s) => `${s.kind}${s.number ?? ''}:${s.lines.sq![0]}`);
    expect(parts).toEqual(['verse1:Rreshti i parë', 'chorus:Refreni ynë', 'verse2:Rreshti i dytë', 'bridge:Ura e parë', 'bridge2:Ura e dytë']);
  });

  it('reads slash chords typed loosely and reuses a translation for a repeated line', () => {
    const text = [
      '[V1]', 'C/A        Am/F#m', 'Këndoj haleluja', '(I raise a hallelujah)',
      'D /F#     ( C D )', 'Zemra ime', '(My heart',
      '[CH]', 'Esus4/E7', 'Këndoj haleluja', 'Fjala jote', '(Your word)',
    ].join('\n');
    const [e] = asbEntries([{ id: 1, title: 'Kënga', lyrics_guitar: text }]);
    const { song } = entryToSong(e!);
    expect(song.sections[0]!.lines.sq).toEqual(['[C/A]Këndoj hale[Am/F#m]luja', '[D/F#]Zemra ime[C][D]']);
    expect(song.sections[0]!.lines.en).toEqual(['I raise a hallelujah', 'My heart']);
    expect(song.sections[1]!.lines.en).toEqual(['I raise a hallelujah', 'Your word']);
  });

  it('drops the brackets the site puts around English titles', () => {
    const [e] = asbEntries([{ ...ASB_ROW, original: '( He is Jehovah )' }]);
    expect(entryToSong(e!).song.alternateTitles).toContain('He is Jehovah');
    expect(searchCatalog([e!], 'he is jehovah')[0]?.id).toBe('42');
  });
});

describe('Open Worship Songs', () => {
  it('reads the collection zip', async () => {
    const zip = await makeZip({
      'open-worship-songs-main/en/popular/way-maker.cho': WAY_MAKER,
      'open-worship-songs-main/es/himnos/a.cho': '{title: A Cristo coronad}\n{key: G}\n\n{comment: Verso 1}\n[C]A Cristo coron[F]ad,\n',
      'open-worship-songs-main/README.md': '# hi',
    });
    const entries = await owsEntriesFromZip(zip);
    expect(entries.map((e) => e.id).sort()).toEqual(['en/popular/way-maker.cho', 'es/himnos/a.cho']);
    const es = entries.find((e) => e.language === 'es')!;
    expect(es).toMatchObject({ title: 'A Cristo coronad', key: 'G', kind: 'hymn', hasChords: true });
  });

  it('builds Way Maker with its parts and chords', () => {
    const entry = owsEntry('en/popular/way-maker.cho', WAY_MAKER)!;
    expect(entry).toMatchObject({ title: 'Way maker', artist: 'Osinachi Kalu Okoro', language: 'en', kind: 'popular' });
    expect(searchCatalog([entry], 'miracle worker')[0]?.title).toBe('Way maker');
    const { song } = entryToSong(entry);
    expect(song.sections.some((s) => s.kind === 'chorus')).toBe(true);
    expect(song.sections[0]!.lines.en?.[0] ?? Object.values(song.sections[0]!.lines)[0]![0]).toContain('[A]');
    expect(song.tags).toContain('online:ows');
  });
});

describe('LRCLIB', () => {
  const items = [
    { id: 1, trackName: 'Goodness of God', artistName: 'Bethel Music', plainLyrics: 'I love You Lord\nOh Your mercy never fails me\n\nAll my life You have been faithful\nAll my life You have been so so good\n\nAll my life You have been faithful\nAll my life You have been so so good' },
    { id: 2, trackName: 'Goodness of God', artistName: 'Bethel Music', albumName: 'Live', plainLyrics: 'dup' },
    { id: 3, trackName: 'Instrumental', instrumental: true, plainLyrics: '' },
  ];

  it('keeps one result per song and skips instrumentals', () => {
    const hits = lrclibHits(items);
    expect(hits.map((h) => h.id)).toEqual(['1']);
    expect(hits[0]).toMatchObject({ source: 'lrclib', hasChords: false, language: 'en', firstLine: 'I love You Lord' });
  });

  it('splits plain lyrics into an arranged song', () => {
    const { song } = entryToSong(lrclibHits(items)[0]!);
    expect(song.title).toBe('Goodness of God');
    expect(song.authors).toEqual(['Bethel Music']);
    expect(song.sections.some((s) => s.kind === 'chorus')).toBe(true);
  });
});
