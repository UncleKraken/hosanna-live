import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { importLyrics, type Song } from '@hosanna/core';
import { HostServer } from '../src/server.js';
import { readManifest, restoreBackup, writeBackup } from '../src/backup.js';
import { SYNC_DIR_NAME, syncRoot } from '../src/sync.js';

const dirs: string[] = [];
const servers: HostServer[] = [];
const tmp = (p = 'hosanna-bk-') => {
  const d = mkdtempSync(join(tmpdir(), p));
  dirs.push(d);
  return d;
};

afterEach(async () => {
  for (const s of servers.splice(0)) await s.stop();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A host without timers or a listening port: enough for library work. */
function host(opts: { seed?: boolean } = {}): HostServer {
  const s = new HostServer({ dataDir: tmp(), seed: opts.seed ?? false, timers: false, appVersion: 'test' });
  servers.push(s);
  return s;
}

function song(h: HostServer, title: string, text = 'Line one\nLine two'): Song {
  const s = importLyrics(`${title}\n\n${text}`, { language: 'en' }).song;
  s.title = title;
  return h.library.saveSong(s);
}

const titles = (h: HostServer) => h.library.allSongs().map((s) => s.title).sort();

describe('backup files', () => {
  it('saves everything in one file and restores it into an empty library', async () => {
    const a = host();
    song(a, 'Amazing Grace');
    song(a, 'Shpirti im');
    a.library.savePlan({ id: '', version: 1, createdAt: '', updatedAt: '', name: 'Sunday', items: [] });
    a.presentations.save({ id: '', version: 1, createdAt: '', updatedAt: '', title: 'Sermon', slides: [{ id: 's1', lines: ['Hello'] }], tags: [] } as never);
    writeFileSync(join(a.mediaDir, 'abc123.png'), Buffer.from([1, 2, 3]));
    writeFileSync(join(a.mediaDir, 'clip123.mp4'), Buffer.from([4, 5, 6]));
    a.library.setSetting('look', { look: { fontSize: 60 } });
    a.library.setSetting('displays', { audience: '42' });
    a.bibles.importUsfm({ id: 'ALB', name: 'Albanian', abbreviation: 'ALB', language: 'sq', license: 'pd' }, [
      { name: 'JHN.usfm', content: '\\id JHN\n\\c 3\n\\v 16 Sepse Perëndia e deshi botën' },
    ]);

    const file = join(tmp(), 'b.hosanna');
    const m = await writeBackup(a.parts, file, { videos: false });
    expect(m.counts).toEqual({ songs: 2, plans: 1, presentations: 1, media: 1, bibles: 1 });
    expect((await readManifest(file)).format).toBe('hosanna-live-backup');

    const b = host();
    const r = await restoreBackup(b.parts, file, 'merge');
    expect(r.added).toBe(5); // 2 songs, 1 plan, 1 presentation, 1 setting
    expect(titles(b)).toEqual(['Amazing Grace', 'Shpirti im']);
    expect(b.library.listPlans().map((p) => p.name)).toEqual(['Sunday']);
    expect(b.presentations.list().map((p) => p.title)).toEqual(['Sermon']);
    expect(existsSync(join(b.mediaDir, 'abc123.png'))).toBe(true);
    expect(existsSync(join(b.mediaDir, 'clip123.mp4'))).toBe(false); // videos left out
    expect(b.library.getSetting('look', {})).toEqual({ look: { fontSize: 60 } });
    expect(b.library.getSetting('displays', null)).toBeNull(); // screens belong to one computer
    expect(b.bibles.has('ALB')).toBe(true);
    expect(b.library.searchSongs('shpirti')[0]?.title).toBe('Shpirti im'); // search index rebuilt
  });

  it('merge keeps newer local edits; replace makes the library match the backup', async () => {
    const a = host();
    const grace = song(a, 'Amazing Grace');
    const file = join(tmp(), 'b.hosanna');
    await writeBackup(a.parts, file);

    a.library.saveSong({ ...grace, title: 'Amazing Grace (edited)' });
    song(a, 'New since backup');
    const merged = await restoreBackup(a.parts, file, 'merge');
    expect(merged.kept).toBe(1);
    expect(titles(a)).toEqual(['Amazing Grace (edited)', 'New since backup']);

    const replaced = await restoreBackup(a.parts, file, 'replace');
    expect(replaced.removed).toBe(1);
    expect(titles(a)).toEqual(['Amazing Grace']);
  });

  it('refuses a file that is not a backup', async () => {
    const a = host();
    const bad = join(tmp(), 'x.hosanna');
    writeFileSync(bad, 'hello');
    await expect(restoreBackup(a.parts, bad, 'merge')).rejects.toThrow('not-a-backup');
  });

  it('restore first saves a safety backup, and auto backups skip an unchanged library', async () => {
    const a = host();
    song(a, 'One');
    const file = join(tmp(), 'b.hosanna');
    await writeBackup(a.parts, file);
    const r = await a.backups.restore(file, 'replace');
    expect(r.safetyBackup).toMatch(/\(before restore\)\.hosanna$/);
    expect(a.backups.list().map((b) => b.kind)).toEqual(['before-restore']);

    expect(await a.backups.tick()).toBe(true);
    // Due again a day later, but nothing changed: no second copy.
    expect(await a.backups.tick(Date.now() + 25 * 3600_000)).toBe(false);
    song(a, 'Two');
    expect(await a.backups.tick(Date.now() + 25 * 3600_000)).toBe(true);
    expect(a.backups.list().filter((b) => b.kind === 'auto')).toHaveLength(2);
    // ...and it is not due yet an hour later.
    expect(await a.backups.tick(Date.now() + 3600_000)).toBe(false);
  });

  it('keeps only the newest automatic backups', async () => {
    const a = host();
    a.backups.saveSettings({ keep: 2 });
    for (let i = 0; i < 4; i++) {
      song(a, `Song ${i}`);
      await a.backups.create('auto');
    }
    await a.backups.create('manual');
    const kinds = a.backups.list().map((b) => b.kind);
    expect(kinds.filter((k) => k === 'auto')).toHaveLength(2);
    expect(kinds.filter((k) => k === 'manual')).toHaveLength(1);
  });
});

describe('folder sync', () => {
  function pair() {
    const folder = tmp('hosanna-cloud-');
    const church = host();
    const home = host();
    church.sync.configure({ folder, name: 'Church PC' });
    home.sync.configure({ folder, name: 'Home laptop' });
    return { folder, church, home };
  }

  it('copies new songs both ways and lists both computers', async () => {
    const { folder, church, home } = pair();
    song(church, 'From church');
    await church.sync.run();
    song(home, 'From home');
    await home.sync.run();
    await church.sync.run();
    expect(titles(church)).toEqual(['From church', 'From home']);
    expect(titles(home)).toEqual(['From church', 'From home']);
    expect(existsSync(join(folder, SYNC_DIR_NAME, 'library.json'))).toBe(true);
    expect(church.sync.status().computers.map((c) => c.name).sort()).toEqual(['Church PC', 'Home laptop']);
    // Nothing left to do: a second round changes nothing.
    const again = await home.sync.run();
    expect(again.pulled + again.pushed).toBe(0);
  });

  it('carries edits and deletions, and an edit beats a deletion', async () => {
    const { church, home } = pair();
    const a = song(church, 'Edit me');
    const b = song(church, 'Delete me');
    await church.sync.run();
    await home.sync.run();

    home.library.saveSong({ ...home.library.getSong(a.id)!, title: 'Edited at home' });
    home.library.deleteSong(b.id);
    await home.sync.run();
    const r = await church.sync.run();
    expect(r.pulled).toBe(1);
    expect(r.removedHere).toBe(1);
    expect(titles(church)).toEqual(['Edited at home']);

    // Deleted at church, edited at home before syncing: the edit survives.
    church.library.deleteSong(a.id);
    home.library.saveSong({ ...home.library.getSong(a.id)!, title: 'Edited again' });
    await church.sync.run();
    await home.sync.run();
    await church.sync.run();
    expect(titles(church)).toEqual(['Edited again']);
    expect(titles(home)).toEqual(['Edited again']);
  });

  it('keeps both edits when the same song changed on both computers', async () => {
    const { church, home } = pair();
    const s = song(church, 'Shared');
    await church.sync.run();
    await home.sync.run();

    church.library.saveSong({ ...church.library.getSong(s.id)!, title: 'Church version' });
    await new Promise((r) => setTimeout(r, 10));
    home.library.saveSong({ ...home.library.getSong(s.id)!, title: 'Home version' });
    await church.sync.run();
    const r = await home.sync.run();
    expect(r.conflicts).toHaveLength(1);
    expect(r.conflicts[0]!.winner).toBe('here');
    await church.sync.run();
    for (const h of [church, home]) {
      const t = titles(h);
      expect(t).toHaveLength(2);
      expect(t).toContain('Home version');
      expect(t.find((x) => x.startsWith('Church version ('))).toBeTruthy();
    }
  });

  it('stops instead of deleting most of the library, until told to go on', async () => {
    const { folder, church, home } = pair();
    for (let i = 0; i < 12; i++) song(church, `Song ${i}`);
    await church.sync.run();
    await home.sync.run();
    // The cloud folder loses its songs (a broken cloud client, say).
    rmSync(join(syncRoot(folder), 'songs'), { recursive: true });
    mkdirSync(join(syncRoot(folder), 'songs'));
    await expect(home.sync.run()).rejects.toMatchObject({ code: 'mass-delete', count: 12 });
    expect(titles(home)).toHaveLength(12);
    expect(home.sync.status().error?.code).toBe('mass-delete');
    await home.sync.run({ force: true });
    expect(titles(home)).toHaveLength(0);
  });

  it('does nothing when the cloud folder is gone', async () => {
    const church = host();
    song(church, 'Safe');
    church.sync.configure({ folder: join(tmpdir(), 'no-such-folder-hosanna') });
    await expect(church.sync.run()).rejects.toMatchObject({ code: 'folder-missing' });
    expect(titles(church)).toEqual(['Safe']);
  });

  it('leaves the demo song out when joining a library that already has songs', async () => {
    const folder = tmp('hosanna-cloud-');
    const church = host();
    song(church, 'Real song');
    church.sync.configure({ folder });
    await church.sync.run();
    const home = host({ seed: true });
    expect(titles(home)).toEqual(['Amazing Grace']);
    home.sync.configure({ folder });
    await home.sync.run();
    expect(titles(home)).toEqual(['Real song']);
    expect(home.library.listPlans()).toHaveLength(0);
  });

  it('copies pictures and shared settings, never screen settings', async () => {
    const { church, home } = pair();
    writeFileSync(join(church.mediaDir, 'bg1.jpg'), Buffer.from([9, 9, 9]));
    church.library.setSetting('look', { look: { fontSize: 72 } });
    church.library.setSetting('displays', { audience: '7' });
    await church.sync.run();
    const r = await home.sync.run();
    expect(r.mediaIn).toBe(1);
    expect(readFileSync(join(home.mediaDir, 'bg1.jpg'))).toEqual(Buffer.from([9, 9, 9]));
    expect(home.library.getSetting<{ look?: { fontSize?: number } }>('look', {}).look?.fontSize).toBe(72);
    expect(home.library.getSetting('displays', null)).toBeNull();
    expect(readdirSync(join(syncRoot(church.sync.settings.folder), 'settings'))).not.toContain('displays.json');
  });

  it('ignores cloud "conflicted copy" files', async () => {
    const { folder, church, home } = pair();
    song(church, 'Real');
    await church.sync.run();
    writeFileSync(join(syncRoot(folder), 'songs', "abc (Church's conflicted copy).json"), '{"id":"x"}');
    await home.sync.run();
    expect(titles(home)).toEqual(['Real']);
  });
});

describe('backup HTTP API', () => {
  it('makes, lists, downloads and restores a backup by upload', async () => {
    const s = new HostServer({ dataDir: tmp(), seed: false, timers: false, port: 0, host: '127.0.0.1' });
    servers.push(s);
    await s.start();
    const base = `http://127.0.0.1:${s.port}`;
    const admin = s.auth.createSessionToken('admin', 'test');
    const operator = s.auth.createSessionToken('operator', 'op');
    const h = (t: string) => ({ authorization: `Bearer ${t}`, 'content-type': 'application/json' });
    song(s, 'Backed up');

    expect((await fetch(`${base}/api/backup`, { headers: h(operator) })).status).toBe(403);
    const made = await (await fetch(`${base}/api/backup/create`, { method: 'POST', headers: h(admin), body: '{}' })).json();
    expect(made.name).toMatch(/\.hosanna$/);
    const info = await (await fetch(`${base}/api/backup`, { headers: h(admin) })).json();
    expect(info.files[0].counts.songs).toBe(1);
    expect(info.canDialog).toBe(false);

    const dl = await fetch(`${base}/api/backup/files/${encodeURIComponent(made.name)}`, { headers: h(admin) });
    expect(dl.headers.get('content-disposition')).toContain('attachment');
    const bytes = Buffer.from(await dl.arrayBuffer());
    expect((await fetch(`${base}/api/backup/files/..%2Fsecret.hosanna`, { headers: h(admin) })).status).toBe(404);

    s.library.deleteSong(s.library.allSongs()[0]!.id);
    const up = await fetch(`${base}/api/backup/restore-upload?mode=merge`, {
      method: 'POST',
      headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/x-hosanna-backup' },
      body: bytes,
    });
    expect(up.status).toBe(200);
    expect((await up.json()).added).toBe(1);
    expect(titles(s)).toEqual(['Backed up']);

    const sync = await (await fetch(`${base}/api/sync`, { headers: h(admin) })).json();
    expect(sync.configured).toBe(false);
    const missing = await fetch(`${base}/api/sync`, { method: 'PUT', headers: h(admin), body: JSON.stringify({ folder: '/no/such/folder' }) });
    expect(missing.status).toBe(400);
  });
});
