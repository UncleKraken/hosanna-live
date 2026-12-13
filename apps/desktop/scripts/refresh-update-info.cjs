// After the Windows installer has been code-signed (SignPath adds a signature to
// the .exe, which changes its bytes), the update files electron-builder wrote
// before signing no longer match: latest.yml holds the old SHA-512 and size,
// and the .blockmap describes the old bytes. Installed copies of Hosanna Live
// would then refuse the update ("sha512 checksum mismatch").
//
// This script recomputes them from the signed files, the same way
// electron-builder does:
//   node scripts/refresh-update-info.cjs <folder with latest.yml and the signed .exe>
//
// Used by .github/workflows/release.yml; safe to run again.

'use strict';

const { readFileSync, writeFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');

const builderLib = require.resolve('app-builder-lib');
const yaml = require(require.resolve('js-yaml', { paths: [builderLib] }));
const { buildBlockMap } = require(require.resolve('app-builder-lib/out/targets/blockmap/blockmap', { paths: [builderLib] }));

async function main() {
  const dir = process.argv[2];
  if (!dir) throw new Error('Usage: refresh-update-info.cjs <release folder>');
  const ymlPath = join(dir, 'latest.yml');
  if (!existsSync(ymlPath)) throw new Error(`${ymlPath} not found`);

  const info = yaml.load(readFileSync(ymlPath, 'utf8'));
  if (!info || !Array.isArray(info.files) || info.files.length === 0) throw new Error('latest.yml has no files');

  for (const file of info.files) {
    const exe = join(dir, file.url);
    // Writes <exe>.blockmap and returns the SHA-512 and size of the signed file.
    const result = await buildBlockMap(exe, 'gzip', `${exe}.blockmap`);
    console.log(`${file.url}: ${file.size} -> ${result.size} bytes`);
    file.sha512 = result.sha512;
    file.size = result.size;
    if (info.path === file.url) info.sha512 = result.sha512;
  }

  writeFileSync(ymlPath, yaml.dump(info, { lineWidth: 8000 }));
  console.log(`Updated ${ymlPath}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
