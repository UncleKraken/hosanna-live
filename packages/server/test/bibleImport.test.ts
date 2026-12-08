import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { crc32, gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HostServer } from '../src/server.js';
import { decodeText, readBibleUpload } from '../src/bibleImport.js';

let server: HostServer;
let dir: string;
let base: string;
let admin: string;

const RESOURCES = resolve(__dirname, '../../../resources');

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'hosanna-bible-test-'));
  server = new HostServer({ dataDir: dir, port: 0, host: '127.0.0.1', resourcesDir: RESOURCES });
  await server.start();
  base = `http://127.0.0.1:${server.port}`;
  admin = server.auth.createSessionToken('admin', 'test');
}, 60_000);

afterAll(async () => {
  await server.stop();
  rmSync(dir, { recursive: true, force: true });
});

const get = async (path: string) => (await fetch(base + path, { headers: { authorization: `Bearer ${admin}` } })).json();
const upload = (query: string, body: Buffer | string, token = admin) =>
  fetch(`${base}/api/bibles/import?${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${token}` },
    body,
  });

/** Minimal "stored" zip writer for tests. */
function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const nameBuf = Buffer.from(name);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

describe('bundled Bibles', () => {
  it('installs KJV and the Albanian Bible on first start', async () => {
    const bibles = await get('/api/bibles');
    const byId = Object.fromEntries(bibles.map((b: any) => [b.id, b]));
    expect(byId.KJV).toMatchObject({ language: 'en', license: 'public-domain' });
    expect(byId.ALB).toMatchObject({ name: 'Bibla e Shenjtë', language: 'sq', license: 'public-domain' });
  });

  it('looks up "Gjoni 3:16" and "John 3:16" in both Bibles', async () => {
    for (const ref of ['Gjoni 3:16', 'John 3:16', 'gj 3 16', 'jn 3:16']) {
      const r = await get(`/api/bible/lookup?ref=${encodeURIComponent(ref)}&t=ALB,KJV&lang=sq`);
      expect(r.display).toBe('Gjoni 3:16');
      expect(r.passage[0].verses[0].text).toMatch(/^Sepse Perëndia e deshi aq botën/);
      expect(r.passage[1].verses[0].text).toMatch(/^For God so loved the world/);
    }
    const en = await get(`/api/bible/lookup?ref=${encodeURIComponent('Zbulesa 22:21')}&t=ALB&lang=en`);
    expect(en.display).toBe('Revelation 22:21');
    expect(en.passage[0].verses[0].text).toBe('Hiri i Zotit Jezu Krisht qoftë me ju të gjithë. Amen.');
  });

  it('keeps a removed bundled Bible removed after a restart', async () => {
    const { BibleStore } = await import('../src/bible.js');
    const { installBundledBibles } = await import('../src/bundled.js');
    const d = mkdtempSync(join(tmpdir(), 'hosanna-bundled-'));
    const store = new BibleStore(d);
    expect(installBundledBibles(store, join(RESOURCES, 'bibles')).sort()).toEqual(['ALB', 'KJV']);
    store.remove('KJV', { forget: true });
    expect(installBundledBibles(store, join(RESOURCES, 'bibles'))).toEqual([]);
    expect(store.has('KJV')).toBe(false);
    store.close();
    rmSync(d, { recursive: true, force: true });
  }, 60_000);

  it('searches Albanian words without accents', async () => {
    const hits = await get(`/api/bible/search?t=ALB&q=${encodeURIComponent('perendia e deshi aq boten')}`);
    expect(hits[0]).toMatchObject({ book: 'JHN', chapter: 3, verse: 16 });
  });
});

describe('Bible suggestions', () => {
  const suggest = (q: string, lang = 'sq', t = 'ALB') => get(`/api/bible/suggest?q=${encodeURIComponent(q)}&lang=${lang}&t=${t}`);

  it('resolves references with typos and previews the verse', async () => {
    const r = await suggest('gjoni3 16');
    expect(r.reference).toMatchObject({ reference: 'JHN 3:16', display: 'Gjoni 3:16' });
    expect(r.reference.text).toMatch(/^Sepse Perëndia/);
  });

  it('offers books for an ambiguous name and keeps the chapter picker for a book alone', async () => {
    expect((await suggest('joni 3:16')).books.map((b: any) => b.code)).toContain('JHN');
    const book = await suggest('Gjoni');
    expect(book.books[0].code).toBe('JHN');
    expect(book.verses).toEqual([]);
  });

  it('finds verses by words, phrase first, across languages', async () => {
    expect((await suggest('perendia e deshi')).verses[0]).toMatchObject({ reference: 'JHN 3:16' });
    expect((await suggest('bariu im')).verses[0]).toMatchObject({ reference: 'PSA 23:1' });
    // English words while only the Albanian Bible is selected: found in KJV.
    expect((await suggest('the lord is my shep')).verses[0]).toMatchObject({ reference: 'PSA 23:1', translation: 'KJV' });
  });

  it('offers topics', async () => {
    const r = await suggest('dashuri');
    expect(r.topics.map((t: any) => t.name)).toEqual(['Dashuria']);
    expect(r.verses[0]).toMatchObject({ reference: 'JHN 3:16' });
    expect((await suggest('')).topics.length).toBeGreaterThan(10);
  });

  it('reports verses per chapter', async () => {
    const s = await get('/api/bible/structure?t=ALB');
    expect(s.JHN).toHaveLength(21);
    expect(s.JHN[2]).toBe(36);
    expect(s.PSA[118]).toBe(176);
  });
});

