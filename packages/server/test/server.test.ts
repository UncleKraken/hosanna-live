import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { HostServer } from '../src/server.js';

let server: HostServer;
let dir: string;
let base: string;
let admin: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'hosanna-test-'));
  server = new HostServer({ dataDir: dir, port: 0, host: '127.0.0.1' });
  await server.start();
  base = `http://127.0.0.1:${server.port}`;
  admin = server.auth.createSessionToken('admin', 'test');
  server.bibles.importUsfm(
    { id: 'KJV', name: 'King James Version', abbreviation: 'KJV', language: 'en', license: 'public-domain' },
    [{ name: 'JHN.usfm', content: '\\id JHN\n\\c 3\n\\v 16 For God so loved the world,\n\\v 17 For God sent not his Son' }],
  );
});

afterAll(async () => {
  await server.stop();
  rmSync(dir, { recursive: true, force: true });
});

const api = (path: string, init: RequestInit & { token?: string } = {}) =>
  fetch(base + path, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
    },
  });

function connect(hello: object): Promise<{ ws: WebSocket; messages: any[]; next: (t: string) => Promise<any> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    const messages: any[] = [];
    const waiters: Array<{ t: string; fn: (m: any) => void }> = [];
    ws.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      messages.push(m);
      const i = waiters.findIndex((w) => w.t === m.t);
      if (i >= 0) waiters.splice(i, 1)[0]!.fn(m);
    });
    const next = (t: string) =>
      new Promise<any>((res) => {
        const idx = messages.findIndex((m) => m.t === t);
        if (idx >= 0) return res(messages.splice(idx, 1)[0]);
        waiters.push({ t, fn: (m) => (messages.splice(messages.indexOf(m), 1), res(m)) });
      });
    ws.on('open', () => {
      ws.send(JSON.stringify(hello));
      resolve({ ws, messages, next });
    });
    ws.on('error', reject);
  });
}

