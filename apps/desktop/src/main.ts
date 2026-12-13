/**
 * Hosanna Live desktop shell (Electron). Thin on purpose: it starts the host
 * server, opens the operator window and puts output windows on the chosen
 * displays. Everything else lives in @hosanna/core and @hosanna/server, so a
 * headless host or another shell can replace this file (design doc section 4).
 *
 * Screen setups (design doc section 9):
 *  - one screen:  operator window; F5 shows the audience output full screen,
 *                 Esc (or F5 again) brings the operator back. Phones control.
 *  - two screens: audience full screen on the second display automatically.
 *  - three+:      audience and stage, each remembered by display.
 */
import { app, BrowserWindow, dialog, Menu, Notification, powerSaveBlocker, screen, session, shell, type Display, type MenuItemConstructorOptions } from 'electron';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { HostServer } from '@hosanna/server';
import { canSelfUpdate, check, initUpdater, restartToUpdate, setUpdatesEnabled, updatesEnabled, updateState, RELEASES_URL } from './updater';

type OutputRole = 'audience' | 'stage';
/** "auto", "off", "window" or a display id. */
type Assignment = string;

const isDev = !app.isPackaged;
const resources = isDev ? join(__dirname, '../../..') : process.resourcesPath;
const webRoot = isDev ? join(resources, 'packages/web/dist') : join(resources, 'web');
const resourcesDir = isDev ? join(resources, 'resources') : join(resources, 'resources');

let server: HostServer;
let adminToken = '';
let operator: BrowserWindow | null = null;
const outputs: Record<OutputRole, BrowserWindow | null> = { audience: null, stage: null };
let assignments: Record<OutputRole, Assignment> = { audience: 'auto', stage: 'off' };
let sleepBlocker: number | null = null;
/** Single-screen mode: audience output temporarily covers the operator's screen. */
let singleScreenOutput = false;
let songBrowser: BrowserWindow | null = null;

// Stable data folder name on every OS (%APPDATA%\Hosanna Live, ~/Library/Application Support/Hosanna Live).
app.setName('Hosanna Live');
app.setPath('userData', join(app.getPath('appData'), 'Hosanna Live'));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (operator) {
      if (operator.isMinimized()) operator.restore();
      operator.focus();
    }
  });
  app.whenReady().then(start).catch((err) => {
    dialog.showErrorBox('Hosanna Live', `Could not start: ${err instanceof Error ? err.message : String(err)}`);
    app.quit();
  });
}