describe('Bible import', () => {
  it('imports a zip of USFM books and names the Bible', async () => {
    const body = zip({
      'readme.txt': 'not a bible',
      'GEN.usfm': '\\id GEN\n\\c 1\n\\v 1 Në fillim',
      'JHN.usfm': '\\id JHN\n\\c 3\n\\v 16 Sepse Perëndia e deshi aq botën dhe të',
    });
    const res = await upload('filename=sq-test.zip&name=Test%20Shqip', body);
    expect(res.status).toBe(200);
    const r = await res.json();
    expect(r).toMatchObject({ id: 'TS', name: 'Test Shqip', format: 'usfm', verses: 2, language: 'sq' });
    const look = await get(`/api/bible/lookup?ref=${encodeURIComponent('Gjoni 3:16')}&t=TS`);
    expect(look.passage[0].verses[0].text).toBe('Sepse Perëndia e deshi aq botën dhe të');
  });

  it('imports gzipped Zefania and never overwrites without asking', async () => {
    const xml = `<?xml version="1.0"?><XMLBIBLE><INFORMATION><title>King James</title><identifier>KJV</identifier><language>ENG</language></INFORMATION>
<BIBLEBOOK bnumber="1"><CHAPTER cnumber="1"><VERS vnumber="1">In the beginning</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>`;
    const r = await (await upload('filename=kjv.xml.gz', gzipSync(xml))).json();
    expect(r).toMatchObject({ id: 'KJV-2', abbreviation: 'KJV', format: 'zefania', language: 'en' });
    expect((await get('/api/bible/lookup?ref=John%203:16&t=KJV')).passage[0].verses).toHaveLength(1);
    expect((await fetch(`${base}/api/bibles/KJV-2`, { method: 'DELETE', headers: { authorization: `Bearer ${admin}` } })).status).toBe(200);
  });

  it('imports an OpenLP Bible database', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'openlp-'));
    const file = join(tmp, 'web.sqlite');
    const db = new DatabaseSync(file);
    db.exec(`CREATE TABLE metadata (key TEXT, value TEXT);
      CREATE TABLE book (id INTEGER PRIMARY KEY, book_reference_id INTEGER, testament_reference_id INTEGER, name TEXT);
      CREATE TABLE verse (id INTEGER PRIMARY KEY, book_id INTEGER, chapter INTEGER, verse INTEGER, text TEXT);
      INSERT INTO metadata VALUES ('name', 'World English Bible'), ('copyright', 'Public Domain');
      INSERT INTO book VALUES (7, 43, 2, 'John');
      INSERT INTO verse VALUES (1, 7, 3, 16, 'For God so loved the world');`);
    db.close();
    const r = await (await upload('filename=web.sqlite', readFileSync(file))).json();
    rmSync(tmp, { recursive: true, force: true });
    expect(r).toMatchObject({ id: 'WEB', name: 'World English Bible', format: 'openlp', verses: 1, language: 'en' });
  });

  it('rejects unknown files and non-editors', async () => {
    expect((await upload('filename=x.txt', 'hello')).status).toBe(422);
    const singer = server.auth.createSessionToken('viewer', 'phone');
    expect((await upload('filename=x.txt', 'hello', singer)).status).toBe(403);
  });
});

describe('decodeText', () => {
  it('honours BOMs and XML encoding declarations', () => {
    expect(decodeText(Buffer.from('﻿hë', 'utf16le').subarray(0))).toBe('hë');
    const latin = Buffer.from('<?xml version="1.0" encoding="ISO-8859-1"?><a>\xEB</a>', 'latin1');
    expect(decodeText(latin)).toContain('<a>ë</a>');
  });

  it('reads a plain-text upload', () => {
    expect(readBibleUpload(Buffer.from('Book,Chapter,Verse,Text\nJohn,3,16,For God')).verses).toHaveLength(1);
  });
});
