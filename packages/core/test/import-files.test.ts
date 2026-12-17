import { describe, expect, it } from 'vitest';
import { importFiles, type ImportedItem } from '../src/import/files.js';
import { buildSong, guessLanguage } from '../src/import/build.js';
import { rtfToText } from '../src/import/rtf.js';
import { parseXml, textOf, child } from '../src/import/xml.js';
import { readZip } from '../src/import/zip.js';
import { generatePresentationSlides } from '../src/slides.js';
import type { Song } from '../src/model.js';
import { designText } from '../src/design.js';
import { fontFor } from '../src/import/formats/pptxLayout.js';
import { b64, makePptx, makeZip, pb, PNG_1PX, text } from './helpers/fixtures.js';

function order(song: Song, arrangement = 0): string[] {
  const byId = new Map(song.sections.map((s) => [s.id, s]));
  return song.arrangements[arrangement]!.order.map((id) => {
    const s = byId.get(id)!;
    return s.label ?? `${s.kind}${s.number ?? ''}`;
  });
}

async function one(name: string, data: Uint8Array | string): Promise<ImportedItem> {
  const res = await importFiles([{ name, data: typeof data === 'string' ? text(data) : data }]);
  expect(res.problems).toEqual([]);
  expect(res.items).toHaveLength(1);
  return res.items[0]!;
}

function songOf(item: ImportedItem): Song {
  expect(item.kind).toBe('song');
  return (item as Extract<ImportedItem, { kind: 'song' }>).song;
}

describe('readers', () => {
  it('reads XML with entities, CDATA and namespaces', () => {
    const root = parseXml('<?xml version="1.0"?><!-- c --><a:root x="1 &amp; 2"><b>Tom &amp; Jerry &#235;</b><c><![CDATA[<raw>]]></c><d/></a:root>');
    expect(root.attrs.x).toBe('1 & 2');
    expect(textOf(child(root, 'b'))).toBe('Tom & Jerry ë');
    expect(textOf(child(root, 'c'))).toBe('<raw>');
  });

  it('turns RTF into text with paragraphs, code pages and unicode', () => {
    const rtf = "{\\rtf1\\ansi\\ansicpg1252{\\fonttbl\\f0 Arial;}{\\colortbl;\\red0\\green0\\blue0;}\\f0\\fs96 Zot i lavdish\\'ebm\\par K\\u235?ng\\u235? p\\'ebr ty\\line rreshti 3}";
    expect(rtfToText(rtf).split('\n')).toEqual(['Zot i lavdishëm', 'Këngë për ty', 'rreshti 3']);
  });

  it('reads stored and deflated ZIP entries', async () => {
    for (const store of [true, false]) {
      const zip = await makeZip({ 'a.txt': 'hello', 'dir/b.txt': 'këngë' }, store);
      const entries = readZip(zip);
      expect(entries.map((e) => e.name)).toEqual(['a.txt', 'dir/b.txt']);
      expect(new TextDecoder().decode(await entries[1]!.read())).toBe('këngë');
    }
  });
});

describe('song builder', () => {
  it('merges a chorus split over two slides and builds the order', () => {
    const v1 = ['Verse one a', 'Verse one b'];
    const c1 = ['Chorus part a'];
    const c2 = ['Chorus part b'];
    const v2 = ['Verse two a', 'Verse two b'];
    const r = buildSong({ title: 'T', parts: [v1, c1, c2, v2, c1, c2].map((lines) => ({ lines })) });
    expect(order(r.song)).toEqual(['verse1', 'chorus', 'verse2', 'chorus']);
    expect(r.song.sections.find((s) => s.kind === 'chorus')!.lines[r.song.languages[0]!]).toEqual(['Chorus part a', 'Chorus part b']);
  });

  it('generates V C V C when the chorus is written once', () => {
    const r = buildSong({ title: 'T', parts: [{ label: 'Verse 1', lines: ['a'] }, { label: 'Chorus', lines: ['c'] }, { label: 'Verse 2', lines: ['b'] }] });
    expect(r.orderSource).toBe('generated');
    expect(order(r.song)).toEqual(['verse1', 'chorus', 'verse2', 'chorus']);
  });

  it('keeps an explicit order and unknown group names', () => {
    const r = buildSong({
      title: 'T',
      parts: [{ key: 'a', label: 'Verse 1', lines: ['a'] }, { key: 'b', label: 'Chorus', lines: ['c'] }, { key: 'x', label: 'Vamp', lines: ['v'] }],
      order: ['a', 'b', 'x', 'b'],
    });
    expect(order(r.song)).toEqual(['verse1', 'chorus', 'Vamp', 'chorus']);
  });

  it('guesses Albanian and English', () => {
    expect(guessLanguage(['Ti je Zot i lavdishëm', 'Zemra ime këndon për ty'])).toBe('sq');
    expect(guessLanguage(['Amazing grace how sweet the sound', 'that saved a wretch like me'])).toBe('en');
  });
});

