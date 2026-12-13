import { describe, expect, it } from 'vitest';
import { findBook, formatReference, parseReference, refToString, suggestBooks } from '../src/bible/reference.js';
import { BIBLE_TOPICS, findTopics } from '../src/bible/topics.js';
import { fold } from '../src/text/fold.js';
import { parseUsfm } from '../src/bible/usfm.js';

describe('parseReference', () => {
  it.each([
    ['jn 3 16', 'JHN 3:16'],
    ['John 3:16', 'JHN 3:16'],
    ['john 3:16-18', 'JHN 3:16-18'],
    ['Gjoni 3:16', 'JHN 3:16'],
    ['gjon 3 16', 'JHN 3:16'],
    ['rom 8:28', 'ROM 8:28'],
    ['Romakëve 8:28', 'ROM 8:28'],
    ['romakeve 8 28', 'ROM 8:28'],
    ['1 kor 13', '1CO 13'],
    ['1kor 13:4-7', '1CO 13:4-7'],
    ['1 Corinthians 13:4', '1CO 13:4'],
    ['ps 23', 'PSA 23'],
    ['Psalmet 23:1', 'PSA 23:1'],
    ['jn 3:16-4:2', 'JHN 3:16-4:2'],
    ['1 Gjonit 4:8', '1JN 4:8'],
    ['II Kings 2:11', '2KI 2:11'],
    ['Zbulesa 21:4', 'REV 21:4'],
    ['Zanafilla 1:1', 'GEN 1:1'],
    ['gen 1.1', 'GEN 1:1'],
    ['Mt 5,3', 'MAT 5:3'],
    ['jhn 1:1', 'JHN 1:1'],
  ])('%s -> %s', (input, expected) => {
    const r = parseReference(input);
    expect(r.ref && refToString(r.ref)).toBe(expected);
  });

  it('reports ambiguity instead of guessing', () => {
    const r = parseReference('j 3 16');
    expect(r.ref).toBeUndefined();
    expect(r.candidates!.length).toBeGreaterThan(1);
  });

  it('rejects garbage', () => {
    expect(parseReference('hello').ref).toBeUndefined();
    expect(parseReference('').ref).toBeUndefined();
    expect(parseReference('xyz 3:16').ref).toBeUndefined();
  });

  it('formats in the content language', () => {
    const ref = parseReference('jn 3:16')!.ref!;
    expect(formatReference(ref, 'sq')).toBe('Gjoni 3:16');
    expect(formatReference(ref, 'en')).toBe('John 3:16');
  });
});

describe('fold', () => {
  it('ignores ë and ç', () => {
    expect(fold('Këngë për Zotin, çdo ditë!')).toBe('kenge per zotin cdo dite');
  });
});

describe('parseUsfm', () => {
  it('reads chapters and verses and drops notes', () => {
    const verses = parseUsfm(`\\id JHN
\\h John
\\c 3
\\s1 Jesus and Nicodemus
\\p
\\v 16 For God so loved\\f + \\fr 3:16 \\ft note\\f* the world,
\\q1 that he gave
\\v 17 For God sent not his Son`);
    expect(verses).toEqual([
      { book: 'JHN', chapter: 3, verse: 16, text: 'For God so loved the world, that he gave' },
      { book: 'JHN', chapter: 3, verse: 17, text: 'For God sent not his Son' },
    ]);
  });
});

import { parseBibleCsv } from '../src/bible/csv.js';
describe('parseBibleCsv', () => {
  it('reads quoted CSV and maps books', () => {
    const v = parseBibleCsv('Book,Chapter,Verse,Text\nJohn,3,16,"For God so loved the world, that he gave"\nI John,4,8,God is love.\n');
    expect(v).toEqual([
      { book: 'JHN', chapter: 3, verse: 16, text: 'For God so loved the world, that he gave' },
      { book: '1JN', chapter: 4, verse: 8, text: 'God is love.' },
    ]);
  });
});

