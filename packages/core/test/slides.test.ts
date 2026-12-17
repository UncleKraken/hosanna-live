import { describe, expect, it } from 'vitest';
import { splitSizes, generateSongSlides, generateTextSlides } from '../src/slides.js';
import { importLyrics } from '../src/import/lyrics.js';

describe('splitSizes', () => {
  it.each([
    [0, 4, []],
    [1, 4, [1]],
    [4, 4, [4]],
    [5, 4, [3, 2]],
    [6, 4, [4, 2]],
    [7, 4, [4, 3]],
    [8, 4, [4, 4]],
    [9, 4, [3, 3, 3]],
    [10, 4, [4, 4, 2]],
    [6, 2, [2, 2, 2]],
  ])('splits %i lines with max %i into %j', (n, max, expected) => {
    expect(splitSizes(n, max)).toEqual(expected);
  });

  it('never leaves a single stray line when more than one line', () => {
    for (let n = 2; n <= 40; n++) {
      for (let max = 3; max <= 6; max++) {
        const sizes = splitSizes(n, max);
        expect(sizes.reduce((a, b) => a + b, 0)).toBe(n);
        expect(Math.max(...sizes)).toBeLessThanOrEqual(max);
        expect(Math.min(...sizes)).toBeGreaterThanOrEqual(2);
      }
    }
  });
});

describe('generateSongSlides', () => {
  const text = `Amazing Grace

[Verse 1]
Amazing grace how sweet the sound
That saved a wretch like me
I once was lost but now am found
Was blind but now I see

[Chorus]
My chains are gone
I've been set free

[Verse 2]
'Twas grace that taught my heart to fear
And grace my fears relieved`;

  it('follows the arrangement and re-flows with maxLines', () => {
    const { song } = importLyrics(text, { language: 'en' });
    const four = generateSongSlides(song);
    const two = generateSongSlides(song, { maxLines: 2 });
    expect(two.length).toBeGreaterThan(four.length);
    expect(four[0]!.lines.en).toEqual([
      'Amazing grace how sweet the sound',
      'That saved a wretch like me',
      'I once was lost but now am found',
      'Was blind but now I see',
    ]);
    expect(four[0]!.labelKey).toBe('section.verse');
    expect(four[0]!.labelNumber).toBe(1);
  });

  it('shows parallel translations aligned by section', () => {
    const { song } = importLyrics('[Chorus]\nTi je i mirë\nGjithmonë i mirë', { language: 'sq' });
    song.languages.push('en');
    song.sections[0]!.lines.en = ['You are good', 'Always good'];
    const slides = generateSongSlides(song, { languages: ['sq', 'en'] });
    expect(slides[0]!.languages).toEqual(['sq', 'en']);
    expect(slides[0]!.lines.en).toEqual(['You are good', 'Always good']);
  });

  it('strips chords from slide text', () => {
    const { song } = importLyrics('[Verse 1]\n[G]Amazing [C]grace\nHow [D]sweet', { language: 'en' });
    expect(generateSongSlides(song)[0]!.lines.en).toEqual(['Amazing grace', 'How sweet']);
  });
});

describe('generateTextSlides', () => {
  it('splits on blank lines', () => {
    const slides = generateTextSlides('Welcome\nMirë se vini\n\nCoffee after service');
    expect(slides).toHaveLength(2);
  });
});

describe('chords and the language on screen', () => {
  const song = {
    id: 's', version: 1, createdAt: '', updatedAt: '', title: 'Mirësia', languages: ['sq', 'en'],
    sections: [{ id: 'v', kind: 'verse', number: 1, lines: {
      sq: ['[G]Gjithë jetën [C]time', '[D]Ti ke qenë i [G]mirë'],
      en: ['All my life', 'You have been so good'],
    } }],
    arrangements: [{ id: 'a', name: 'Default', order: ['v'] }],
    defaultArrangementId: 'a',
  } as unknown as Parameters<typeof generateSongSlides>[0];

  it('keeps the chords on Albanian when Albanian is on screen', () => {
    const [s] = generateSongSlides(song, { languages: ['sq'] });
    expect(s!.chords).toEqual(['[G]Gjithë jetën [C]time', '[D]Ti ke qenë i [G]mirë']);
    expect(s!.chordsLanguage).toBeUndefined();
  });

  it('keeps the Albanian chords for musicians when only English is on screen', () => {
    const [s] = generateSongSlides(song, { languages: ['en'] });
    expect(s!.lines.en).toEqual(['All my life', 'You have been so good']);
    expect(s!.chords).toEqual(['[G]Gjithë jetën [C]time', '[D]Ti ke qenë i [G]mirë']);
    expect(s!.chordsLanguage).toBe('sq');
  });
});
