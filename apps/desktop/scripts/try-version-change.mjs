// Windows only, used by .github/workflows/release.yml (changes this computer:
// do not run it on a church computer). Installs the freshly built Setup.exe,
// opens the app, asks it through its own Updates API to change to another
// published version, restarts, and checks that Windows then has that version,
// that the app opened again by itself and that the library was backed up.
//   node try-version-change.mjs <folder with Hosanna-Live-Setup-*.exe>
import { execFileSync, spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dir = resolve(process.argv[2] ?? 'release');
const DEBUG_PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (cmd) => execFileSync('powershell', ['-NoProfile', '-Command', cmd], { encoding: 'utf8' }).trim();
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function until(what, fn, seconds) {
  const end = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < end) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (err) {
      last = err;
    }
    await sleep(1500);
  }
  throw new Error(`Timed out: ${what}${last ? ` (${last.message})` : ''}`);
}

const installed = () =>
  ps(
    `(Get-ItemProperty 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Hosanna Live*' }).DisplayVersion`,
  );

/** Run JavaScript in the operator window over the DevTools protocol. */
async function inPage(expression) {
  const pages = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json();
  const page = pages.find((p) => p.type === 'page' && /^http:\/\/127\.0\.0\.1:70\d\d\/(#.*)?$/.test(p.url));
  if (!page) throw new Error('operator window not open yet');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = () => rej(new Error('no DevTools connection'));
  });
  try {
    return await new Promise((res, rej) => {
      ws.onclose = () => rej(new Error('window closed'));
      ws.onmessage = (m) => {
        const r = JSON.parse(m.data);
        if (r.id !== 1) return;
        if (r.error || r.result.exceptionDetails) rej(new Error(JSON.stringify(r.error ?? r.result.exceptionDetails)));
        else res(r.result.result.value);
      };
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    });
  } finally {
    ws.onclose = null;
    ws.close();
  }
}

const call = (method, path, body) =>
  inPage(`fetch(${JSON.stringify(path)}, {
    method: ${JSON.stringify(method)},
    headers: { authorization: 'Bearer ' + localStorage.getItem('hosanna.token')${body ? ", 'content-type': 'application/json'" : ''} },
    ${body ? `body: ${JSON.stringify(JSON.stringify(body))},` : ''}
  }).then(async (r) => { if (!r.ok) throw new Error(r.status + ' ' + await r.text()); return r.json(); })`);

const setup = readdirSync(dir).find((f) => /^Hosanna-Live-Setup-.*\.exe$/.test(f));
if (!setup) throw new Error(`No installer in ${dir}`);
log('Installing', setup);
execFileSync(join(dir, setup), ['/S'], { stdio: 'inherit' });
const before = await until('the installer to finish', installed, 120);
log('Installed version', before);

const exe = join(process.env.ProgramFiles, 'Hosanna Live', 'Hosanna Live.exe');
spawn(exe, [`--remote-debugging-port=${DEBUG_PORT}`], { detached: true, stdio: 'ignore' }).unref();
await until('the app to open', () => call('GET', '/api/updates'), 90);

await call('PUT', '/api/updates', { tests: true });
// Shared build machines often hit GitHub's hourly limit for anonymous requests.
const status = await until('the list of versions from GitHub', async () => {
  const s = await call('POST', '/api/updates/check');
  return s.checkedAt ? s : (await sleep(20_000), null);
}, 300);
if (!status.canInstall) throw new Error('The installed app says it cannot change version');
const target = status.releases.find((r) => r.version !== status.current);
if (!target) throw new Error('No other published version to change to');
log(`Changing from ${status.current} to ${target.version}; offered: ${status.releases.map((r) => r.version).join(', ')}`);

await call('POST', '/api/updates/install', { version: target.version });
const ready = await until('the download', async () => {
  const s = await call('GET', '/api/updates');
  return s.phase === 'ready' || s.error ? s : null;
}, 300);
if (ready.error) throw new Error(`The app reports: ${ready.error}`);
log('Downloaded. Mode is now', ready.mode);
if (installed() !== before) throw new Error('Something was installed before the restart');

const pidBefore = ps(`(Get-Process 'Hosanna Live').Id -join ','`).split(',');
await call('POST', '/api/updates/restart');
await until(`Windows to have version ${target.version}`, () => installed() === target.version, 180);
log('Windows now has', installed());
await until('the app to open again by itself', () => {
  const now = ps(`(Get-Process 'Hosanna Live' -ErrorAction SilentlyContinue).Id -join ','`).split(',').filter(Boolean);
  return now.length > 0 && now.every((id) => !pidBefore.includes(id));
}, 90);
await until('the new version to answer', async () => (await fetch('http://127.0.0.1:7070/')).ok, 60);
const backup = readdirSync(join(process.env.APPDATA, 'Hosanna Live', 'library', 'backups')).find((f) => f.includes('before update'));
if (!backup) throw new Error('No backup was made before the change');
log('Open again. Backup:', backup);
ps(`Stop-Process -Name 'Hosanna Live' -Force`);