describe('typo-tolerant references and suggestions', () => {
  const sq = (s: string) => {
    const r = parseReference(s).ref;
    return r ? formatReference(r, 'sq') : undefined;
  };

  it('reads common typos and missing spaces in both languages', () => {
    expect(sq('gjoni3:16')).toBe('Gjoni 3:16');
    expect(sq('jhon 3 16')).toBe('Gjoni 3:16');
    expect(sq('Mateo 5:3')).toBe('Mateu 5:3');
    expect(sq('Romakve 8:28')).toBe('Romakëve 8:28');
    expect(sq('genisis 1:1')).toBe('Zanafilla 1:1');
    expect(sq('revelations 22:21')).toBe('Zbulesa 22:21');
    expect(sq('Isaija 53')).toBe('Isaia 53');
    expect(sq('1 jon 4:8')).toBe('1 Gjonit 4:8');
  });

  it('keeps numbered books apart and short text strict', () => {
    expect(parseReference('2 jon 1:1').ref?.book).toBe('2JN');
    expect(parseReference('xyz 3:16').ref).toBeUndefined();
  });

  it('suggests books while typing, in the operator language', () => {
    expect(suggestBooks('gj', 'sq').map((b) => b.name)).toEqual(['Gjoni', 'Zanafilla', 'Gjyqtarët']);
    expect(suggestBooks('joni', 'sq').map((b) => b.code)).toContain('JHN');
    expect(suggestBooks('mat', 'en')[0]).toEqual({ code: 'MAT', name: 'Matthew' });
  });

  it('finds topics from words in either language', () => {
    expect(findTopics('dashuri').map((t) => t.id)).toEqual(['love']);
    expect(findTopics('hope').map((t) => t.id)).toEqual(['hope']);
    expect(findTopics('shpresë').map((t) => t.id)).toEqual(['hope']);
    for (const t of BIBLE_TOPICS) for (const r of t.refs) expect(parseReference(r).ref, r).toBeDefined();
  });

  it('does not mistake common words for books', () => {
    for (const w of ['love', 'dashuri', 'paqe', 'bariu im', 'shpresa', 'zoti']) expect(findBook(w).code, w).toBeUndefined();
  });
});

describe('book names in more languages', () => {
  it.each([
    ['Giovanni 3:16', 'JHN'], ['Juan 3:16', 'JHN'], ['João 3:16', 'JHN'], ['Johannes 3:16', 'JHN'],
    ['Jean 3:16', 'JHN'], ['Ioan 3:16', 'JHN'], ['Ιωάννης 3:16', 'JHN'], ['Ιωαννης 3:16', 'JHN'],
    ['Römer 8:28', 'ROM'], ['Romani 8:28', 'ROM'], ['Ρωμαίους 8:28', 'ROM'], ['Salmi 23', 'PSA'],
    ['Apocalipsis 21:4', 'REV'], ['Offenbarung 21:4', 'REV'], ['1 Corinzi 13', '1CO'], ['Ésaïe 53', 'ISA'],
  ])('%s', (input, book) => {
    expect(parseReference(input).ref?.book).toBe(book);
  });

  it('still reads the English and Albanian short forms', () => {
    for (const [input, book] of [['jn 3 16', 'JHN'], ['rom 8:28', 'ROM'], ['Gjoni 3:16', 'JHN'], ['1 kor 13', '1CO'], ['ps 23', 'PSA'], ['gen 1', 'GEN'], ['mt 5', 'MAT'], ['heb 11', 'HEB'], ['jas 1', 'JAS']] as const) {
      expect(parseReference(input).ref?.book, input).toBe(book);
    }
  });

  it('shows names in the language asked for', () => {
    expect(formatReference({ book: 'JHN', chapter: 3, verseStart: 16 }, 'it')).toBe('Giovanni 3:16');
    expect(formatReference({ book: 'JHN', chapter: 3, verseStart: 16 }, 'el')).toBe('Ιωάννης 3:16');
  });
});
