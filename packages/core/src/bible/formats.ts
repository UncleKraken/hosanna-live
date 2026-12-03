/**
 * Bible file import: detect the format of a text file and read its verses.
 *
 * Supported (text formats, here in core so they also work in the browser):
 * - OSIS XML (CrossWire / SWORD exports, most open Bible projects)
 * - USFX XML (eBible.org downloads)
 * - Zefania XML (`<XMLBIBLE>`, used by many free Bible sites and apps)
 * - OpenSong XML (`<bible><b n><c n><v n>`), also read by OpenLP and FreeShow
 * - Beblia / "Holy Bible XML" (`<bible><testament><book number>...`)
 * - USFM, one or several books in one file
 * - FreeShow Bible JSON and similar JSON (books > chapters > verses)
 * - CSV / TSV: `Book,Chapter,Verse,Text`
 *
 * Binary containers (zip, gzip, OpenLP SQLite) are unpacked by the server,
 * which then hands the text to `parseBible`.
 */
import { BOOK_CODES, type BookCode } from './books.js';
import { parseBibleCsv } from './csv.js';
import { findBook } from './reference.js';
import { parseUsfm, type UsfmVerse } from './usfm.js';
import { xmlEvents } from './xml.js';

export type BibleFormat = 'osis' | 'usfx' | 'zefania' | 'opensong' | 'beblia' | 'usfm' | 'json' | 'csv' | 'openlp';

export interface ParsedBible {
  format: BibleFormat;
  verses: UsfmVerse[];
  /** Metadata found in the file, when the format carries it. */
  name?: string;
  abbreviation?: string;
  /** BCP-47 when known, e.g. "en", "sq". */
  language?: string;
  copyright?: string;
}

/** OSIS book ids in canonical (USFM) order. */
const OSIS_BOOKS = [
  'Gen', 'Exod', 'Lev', 'Num', 'Deut', 'Josh', 'Judg', 'Ruth', '1Sam', '2Sam', '1Kgs', '2Kgs', '1Chr', '2Chr',
  'Ezra', 'Neh', 'Esth', 'Job', 'Ps', 'Prov', 'Eccl', 'Song', 'Isa', 'Jer', 'Lam', 'Ezek', 'Dan', 'Hos',
  'Joel', 'Amos', 'Obad', 'Jonah', 'Mic', 'Nah', 'Hab', 'Zeph', 'Hag', 'Zech', 'Mal',
  'Matt', 'Mark', 'Luke', 'John', 'Acts', 'Rom', '1Cor', '2Cor', 'Gal', 'Eph', 'Phil', 'Col', '1Thess', '2Thess',
  '1Tim', '2Tim', 'Titus', 'Phlm', 'Heb', 'Jas', '1Pet', '2Pet', '1John', '2John', '3John', 'Jude', 'Rev',
];
const OSIS_TO_CODE: Record<string, BookCode> = Object.fromEntries(
  OSIS_BOOKS.map((id, i) => [id.toLowerCase(), BOOK_CODES[i]!]),
);

/** ISO 639-2/3 codes seen in Bible files, mapped to the BCP-47 codes the app uses. */
const LANG3: Record<string, string> = {
  eng: 'en', alb: 'sq', sqi: 'sq', als: 'sq', aln: 'sq', deu: 'de', ger: 'de', fra: 'fr', fre: 'fr', ita: 'it',
  spa: 'es', por: 'pt', ron: 'ro', rum: 'ro', ell: 'el', gre: 'el', grc: 'grc', heb: 'he', hbo: 'hbo', srp: 'sr',
  hrv: 'hr', mkd: 'mk', mac: 'mk', bul: 'bg', rus: 'ru', ukr: 'uk', pol: 'pl', ces: 'cs', cze: 'cs', slk: 'sk',
  hun: 'hu', tur: 'tr', nld: 'nl', dut: 'nl', swe: 'sv', nor: 'no', dan: 'da', fin: 'fi', lat: 'la', zho: 'zh',
  chi: 'zh', kor: 'ko', jpn: 'ja', ara: 'ar', fas: 'fa', per: 'fa', hin: 'hi', swa: 'sw', ind: 'id', vie: 'vi',
};

export function normalizeLanguage(code: string | undefined): string | undefined {
  const c = code?.trim().toLowerCase().replace('_', '-');
  if (!c) return undefined;
  if (/^[a-z]{2}(-|$)/.test(c)) return c.split('-')[0];
  return LANG3[c.slice(0, 3)] ?? undefined;
}

