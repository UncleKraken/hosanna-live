import { describe, expect, it } from 'vitest';
import { detectBibleFormat, guessBibleLanguage, parseBible, xmlEvents } from '../src/index.js';

const verse = (r: ReturnType<typeof parseBible>, book: string, chapter: number, v: number) =>
  r.verses.find((x) => x.book === book && x.chapter === chapter && x.verse === v)?.text;

describe('xmlEvents', () => {
  it('decodes entities, CDATA and attributes with ">" inside quotes', () => {
    const ev = [...xmlEvents('<?xml version="1.0"?><!-- c --><a x="1>2" y=\'&amp;\'>A &amp; B<![CDATA[<c>]]><br/></a>')];
    expect(ev[0]).toEqual({ type: 'open', name: 'a', attrs: { x: '1>2', y: '&' }, selfClosing: false });
    expect(ev[1]).toEqual({ type: 'text', text: 'A & B' });
    expect(ev[2]).toEqual({ type: 'text', text: '<c>' });
    expect(ev[3]).toMatchObject({ type: 'open', name: 'br', selfClosing: true });
  });
});

describe('OSIS', () => {
  it('reads container verses and drops notes and headings', () => {
    const r = parseBible(`<?xml version="1.0" encoding="UTF-8"?>
<osis xmlns="http://www.bibletechnologies.net/2003/OSIS/namespace"><osisText osisIDWork="KJV" xml:lang="en">
<header><work osisWork="KJV"><title>King James Version</title><rights>Public domain</rights></work></header>
<div type="book" osisID="John"><chapter osisID="John.3">
<title>Jesus and Nicodemus</title>
<verse osisID="John.3.16">For God so loved the world,<note>Gr. kosmos</note> that he gave his <w lemma="x">only begotten</w> Son</verse>
<verse osisID="John.3.17">For God sent not his Son</verse>
</chapter></div>
<div type="colophon">Written from Patmos.</div>
</osisText></osis>`);
    expect(r.format).toBe('osis');
    expect(r.name).toBe('King James Version');
    expect(r.language).toBe('en');
    expect(r.copyright).toBe('Public domain');
    expect(verse(r, 'JHN', 3, 16)).toBe('For God so loved the world, that he gave his only begotten Son');
    expect(r.verses).toHaveLength(2);
  });

  it('reads milestone verses across paragraphs', () => {
    const r = parseBible(`<osis><osisText osisIDWork="X">
<div type="book" osisID="Ps"><chapter sID="Ps.23" osisID="Ps.23"/>
<title type="psalm" canonical="true">A Psalm of David.</title>
<p><verse sID="Ps.23.1" osisID="Ps.23.1"/>The <divineName>Lord</divineName> is my shepherd;<verse eID="Ps.23.1"/>
<verse sID="Ps.23.2" osisID="Ps.23.2"/>He maketh me</p><p>to lie down<verse eID="Ps.23.2"/></p>
<chapter eID="Ps.23"/></div></osisText></osis>`);
    expect(verse(r, 'PSA', 23, 1)).toBe('The Lord is my shepherd;');
    expect(verse(r, 'PSA', 23, 2)).toBe('He maketh me to lie down');
  });
});

describe('USFX', () => {
  it('reads eBible.org USFX', () => {
    const r = parseBible(`<?xml version="1.0"?><usfx><languageCode>sqi</languageCode>
<book id="JHN"><id id="JHN">Gjoni</id><h>Gjoni</h><c id="3"/><s>Nikodemi</s><p><v id="16"/>Sepse Perëndia e deshi aq botën<f caller="+">shënim</f>, sa dha Birin e tij.<ve/></p></book></usfx>`);
    expect(r.format).toBe('usfx');
    expect(r.language).toBe('sq');
    expect(verse(r, 'JHN', 3, 16)).toBe('Sepse Perëndia e deshi aq botën, sa dha Birin e tij.');
  });
});

describe('Zefania', () => {
  it('reads book numbers, metadata and skips notes', () => {
    const r = parseBible(`<?xml version="1.0" encoding="utf-8"?>
<XMLBIBLE biblename="Test"><INFORMATION><title>American Standard Version</title><identifier>ASV</identifier><language>ENG</language></INFORMATION>
<BIBLEBOOK bnumber="43" bname="John"><CHAPTER cnumber="3"><CAPTION>Heading</CAPTION>
<VERS vnumber="16">For God so loved the world<NOTE>note</NOTE>, that he gave <STYLE css="x">his</STYLE> only begotten Son</VERS>
</CHAPTER></BIBLEBOOK></XMLBIBLE>`);
    expect(r.format).toBe('zefania');
    expect(r).toMatchObject({ name: 'American Standard Version', abbreviation: 'ASV', language: 'en' });
    expect(verse(r, 'JHN', 3, 16)).toBe('For God so loved the world, that he gave his only begotten Son');
  });
});

