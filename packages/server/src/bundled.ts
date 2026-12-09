/**
 * Install the Bibles that ship with the app (resources/bibles) on first start.
 * See resources/bibles/README.md for sources and licenses.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { parseBibleCsv, parseUsfm } from '@hosanna/core';
import type { BibleMeta, BibleStore } from './bible.js';

interface Manifest extends BibleMeta {
  file: string;
  format: 'csv-book-order' | 'csv' | 'usfm';
}

export function installBundledBibles(store: BibleStore, dir: string): string[] {
  if (!existsSync(dir)) return [];
  const installed: string[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    const m = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Manifest;
    if (store.has(m.id) || existsSync(join(store.dir, `${m.id}.removed`))) continue;
    let raw = readFileSync(join(dir, m.file));
    if (m.file.endsWith('.gz')) raw = gunzipSync(raw);
    const text = raw.toString('utf8');
    const verses = m.format === 'usfm' ? parseUsfm(text) : parseBibleCsv(text, { byOrder: m.format === 'csv-book-order' });
    const { file: _f, format: _fmt, ...meta } = m;
    store.importVerses(meta, verses);
    installed.push(m.id);
  }
  return installed;
}

/** Ids of the Bibles that ship with the app: backups and sync leave them out. */
export function bundledBibleIds(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const ids: string[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    try {
      ids.push((JSON.parse(readFileSync(join(dir, f), 'utf8')) as Manifest).id);
    } catch {
      /* not a manifest */
    }
  }
  return ids;
}
