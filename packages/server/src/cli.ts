#!/usr/bin/env node
/**
 * Run the host without Electron: for development, a headless Linux box or a
 * Raspberry Pi. Outputs are then browser pages (/output/main).
 *
 *   node packages/server/dist/cli.js [--port 7070] [--data ./data]
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HostServer } from './server.js';

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1]! : fallback;
};

const here = dirname(fileURLToPath(import.meta.url));
const { version } = JSON.parse(readFileSync(resolve(here, '../../../package.json'), 'utf8')) as { version: string };
const server = new HostServer({
  appVersion: version,
  dataDir: resolve(arg('data', './data')),
  webRoot: resolve(here, '../../web/dist'),
  resourcesDir: resolve(here, '../../../resources'),
  siteSongbook: true,
  port: Number(arg('port', '7070')),
});
await server.start();
const token = server.auth.createSessionToken('admin', 'Host console');
const { pin } = await server.pairingQr();
const base = server.urls[0] ?? `http://localhost:${server.port}`;
console.log(`Hosanna Live host running.
  Admin controller (this computer): http://localhost:${server.port}/#token=${token}
  Phones and tablets:               ${base}   PIN ${pin}
  Audience output:                  ${base}/output/main
  Stage view:                       ${base}/stage
  Livestream (OBS / vMix):          ${base}/output/stream`);

const stop = async () => {
  await server.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