describe('FreeShow', () => {
  it('imports groups, child slides, chords and the active layout', async () => {
    const show = [
      'show1',
      {
        name: 'Hosana',
        category: 'song',
        settings: { activeLayout: 'L1', template: null },
        meta: { title: 'Hosana', author: 'Ana', CCLI: '1234', key: 'G' },
        slides: {
          s1: { group: 'Verse', globalGroup: 'verse', items: [{ lines: [{ text: [{ value: 'Ti je Zot' }], chords: [{ id: 'x', pos: 3, key: 'G' }] }, { text: [{ value: 'mbi gjithçka' }] }] }], children: ['s1b'] },
          s1b: { group: null, items: [{ lines: [{ text: [{ value: 'gjithmonë' }] }] }] },
          s2: { group: 'Chorus', globalGroup: 'chorus', items: [{ lines: [{ text: [{ value: 'Hosana, hosana' }] }] }] },
          s3: { group: 'Verse', globalGroup: 'verse', items: [{ lines: [{ text: [{ value: 'Dora jote' }] }] }] },
          s4: { group: 'Vamp', items: [{ lines: [{ text: [{ value: 'Lavdi' }] }] }] },
        },
        layouts: {
          L1: { name: 'Default', slides: [{ id: 's1' }, { id: 's2' }, { id: 's3' }, { id: 's2' }, { id: 's4', disabled: true }] },
          L2: { name: 'Short', slides: [{ id: 's1' }, { id: 's2' }] },
        },
        media: {},
      },
    ];
    const song = songOf(await one('Hosana.show', JSON.stringify(show)));
    expect(song.title).toBe('Hosana');
    expect(song.ccliNumber).toBe('1234');
    expect(song.key).toBe('G');
    expect(order(song)).toEqual(['verse1', 'chorus', 'verse2', 'chorus']);
    expect(song.sections[0]!.lines[song.languages[0]!]).toEqual(['Ti [G]je Zot', 'mbi gjithçka', 'gjithmonë']);
    expect(song.arrangements.map((a) => a.name)).toEqual(['Default', 'Short']);
  });
});