async function start() {
  const dataDir = join(app.getPath('userData'), 'library');
  // Try 7070 first so phones can bookmark the address; fall back if it is taken.
  let lastErr: unknown;
  for (let port = 7070; port < 7080; port++) {
    try {
      server = new HostServer({ dataDir, webRoot, resourcesDir, port, appVersion: app.getVersion(), siteSongbook: true });
      await server.start();
      lastErr = undefined;
      break;
    } catch (err) {
      lastErr = err;
      await server?.stop().catch(() => {});
    }
  }
  if (lastErr) throw lastErr;

  adminToken = server.auth.createSessionToken('admin', 'Church computer');
  assignments = server.library.getSetting('displays', assignments);

  server.displayHost = {
    list: () => {
      const primary = screen.getPrimaryDisplay();
      return screen.getAllDisplays().map((d, i) => ({
        id: String(d.id),
        name: d.label || `Display ${i + 1}`,
        width: Math.round(d.size.width * d.scaleFactor),
        height: Math.round(d.size.height * d.scaleFactor),
        primary: d.id === primary.id,
      }));
    },
    assignments: () => ({ ...assignments }),
    assign: (role, value) => assign(role, value),
    identify: identifyDisplays,
    toggleSingleScreen,
  };

  // Backup and sync use the system's own file dialogs on this computer.
  const open = (o: Electron.OpenDialogOptions) => (operator ? dialog.showOpenDialog(operator, o) : dialog.showOpenDialog(o));
  server.dialogs = {
    pickFolder: async (title) => {
      const r = await open({ title, properties: ['openDirectory', 'createDirectory'] });
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    saveFile: async (defaultName, title) => {
      const o: Electron.SaveDialogOptions = {
        title,
        defaultPath: join(app.getPath('documents'), defaultName),
        filters: [{ name: 'Hosanna Live backup', extensions: ['hosanna'] }],
      };
      const r = await (operator ? dialog.showSaveDialog(operator, o) : dialog.showSaveDialog(o));
      return r.canceled ? null : (r.filePath ?? null);
    },
    openFile: async (title) => {
      const r = await open({
        title,
        properties: ['openFile'],
        filters: [{ name: 'Hosanna Live backup', extensions: ['hosanna'] }],
      });
      return r.canceled ? null : (r.filePaths[0] ?? null);
    },
    openFolder: (path) => void shell.openPath(path),
  };
  server.songBrowser = openSongBrowser;
  setupSongDownloads();

  openOperator();
  applyOutputs();
  initUpdater({
    getEnabled: () => server.library.getSetting('autoUpdate', true),
    setEnabled: (on) => server.library.setSetting('autoUpdate', on),
    onChange: buildMenu,
  });
  buildMenu();

  screen.on('display-added', () => applyOutputs());
  screen.on('display-removed', () => applyOutputs());
  screen.on('display-metrics-changed', () => applyOutputs());
}

function base(): string {
  return `http://127.0.0.1:${server.port}`;
}

function openOperator() {
  operator = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 360,
    minHeight: 500,
    title: 'Hosanna Live',
    backgroundColor: '#14161c',
    autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  operator.loadURL(`${base()}/#token=${adminToken}`);
  operator.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  // A file dropped outside the import area must not replace the app with the file.
  operator.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(base())) e.preventDefault();
  });
  operator.on('closed', () => {
    operator = null;
    app.quit();
  });
}

/**
 * Song browser: a normal browser window for song sites (Worship Together,
 * Adhurojmë së Bashku). The person browses and downloads as usual; song files
 * they download (ChordPro, SongSelect, OpenLyrics...) go straight into the
 * library. Its own session keeps the site's sign-in between uses.
 */
const SONG_PARTITION = 'persist:song-sites';
const SONG_FILES = /\.(?:cho|chordpro|chopro|crd|pro|usr|txt|xml|sng)$/i;

function openSongBrowser(url: string) {
  if (songBrowser && !songBrowser.isDestroyed()) {
    songBrowser.loadURL(url);
    songBrowser.focus();
    return;
  }
  songBrowser = new BrowserWindow({
    width: 1100,
    height: 800,
    title: 'Hosanna Live – Find songs',
    parent: operator ?? undefined,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, partition: SONG_PARTITION },
  });
  songBrowser.loadURL(url);
  // Links that open new windows stay in this window (sign-in pop-ups included).
  songBrowser.webContents.setWindowOpenHandler(({ url: next }) => {
    if (/^https:\/\//.test(next)) songBrowser?.loadURL(next);
    return { action: 'deny' };
  });
  songBrowser.on('closed', () => (songBrowser = null));
}

