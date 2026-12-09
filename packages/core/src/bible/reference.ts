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
  if (prefix.size > 1) return { candidates: [...prefix] };
  // Typos: "Joni", "Jhon", "Mateo", "Zbules", "Romakve".
  const fuzzy = fuzzyBooks(key);
  if (fuzzy.length === 1) return { code: fuzzy[0], candidates: fuzzy };
  return { candidates: fuzzy };
}

/** Allowed typos for a typed key of this length. */
function maxTypos(len: number): number {
  return len <= 3 ? 0 : len <= 6 ? 1 : 2;
}

/** Books whose name is within a few typos of the key (whole name or same-length prefix). */
function fuzzyBooks(key: string, tolerance = 0.005): BookCode[] {
  index ??= buildIndex();
  const max = maxTypos(key.length);
  if (!max) return [];
  // Rank by typos, then by how close the name's length is ("jhon" -> John, not Jon).
  const found = new Map<BookCode, number>();
  for (const e of index) {
    if (e.key.length < 3) continue;
    // Numbered books must keep their number: "1 jon" never becomes "2 John".
    if (/^\d/.test(key) !== /^\d/.test(e.key) || (/^\d/.test(key) && key[0] !== e.key[0])) continue;
    const whole = osa(key, e.key);
    const part = key.length < e.key.length ? osa(key, e.key.slice(0, key.length)) : Infinity;
    if (Math.min(whole, part) > max) continue;
    const d = whole <= part ? whole + Math.abs(key.length - e.key.length) / 100 : part + 0.5;
    found.set(e.code, Math.min(found.get(e.code) ?? Infinity, d));
  }
  const best = Math.min(...found.values());
  return [...found].filter(([, d]) => d <= best + tolerance).sort((a, b) => a[1] - b[1]).map(([c]) => c);
}

/** Optimal string alignment distance (Levenshtein + adjacent transpositions). */
export function osa(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 3) return Math.abs(m - n);
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => [i, ...Array<number>(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0]![j] = j;
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
    }
  return d[m]![n]!;
}

export interface BookSuggestion {
  code: BookCode;
  /** Display name in the requested language. */
  name: string;
}

/**
 * Book names to offer while the operator types, best first: exact, then
 * names starting with the text, then names a few typos away. Any language's
 * names are matched; results are shown in `lang`.
 */
export function suggestBooks(typed: string, lang = 'en', limit = 8): BookSuggestion[] {
  index ??= buildIndex();
  const key = foldCompact(typed.trim().replace(/^(i{1,3})\s+/i, (_, r: string) => `${r.length} `));
  if (!key) return [];
  const score = new Map<BookCode, number>();
  const put = (code: BookCode, s: number) => score.set(code, Math.min(score.get(code) ?? Infinity, s));
  for (const e of index) {
    if (e.key === key) put(e.code, 0);
    else if (e.key.startsWith(key)) put(e.code, 1 + BOOKS_ORDER[e.code]! / 1000);
  }
  if (score.size < limit) fuzzyBooks(key, 1).forEach((code, i) => put(code, 2 + i / 100));
  return [...score.entries()]
    .sort((a, b) => a[1] - b[1])
    .slice(0, limit)
    .map(([code]) => ({ code, name: bookName(code, lang) }));
}

const BOOKS_ORDER: Record<string, number> = Object.fromEntries(BOOK_CODES.map((c, i) => [c, i]));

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