describe('OpenLyrics (OpenLP)', () => {
  it('imports titles, translations, chords and verse order', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<song xmlns="http://openlyrics.info/namespace/2009/song" version="0.9">
  <properties>
    <titles><title>Hiri i mahnitshëm</title><title>Amazing Grace</title></titles>
    <authors><author>John Newton</author></authors>
    <copyright>Public Domain</copyright>
    <songbooks><songbook name="Adhurojmë së bashku" entry="12"/></songbooks>
    <verseOrder>v1 c v2 c</verseOrder>
  </properties>
  <lyrics>
    <verse name="v1" lang="sq"><lines><chord root="G"/>Hiri i mahnitshëm<br/>sa ëmbël tingëllon</lines></verse>
    <verse name="v1" lang="en"><lines>Amazing grace<br/>how sweet the sound</lines></verse>
    <verse name="c" lang="sq"><lines>Lavdi, lavdi</lines></verse>
    <verse name="v2" lang="sq"><lines>Hiri më mësoi<br/>të druaj Zotin</lines></verse>
  </lyrics>
</song>`;
    const song = songOf(await one('song.xml', xml));
    expect(song.title).toBe('Hiri i mahnitshëm');
    expect(song.alternateTitles).toContain('Amazing Grace');
    expect(song.languages).toEqual(['sq', 'en']);
    expect(song.songbooks).toEqual([{ book: 'Adhurojmë së bashku', number: '12' }]);
    expect(order(song)).toEqual(['verse1', 'chorus', 'verse2', 'chorus']);
    expect(song.sections[0]!.lines.sq![0]).toBe('[G]Hiri i mahnitshëm');
    expect(song.sections[0]!.lines.en).toEqual(['Amazing grace', 'how sweet the sound']);
  });
});

describe('OpenSong', () => {
  it('reads numbered verses, chord lines and the presentation order', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<song><title>Amazing Grace</title><author>John Newton</author><ccli>22025</ccli><presentation>V1 C V2 C</presentation>
<lyrics>[V]
.G             C
1Amazing grace how sweet
2Twas grace that taught
;comment
[C]
 Praise the Lord|praise Him
</lyrics></song>`;
    const song = songOf(await one('Amazing Grace', xml));
    expect(song.ccliNumber).toBe('22025');
    expect(order(song)).toEqual(['verse1', 'chorus', 'verse2', 'chorus']);
    expect(song.sections[0]!.lines.en).toEqual(['[G]Amazing grace [C]how sweet']);
    expect(song.sections.find((s) => s.kind === 'chorus')!.lines.en).toEqual(['Praise the Lord', 'praise Him']);
  });
});

describe('SongSelect', () => {
  it('reads the .usr import file', async () => {
    const usr = '[File]\r\nType=SongSelect Import File\r\nVersion=3.0\r\n[S A7654321]\r\nTitle=Test Song\r\nAuthor=Author One | Author Two\r\nCopyright=2020 Music\r\nKeys=G\r\nFields=Verse 1/tChorus/tVerse 2\r\nWords=Line one/nLine two/tChorus one/nChorus two/tLine three/nLine four\r\n';
    const song = songOf(await one('song.usr', usr));
    expect(song.ccliNumber).toBe('7654321');
    expect(song.authors).toEqual(['Author One', 'Author Two']);
    expect(order(song)).toEqual(['verse1', 'chorus', 'verse2', 'chorus']);
  });

  it('reads lyrics text with the SongSelect footer', async () => {
    const txt = 'Great Song\n\nVerse 1\nLine one\nLine two\n\nChorus\nSing out\nSing loud\n\nVerse 2\nLine three\nLine four\n\nAuthor One, Author Two\nCCLI Song #123456\n© 2023 Some Music\nFor use solely with the SongSelect® Terms of Use. All rights reserved. www.ccli.com\nCCLI License #11111\n';
    const song = songOf(await one('Great Song.txt', txt));
    expect(song.title).toBe('Great Song');
    expect(song.ccliNumber).toBe('123456');
    expect(song.authors).toEqual(['Author One', 'Author Two']);
    expect(song.copyright).toBe('© 2023 Some Music');
    expect(order(song)).toEqual(['verse1', 'chorus', 'verse2', 'chorus']);
  });
});

describe('ChordPro', () => {
  it('reads directives, sections and chorus recalls', async () => {
    const cho = `{title: Swing Low}\n{artist: Traditional}\n{key: D}\n\n{start_of_verse: Verse 1}\nI [D]looked over Jordan\n{end_of_verse}\n\n{start_of_chorus}\nSwing [D]low, sweet [G]chariot\n{end_of_chorus}\n\n{start_of_verse: Verse 2}\nIf you get there\n{end_of_verse}\n{chorus}\n`;
    const song = songOf(await one('swing.cho', cho));
    expect(song.title).toBe('Swing Low');
    expect(song.key).toBe('D');
    expect(order(song)).toEqual(['verse1', 'chorus', 'verse2', 'chorus']);
  });
});