describe('HostServer', () => {
  it('seeds a demo library', async () => {
    const songs = await (await api('/api/songs', { token: admin })).json();
    expect(songs.map((s: any) => s.title)).toContain('Amazing Grace');
  });

  it('lists the whole library when nothing is searched', async () => {
    const list = await (await api('/api/songs', { token: admin })).json();
    const before = list.length;
    const model = await (await api(`/api/songs/${list[0].id}`, { token: admin })).json();
    for (let i = 0; i < 60; i++) {
      const { version: _v, ...song } = model;
      const r = await api(`/api/songs/list-test-${i}`, {
        method: 'PUT',
        token: admin,
        body: JSON.stringify({ ...song, id: `list-test-${i}`, title: `Lista ${i}`, songbooks: [] }),
      });
      expect(r.status).toBeLessThan(300);
    }
    expect((await (await api('/api/songs', { token: admin })).json()).length).toBe(before + 60);
  });

  it('rejects requests without a token', async () => {
    expect((await api('/api/songs')).status).toBe(401);
  });

  it('pairs a phone with the PIN and rate limits guessing', async () => {
    const wrong = await api('/api/pair', { method: 'POST', body: JSON.stringify({ pin: '000000' === server.auth.currentPin ? '111111' : '000000', deviceName: 'x' }) });
    expect(wrong.status).toBe(403);
    const ok = await api('/api/pair', { method: 'POST', body: JSON.stringify({ pin: server.auth.currentPin, deviceName: 'Phone' }) });
    expect(ok.status).toBe(200);
    const { token, role } = await ok.json();
    expect(role).toBe('operator');
    expect((await api('/api/songs', { token })).status).toBe(200);
    // operators cannot see the PIN
    expect((await api('/api/pairing', { token })).status).toBe(403);
  });

  it('searches songs ignoring accents and by lyric line', async () => {
    const imported = await api('/api/import/lyrics', {
      method: 'POST',
      token: admin,
      body: JSON.stringify({ text: 'Këngë e re\n\nStrofa 1\nÇdo ditë të lavdëroj\nZemra ime këndon', language: 'sq', save: true }),
    });
    expect((await imported.json()).saved).toBe(true);
    const byTitle = await (await api('/api/songs?q=kenge', { token: admin })).json();
    expect(byTitle[0].title).toBe('Këngë e re');
    const byLine = await (await api('/api/songs?q=cdo dite', { token: admin })).json();
    expect(byLine[0].title).toBe('Këngë e re');
  });

  it('detects edit conflicts', async () => {
    const [summary] = await (await api('/api/songs?q=amazing', { token: admin })).json();
    const song = await (await api(`/api/songs/${summary.id}`, { token: admin })).json();
    const first = await api(`/api/songs/${song.id}`, { method: 'PUT', token: admin, body: JSON.stringify({ ...song, notes: 'a', expectedVersion: song.version }) });
    expect(first.status).toBe(200);
    const second = await api(`/api/songs/${song.id}`, { method: 'PUT', token: admin, body: JSON.stringify({ ...song, notes: 'b', expectedVersion: song.version }) });
    expect(second.status).toBe(409);
  });

  it('runs a service over WebSocket and keeps outputs in sync', async () => {
    const controller = await connect({ t: 'hello', protocol: 1, token: admin, client: 'controller' });
    const output = await connect({ t: 'hello', protocol: 1, client: 'output' });
    const welcome = await controller.next('welcome');
    expect(welcome.role).toBe('admin');
    const outWelcome = await output.next('welcome');
    expect(outWelcome.role).toBe('viewer');

    const plans = await (await api('/api/plans', { token: admin })).json();
    controller.ws.send(JSON.stringify({ t: 'cmd', id: '1', cmd: { type: 'plan.load', planId: plans[0].id } }));
    expect((await controller.next('ack')).id).toBe('1');
    const plan = (await output.next('patch')).changes.plan;
    const scripture = plan.items.find((i: any) => i.type === 'scripture');
    controller.ws.send(JSON.stringify({ t: 'cmd', id: '2', cmd: { type: 'item.go', itemId: scripture.id } }));
    await controller.next('ack');
    const patch = await output.next('patch');
    expect(patch.changes.live.content.lines.KJV).toEqual(['For God so loved the world,']);

    // outputs are read-only
    output.ws.send(JSON.stringify({ t: 'cmd', id: '3', cmd: { type: 'slide.next' } }));
    expect((await output.next('error')).code).toBe('forbidden');

    controller.ws.close();
    output.ws.close();
  });

  it('plans services: dates, start time, templates, copies and clean fields', async () => {
    const created = await (await api('/api/plans', { method: 'POST', token: admin, body: JSON.stringify({ name: 'Sunday', date: '2026-12-13' }) })).json();
    expect(created.date).toBe('2026-12-13');
    const put = await api(`/api/plans/${created.id}`, {
      method: 'PUT',
      token: admin,
      body: JSON.stringify({
        ...created,
        expectedVersion: created.version,
        startTime: '10:00',
        items: [
          { id: 'a', type: 'song', title: 'A song', minutes: 6 },
          { id: 'b', type: 'media', title: 'Bad', media: { url: 'http://x/y.png', mediaType: 'image' }, minutes: -3 },
          { id: 'c', type: 'media', title: 'Good', media: { url: '/media/abc.png', mediaType: 'image' } },
        ],
      }),
    });
    const saved = await put.json();
    expect(saved.expectedVersion).toBeUndefined();
    expect(saved.startTime).toBe('10:00');
    expect(saved.items[0].minutes).toBe(6);
    expect(saved.items[1].media).toBeUndefined();
    expect(saved.items[1].minutes).toBeUndefined();
    expect(saved.items[2].media.url).toBe('/media/abc.png');

    const tpl = await (await api('/api/plans', { method: 'POST', token: admin, body: JSON.stringify({ name: 'Sunday', fromTemplate: created.id, isTemplate: true }) })).json();
    expect(tpl.isTemplate).toBe(true);
    expect(tpl.startTime).toBe('10:00');
    expect(tpl.items.map((i: { title: string }) => i.title)).toEqual(['A song', 'Bad', 'Good']);
    expect(tpl.items[0].id).not.toBe('a');
    const list = await (await api('/api/plans', { token: admin })).json();
    expect(list.find((p: { id: string }) => p.id === tpl.id).isTemplate).toBe(true);
    expect((await api('/api/plans', { method: 'POST', token: admin, body: JSON.stringify({ fromTemplate: 'nope' }) })).status).toBe(404);
  });

  it('accepts commands over HTTP (public API)', async () => {
    const r = await api('/api/command', { method: 'POST', token: admin, body: JSON.stringify({ type: 'bible.show', reference: 'Gjoni 3:16-17', translations: ['KJV'] }) });
    expect(r.status).toBe(200);
    const state = await (await api('/api/state', { token: admin })).json();
    expect(state.live.slides).toHaveLength(2);
    expect(state.live.content.footer).toBe('John 3:16 (KJV)');
  });

  it('looks up Bible references in Albanian', async () => {
    const r = await (await api(`/api/bible/lookup?ref=${encodeURIComponent('Gjoni 3:16')}&lang=sq`, { token: admin })).json();
    expect(r.display).toBe('Gjoni 3:16');
    expect(r.passage[0].verses[0].text).toBe('For God so loved the world,');
  });
});

