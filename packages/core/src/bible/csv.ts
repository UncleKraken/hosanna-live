/**
 * Simple CSV/TSV Bible reader: `Book,Chapter,Verse,Text`. Books are matched
 * by name (any language this app knows, or a USFM code) or, for files with
 * book names in an unknown form, by position in the standard book order.
 */
import { BOOK_CODES } from './books.js';
import { findBook } from './reference.js';
import type { UsfmVerse } from './usfm.js';

export function parseCsvRows(text: string, delimiter = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

export function parseBibleCsv(text: string, opts: { byOrder?: boolean; delimiter?: string } = {}): UsfmVerse[] {
  const rows = parseCsvRows(text.replace(/^﻿/, ''), opts.delimiter ?? (text.includes('\t') ? '\t' : ','));
  if (rows[0] && !/^\d+$/.test(rows[0][1] ?? '')) rows.shift(); // header
  const order: string[] = [];
  const verses: UsfmVerse[] = [];
  for (const r of rows) {
    const [bookName, ch, vs, ...rest] = r;
    if (!bookName || !ch || !vs) continue;
    if (!order.includes(bookName)) order.push(bookName);
    const code = opts.byOrder ? BOOK_CODES[order.indexOf(bookName)] : findBook(bookName).code;
    if (!code) continue;
    verses.push({ book: code, chapter: Number(ch), verse: Number(vs), text: rest.join(',').trim() });
  }
  return verses;
}