describe('ProPresenter', () => {
  const pro6 = (groups: Array<[string, string, string[]]>, arrangement?: string[]) => `<?xml version="1.0" encoding="utf-8"?>
<RVPresentationDocument CCLISongTitle="Ti je Zot" CCLIAuthor="Ana" CCLISongNumber="555" CCLIPublisher="Music" CCLICopyrightYear="2020" category="Song">
<array rvXMLIvarName="groups">${groups
    .map(([uuid, name, slides]) => `<RVSlideGrouping name="${name}" uuid="${uuid}"><array rvXMLIvarName="slides">${slides
      .map((s) => `<RVDisplaySlide enabled="true"><array rvXMLIvarName="displayElements"><RVTextElement><NSString rvXMLIvarName="PlainText">${b64(s)}</NSString></RVTextElement></array></RVDisplaySlide>`)
      .join('')}</array></RVSlideGrouping>`)
    .join('')}</array>
<array rvXMLIvarName="arrangements">${arrangement ? `<RVSongArrangement name="Sunday"><array rvXMLIvarName="groupIDs">${arrangement.map((a) => `<NSString>${a}</NSString>`).join('')}</array></RVSongArrangement>` : ''}</array>
</RVPresentationDocument>`;

  it('imports ProPresenter 6 groups and arrangements', async () => {
    const xml = pro6([['g1', 'Verse 1', ['Ti je Zot\nmbi gjithçka', 'zemra këndon']], ['g2', 'Chorus', ['Hosana']], ['g3', 'Verse 2', ['Dora jote']]], ['g1', 'g2', 'g3', 'g2', 'g2']);
    const item = await one('Ti je Zot.pro6', xml);
    const song = songOf(item);
    expect(item.alternative?.kind).toBe('presentation');
    expect(song.title).toBe('Ti je Zot');
    expect(song.ccliNumber).toBe('555');
    expect(song.copyright).toBe('© 2020 Music');
    expect(order(song)).toEqual(['verse1', 'chorus', 'verse2', 'chorus', 'chorus']);
    expect(song.sections[0]!.lines.sq).toEqual(['Ti je Zot', 'mbi gjithçka', 'zemra këndon']);
  });

  it('imports ProPresenter 7 (.pro) with RTF slides', async () => {
    const rtf = (s: string) => `{\\rtf1\\ansi\\ansicpg1252{\\fonttbl\\f0 Arial;}\\f0 ${s.replace(/\n/g, '\\par ')}}`;
    const uuid = (s: string) => [[1, s]] as const;
    const cue = (id: string, lines: string) => [
      [1, uuid(id)],
      [10, [[23, [[2, [[1, [[1, [[1, [[13, [[5, text(rtf(lines))]]]]]]]]]]]]]]],
    ];
    const group = (id: string, name: string, cues: string[]) => [
      [1, [[1, uuid(id)], [2, name]]],
      ...cues.map((c) => [2, uuid(c)]),
    ];
    const doc = pb([
      [3, 'Amazing Grace'],
      [11, [[1, uuid('a1')], [2, 'Default'], [3, uuid('G1')], [3, uuid('G2')], [3, uuid('G3')], [3, uuid('G2')]]],
      [12, group('G1', 'Verse 1', ['c1']) as never],
      [12, group('G2', 'Chorus', ['c2', 'c3']) as never],
      [12, group('G3', 'Verse 2', ['c4']) as never],
      [13, cue('c1', 'Amazing grace\nhow sweet the sound') as never],
      [13, cue('c2', 'My chains are gone') as never],
      [13, cue('c3', 'I have been set free') as never],
      [13, cue('c4', 'The Lord has promised\ngood to me') as never],
      [14, [[1, 'John Newton'], [3, 'Amazing Grace (My Chains Are Gone)'], [6, 4768151]]],
    ]);
    const song = songOf(await one('Amazing Grace.pro', doc));
    expect(song.title).toBe('Amazing Grace (My Chains Are Gone)');
    expect(song.ccliNumber).toBe('4768151');
    expect(song.authors).toEqual(['John Newton']);
    expect(order(song)).toEqual(['verse1', 'chorus', 'verse2', 'chorus']);
    expect(song.sections[1]!.lines.en).toEqual(['My chains are gone', 'I have been set free']);
  });
});

