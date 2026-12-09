import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HostServer } from '../src/server.js';

let server: HostServer;
let dir: string;
let base: string;
let admin: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'hosanna-design-'));
  server = new HostServer({ dataDir: dir, port: 0, host: '127.0.0.1', seed: false });
  await server.start();
  base = `http://127.0.0.1:${server.port}`;
  admin = server.auth.createSessionToken('admin', 'test');
});

afterAll(async () => {
  await server.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe('designed presentations', () => {
  it('saves a slide design, cleans it and mirrors its text for remotes', async () => {
    const id = 'designed-slides-1';
    const res = await fetch(`${base}/api/presentations/${id}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        title: 'Welcome',
        tags: [],
        slides: [
          {
            id: 's1',
            lines: ['stale'],
            design: {
              background: { kind: 'motion', preset: 'aurora' },
              transition: { kind: 'zoom', ms: 800 },
              elements: [
                { kind: 'text', id: 't', x: 100, y: 100, w: 800, h: 200, text: 'Mirë se vini', anim: { in: 'typewriter', out: 'fade', loop: 'none', delayMs: 0, durationMs: 900 } },
                { kind: 'image', id: 'bad', url: 'javascript:alert(1)', x: 0, y: 0, w: 1, h: 1 },
                { kind: 'content', id: 'c' },
              ],
            },
          },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const saved = await res.json();
    expect(saved.slides[0].lines).toEqual(['Mirë se vini']);
    expect(saved.slides[0].design.elements.map((e: { id: string }) => e.id)).toEqual(['t']);
    expect(saved.slides[0].design.transition).toEqual({ kind: 'zoom', ms: 800 });
  });

  it('accepts .mov videos', async () => {
    const res = await fetch(`${base}/api/media`, { method: 'POST', body: new Uint8Array([0, 0, 0, 20, 102, 116, 121, 112]), headers: { authorization: `Bearer ${admin}`, 'content-type': 'video/quicktime' } });
    expect(res.status).toBe(200);
    expect((await res.json()).url).toMatch(/\.mov$/);
  });
});
