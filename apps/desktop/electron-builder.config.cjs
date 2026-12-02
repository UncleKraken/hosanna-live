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
  publish: null, // GitHub Actions uploads the files to the release itself.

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
    target: [{ target: 'dmg', arch: ['universal'] }],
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
