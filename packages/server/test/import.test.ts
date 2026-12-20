import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HostServer } from '../src/server.js';
import { findSoffice } from '../src/convert.js';
import { makePptx, PNG_1PX } from '../../core/test/helpers/fixtures.js';

let server: HostServer;
let dir: string;
let base: string;
let admin: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'hosanna-import-'));
  server = new HostServer({ dataDir: dir, port: 0, host: '127.0.0.1', seed: false });
  await server.start();
  base = `http://127.0.0.1:${server.port}`;
  admin = server.auth.createSessionToken('admin', 'test');
});

afterAll(async () => {
  await server.stop();
  rmSync(dir, { recursive: true, force: true });
});

async function upload(files: Array<[string, Uint8Array | string]>, query = '?save=auto') {
  const form = new FormData();
  for (const [name, data] of files) form.append('file', new Blob([data as BlobPart]), name);
  const res = await fetch(`${base}/api/import/files${query}`, { method: 'POST', body: form, headers: { authorization: `Bearer ${admin}` } });
  expect(res.status).toBe(200);
  return res.json() as Promise<{ items: any[]; problems: any[]; canConvert: boolean }>;
}

const get = (path: string) => fetch(base + path, { headers: { authorization: `Bearer ${admin}` } });

function easyWorshipDbs(): { songs: Uint8Array; words: Uint8Array } {
  const d = mkdtempSync(join(tmpdir(), 'ew-'));
  const songs = new DatabaseSync(join(d, 'Songs.db'));
  songs.exec('CREATE TABLE song (rowid INTEGER PRIMARY KEY, title TEXT, author TEXT, copyright TEXT, administrator TEXT, description TEXT, tags TEXT, reference_number TEXT, vendor_id INTEGER)');
  songs.prepare('INSERT INTO song (rowid, title, author, copyright, vendor_id) VALUES (?, ?, ?, ?, ?)').run(1, 'Hiri', 'Ana; Beni', '2020 Kisha', 1234567);
  songs.close();
  const words = new DatabaseSync(join(d, 'SongWords.db'));
  words.exec('CREATE TABLE word (rowid INTEGER PRIMARY KEY, song_id INTEGER, words TEXT)');
  const rtf = "{\\rtf1\\ansi\\ansicpg1252{\\fonttbl\\f0 Tahoma;}\\f0 Verse 1\\par Hiri i Zotit \\'ebsht\\'eb i madh\\par p\\'ebr ne\\par\\par Chorus\\par Lavdi, lavdi\\par Zotit lart\\par\\par Verse 2\\par Dora e tij\\par na mban\\par}";
  words.prepare('INSERT INTO word (song_id, words) VALUES (?, ?)').run(1, rtf);
  words.close();
  const out = { songs: new Uint8Array(readFileSync(join(d, 'Songs.db'))), words: new Uint8Array(readFileSync(join(d, 'SongWords.db'))) };
  rmSync(d, { recursive: true, force: true });
  return out;
}

