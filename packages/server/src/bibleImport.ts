/**
 * Read an uploaded Bible file of any supported kind into verses.
 *
 * Text formats are parsed in core (`parseBible`). Here we handle what needs
 * Node: gzip and zip containers (a zip of USFM books from eBible.org, or a
 * zipped XML file), text encodings (UTF-8/16, legacy code pages declared in
 * the XML header), and OpenLP's own Bible database (SQLite).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync, inflateRawSync } from 'node:zlib';
import { BOOK_CODES, normalizeLanguage, parseBible, type ParsedBible, type UsfmVerse } from '@hosanna/core';

/** Guard against zip bombs: a full Bible is ~5-15 MB of text in any format. */
const MAX_UNPACKED = 250 * 1024 * 1024;

export class BibleImportError extends Error {}

export function readBibleUpload(data: Buffer, filename = ''): ParsedBible {
  if (data.length >= 2 && data[0] === 0x1f && data[1] === 0x8b) {
    return readBibleUpload(gunzipSync(data, { maxOutputLength: MAX_UNPACKED }), filename.replace(/\.gz$/i, ''));
  }
  if (data.subarray(0, 4).equals(Buffer.from('PK\x03\x04', 'latin1'))) return readZip(data);
  if (data.subarray(0, 16).toString('latin1') === 'SQLite format 3\0') return readSqlite(data);
  try {
    return parseBible(decodeText(data), filename);
  } catch (e) {
    if (e instanceof Error && e.message === 'unknown-bible-format') throw new BibleImportError('unknown-format');
    throw e;
  }
}

/** Decode text by BOM, then XML encoding declaration, then UTF-8 with a Windows-1252 fallback. */
export function decodeText(data: Buffer): string {
  if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) return data.subarray(3).toString('utf8');
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data.subarray(2));
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data.subarray(2));
  const declared = data.subarray(0, 200).toString('latin1').match(/^<\?xml[^>]*encoding=["']([\w.:-]+)["']/i)?.[1];
  if (declared && !/^utf-?8$/i.test(declared)) {
    try {
      return new TextDecoder(declared).decode(data);
    } catch {
      /* unknown label: fall through */
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}

// ---------------------------------------------------------------------------
// zip

interface ZipEntry {
  name: string;
  data: Buffer;
}

export function unzip(buf: Buffer): ZipEntry[] {
  // End of central directory: last 22..65557 bytes.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new BibleImportError('bad-zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out: ZipEntry[] = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new BibleImportError('bad-zip');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    total += size;
    if (total > MAX_UNPACKED) throw new BibleImportError('too-large');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + compSize);
    if (method === 0) out.push({ name, data: Buffer.from(raw) });
    else if (method === 8) out.push({ name, data: inflateRawSync(raw, { maxOutputLength: MAX_UNPACKED }) });
  }
  return out;
}

function readZip(buf: Buffer): ParsedBible {
  const entries = unzip(buf).filter((e) => !/(^|\/)(__MACOSX|\.)/.test(e.name));
  const parsed: ParsedBible[] = [];
  for (const e of entries) {
    try {
      const r = readBibleUpload(e.data, e.name);
      if (r.verses.length) parsed.push(r);
    } catch {
      /* not a Bible file (readme, license, images): skip */
    }
  }
  if (!parsed.length) throw new BibleImportError('unknown-format');
  // One book per file (USFM folders): merge. Otherwise take the fullest file.
  const usfm = parsed.filter((p) => p.format === 'usfm');
  if (usfm.length > 1) return { format: 'usfm', verses: usfm.flatMap((p) => p.verses) };
  return parsed.sort((a, b) => b.verses.length - a.verses.length)[0]!;
}

// ---------------------------------------------------------------------------
// OpenLP Bible database (.sqlite)

function readSqlite(buf: Buffer): ParsedBible {
  const dir = mkdtempSync(join(tmpdir(), 'hosanna-bible-'));
  const file = join(dir, 'import.sqlite');
  writeFileSync(file, buf);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((t) =>
        t.name.toLowerCase(),
      ),
    );
    if (!tables.has('book') || !tables.has('verse')) throw new BibleImportError('unknown-format');
    const meta: Record<string, string> = {};
    if (tables.has('metadata'))
      for (const r of db.prepare('SELECT key, value FROM metadata').all() as Array<{ key: string; value: string }>)
        meta[String(r.key).toLowerCase()] = String(r.value ?? '');
    const books = new Map<number, string>();
    for (const b of db.prepare('SELECT id, book_reference_id FROM book').all() as Array<{ id: number; book_reference_id: number }>) {
      const code = BOOK_CODES[Number(b.book_reference_id) - 1]; // OpenLP numbers books 1-66 in canonical order
      if (code) books.set(Number(b.id), code);
    }
    const verses: UsfmVerse[] = [];
    for (const v of db.prepare('SELECT book_id, chapter, verse, text FROM verse ORDER BY id').all() as Array<{
      book_id: number;
      chapter: number;
      verse: number;
      text: string;
    }>) {
      const book = books.get(Number(v.book_id));
      const text = String(v.text ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (book && text) verses.push({ book, chapter: Number(v.chapter), verse: Number(v.verse), text });
    }
    return {
      format: 'openlp',
      verses,
      name: meta['name'] || undefined,
      copyright: meta['copyright'] || undefined,
      language: normalizeLanguage(meta['language']),
    };
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