function clean(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ') // stray markup in JSON/CSV text
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

function int(s: string | number | undefined): number | undefined {
  if (s === undefined) return undefined;
  const n = typeof s === 'number' ? s : parseInt(String(s), 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Book from a number (1-66), a USFM/OSIS code, or a name in any language the app knows. */
function bookFrom(number: number | undefined, name: string | undefined): BookCode | undefined {
  if (number && number >= 1 && number <= 66) return BOOK_CODES[number - 1];
  if (!name) return undefined;
  const t = name.trim();
  if ((BOOK_CODES as readonly string[]).includes(t.toUpperCase())) return t.toUpperCase() as BookCode;
  return OSIS_TO_CODE[t.toLowerCase()] ?? findBook(t).code;
}

/**
 * Collect verses whose book is known by key; resolve books at the end. A file
 * with exactly 66 books and no book numbers is matched by position, so names
 * in languages the app does not know yet still import correctly.
 */
class Collector {
  private books: Array<{ key: string; number?: number; name?: string }> = [];
  private rows: Array<{ key: string; chapter: number; verse: number; text: string }> = [];

  book(key: string, number?: number, name?: string): void {
    if (!this.books.some((b) => b.key === key)) this.books.push({ key, number, name });
  }

  add(key: string, chapter: number, verse: number, text: string): void {
    const t = clean(text);
    if (t) this.rows.push({ key, chapter, verse, text: t });
  }

  verses(): UsfmVerse[] {
    const numbered = this.books.some((b) => b.number);
    const byPosition = !numbered && this.books.length === 66;
    const codes = new Map<string, BookCode | undefined>();
    this.books.forEach((b, i) => codes.set(b.key, byPosition ? BOOK_CODES[i] : bookFrom(b.number, b.name)));
    const out: UsfmVerse[] = [];
    for (const r of this.rows) {
      const book = codes.get(r.key);
      if (book) out.push({ book, chapter: r.chapter, verse: r.verse, text: r.text });
    }
    return out;
  }
}

/**
 * Guess the language of verse text when the file does not say. Only the
 * languages the app has book names for; anything else stays unknown.
 */
const COMMON_WORDS: Record<string, string[]> = {
  en: ['the', 'and', 'of', 'that', 'he', 'his', 'to', 'unto', 'shall', 'is'],
  sq: ['dhe', 'në', 'të', 'e', 'që', 'i', 'me', 'nga', 'për', 'një', 'do'],
};

export function guessBibleLanguage(verses: UsfmVerse[]): string | undefined {
  const sample = verses.filter((_, i) => i % Math.max(1, Math.floor(verses.length / 400)) === 0);
  const words = sample.flatMap((v) => v.text.toLowerCase().split(/[^\p{L}]+/u));
  let best: string | undefined;
  let bestScore = 0;
  for (const [lang, common] of Object.entries(COMMON_WORDS)) {
    const set = new Set(common);
    const score = words.filter((w) => set.has(w)).length / Math.max(1, words.length);
    if (score > bestScore) [best, bestScore] = [lang, score];
  }
  return bestScore > 0.12 ? best : undefined;
}

// ---------------------------------------------------------------------------
// Detection

function rootElement(text: string): string | undefined {
  for (const e of xmlEvents(text.slice(0, 64 * 1024))) if (e.type === 'open') return e.name;
  return undefined;
}

export function detectBibleFormat(text: string, filename = ''): BibleFormat | undefined {
  const t = text.replace(/^\uFEFF/, '').trimStart();
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  if (t.startsWith('{') || t.startsWith('[')) return 'json';
  if (t.startsWith('<')) {
    const root = rootElement(t);
    if (root === 'osis') return 'osis';
    if (root === 'usfx') return 'usfx';
    if (root === 'xmlbible' || root === 'x') return 'zefania';
    if (root === 'bible') {
      const head = t.slice(0, 64 * 1024);
      if (/<testament[\s>]/i.test(head) || /<book[\s>]/i.test(head)) return 'beblia';
      return 'opensong';
    }
    if (/<osisText|<div[^>]+type="book"/i.test(t.slice(0, 64 * 1024))) return 'osis';
    return undefined;
  }
  if (/\\id\s+[0-9A-Z]{3}/.test(t.slice(0, 4096)) || ['usfm', 'sfm', 'ptx'].includes(ext)) return 'usfm';
  const firstLine = t.split(/\r?\n/, 2).find((l) => /\d/.test(l)) ?? t.split(/\r?\n/, 1)[0] ?? '';
  if (/[,\t]\s*"?\d+"?\s*[,\t]\s*"?\d+"?\s*[,\t]/.test(firstLine) || /^[^,\t]+[,\t]chapter[,\t]verse/i.test(firstLine))
    return 'csv';
  if (['csv', 'tsv'].includes(ext)) return 'csv';
  return undefined;
}

// ---------------------------------------------------------------------------
// OSIS

/** Elements whose text is not part of the verse: notes, headings, alternate readings. */
const OSIS_SKIP = new Set(['note', 'title', 'rdg', 'reference', 'catchword', 'speaker']);
/** Book-level divisions that are not Bible text. */
const OSIS_SKIP_DIV = new Set(['colophon', 'introduction', 'preface', 'glossary', 'titlepage', 'front', 'back']);

function parseOsisId(id: string): { book: BookCode; chapter: number; verse: number } | undefined {
  // "Gen.1.1", sometimes "Bible:Gen.1.1" or "Gen.1.1-Gen.1.2" / "Gen.1.1 Gen.1.2".
  const first = id.trim().split(/[\s-]+/)[0]!.replace(/^.*:/, '');
  const [b, c, v] = first.split('.');
  const book = OSIS_TO_CODE[(b ?? '').toLowerCase()];
  const chapter = int(c);
  const verse = int(v);
  return book && chapter && verse ? { book, chapter, verse } : undefined;
}

function parseOsis(text: string): ParsedBible {
  const out: UsfmVerse[] = [];
  let current: UsfmVerse | null = null;
  let skip = 0;
  let name: string | undefined;
  let language: string | undefined;
  let abbreviation: string | undefined;
  let copyright: string | undefined;
  let inHeader = false;
  let headerField: string | null = null;
  const push = () => {
    if (current) {
      current.text = clean(current.text);
      if (current.text) out.push(current);
    }
    current = null;
  };
  for (const e of xmlEvents(text)) {
    if (e.type === 'open') {
      if (e.name === 'osistext') {
        language = normalizeLanguage(e.attrs['lang']);
        abbreviation ??= e.attrs['osisidwork'];
      }
      if (e.name === 'header') {
        inHeader = !e.selfClosing;
        continue;
      }
      if (inHeader) {
        if (!e.selfClosing && ['title', 'rights', 'language'].includes(e.name)) headerField = e.name;
        continue;
      }
      if (skip) {
        if (!e.selfClosing) skip++;
        continue;
      }
      if (e.name === 'verse') {
        if (e.attrs['eid']) {
          push();
          continue;
        }
        const id = e.attrs['osisid'] ?? e.attrs['sid'];
        push();
        const ref = id ? parseOsisId(id) : undefined;
        if (ref) current = { ...ref, text: '' };
        continue;
      }
      if (e.name === 'chapter' && e.attrs['eid']) {
        push();
        continue;
      }
      const skipDiv = e.name === 'div' && OSIS_SKIP_DIV.has(e.attrs['type'] ?? '');
      if (!e.selfClosing && (skipDiv || (OSIS_SKIP.has(e.name) && !(e.name === 'title' && e.attrs['canonical'] === 'true')))) {
        if (skipDiv) push();
        skip = 1;
        continue;
      }
      if (current) current.text += ' ';
    } else if (e.type === 'close') {
      if (inHeader) {
        if (e.name === 'header') inHeader = false;
        headerField = null;
        continue;
      }
      if (skip) {
        skip--;
        continue;
      }
      if (e.name === 'verse' || e.name === 'chapter') {
        push();
        continue;
      }
      if (current) current.text += ' ';
    } else if (inHeader) {
      const v = e.text.trim();
      if (v && headerField === 'title') name ??= v;
      else if (v && headerField === 'rights') copyright ??= v;
      else if (v && headerField === 'language') language ??= normalizeLanguage(v);
    } else if (!skip && current) {
      current.text += e.text;
    }
  }
  push();
  return { format: 'osis', verses: out, name, abbreviation, language, copyright };
}

// ---------------------------------------------------------------------------
// USFX: USFM markers as XML, verses as <v id/> ... <ve/> milestones

const USFX_SKIP = new Set(['f', 'fe', 'x', 'h', 'toc', 'id', 'ide', 's', 'd', 'rem', 'cl', 'cp', 'vp', 'ca', 'va', 'periph']);

function parseUsfx(text: string): ParsedBible {
  const out: UsfmVerse[] = [];
  let book: BookCode | undefined;
  let chapter = 0;
  let current: UsfmVerse | null = null;
  let skip = 0;
  let language: string | undefined;
  let inLang = false;
  const push = () => {
    if (current) {
      current.text = clean(current.text);
      if (current.text) out.push(current);
    }
    current = null;
  };
  for (const e of xmlEvents(text)) {
    if (e.type === 'open') {
      if (skip) {
        if (!e.selfClosing) skip++;
        continue;
      }
      if (e.name === 'languagecode') inLang = !e.selfClosing;
      else if (e.name === 'book') {
        push();
        book = bookFrom(undefined, e.attrs['id']);
        chapter = 0;
      } else if (e.name === 'c') {
        push();
        chapter = int(e.attrs['id']) ?? chapter + 1;
      } else if (e.name === 'v') {
        push();
        const verse = int(e.attrs['id']);
        if (book && chapter && verse) current = { book, chapter, verse, text: '' };
      } else if (e.name === 've') push();
      else if (USFX_SKIP.has(e.name) && !e.selfClosing) skip = 1;
      else if (current) current.text += ' ';
    } else if (e.type === 'close') {
      if (skip) skip--;
      else if (e.name === 'languagecode') inLang = false;
      else if (e.name === 'book') push();
      else if (current) current.text += ' ';
    } else if (inLang) language ??= normalizeLanguage(e.text);
    else if (!skip && current) current.text += e.text;
  }
  push();
  return { format: 'usfx', verses: out, language };
}

// ---------------------------------------------------------------------------
// Zefania, OpenSong, Beblia: nested book > chapter > verse elements

const BOOK_EL = new Set(['biblebook', 'b', 'book']);
const CHAPTER_EL = new Set(['chapter', 'c']);
const VERSE_EL = new Set(['vers', 'verse', 'v']);
const NESTED_SKIP = new Set(['note', 'caption', 'remark', 'xref', 'title', 'information', 'prolog']);

function parseNested(text: string, format: BibleFormat): ParsedBible {
  const col = new Collector();
  let bookKey = '';
  let chapter = 0;
  let verse: { n: number; text: string } | null = null;
  let skip = 0;
  let inInfo = false;
  let infoField = '';
  const info: Record<string, string> = {};
  let rootAttrs: Record<string, string> = {};
  let bookCount = 0;
  const flush = () => {
    if (verse && bookKey && chapter) col.add(bookKey, chapter, verse.n, verse.text);
    verse = null;
  };
  for (const e of xmlEvents(text)) {
    if (e.type === 'open') {
      if (e.name === 'xmlbible' || e.name === 'bible') rootAttrs = e.attrs;
      if (e.name === 'information') {
        inInfo = !e.selfClosing;
        continue;
      }
      if (inInfo) {
        infoField = e.name;
        continue;
      }
      if (skip) {
        if (!e.selfClosing) skip++;
        continue;
      }
      if (NESTED_SKIP.has(e.name) && !e.selfClosing) {
        skip = 1;
        continue;
      }
      if (BOOK_EL.has(e.name)) {
        flush();
        bookCount++;
        const a = e.attrs;
        const numAttr = a['bnumber'] ?? a['number'] ?? (/^\d+$/.test(a['n'] ?? '') ? a['n'] : undefined);
        const name = a['bname'] ?? a['name'] ?? (numAttr === a['n'] ? undefined : a['n']) ?? a['bsname'];
        bookKey = `${bookCount}:${numAttr ?? ''}:${name ?? ''}`;
        col.book(bookKey, int(numAttr), name);
        chapter = 0;
      } else if (CHAPTER_EL.has(e.name)) {
        flush();
        chapter = int(e.attrs['cnumber'] ?? e.attrs['number'] ?? e.attrs['n']) ?? chapter + 1;
      } else if (VERSE_EL.has(e.name)) {
        flush();
        const n = int(e.attrs['vnumber'] ?? e.attrs['number'] ?? e.attrs['n']);
        if (n && !e.selfClosing) verse = { n, text: '' };
      } else if (verse) {
        verse.text += ' ';
      }
    } else if (e.type === 'close') {
      if (e.name === 'information') {
        inInfo = false;
        continue;
      }
      if (inInfo) {
        infoField = '';
        continue;
      }
      if (skip) {
        skip--;
        continue;
      }
      if (VERSE_EL.has(e.name)) flush();
      else if (verse) verse.text += ' ';
    } else if (inInfo) {
      const v = e.text.trim();
      if (v && infoField && !info[infoField]) info[infoField] = v;
    } else if (!skip && verse) {
      verse.text += e.text;
    }
  }
  flush();
  return {
    format,
    verses: col.verses(),
    name: info['title'] ?? rootAttrs['biblename'] ?? rootAttrs['translation'] ?? rootAttrs['name'],
    abbreviation: info['identifier'],
    language: normalizeLanguage(info['language'] ?? rootAttrs['language'] ?? rootAttrs['lang']),
    copyright: info['rights'] ?? info['copyright'] ?? rootAttrs['copyright'],
  };
}

// ---------------------------------------------------------------------------
// JSON (FreeShow and similar)

type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined);

function parseJson(text: string): ParsedBible {
  let data = JSON.parse(text.replace(/^\uFEFF/, '')) as Json | unknown[];
  // FreeShow .fsb files are `[id, bible]`.
  if (Array.isArray(data) && data.length === 2 && typeof data[0] === 'string' && data[1] && typeof data[1] === 'object')
    data = data[1] as Json;
  const root: Json = Array.isArray(data) ? { books: data } : data;
  const meta = (root['metadata'] ?? root['meta'] ?? {}) as Json;
  const col = new Collector();
  const books = (Array.isArray(root['books']) ? root['books'] : []) as Json[];
  books.forEach((b, bi) => {
    const number = int(str(b['number'] ?? b['id'] ?? b['book']));
    const name = str(b['name'] ?? b['title']);
    const key = `${bi}`;
    col.book(key, number, name);
    const chapters = (Array.isArray(b['chapters']) ? b['chapters'] : []) as Json[];
    chapters.forEach((c, ci) => {
      const chapter = int(str(c['number'] ?? c['chapter'])) ?? ci + 1;
      const verses = (Array.isArray(c['verses']) ? c['verses'] : []) as Array<Json | string>;
      verses.forEach((v, vi) => {
        if (typeof v === 'string') col.add(key, chapter, vi + 1, v);
        else col.add(key, chapter, int(str(v['number'] ?? v['verse'])) ?? vi + 1, str(v['text'] ?? v['value']) ?? '');
      });
    });
  });
  // scrollmapper uses "translation": "KJV: King James Version".
  const translation = str(root['translation']);
  const [abbr, full] = translation?.includes(':') ? translation.split(/:\s*/, 2) : [undefined, translation];
  return {
    format: 'json',
    verses: col.verses(),
    name: str(root['name'] ?? meta['title'] ?? meta['name']) ?? full,
    abbreviation: str(meta['abbreviation'] ?? meta['short'] ?? root['abbreviation']) ?? abbr,
    language: normalizeLanguage(str(meta['language'] ?? root['language'])),
    copyright: str(meta['copyright'] ?? root['copyright']),
  };
}

// ---------------------------------------------------------------------------

function parseUsfmFile(text: string): ParsedBible {
  const parts = text.replace(/^\uFEFF/, '').split(/(?=\\id\s+[0-9A-Z]{3})/);
  const verses = parts.flatMap((p) => parseUsfm(p));
  return { format: 'usfm', verses };
}

/** Read a Bible from text. Throws when the format is not recognised. */
export function parseBible(text: string, filename = ''): ParsedBible {
  const format = detectBibleFormat(text, filename);
  switch (format) {
    case 'osis':
      return parseOsis(text);
    case 'usfx':
      return parseUsfx(text);
    case 'zefania':
    case 'opensong':
    case 'beblia':
      return parseNested(text, format);
    case 'json':
      return parseJson(text);
    case 'usfm':
      return parseUsfmFile(text);
    case 'csv': {
      // A full 66-book file is matched by book order, so book names in any language work.
      const books = new Set(text.split(/\r?\n/).slice(1).map((l) => l.split(/[,\t]/)[0]).filter(Boolean));
      return { format, verses: parseBibleCsv(text, { byOrder: books.size === 66 }) };
    }
    default:
      throw new Error('unknown-bible-format');
  }
}
