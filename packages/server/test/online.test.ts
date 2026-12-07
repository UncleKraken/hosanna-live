import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HostServer } from '../src/server.js';
import { makeZip } from '../../core/test/helpers/fixtures.js';

const WAY_MAKER = readFileSync(join(__dirname, '../../core/test/fixtures/online/way-maker.cho'), 'utf8');

const ASB_ROWS = [
  {
    id: 5,
    title: 'Ti je i mirë',
    original: 'Goodness of God',
    artist: 'Adhurojmë së Bashku',
    key: 'A',
    capo: 0,
    bpm: 68,
    lyrics_guitar: '[V1]\nA        D\nTë dua Zot\n\n[CH]\nA      E\nGjithë jetën time\nTi ke qenë besnik\n',
    lyrics_piano: null,
  },
];

const LRCLIB = [
  { id: 991, trackName: 'Firm Foundation (He Won’t)', artistName: 'Maverick City', plainLyrics: 'Christ is my firm foundation\nThe rock on which I stand\n\nI’ve still got joy in chaos\nI’ve got peace that makes no sense\n\nChrist is my firm foundation\nThe rock on which I stand' },
];

let server: HostServer;
let dir: string;
let base: string;
let admin: string;
let operator: string;
const calls: string[] = [];
let networkUp = true;

async function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input);
  calls.push(url);
  if (!networkUp) throw new TypeError('fetch failed');
  const headers = new Headers(init?.headers);
  if (url.includes('/rest/v1/songs')) {
    expect(headers.get('apikey')).toBeTruthy();
    expect(url).toContain('select=');
    return Response.json(ASB_ROWS);
  }
  if (url.startsWith('https://codeload.github.com/')) {
    const zip = await makeZip({ 'open-worship-songs-main/en/popular/way-maker.cho': WAY_MAKER });
    return new Response(zip as BodyInit);
  }
  if (url.startsWith('https://lrclib.net/api/search')) {
    expect(headers.get('user-agent')).toContain('Hosanna Live');
    return Response.json(new URL(url).searchParams.get('q')!.toLowerCase().includes('firm') ? LRCLIB : []);
  }
  return new Response('nope', { status: 404 });
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'hosanna-online-'));
  server = new HostServer({ dataDir: dir, port: 0, host: '127.0.0.1', seed: false, fetch: fakeFetch as typeof fetch });
  await server.start();
  base = `http://127.0.0.1:${server.port}`;
  admin = server.auth.createSessionToken('admin', 'test');
  operator = server.auth.createSessionToken('operator', 'op');
});

afterAll(async () => {
  await server.stop();
  rmSync(dir, { recursive: true, force: true });
});

const call = (path: string, token = admin, init: RequestInit = {}) =>
  fetch(base + path, { ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...init.headers } });

describe('online song search', () => {
  it('finds Albanian songs (also by their English title), English songs with chords, and lyrics', async () => {
    const r = await (await call('/api/online/search?q=goodness%20of%20god', operator)).json();
    expect(r.status).toEqual({ asb: 'ok', ows: 'ok', lrclib: 'ok' });
    expect(r.hits[0]).toMatchObject({ source: 'asb', id: '5', title: 'Ti je i mirë', hasChords: true });
    expect(r.canBrowse).toBe(false);

    const way = await (await call('/api/online/search?q=way%20maker')).json();
    expect(way.hits[0]).toMatchObject({ source: 'ows', id: 'en/popular/way-maker.cho', hasChords: true });

    const firm = await (await call('/api/online/search?q=firm%20foundation')).json();
    expect(firm.hits).toEqual([expect.objectContaining({ source: 'lrclib', id: '991', hasChords: false })]);
  });

  it('previews, then saves once into the library', async () => {
    const prev = await (await call('/api/online/song?source=asb&id=5')).json();
    expect(prev.song.languages).toEqual(['sq']);
    expect(prev.sourceName).toBe('Adhurojmë së Bashku');
    expect(prev.duplicateOf).toBeUndefined();

    const first = await (await call('/api/online/save', operator, { method: 'POST', body: JSON.stringify({ source: 'asb', id: '5' }) })).json();
    expect(first.existing).toBe(false);
    expect(first.song.tempo).toBe(68);
    const again = await (await call('/api/online/save', operator, { method: 'POST', body: JSON.stringify({ source: 'asb', id: '5' }) })).json();
    expect(again).toMatchObject({ existing: true, song: { id: first.song.id } });

    const search = await (await call('/api/online/search?q=ti%20je')).json();
    expect(search.hits[0].inLibrary).toEqual({ id: first.song.id, title: 'Ti je i mirë' });

    const lyr = await (await call('/api/online/save', admin, { method: 'POST', body: JSON.stringify({ source: 'lrclib', id: '991' }) })).json();
    expect(lyr.song.title).toBe('Firm Foundation (He Won’t)');
  });

  it('keeps working offline from the cache', async () => {
    networkUp = false;
    const r = await (await call('/api/online/search?q=way%20maker')).json();
    expect(r.status).toMatchObject({ asb: 'ok', ows: 'ok', lrclib: 'offline' });
    expect(r.hits[0].source).toBe('ows');
    networkUp = true;
  });

  it('settings: turn sources off, admin only', async () => {
    expect((await call('/api/online/settings', operator, { method: 'PUT', body: '{}' })).status).toBe(403);
    await call('/api/online/settings', admin, { method: 'PUT', body: JSON.stringify({ lrclib: { enabled: false } }) });
    const s = await (await call('/api/online/settings')).json();
    expect(s).toMatchObject({ lrclib: { enabled: false }, asb: { enabled: true, custom: false }, info: { asb: { songs: 1 }, ows: { songs: 1 } } });
    const before = calls.length;
    const r = await (await call('/api/online/search?q=firm%20foundation')).json();
    expect(r.status.lrclib).toBe('off');
    expect(calls.slice(before).some((u) => u.includes('lrclib'))).toBe(false);
  });

  it('imports a ChordPro file downloaded in the desktop browser', async () => {
    const cho = '{title: Build My Life}\n{artist: Housefires}\n\n{comment: Verse 1}\n[G]Worthy of every song we could ever sing\n\n{comment: Chorus}\n[C]Holy, there is no one like You\n';
    const songs = await server.importDownloadedSong('build-my-life.cho', new TextEncoder().encode(cho));
    expect(songs).toEqual([expect.objectContaining({ title: 'Build My Life', existing: false })]);
    expect((await server.importDownloadedSong('build-my-life.cho', new TextEncoder().encode(cho)))[0]!.existing).toBe(true);
    expect((await call('/api/online/browse', admin, { method: 'POST', body: JSON.stringify({ site: 'worshiptogether' }) })).status).toBe(501);
  });
});