describe('file import', () => {
  it('saves clear songs, flags duplicates and explains closed formats', async () => {
    const cho = '{title: Swing Low}\n{start_of_verse: Verse 1}\nI looked over Jordan\nand what did I see\n{end_of_verse}\n{start_of_chorus}\nSwing low, sweet chariot\n{end_of_chorus}\n{start_of_verse: Verse 2}\nIf you get there\nbefore I do\n{end_of_verse}\n';
    const first = await upload([['swing.cho', cho], ['talk.ewsx', 'x']]);
    expect(first.items).toHaveLength(1);
    expect(first.items[0]).toMatchObject({ kind: 'song', format: 'chordpro', saved: true });
    expect(first.problems).toEqual([expect.objectContaining({ file: 'talk.ewsx', code: 'needs-export', hint: 'importFiles.hint.easyworship' })]);
    const saved = await (await get(`/api/songs/${first.items[0].song.id}`)).json();
    expect(saved.title).toBe('Swing Low');

    const again = await upload([['swing.cho', cho]]);
    expect(again.items[0]).toMatchObject({ saved: false, duplicateOf: { id: saved.id, title: 'Swing Low' } });
  });

  it('imports EasyWorship 6/7 databases dropped together', async () => {
    const ew = easyWorshipDbs();
    const res = await upload([['Songs.db', ew.songs], ['SongWords.db', ew.words]]);
    expect(res.problems).toEqual([]);
    expect(res.items).toHaveLength(1);
    const { song } = res.items[0];
    expect(song.title).toBe('Hiri');
    expect(song.authors).toEqual(['Ana', 'Beni']);
    expect(song.ccliNumber).toBe('1234567');
    expect(song.languages).toEqual(['sq']);
    expect(song.sections[0].lines.sq).toEqual(['Hiri i Zotit është i madh', 'për ne']);
    expect(res.items[0].saved).toBe(true);
  });

  it('stores presentation pictures and saves slides', async () => {
    const deck = await makePptx([
      { title: 'Grace', body: ['Pastor Ardit'], notes: 'Pray first' },
      { title: '1. Grace finds us', body: ['Ephesians 2:8-9'] },
      { picture: PNG_1PX },
    ]);
    const res = await upload([['Sermon.pptx', deck]]);
    const item = res.items[0];
    expect(item.kind).toBe('presentation');
    // Editable slides: the picture is a part of the slide's design.
    const pic = item.presentation.slides[2].design.elements[0].url as string;
    expect(pic).toMatch(/^\/media\/slide-[a-f0-9]{24}\.png$/);
    // Slide pictures are not offered as backgrounds.
    expect((await (await get('/api/media')).json()).some((m: any) => m.url === pic)).toBe(false);
    expect((await fetch(base + pic)).status).toBe(200);
    // Saved straight away as editable slides; with LibreOffice an exact copy can still be drawn.
    expect(item.saved).toBe(true);
    if (res.canConvert) expect(item.render).toMatch(/\.pptx$/);

    const put = await fetch(`${base}/api/presentations/${item.presentation.id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${admin}` },
      body: JSON.stringify({ ...item.presentation, slides: [...item.presentation.slides, { lines: ['x'], image: 'http://evil/x.png' }] }),
    });
    expect(put.status).toBe(200);
    const stored = await put.json();
    expect(stored.slides).toHaveLength(4);
    expect(stored.slides[3].image).toBeUndefined();
    const list = await (await get('/api/presentations?q=grace')).json();
    expect(list.map((p: any) => p.id)).toContain(stored.id);

    // Show it live: pictures and notes travel with the slide.
    const ws = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${admin}` },
      body: JSON.stringify({ type: 'presentation.show', presentationId: stored.id, slide: 0 }),
    });
    expect(ws.status).toBe(200);
    expect(server.engine.state.live.content?.notes).toBe('Pray first');
    expect((server.engine.state.live.slides[2]!.design!.elements[0] as { url: string }).url).toBe(pic);
  });

  it('keeps PDFs for drawing and serves them back', async () => {
    const pdf = '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF';
    const res = await upload([['slides.pdf', pdf]]);
    expect(res.items[0]).toMatchObject({ kind: 'presentation', format: 'pdf', saved: false });
    const r = await get(`/api/import/render/${res.items[0].render}`);
    expect(r.headers.get('content-type')).toBe('application/pdf');
    expect(await r.text()).toBe(pdf);
    expect((await get('/api/import/render/..%2F..%2Flibrary.db')).status).toBe(404);
  });

  it.skipIf(!findSoffice())('converts PowerPoint to PDF with LibreOffice', async () => {
    const deck = await makePptx([{ title: 'Hello', body: ['World'] }]);
    const res = await upload([['Hello.pptx', deck]], '');
    const r = await get(`/api/import/render/${res.items[0].render}`);
    expect(r.status).toBe(200);
    const bytes = new Uint8Array(await r.arrayBuffer());
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe('%PDF-');
  }, 120_000);

  it('requires a paired device', async () => {
    const form = new FormData();
    form.append('file', new Blob(['x']), 'a.txt');
    expect((await fetch(`${base}/api/import/files`, { method: 'POST', body: form })).status).toBe(401);
  });
});