describe('PowerPoint', () => {
  it('reads a lyrics deck as a song, with the slides as the other choice', async () => {
    const v1 = ['Ti je Zot i lavdishëm', 'Ti je mbret mbi gjithçka'];
    const c1 = ['Hosana, hosana'];
    const c2 = ['Lavdi Zotit lart'];
    const v2 = ['Dora jote më udhëheq', 'Fjala jote më ushqen'];
    const deck = await makePptx([{ body: ['Ti je Zot'] }, ...[v1, c1, c2, v2, c1, c2].map((body) => ({ body })), { body: ['Hidden'], hidden: true }]);
    const item = await one('Ti je Zot.pptx', deck);
    const song = songOf(item);
    expect(song.title).toBe('Ti je Zot');
    expect(song.languages).toEqual(['sq']);
    expect(order(song)).toEqual(['verse1', 'chorus', 'verse2', 'chorus']);
    expect(item.alternative?.kind).toBe('presentation');
  });

  it('reads sermon slides with titles, pictures and notes as a presentation', async () => {
    const deck = await makePptx([
      { title: 'Grace that changes everything', body: ['Pastor Ardit'], notes: 'Pray first' },
      { title: '1. Grace finds us', body: ['Ephesians 2:8-9', 'Not by works'] },
      { picture: PNG_1PX },
    ]);
    const item = await one('Sermon.pptx', deck);
    expect(item.kind).toBe('presentation');
    if (item.kind !== 'presentation') return;
    expect(item.alternative).toBeUndefined();
    expect(item.render).toBe('office');
    const p = item.presentation;
    expect(p.title).toBe('Grace that changes everything');
    // Editable: the words live in text parts, placed as in PowerPoint.
    expect(p.slides.map((s) => designText(s.design))).toEqual([['Grace that changes everything', 'Pastor Ardit'], ['1. Grace finds us', 'Ephesians 2:8-9', 'Not by works'], []]);
    expect(p.slides[0]!.notes).toBe('Pray first');
    const pic = p.slides[2]!.design!.elements[0]!;
    expect(pic).toMatchObject({ kind: 'image', url: 'import:ppt/media/image3.png', x: 0, y: 0, w: 1920, h: 1080 });
    expect(item.media.map((m) => m.ref)).toEqual(['import:ppt/media/image3.png']);
  });

  it('keeps a plain deck as slides without asking song or slides', async () => {
    const deck = await makePptx([{ body: ['Welcome'] }, { body: ['Announcements'] }, { body: ['Offering'] }]);
    const item = await one('Notices.pptx', deck);
    expect(item.kind).toBe('presentation');
    if (item.kind !== 'presentation') return;
    expect(item.needsReview).toBeFalsy();
    expect(item.alternative).toBeUndefined();
  });

  it('keeps PowerPoint layout: positions, colours, fonts, shapes, transitions and entrances', async () => {
    const xml = `<p:sp><p:nvSpPr><p:cNvPr id="7" name="Box"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="1219200" y="685800"/><a:ext cx="6096000" cy="1371600"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="F2C14E"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr anchor="ctr"/><a:p><a:pPr algn="ctr"/><a:r><a:rPr sz="4000" b="1"><a:solidFill><a:srgbClr val="202020"/></a:solidFill><a:latin typeface="Georgia"/></a:rPr><a:t>He is risen</a:t></a:r></a:p></p:txBody></p:sp>`
      + `<p:sp><p:nvSpPr><p:cNvPr id="8" name="Star"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="9144000" y="3429000"/><a:ext cx="1219200" cy="1219200"/></a:xfrm><a:prstGeom prst="star5"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFD700"/></a:solidFill></p:spPr></p:sp>`;
    const timing = `<p:timing><p:tnLst><p:par><p:cTn id="1"><p:childTnLst><p:par><p:cTn id="5" presetID="2" presetClass="entr" presetSubtype="4"><p:childTnLst><p:set><p:cBhvr><p:cTn id="6" dur="700"/><p:tgtEl><p:spTgt spid="7"/></p:tgtEl></p:cBhvr></p:set></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;
    const deck = await makePptx([{ raw: xml, background: '000000', transition: '<p:transition spd="fast"><p:push/></p:transition>', timing }]);
    const item = await one('Easter.pptx', deck);
    if (item.kind !== 'presentation') throw new Error('not slides');
    const d = item.presentation.slides[0]!.design!;
    expect(d.background).toEqual({ kind: 'color', color: '#000000' });
    expect(d.transition).toEqual({ kind: 'push', ms: 500 });
    const [box, star] = d.elements;
    expect(box).toMatchObject({ kind: 'text', text: 'He is risen', x: 192, y: 108, w: 960, h: 216, font: 'serif', color: '#202020', fill: '#f2c14e', bold: true, align: 'center', valign: 'middle', size: 80 });
    expect(box!.anim).toMatchObject({ in: 'rise', durationMs: 700 });
    expect(star).toMatchObject({ kind: 'shape', shape: 'star', fill: '#ffd700' });
    expect(star!.anim.in).toBe('none');
  });

  it('maps fonts to the bundled ones', () => {
    expect(fontFor('Montserrat SemiBold')).toBe('montserrat');
    expect(fontFor('Times New Roman')).toBe('serif');
    expect(fontFor('Brush Script MT')).toBe('caveat');
    expect(fontFor('Arial')).toBe('sans');
  });

  it('turns presentation slides into live slides with pictures and notes', () => {
    const slides = generatePresentationSlides({
      id: 'p', version: 1, createdAt: '', updatedAt: '', title: 'P', tags: [],
      slides: [{ id: 'a', lines: ['Title'], notes: 'n' }, { id: 'b', lines: ['x'], image: '/media/abc.png', textOnImage: true }, { id: 'c', lines: [], image: 'http://evil/x.png' }],
    });
    expect(slides[0]!.notes).toBe('n');
    expect(slides[1]!.image).toEqual({ url: '/media/abc.png', cover: true });
    expect(slides[2]!.image).toBeUndefined();
  });
});

describe('dispatch', () => {
  it('opens ZIP archives of song files and reports unknown and closed formats', async () => {
    const zip = await makeZip({
      'songs/a.cho': '{title: A}\nLine one\nLine two',
      'songs/b.txt': 'B song\n\nVerse 1\nOne\nTwo\n\nChorus\nThree\nFour',
      'songs/cover.jpg': PNG_1PX,
      '__MACOSX/._a.cho': 'junk',
    });
    const res = await importFiles([
      { name: 'library.zip', data: zip },
      { name: 'old.ews', data: text('x') },
      { name: 'Songs.db', data: text('x') },
    ]);
    expect(res.items.map((i) => i.file)).toEqual(['library.zip/songs/a.cho', 'library.zip/songs/b.txt']);
    expect(res.problems.map((p) => [p.file, p.code, p.hint])).toEqual([
      ['old.ews', 'needs-export', 'importFiles.hint.easyworship'],
      ['Songs.db', 'needs-export', 'importFiles.hint.easyworshipBoth'],
    ]);
  });

  it('marks PDF and Keynote files for drawing into pictures', async () => {
    const res = await importFiles([
      { name: 'slides.pdf', data: text('%PDF-1.4\n...') },
      { name: 'talk.key', data: await makeZip({ 'Index/Document.iwa': 'x' }) },
    ]);
    expect(res.items.map((i) => [i.format, i.kind === 'presentation' && i.render])).toEqual([
      ['pdf', 'pdf'],
      ['keynote', 'office'],
    ]);
  });

  it('reports damaged files instead of failing the whole drop', async () => {
    const res = await importFiles([
      { name: 'broken.pptx', data: text('not a zip') },
      { name: 'ok.cho', data: text('{title: Ok}\nHello there\nfriend') },
    ]);
    expect(res.items).toHaveLength(1);
    expect(res.problems[0]).toMatchObject({ file: 'broken.pptx', code: 'damaged' });
  });
});