function setupSongDownloads() {
  const ses = session.fromPartition(SONG_PARTITION);
  ses.on('will-download', (_e, item) => {
    const name = basename(item.getFilename() || 'song.txt');
    if (!SONG_FILES.test(name) || item.getTotalBytes() > 5 * 1024 * 1024) return; // other files: normal save dialog
    const dir = mkdtempSync(join(tmpdir(), 'hosanna-song-'));
    const path = join(dir, name);
    item.setSavePath(path);
    item.once('done', async (_ev, state) => {
      try {
        if (state !== 'completed') return;
        const songs = await server.importDownloadedSong(name, new Uint8Array(readFileSync(path)));
        const added = songs.filter((s) => !s.existing).map((s) => s.title);
        const had = songs.filter((s) => s.existing).map((s) => s.title);
        const body = added.length
          ? `Added to your songs: ${added.join(', ')}`
          : had.length
            ? `Already in your songs: ${had.join(', ')}`
            : `No song found in ${name}`;
        if (Notification.isSupported()) new Notification({ title: 'Hosanna Live', body }).show();
        else if (songBrowser) dialog.showMessageBox(songBrowser, { message: body });
      } catch (err) {
        dialog.showErrorBox('Hosanna Live', `Could not import ${name}: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
}

/** Pick the display for an output, never the operator's screen unless asked. */
function resolveDisplay(role: OutputRole): Display | 'window' | null {
  const a = assignments[role];
  if (a === 'off') return null;
  if (a === 'window') return 'window';
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  if (a !== 'auto') {
    const chosen = displays.find((d) => String(d.id) === a);
    // A remembered projector that is unplugged: fall back to a window and say so,
    // instead of putting lyrics on the wrong screen.
    return chosen ?? 'window';
  }
  const others = displays.filter((d) => d.id !== primary.id);
  if (role === 'audience') return others[0] ?? null;
  return others[1] ?? null;
}

function applyOutputs() {
  for (const role of ['audience', 'stage'] as const) {
    const target = singleScreenOutput && role === 'audience' ? screen.getPrimaryDisplay() : resolveDisplay(role);
    const win = outputs[role];
    if (!target) {
      win?.close();
      outputs[role] = null;
      continue;
    }
    const w = win ?? createOutputWindow(role);
    outputs[role] = w;
    if (target === 'window') {
      if (w.isFullScreen()) w.setFullScreen(false);
      w.setBounds({ width: 960, height: 540 });
    } else {
      w.setFullScreen(false);
      w.setBounds(target.bounds);
      w.setFullScreen(true);
    }
    w.showInactive();
  }
  if (singleScreenOutput) outputs.audience?.focus();
  else operator?.focus();
  updateSleepBlocker();
  reportOutputs();
}

function createOutputWindow(role: OutputRole): BrowserWindow {
  const w = new BrowserWindow({
    show: false,
    frame: false,
    backgroundColor: '#000000',
    title: role === 'audience' ? 'Hosanna Live – Audience' : 'Hosanna Live – Stage',
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  w.setMenuBarVisibility(false);
  w.loadURL(`${base()}${role === 'audience' ? '/output/main' : '/stage'}#token=${adminToken}`);
  w.webContents.on('before-input-event', (_e, input) => {
    if (input.type !== 'keyDown' || !singleScreenOutput) return;
    if (input.key === 'Escape' || input.key === 'F5') toggleSingleScreen();
  });
  w.on('closed', () => {
    if (outputs[role] === w) outputs[role] = null;
    updateSleepBlocker();
  });
  return w;
}

function toggleSingleScreen() {
  singleScreenOutput = !singleScreenOutput;
  if (!singleScreenOutput && resolveDisplay('audience') === null) {
    outputs.audience?.close();
    outputs.audience = null;
  }
  applyOutputs();
}

/** Big screen numbers for a few seconds, so "Display 2" means something. */
function identifyDisplays() {
  screen.getAllDisplays().forEach((d, i) => {
    const w = new BrowserWindow({
      x: d.bounds.x + 40,
      y: d.bounds.y + 40,
      width: 260,
      height: 200,
      frame: false,
      transparent: false,
      alwaysOnTop: true,
      focusable: false,
      skipTaskbar: true,
      backgroundColor: '#3d8bff',
      webPreferences: { contextIsolation: true, sandbox: true, javascript: false },
    });
    const html = `<body style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:Segoe UI,Arial,sans-serif;color:#fff;background:#3d8bff"><div style="font-size:120px;font-weight:700;line-height:1">${i + 1}</div><div style="font-size:16px">${(d.label || 'Display').replace(/[<>&]/g, '')}</div></body>`;
    w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    setTimeout(() => w.close(), 3500);
  });
}

/** Keep the projector from going to sleep in the middle of a sermon. */
function updateSleepBlocker() {
  const anyOutput = Object.values(outputs).some(Boolean);
  if (anyOutput && sleepBlocker === null) sleepBlocker = powerSaveBlocker.start('prevent-display-sleep');
  if (!anyOutput && sleepBlocker !== null) {
    powerSaveBlocker.stop(sleepBlocker);
    sleepBlocker = null;
  }
}

function reportOutputs() {
  server.engine.setOutputs(
    (Object.entries(outputs) as Array<[OutputRole, BrowserWindow | null]>)
      .filter(([, w]) => w)
      .map(([role, w]) => {
        const b = w!.getBounds();
        return { id: role, role, kind: 'window' as const, name: w!.getTitle(), width: b.width, height: b.height };
      }),
  );
}

function assign(role: OutputRole, value: Assignment) {
  assignments = { ...assignments, [role]: value };
  server.library.setSetting('displays', assignments);
  applyOutputs();
  buildMenu();
}

function buildMenu() {
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const displayItems = (role: OutputRole): MenuItemConstructorOptions[] => [
    { label: 'Automatic', type: 'radio', checked: assignments[role] === 'auto', click: () => assign(role, 'auto') },
    { label: 'In a window', type: 'radio', checked: assignments[role] === 'window', click: () => assign(role, 'window') },
    { label: 'Off', type: 'radio', checked: assignments[role] === 'off', click: () => assign(role, 'off') },
    { type: 'separator' },
    ...displays.map<MenuItemConstructorOptions>((d, i) => ({
      label: `Display ${i + 1}: ${d.label || `${d.size.width}×${d.size.height}`}${d.id === primary.id ? ' (main)' : ''}`,
      type: 'radio',
      checked: assignments[role] === String(d.id),
      click: () => assign(role, String(d.id)),
    })),
  ];

  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'Screens',
      submenu: [
        { label: 'Audience screen', submenu: displayItems('audience') },
        { label: 'Stage screen', submenu: displayItems('stage') },
        { type: 'separator' },
        { label: 'Show audience output on this screen', accelerator: 'F5', click: toggleSingleScreen },
        { label: 'Open output in browser', click: () => shell.openExternal(`${server.urls[0] ?? base()}/output/main`) },
      ],
    },
    {
      label: 'Connect',
      submenu: [
        { label: `Phones: ${server.urls[0] ?? base()}`, enabled: false },
        { label: 'PIN and QR code: Settings tab', enabled: false },
      ],
    },
    {
      label: 'Songs',
      submenu: [
        { label: 'Find songs on Worship Together', click: () => openSongBrowser('https://www.worshiptogether.com/songs/') },
        { label: 'Open Adhurojmë së Bashku', click: () => openSongBrowser('https://unclekraken.github.io/-Adhurojm-Se-Bashku/') },
      ],
    },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [...updateMenu(), { type: 'separator' }, { label: 'Hosanna Live on GitHub', click: () => shell.openExternal('https://github.com/UncleKraken/hosanna-live') }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function updateMenu(): MenuItemConstructorOptions[] {
  const st = updateState();
  const items: MenuItemConstructorOptions[] = [];
  if (st.kind === 'ready') items.push({ label: `Restart to update to ${st.version}`, click: restartToUpdate });
  else if (st.kind === 'downloading') items.push({ label: `Downloading version ${st.version}… ${st.percent}%`, enabled: false });
  else if (st.kind === 'available') items.push({ label: `Download version ${st.version}…`, click: () => shell.openExternal(RELEASES_URL) });
  else items.push({ label: st.kind === 'checking' ? 'Checking for updates…' : 'Check for updates…', enabled: st.kind !== 'checking', click: () => check(true) });
  items.push({
    label: canSelfUpdate() ? 'Download updates automatically' : 'Tell me about new versions',
    type: 'checkbox',
    checked: updatesEnabled(),
    click: (item) => setUpdatesEnabled(item.checked),
  });
  items.push({ label: `Version ${app.getVersion()}`, enabled: false });
  return items;
}

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  server?.stop().catch(() => {});
});
