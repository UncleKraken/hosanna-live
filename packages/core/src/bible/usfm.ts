/**
 * Minimal USFM reader: enough to import the public-domain Bibles published as
 * USFM (eBible.org and most modern publishers). Footnotes, cross references
 * and formatting markers are dropped; words of Jesus (\wj) are kept as text.
 */
import { BOOKS } from './books.js';

export interface UsfmVerse {
  book: string;
  chapter: number;
  verse: number;
  text: string;
}

export function parseUsfm(source: string): UsfmVerse[] {
  const text = source.replace(/\r\n?/g, '\n');
  const idMatch = text.match(/\\id\s+([0-9A-Z]{3})/);
  const book = idMatch?.[1];
  if (!book || !BOOKS[book]) return [];
  const verses: UsfmVerse[] = [];
  let chapter = 0;
  let current: UsfmVerse | null = null;
  const push = () => {
    if (current) {
      current.text = cleanText(current.text);
      if (current.text) verses.push(current);
    }
    current = null;
  };
  // Remove notes entirely before tokenising.
  const body = text
    .replace(/\\f\s.*?\\f\*/gs, '')
    .replace(/\\x\s.*?\\x\*/gs, '')
    .replace(/\\fe\s.*?\\fe\*/gs, '');
  const re = /\\(c|v)\s+(\d+)[a-z]?(?:-\d+)?\s?|\\([a-z0-9]+\*?)\s?/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const append = (s: string) => {
    if (current) current.text += s;
  };
  while ((m = re.exec(body))) {
    append(body.slice(last, m.index));
    last = re.lastIndex;
    if (m[1] === 'c') {
      push();
      chapter = Number(m[2]);
    } else if (m[1] === 'v') {
      push();
      current = { book, chapter, verse: Number(m[2]), text: '' };
    } else {
      const marker = m[3]!;
      // Paragraph-level markers end the verse text with a space; headings are skipped.
      if (/^(s\d?|ms\d?|mr|r|d|sp|h|toc\d|mt\d?|imt\d?|ip|is\d?|rem|ide|sts|cl|cp|cd)$/.test(marker)) {
        push();
        const eol = body.indexOf('\n', last);
        last = re.lastIndex = eol < 0 ? body.length : eol;
        // Continue the verse after a heading inside it: rare, ignored.
      } else {
        append(' ');
      }
    }
  }
  append(body.slice(last));
  push();
  return verses;
}

function cleanText(s: string): string {
  return s
    .replace(/\|[^\\\s]*?(?=\s|$)/g, '') // word attributes: \w word|strong="H1234"\w*
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}
