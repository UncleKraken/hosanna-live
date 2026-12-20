import { describe, expect, it } from 'vitest';
import { importLyrics, mergeChords, parseLabel } from '../src/import/lyrics.js';
import type { Song } from '../src/model.js';

function orderLabels(song: Song, arrangement = 0): string[] {
  const byId = new Map(song.sections.map((s) => [s.id, s]));
  return song.arrangements[arrangement]!.order.map((id) => {
    const s = byId.get(id)!;
    const short = { verse: 'V', chorus: 'C', bridge: 'B', prechorus: 'P', tag: 'T', intro: 'I', outro: 'O', ending: 'E', other: 'X' }[s.kind];
    return `${short}${s.number ?? ''}`;
  });
}

describe('parseLabel', () => {
  it.each([
    ['[Verse 1]', 'verse', 1],
    ['Verse 2:', 'verse', 2],
    ['V3', 'verse', 3],
    ['Strofa 1', 'verse', 1],
    ['Strofë 2', 'verse', 2],
    ['Refren', 'chorus', undefined],
    ['Refreni:', 'chorus', undefined],
    ['(Chorus)', 'chorus', undefined],
    ['[C]', 'chorus', undefined],
    ['Ura', 'bridge', undefined],
    ['Bridge', 'bridge', undefined],
    ['Pre-Chorus', 'prechorus', undefined],
    ['Para-refren', 'prechorus', undefined],
    ['Fund', 'ending', undefined],
  ])('%s -> %s %s', (input, kind, number) => {
    expect(parseLabel(input)).toMatchObject({ kind, number });
  });

  it('reads repeat counts', () => {
    expect(parseLabel('Chorus x2')).toMatchObject({ kind: 'chorus', repeat: 2 });
    expect(parseLabel('(Refren 2 herë)')).toMatchObject({ kind: 'chorus', repeat: 2 });
    expect(parseLabel('(2x Refren)')).toBeNull(); // unusual form: not a label, treated as text
  });

  it('does not treat lyrics as labels', () => {
    expect(parseLabel('Verse of my heart')).toBeNull();
    expect(parseLabel('Ura e shpresës')).toBeNull();
    expect(parseLabel('C')).toBeNull(); // a bare C is a chord, not a label
  });
});

describe('importLyrics', () => {
  it('uses labels and keeps a complete source order', () => {
    const r = importLyrics(
      `Ti Je i Mirë

Strofa 1
Ti je i mirë, o Zot
Dashuria jote s'mbaron

Refren
Hallelujah, Hallelujah
Ti je i mirë

Strofa 2
Besnik je çdo ditë
Në çdo stuhi je me mua

Refren`,
      { language: 'sq' },
    );
    expect(r.song.title).toBe('Ti Je i Mirë');
    expect(orderLabels(r.song)).toEqual(['V1', 'C', 'V2', 'C']);
    expect(r.orderSource).toBe('source');
    expect(r.needsReview).toBe(false);
  });

  it('builds the usual order when the chorus is written only once', () => {
    const r = importLyrics(
      `[Verse 1]
Line a
Line b

[Chorus]
Chorus a
Chorus b

[Verse 2]
Line c
Line d

[Bridge]
Bridge a
Bridge b`,
      { language: 'en' },
    );
    expect(orderLabels(r.song)).toEqual(['V1', 'C', 'V2', 'C', 'B', 'C', 'C']);
    expect(r.orderSource).toBe('generated');
    expect(orderLabels(r.song, 1)).toEqual(['V1', 'C', 'C']);
  });

  it('finds the chorus as the repeated block when nothing is labelled', () => {
    const r = importLyrics(
      `First verse line one
First verse line two

We lift your name
We lift your name on high

Second verse line one
Second verse line two

We lift your name
We lift your name on high`,
      { language: 'en' },
    );
    expect(orderLabels(r.song)).toEqual(['V1', 'C', 'V2', 'C']);
    expect(r.song.sections).toHaveLength(3);
    expect(r.needsReview).toBe(false);
  });

  it('flags unstructured text for review', () => {
    const r = importLyrics(`One line
Two line

Three line
Four line

Five line
Six line`);
    expect(r.issues.map((i) => i.code)).toContain('no-structure');
    expect(r.needsReview).toBe(true);
  });

  it('expands "Chorus x2" into repeats', () => {
    const r = importLyrics(`[Verse 1]\nLine one\nLine two\n\n[Chorus]\nSing it out\nSing it loud\n\nChorus x2`, { language: 'en' });
    expect(orderLabels(r.song)).toEqual(['V1', 'C', 'C', 'C']);
  });

  it('pulls copyright, CCLI and authors out of the lyrics', () => {
    const r = importLyrics(
      `How Great

[Verse 1]
Line one here
Line two here

Words and Music by Jane Doe, John Roe
© 2010 Example Music
CCLI Song # 1234567`,
      { language: 'en' },
    );
    expect(r.song.copyright).toBe('© 2010 Example Music');
    expect(r.song.ccliNumber).toBe('1234567');
    expect(r.song.authors).toEqual(['Jane Doe', 'John Roe']);
    expect(r.song.sections).toHaveLength(1);
  });

  it('reads a songbook number in the title', () => {
    const r = importLyrics(`123. Adhurojmë\n\nStrofa 1\nRresht një\nRresht dy`, {
      language: 'sq',
      songbook: 'Adhurojmë së bashku',
    });
    expect(r.song.title).toBe('Adhurojmë');
    expect(r.song.songbooks).toEqual([{ book: 'Adhurojmë së bashku', number: '123' }]);
  });

  it('treats numbered stanzas as verses', () => {
    const r = importLyrics(`1. Line a\nLine b\n\n2. Line c\nLine d`, { language: 'en' });
    expect(orderLabels(r.song)).toEqual(['V1', 'V2']);
    expect(r.song.sections[0]!.lines.en![0]).toBe('Line a');
  });

  it('merges chord lines into ChordPro and removes page clutter', () => {
    const r = importLyrics(
      `[Verse 1]
G       C
Amazing grace
D         G
How sweet the sound

2
www.example.com`,
      { language: 'en' },
    );
    expect(r.song.sections[0]!.lines.en).toEqual(['[G]Amazing [C]grace', '[D]How sweet [G]the sound']);
  });

  it('repairs broken Albanian encoding', () => {
    const r = importLyrics('[Verse 1]\nTi je Zoti i gÃ«zimit\nPÃ«r ty kÃ«ndoj', { language: 'sq' });
    expect(r.song.sections[0]!.lines.sq).toEqual(['Ti je Zoti i gëzimit', 'Për ty këndoj']);
  });
});

describe('mergeChords', () => {
  it('places chords at their columns', () => {
    expect(mergeChords('G    C', 'Hello world')).toBe('[G]Hello[C] world');
  });
  it('appends chords past the end of the lyric', () => {
    expect(mergeChords('A       E', 'Yes')).toBe('[A]Yes[E]');
  });
});
