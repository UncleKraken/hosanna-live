import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HostServer } from '../src/server.js';
import { compareVersions, parseReleases, plainNotes, type Release, type UpdateHost } from '../src/updates.js';

const dirs: string[] = [];
const servers: HostServer[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await s.stop();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const DL = 'https://github.com/UncleKraken/hosanna-live/releases/download';
function release(version: string, opts: { files?: string[]; body?: string } = {}) {
  const files = opts.files ?? [`Hosanna-Live-Setup-${version}.exe`, `Hosanna-Live-Portable-${version}.exe`, `Hosanna-Live-${version}-mac.dmg`, 'latest.yml'];
  return {
    tag_name: `v${version}`,
    prerelease: version.includes('-'),
    draft: false,
    published_at: '2026-12-20T10:00:00Z',
    body: opts.body ?? '',
    assets: files.map((name) => ({ name, size: 1000, browser_download_url: `${DL}/v${version}/${name}` })),
  };
}

/** Downloads "finish" when the test says so. */
class FakeHost implements UpdateHost {
  kind = 'installer' as const;
  canInstall = true;
  onQuit = false;
  installed = 0;
  asked: string[] = [];
  finish!: () => void;
  fail!: (e: Error) => void;
  download(r: Release, onPercent: (p: number) => void): Promise<void> {
    this.asked.push(r.version);
    onPercent(40);
    return new Promise((res, rej) => {
      this.finish = res;
      this.fail = rej;
    });
  }
  cancelDownload() {
    this.fail(new Error('cancelled'));
  }
  setInstallOnQuit(on: boolean) {
    this.onQuit = on;
  }
  installNow() {
    this.installed++;
  }
}

function setup(current: string, versions: unknown[], prepare?: (h: HostServer) => void) {
  const dataDir = mkdtempSync(join(tmpdir(), 'hl-up-'));
  dirs.push(dataDir);
  const net = { list: versions as unknown, down: false };
  const h = new HostServer({
    dataDir,
    seed: false,
    timers: false,
    appVersion: current,
    fetch: (async () => {
      if (net.down) throw new Error('offline');
      return new Response(JSON.stringify(net.list));
    }) as typeof fetch,
  });
  servers.push(h);
  prepare?.(h);
  const host = new FakeHost();
  h.updates.attach(host, false);
  return { h, u: h.updates, host, net, backups: () => readdirSync(join(dataDir, 'backups')).filter((f) => f.includes('before update')) };
}
const until = (phase: string, u: HostServer['updates']) => vi.waitFor(() => expect(u.status().phase).toBe(phase));

describe('versions', () => {
  it('orders test builds before the finished version', () => {
    const v = ['0.4.0', '0.4.0-test.10', '0.10.0', '0.4.0-test.9', '0.4.0-beta.1', '0.4.1-test.1'];
    expect([...v].sort(compareVersions)).toEqual(['0.4.0-beta.1', '0.4.0-test.9', '0.4.0-test.10', '0.4.0', '0.4.1-test.1', '0.10.0']);
    expect(compareVersions('v1.2.3', '1.2.3')).toBe(0);
  });

  it('lists only complete releases with a file for this computer', () => {
    const list = [
      release('0.4.0'),
      release('0.5.0', { files: ['Hosanna-Live-Setup-0.5.0.exe'] }), // still uploading
      release('0.6.0', { files: [] }),
      { ...release('0.7.0'), draft: true },
      { ...release('0.8.0'), tag_name: 'v0.8.0/../../evil' },
      { ...release('0.9.0'), assets: [{ name: 'Hosanna-Live-Setup-0.9.0.exe', size: 1, browser_download_url: 'https://example.com/x.exe' }, { name: 'latest.yml' }] },
    ];
    expect(parseReleases(list, 'installer', true).map((r) => r.version)).toEqual(['0.4.0']);
    expect(parseReleases(list, 'portable', false)[0]!.file.url).toBe(`${DL}/v0.4.0/Hosanna-Live-Portable-0.4.0.exe`);
    expect(parseReleases(list, 'mac', false)[0]!.file.url).toMatch(/-mac\.dmg$/);
    expect(parseReleases({ message: 'rate limited' }, 'mac', false)).toEqual([]);
  });

  it('turns release text into plain words', () => {
    expect(plainNotes('# New\r\n\r\n- **Loops** and [more](https://x.y)\n* `code`\n\n## Download\n| a |')).toBe('New\n\n• Loops and more\n• code');
    expect(plainNotes('## Download\n| a |\n**Full Changelog**: x')).toBe('');
  });
});

describe('choosing a version', () => {
  it('tells about a newer version and downloads nothing until asked', async () => {
    const { u, host, backups } = setup('0.4.0', [release('0.5.0'), release('0.4.0'), release('0.6.0-test.1')]);
    await u.check(false);
    expect(u.status()).toMatchObject({ mode: 'ask', newer: '0.5.0', phase: 'idle', tests: false });
    expect(u.status().releases.map((r) => r.version)).toEqual(['0.5.0', '0.4.0']);
    expect(host.asked).toEqual([]);

    u.install('0.5.0');
    expect(u.status()).toMatchObject({ phase: 'downloading', target: '0.5.0', percent: 40 });
    expect(host.onQuit).toBe(false);
    host.finish();
    await until('ready', u);
    expect(host.onQuit).toBe(true);
    expect(u.mode).toBe('ask');
    expect(backups()).toHaveLength(1);
    expect(host.installed).toBe(0);
    await u.restart();
    await vi.waitFor(() => expect(host.installed).toBe(1));
  });

  it('going back stays on the older version, and cancelling undoes that', async () => {
    const { h, u, host } = setup('0.5.0', [release('0.5.0'), release('0.4.0')]);
    u.setMode('auto');
    await u.check(false);
    u.install('0.4.0');
    host.finish();
    await until('ready', u);
    expect(u.mode).toBe('stay');
    // The switch that versions before this page read.
    expect(h.library.getSetting('autoUpdate', true)).toBe(false);
    u.cancel();
    expect(u.status()).toMatchObject({ phase: 'idle', mode: 'auto' });
    expect(host.onQuit).toBe(false);
  });

  it('updates by itself only in that mode, and stops when the mode changes', async () => {
    const { u, host } = setup('0.4.0', [release('0.5.0'), release('0.4.0')]);
    u.setMode('auto');
    await vi.waitFor(() => expect(host.asked).toEqual(['0.5.0']));
    u.setMode('stay');
    expect(u.status().phase).toBe('idle');
    await u.check(true);
    expect(u.status().newer).toBe('0.5.0');
    expect(host.asked).toEqual(['0.5.0']);
  });

  it('a cancelled download cannot come back as ready', async () => {
    const { u, host } = setup('0.4.0', [release('0.6.0'), release('0.5.0')]);
    await u.check(false);
    u.install('0.5.0');
    const finishOld = host.finish;
    host.cancelDownload = () => {}; // too late to stop it
    u.install('0.6.0');
    finishOld();
    await new Promise((r) => setTimeout(r, 20));
    expect(u.status()).toMatchObject({ phase: 'downloading', target: '0.6.0' });
    expect(host.onQuit).toBe(false);
  });

  it('keeps the version when the download or the backup fails', async () => {
    const { h, u, host } = setup('0.5.0', [release('0.5.0'), release('0.4.0')]);
    await u.check(false);
    u.install('0.4.0');
    host.fail(new Error('network'));
    await until('idle', u);
    expect(u.status()).toMatchObject({ error: 'download', mode: 'ask' });

    h.backups.beforeUpdate = async () => Promise.reject(new Error('disk full'));
    u.install('0.4.0');
    host.finish();
    await until('idle', u);
    expect(u.status()).toMatchObject({ error: 'backup', mode: 'ask' });
    expect(host.onQuit).toBe(false);
  });

  it('is silent offline unless a person asked', async () => {
    const { u, net } = setup('0.4.0', []);
    net.down = true;
    await u.check(false);
    expect(u.status().error).toBeNull();
    await u.check(true);
    expect(u.status().error).toBe('offline');
    net.down = false;
    await u.check(true);
    expect(u.status().error).toBeNull();
  });

  it('testers see test builds; the old "off" switch means stay', async () => {
    const t = setup('0.4.0-test.7', [release('0.4.0-test.8'), release('0.4.0-test.7')]);
    await t.u.check(false);
    expect(t.u.status()).toMatchObject({ tests: true, newer: '0.4.0-test.8' });
    t.u.setTests(false);
    expect(t.u.status()).toMatchObject({ newer: null });
    expect(t.u.status().releases.map((r) => r.version)).toEqual(['0.4.0-test.7']);

    const off = setup('0.4.0', [], (h) => h.library.setSetting('autoUpdate', false));
    expect(off.u.mode).toBe('stay');
  });

  it('only the church computer may change versions', async () => {
    const { h } = setup('0.4.0', [release('0.5.0')]);
    const call = (role: 'admin' | 'operator', url: string, payload?: object) =>
      h.app.inject({ method: 'POST', url, payload, headers: { authorization: `Bearer ${h.auth.createSessionToken(role, 't')}` } });
    expect((await h.app.inject({ url: '/api/updates' })).statusCode).toBe(401);
    expect((await call('operator', '/api/updates/install', { version: '0.5.0' })).statusCode).toBe(403);
    expect((await call('admin', '/api/updates/check')).json().newer).toBe('0.5.0');
    expect((await call('admin', '/api/updates/install', { version: '9.9.9' })).statusCode).toBe(404);
    expect((await call('admin', '/api/updates/restart')).statusCode).toBe(409);
    expect((await call('admin', '/api/updates/install', { version: '0.5.0' })).json().phase).toBe('downloading');
  });
});
