/**
 * Downloads and installs app versions with electron-updater. What to install and
 * when is decided by the person in Settings › Updates; the rules live in
 * packages/server/src/updates.ts. This file never installs anything by itself.
 *
 * electron-updater normally only knows "the newest release". Pointing it at one
 * release's own files (latest.yml and the installer next to it) lets it install
 * any version, older ones included, with its checksum check.
 *
 * Where the app cannot replace itself (the Windows portable .exe, or a Mac build
 * without an Apple Developer ID, which macOS refuses to update), the page links
 * to the download instead.
 */
import { app } from 'electron';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { autoUpdater, CancellationToken } from 'electron-updater';
import type { UpdateHost, UpdateKind } from '@hosanna/server';

function canInstall(): boolean {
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

function kind(): UpdateKind {
  if (process.platform === 'darwin') return 'mac';
  if (process.platform === 'linux') return 'linux';
  return process.env.PORTABLE_EXECUTABLE_DIR ? 'portable' : 'installer';
}

export function createUpdateHost(): UpdateHost {
  let cancel: CancellationToken | null = null;
  let last: Promise<void> = Promise.resolve();
  let onPercent: (p: number) => void = () => {};

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = true;
  autoUpdater.allowDowngrade = true;
  autoUpdater.logger = null;
  autoUpdater.on('download-progress', (p) => onPercent(p.percent));
  // electron-updater only arranges "install on quit" for a download that finishes
  // while this is on. download() turns it off again until the page says so.
  autoUpdater.on('update-downloaded', () => (autoUpdater.autoInstallOnAppQuit = true));
  // Failures also reject the calls below; without a listener they would crash the app.
  autoUpdater.on('error', () => {});

  return {
    kind: kind(),
    canInstall: canInstall(),
    download(release, percent) {
      const token = new CancellationToken();
      cancel = token;
      const run = async () => {
        if (token.cancelled) throw new Error('cancelled');
        onPercent = percent;
        autoUpdater.setFeedURL({
          provider: 'generic',
          url: `https://github.com/UncleKraken/hosanna-live/releases/download/${release.tag}`,
          useMultipleRangeRequest: false,
        });
        const found = await autoUpdater.checkForUpdates();
        if (!found?.isUpdateAvailable || found.updateInfo.version !== release.version) throw new Error(`Version ${release.version} not found`);
        if (token.cancelled) throw new Error('cancelled');
        await autoUpdater.downloadUpdate(token);
        autoUpdater.autoInstallOnAppQuit = false;
      };
      // One at a time: while a cancelled download is still winding down,
      // electron-updater would hand its result to the next one.
      const job = last.then(run);
      last = job.catch(() => {});
      return job;
    },
    cancelDownload() {
      cancel?.cancel();
      cancel = null;
    },
    setInstallOnQuit(on) {
      autoUpdater.autoInstallOnAppQuit = on;
    },
    installNow() {
      // Quiet install (no wizard to click through), then the new version opens.
      autoUpdater.quitAndInstall(true, true);
    },
  };
}