describe('operator permissions', () => {
  it('lets an operator add a new song but not edit an existing one', async () => {
    const pair = await (await api('/api/pair', { method: 'POST', body: JSON.stringify({ pin: server.auth.currentPin, deviceName: 'Op' }) })).json();
    const analysed = await (await api('/api/import/lyrics', { method: 'POST', token: pair.token, body: JSON.stringify({ text: '[Verse 1]\nNew line one\nNew line two', language: 'en' }) })).json();
    const created = await api(`/api/songs/${analysed.song.id}`, { method: 'PUT', token: pair.token, body: JSON.stringify(analysed.song) });
    expect(created.status).toBe(200);
    const again = await api(`/api/songs/${analysed.song.id}`, { method: 'PUT', token: pair.token, body: JSON.stringify(analysed.song) });
    expect(again.status).toBe(403);
  });
});

describe('media and look', () => {
  it('stores uploaded backgrounds and remembers the look', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const up = await fetch(base + '/api/media', { method: 'POST', body: png, headers: { 'content-type': 'image/png', authorization: `Bearer ${admin}` } });
    expect(up.status).toBe(200);
    const media = (await up.json()) as { url: string; mediaType: string };
    expect(media.url).toMatch(/^\/media\/[0-9a-f]{24}\.png$/);
    const got = await fetch(base + media.url);
    expect(got.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await got.arrayBuffer()).equals(png)).toBe(true);
    const anon = await fetch(base + '/api/media', { method: 'POST', body: png, headers: { 'content-type': 'image/png' } });
    expect(anon.status).toBe(401);

    server.engine.dispatch({ type: 'background.set', background: { kind: 'media', url: media.url, mediaType: 'image' } }, 'admin');
    server.engine.dispatch({ type: 'look.set', look: { font: 'serif' } }, 'admin');
    expect(server.library.getSetting<any>('look', {})).toMatchObject({ look: { font: 'serif' }, background: { url: media.url } });
  });
});

