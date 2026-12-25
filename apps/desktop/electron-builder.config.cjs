// Packaging for Windows and macOS (Intel + Apple Silicon). Linux for testing.
// Docs: https://www.electron.build/configuration
//
// Code signing is optional. With no certificates the builds still work:
//  - Windows: unsigned, so SmartScreen shows "Windows protected your PC" once.
//  - macOS: ad-hoc signed ("-"), which Apple Silicon needs to run the app at all;
//    Gatekeeper asks the user to approve it once.
// When the signing secrets are set in GitHub (see README, "Code signing"), the
// release workflow exports them and these builds are signed (and, on macOS,
// notarized) automatically.

const { existsSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const publish = { provider: 'github', owner: 'UncleKraken', repo: 'hosanna-live', releaseType: 'release' };

const macSigned = Boolean(process.env.CSC_LINK);
const macNotarize = macSigned && Boolean(process.env.APPLE_TEAM_ID);

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'org.hosannalive.app',
  productName: 'Hosanna Live',
  copyright: 'Hosanna Live contributors, GPL-3.0',
  directories: { output: 'release', buildResources: 'build' },
  files: ['dist/**', 'package.json'],
  extraResources: [
    { from: '../../packages/web/dist', to: 'web' },
    { from: '../../resources', to: 'resources' },
  ],
  // Where the installed app looks for updates (Help › Check for updates).
  // electron-builder only writes the update files here (latest.yml,
  // latest-mac.yml); GitHub Actions uploads them to the Release.
  publish,
  // The installed app cannot update without resources/app-update.yml. electron-builder
  // writes it only when the installer is built in the same run, but the release
  // workflow builds the app folder first (so it can be signed), so write it here.
  afterPack: ({ appOutDir, packager, electronPlatformName }) => {
    if (electronPlatformName !== 'win32') return;
    const file = join(packager.getResourcesDir(appOutDir), 'app-update.yml');
    if (existsSync(file)) return;
    const { provider, owner, repo } = publish;
    const info = { provider, owner, repo, updaterCacheDirName: packager.appInfo.updaterCacheDirName };
    writeFileSync(file, Object.entries(info).map(([k, v]) => `${k}: ${JSON.stringify(v)}\n`).join(''));
  },
  // macOS only lets a signed app replace itself; the app reads this flag.
  extraMetadata: { macAutoUpdate: macSigned },

  win: {
    target: [
      { target: 'nsis', arch: ['x64'] },
      { target: 'portable', arch: ['x64'] },
    ],
  },
  nsis: {
    oneClick: false,
    // Installs for all users (asks for admin once) so the firewall rule can be added.
    perMachine: true,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'Hosanna Live',
    include: 'build/installer.nsh',
    artifactName: 'Hosanna-Live-Setup-${version}.${ext}',
  },
  portable: {
    artifactName: 'Hosanna-Live-Portable-${version}.${ext}',
  },

  mac: {
    category: 'public.app-category.productivity',
    // The .dmg is for people; the .zip is what auto-update downloads.
    target: [
      { target: 'dmg', arch: ['universal'] },
      { target: 'zip', arch: ['universal'] },
    ],
    artifactName: 'Hosanna-Live-${version}-mac.${ext}',
    identity: macSigned ? undefined : '-',
    hardenedRuntime: true,
    entitlements: 'build/entitlements.mac.plist',
    entitlementsInherit: 'build/entitlements.mac.plist',
    notarize: macNotarize,
    extendInfo: {
      NSLocalNetworkUsageDescription:
        'Hosanna Live lets phones and tablets on your church network control the presentation.',
    },
  },
  dmg: {
    title: 'Hosanna Live ${version}',
  },

  linux: {
    target: ['AppImage'],
    executableName: 'hosanna-live',
    category: 'Office',
    artifactName: 'Hosanna-Live-${version}-linux.${ext}',
  },
};
