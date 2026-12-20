/**
 * Automatic updates from GitHub Releases (electron-updater).
 *
 * Rules, because this runs on the church computer during services:
 *  - Never restart or interrupt on its own. A new version downloads quietly in
 *    the background and installs when Hosanna Live is closed, or when the
 *    operator picks "Restart to update" in the Help menu.
 *  - No internet is normal at church: failed checks are silent unless the
 *    operator asked to check.
 *  - Only full releases are offered (tags like v0.4.0), never test builds
 *    (v0.4.0-beta.1), so a church does not get an unfinished version.
 *
 * Where the app cannot replace itself (the Windows portable .exe, or a Mac
 * build without an Apple Developer ID, which macOS refuses to update), it
 * only tells the operator a new version exists and opens the download page.
 */
import { app, dialog, Notification, shell } from 'electron';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { autoUpdater, type UpdateInfo } from 'electron-updater';

export const RELEASES_URL = 'https://github.com/UncleKraken/hosanna-live/releases/latest';
const FIRST_CHECK_MS = 15_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'downloading'; version: string; percent: number }
  | { kind: 'ready'; version: string }
  | { kind: 'available'; version: string };

interface Options {
  /** Read and save the "check automatically" choice. */
  getEnabled: () => boolean;
  setEnabled: (on: boolean) => void;
  /** Called whenever something the menu shows changes. */
  onChange: () => void;
}

let opts: Options;
let state: UpdateState = { kind: 'idle' };
let manual = false;
let timer: ReturnType<typeof setInterval> | undefined;

/** Can this copy of the app replace itself? */
export function canSelfUpdate(): boolean {
  if (!app.isPackaged) return false;
  if (process.platform === 'win32') return !process.env.PORTABLE_EXECUTABLE_DIR;
  if (process.platform === 'darwin') return macSigned();
  if (process.platform === 'linux') return Boolean(process.env.APPIMAGE);
  return false;
}

function macSigned(): boolean {
  try {
    const pkg = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as { macAutoUpdate?: boolean };
    return pkg.macAutoUpdate === true;
  } catch {
    return false;
  }
}

export function updateState(): UpdateState {
  return state;
}

export function updatesEnabled(): boolean {
  return opts?.getEnabled() ?? false;
}

function set(next: UpdateState) {
  state = next;
  opts.onChange();
}

function notify(title: string, body: string, onClick?: () => void) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: true });
  if (onClick) n.on('click', onClick);
  n.show();
}

export function initUpdater(options: Options) {
  opts = options;
  if (!app.isPackaged) return;

  const self = canSelfUpdate();
  autoUpdater.autoDownload = self;
  autoUpdater.autoInstallOnAppQuit = self;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => set({ kind: 'checking' }));
  autoUpdater.on('update-not-available', () => {
    set({ kind: 'idle' });
    if (manual) {
      manual = false;
      void dialog.showMessageBox({ type: 'info', message: 'Hosanna Live is up to date.', detail: `You have version ${app.getVersion()}, the newest one.` });
    }
  });
  autoUpdater.on('update-available', (info: UpdateInfo) => {
    if (self) {
      set({ kind: 'downloading', version: info.version, percent: 0 });
      if (manual) {
        manual = false;
        void dialog.showMessageBox({
          type: 'info',
          message: `Version ${info.version} is downloading.`,
          detail: 'You can keep working. It installs when you close Hosanna Live, or choose Help › Restart to update when it is ready.',
        });
      }
      return;
    }
    set({ kind: 'available', version: info.version });
    if (manual) {
      manual = false;
      void offerDownload(info.version);
    } else {
      notify('A new Hosanna Live is available', `Version ${info.version}. Click to download it.`, () => shell.openExternal(RELEASES_URL));
    }
  });
  autoUpdater.on('download-progress', (p) => {
    if (state.kind === 'downloading') set({ ...state, percent: Math.round(p.percent) });
  });
  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    set({ kind: 'ready', version: info.version });
    notify('Hosanna Live update ready', `Version ${info.version} installs when you close Hosanna Live.`);
  });
  autoUpdater.on('error', (err: Error) => {
    set({ kind: 'idle' });
    if (manual) {
      manual = false;
      void dialog.showMessageBox({
        type: 'warning',
        message: 'Could not check for updates.',
        detail: `Check the internet connection and try again. You can also download the newest version yourself.\n\n(${err.message.split('\n')[0]})`,
        buttons: ['Open download page', 'Close'],
        defaultId: 1,
      }).then((r) => {
        if (r.response === 0) void shell.openExternal(RELEASES_URL);
      });
    }
  });

  setTimeout(() => {
    if (updatesEnabled()) check(false);
  }, FIRST_CHECK_MS);
  timer = setInterval(() => {
    if (updatesEnabled() && state.kind === 'idle') check(false);
  }, CHECK_EVERY_MS);
  timer.unref?.();
}

export function check(fromMenu: boolean) {
  if (!app.isPackaged) {
    if (fromMenu) void dialog.showMessageBox({ type: 'info', message: 'Updates are only checked in the installed app.' });
    return;
  }
  if (state.kind === 'checking' || state.kind === 'downloading') return;
  if (state.kind === 'ready') return restartToUpdate();
  if (state.kind === 'available' && fromMenu) return void offerDownload(state.version);
  manual = fromMenu;
  autoUpdater.checkForUpdates().catch(() => {
    /* reported through the 'error' event */
  });
}

async function offerDownload(version: string) {
  const r = await dialog.showMessageBox({
    type: 'info',
    message: `Hosanna Live ${version} is available.`,
    detail:
      process.platform === 'darwin'
        ? 'Download the new .dmg and drag Hosanna Live into Applications again. Your songs and settings are kept.'
        : 'Download the new version and replace this one. Your songs and settings are kept.',
    buttons: ['Open download page', 'Later'],
    defaultId: 0,
  });
  if (r.response === 0) void shell.openExternal(RELEASES_URL);
}

export function restartToUpdate() {
  if (state.kind !== 'ready') return;
  // Closes the windows, installs, and opens the new version.
  autoUpdater.quitAndInstall(false, true);
}

export function setUpdatesEnabled(on: boolean) {
  opts.setEnabled(on);
  if (on && state.kind === 'idle') check(false);
  opts.onChange();
}