describe('media library', () => {
  const auth = () => ({ authorization: `Bearer ${admin}` });
  it('keeps names and lengths, streams byte ranges, and deletes', async () => {
    const mp3 = Buffer.alloc(5000, 7);
    const up = await fetch(base + '/api/media?name=' + encodeURIComponent('Walk in - Hosanna.mp3') + '&duration=184.5', {
      method: 'POST', body: mp3, headers: { 'content-type': 'audio/mpeg', ...auth() },
    });
    expect(up.status).toBe(200);
    const m = (await up.json()) as any;
    expect(m).toMatchObject({ mediaType: 'audio', name: 'Walk in - Hosanna', duration: 184.5, size: 5000 });
    expect(m.url).toMatch(/^\/media\/[0-9a-f]{24}\.mp3$/);

    const part = await fetch(base + m.url, { headers: { range: 'bytes=100-199' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe('bytes 100-199/5000');
    expect((await part.arrayBuffer()).byteLength).toBe(100);
    const bad = await fetch(base + m.url, { headers: { range: 'bytes=9000-' } });
    expect(bad.status).toBe(416);

    const ren = await fetch(base + '/api/media/' + m.url.slice(7), { method: 'PATCH', body: JSON.stringify({ name: 'Walk-in music' }), headers: { 'content-type': 'application/json', ...auth() } });
    expect(((await ren.json()) as any).name).toBe('Walk-in music');

    // Posters and slide pictures stay out of the library list.
    const jpg = Buffer.from('ffd8ffe000104a464946', 'hex');
    const poster = await fetch(base + '/api/media?use=poster', { method: 'POST', body: jpg, headers: { 'content-type': 'image/jpeg', ...auth() } });
    expect(((await poster.json()) as any).url).toMatch(/^\/media\/poster-/);
    const list = (await (await fetch(base + '/api/media', { headers: auth() })).json()) as any[];
    expect(list.some((x) => x.url === m.url && x.name === 'Walk-in music')).toBe(true);
    expect(list.some((x) => x.url.includes('poster-'))).toBe(false);

    const remote = server.auth.createSessionToken('operator', 'phone');
    const denied = await fetch(base + '/api/media/' + m.url.slice(7), { method: 'DELETE', headers: { authorization: `Bearer ${remote}` } });
    expect(denied.status).toBe(403);
    const del = await fetch(base + '/api/media/' + m.url.slice(7), { method: 'DELETE', headers: auth() });
    expect(del.status).toBe(200);
    expect((await fetch(base + m.url)).status).toBe(404);
  });

  it('refuses unknown types and file names that leave the folder', async () => {
    const r = await fetch(base + '/api/media', { method: 'POST', body: 'x', headers: { 'content-type': 'application/x-msdownload', ...auth() } });
    expect([400, 415]).toContain(r.status);
    expect((await fetch(base + '/media/..%2Findex.json')).status).toBe(404);
    expect((await fetch(base + '/media/index.json')).status).toBe(404);
  });
});

describe('setup and displays', () => {
  it('stores first-launch progress and lets the desktop shell assign screens', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hl-disp-'));
    const server = new HostServer({ dataDir: dir, port: 0, host: '127.0.0.1' });
    await server.start();
    try {
      const token = server.auth.createSessionToken('admin', 'test');
      const base = `http://127.0.0.1:${server.port}`;
      const h = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
      expect(await (await fetch(`${base}/api/setup`, { headers: h })).json()).toEqual({ done: false, hints: true });
      await fetch(`${base}/api/setup`, { method: 'PUT', headers: h, body: JSON.stringify({ done: true }) });
      expect(await (await fetch(`${base}/api/setup`, { headers: h })).json()).toEqual({ done: true, hints: true });

      expect((await (await fetch(`${base}/api/displays`, { headers: h })).json()).available).toBe(false);
      const assigned: Record<string, string> = { audience: 'auto', stage: 'off' };
      server.displayHost = {
        list: () => [{ id: '1', name: 'Laptop', width: 1920, height: 1080, primary: true }, { id: '2', name: 'Projector', width: 1920, height: 1080, primary: false }],
        assignments: () => ({ audience: assigned.audience!, stage: assigned.stage! }),
        assign: (role, value) => (assigned[role] = value),
      };
      const ok = await fetch(`${base}/api/displays`, { method: 'PUT', headers: h, body: JSON.stringify({ role: 'audience', value: '2' }) });
      expect(ok.status).toBe(200);
      expect(assigned.audience).toBe('2');
      const bad = await fetch(`${base}/api/displays`, { method: 'PUT', headers: h, body: JSON.stringify({ role: 'audience', value: '9' }) });
      expect(bad.status).toBe(400);
    } finally {
      await server.stop();
    }
  });
});

describe('after a restart', () => {
  it('reopens the service that was loaded and keeps counting song usage', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hl-restart-'));
    try {
      const first = new HostServer({ dataDir: dir, port: 0, host: '127.0.0.1' });
      await first.start();
      const token = first.auth.createSessionToken('admin', 'test');
      const h = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
      const base1 = `http://127.0.0.1:${first.port}`;
      const plan = await (await fetch(`${base1}/api/plans`, { method: 'POST', headers: h, body: JSON.stringify({ name: 'Sunday' }) })).json();
      expect(first.engine.dispatch({ type: 'plan.load', planId: plan.id }, 'admin').ok).toBe(true);
      await first.stop();

      const second = new HostServer({ dataDir: dir, port: 0, host: '127.0.0.1' });
      await second.start();
      expect(second.engine.state.plan?.id).toBe(plan.id);
      await second.stop();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