describe('OpenSong', () => {
  it('reads book names in English and Albanian', () => {
    const r = parseBible(`<?xml version="1.0"?><bible>
<b n="Genesis"><c n="1"><v n="1">In the beginning</v></c></b>
<b n="Gjoni"><c n="3"><v n="16">Sepse Perëndia</v></c></b>
<b n="1 Korintasve"><c n="13"><v n="4">Dashuria është e durueshme</v></c></b></bible>`);
    expect(r.format).toBe('opensong');
    expect(verse(r, 'GEN', 1, 1)).toBe('In the beginning');
    expect(verse(r, 'JHN', 3, 16)).toBe('Sepse Perëndia');
    expect(verse(r, '1CO', 13, 4)).toBe('Dashuria është e durueshme');
  });
});

describe('Beblia', () => {
  it('reads testament/book/chapter/verse numbers', () => {
    const r = parseBible(`<?xml version="1.0"?><bible translation="Albanian Test" language="sq">
<testament name="New"><book number="43"><chapter number="3"><verse number="16">Sepse Perëndia</verse></chapter></book></testament></bible>`);
    expect(r.format).toBe('beblia');
    expect(r.name).toBe('Albanian Test');
    expect(r.language).toBe('sq');
    expect(verse(r, 'JHN', 3, 16)).toBe('Sepse Perëndia');
  });
});

describe('JSON', () => {
  it('reads a FreeShow .fsb file', () => {
    const fsb = JSON.stringify([
      'abc123',
      {
        name: 'King James',
        metadata: { copyright: 'Public domain', language: 'en' },
        books: [{ number: 43, name: 'John', chapters: [{ number: 3, verses: [{ number: 16, text: 'For God <i>so</i> loved' }] }] }],
      },
    ]);
    const r = parseBible(fsb, 'kjv.fsb');
    expect(r).toMatchObject({ format: 'json', name: 'King James', copyright: 'Public domain', language: 'en' });
    expect(verse(r, 'JHN', 3, 16)).toBe('For God so loved');
  });

  it('reads scrollmapper JSON with book names', () => {
    const r = parseBible(
      JSON.stringify({
        translation: 'KJV: King James Version',
        books: [{ name: 'I John', chapters: [{ chapter: 4, verses: [{ verse: 8, chapter: 4, text: 'God is love.' }] }] }],
      }),
    );
    expect(r).toMatchObject({ name: 'King James Version', abbreviation: 'KJV' });
    expect(verse(r, '1JN', 4, 8)).toBe('God is love.');
  });
});

describe('USFM and CSV', () => {
  it('reads several USFM books from one file', () => {
    const r = parseBible('\\id GEN\n\\c 1\n\\v 1 In the beginning\n\\id JHN\n\\c 3\n\\v 16 For God so loved');
    expect(r.format).toBe('usfm');
    expect(verse(r, 'GEN', 1, 1)).toBe('In the beginning');
    expect(verse(r, 'JHN', 3, 16)).toBe('For God so loved');
  });

  it('reads CSV with Albanian book names', () => {
    const r = parseBible('Book,Chapter,Verse,Text\nGjoni,3,16,"Sepse Perëndia, e deshi"\n');
    expect(r.format).toBe('csv');
    expect(verse(r, 'JHN', 3, 16)).toBe('Sepse Perëndia, e deshi');
  });
});

describe('detection', () => {
  it('rejects unknown files', () => {
    expect(detectBibleFormat('hello world')).toBeUndefined();
    expect(() => parseBible('<html><body>x</body></html>')).toThrow('unknown-bible-format');
  });

  it('guesses English and Albanian from text', () => {
    const en = [{ book: 'JHN', chapter: 3, verse: 16, text: 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him' }];
    const sq = [{ book: 'JHN', chapter: 3, verse: 16, text: 'Sepse Perëndia e deshi aq botën, sa dha Birin e tij të vetëmlindurin, që kushdo që beson në të' }];
    expect(guessBibleLanguage(en)).toBe('en');
    expect(guessBibleLanguage(sq)).toBe('sq');
  });
});
