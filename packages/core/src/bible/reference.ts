/**
 * Scripture reference parser: "jn 3 16", "John 3:16-18", "Gjoni 3:16",
 * "rom 8:28", "1 kor 13", "Romakëve 8:28", "ps 23", "jn 3:16-4:2".
 *
 * Book names in every loaded language are accepted at once, so an English
 * reference works with the Albanian Bible and vice versa.
 */
import { BOOK_CODES, BOOK_NAMES, bookName, type BookCode } from './books.js';
import './book-names-intl.js';
import { foldCompact } from '../text/fold.js';

export interface ScriptureRef {
  book: BookCode;
  chapter: number;
  /** Omitted for a whole chapter. */
  verseStart?: number;
  /** Omitted for a single verse. Equal to verseStart is normalised away. */
  verseEnd?: number;
  /** For cross-chapter ranges like 3:16-4:2. */
  chapterEnd?: number;
}

export interface ParseResult {
  ref?: ScriptureRef;
  /** When the book part matched several books, e.g. "j". */
  candidates?: BookCode[];
}

interface NameEntry {
  key: string; // folded, compact
  code: BookCode;
  exact: boolean; // an official abbreviation: matched only as a whole
}

let index: NameEntry[] | null = null;

function buildIndex(): NameEntry[] {
  const entries: NameEntry[] = [];
  for (const table of Object.values(BOOK_NAMES)) {
    for (const code of BOOK_CODES) {
      const names = table[code] ?? [];
      names.forEach((n, i) => entries.push({ key: foldCompact(n), code, exact: i > 0 }));
    }
    for (const code of BOOK_CODES) entries.push({ key: code.toLowerCase(), code, exact: true });
  }
  return entries;
}

/** Find the book for a typed name. Exact name/abbreviation first, then unique prefix. */
export function findBook(typed: string): { code?: BookCode; candidates: BookCode[] } {
  index ??= buildIndex();
  // Roman numerals for numbered books: "II Kings" -> "2 Kings".
  const key = foldCompact(typed.trim().replace(/^(i{1,3})\s+/i, (_, r: string) => `${r.length} `));
  if (!key) return { candidates: [] };
  const exact = new Set(index.filter((e) => e.key === key).map((e) => e.code));
  if (exact.size === 1) return { code: [...exact][0], candidates: [...exact] };
  if (exact.size > 1) return { candidates: [...exact] };
  const prefix = new Set(index.filter((e) => e.key.startsWith(key)).map((e) => e.code));
  if (prefix.size === 1) return { code: [...prefix][0], candidates: [...prefix] };
  return { candidates: [...prefix] };
}

const REF_RE =
  /^\s*((?:[1-3]|i{1,3})?\s*\.?\s*[\p{L}][\p{L}\s.'’]*?)\s*\.?\s*(\d{1,3})(?:\s*[:.,\s]\s*(\d{1,3}))?(?:\s*[-–—]\s*(\d{1,3})(?:\s*[:.,]\s*(\d{1,3}))?)?\s*$/u;

export function parseReference(input: string): ParseResult {
  const m = input.normalize('NFC').match(REF_RE);
  if (!m) return {};
  const bookPart = m[1]!.trim();
  const found = findBook(bookPart);
  if (!found.code) return found.candidates.length ? { candidates: found.candidates } : {};
  const chapter = Number(m[2]);
  const ref: ScriptureRef = { book: found.code, chapter };
  if (m[3]) ref.verseStart = Number(m[3]);
  if (m[4]) {
    if (m[5]) {
      // 3:16-4:2
      ref.chapterEnd = Number(m[4]);
      ref.verseEnd = Number(m[5]);
      if (ref.verseStart === undefined) ref.verseStart = 1;
    } else if (ref.verseStart !== undefined) {
      ref.verseEnd = Number(m[4]);
    } else {
      // "Ps 23-24": chapter range.
      ref.chapterEnd = Number(m[4]);
    }
  }
  if (ref.chapterEnd === ref.chapter) delete ref.chapterEnd;
  if (ref.verseEnd !== undefined && ref.verseEnd === ref.verseStart && ref.chapterEnd === undefined) delete ref.verseEnd;
  if (ref.chapter < 1 || (ref.verseStart !== undefined && ref.verseStart < 1)) return {};
  return { ref };
}

/** Machine form used in plans and the API: "JHN 3:16-18". */
export function refToString(ref: ScriptureRef): string {
  let s = `${ref.book} ${ref.chapter}`;
  if (ref.verseStart !== undefined) s += `:${ref.verseStart}`;
  if (ref.chapterEnd !== undefined) s += `-${ref.chapterEnd}${ref.verseEnd !== undefined ? `:${ref.verseEnd}` : ''}`;
  else if (ref.verseEnd !== undefined) s += `-${ref.verseEnd}`;
  return s;
}

/** Human form in a language: "Gjoni 3:16-18". */
export function formatReference(ref: ScriptureRef, lang = 'en'): string {
  return refToString(ref).replace(ref.book, bookName(ref.book, lang));
}
