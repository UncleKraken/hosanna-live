/**
 * The library as a set of plain records (one per song, service plan,
 * presentation and shared setting) plus media and Bible files. Backups and
 * folder sync both use this shape, so a backup file unzipped is laid out
 * exactly like a sync folder:
 *
 *   songs/<id>.json  plans/<id>.json  presentations/<id>.json
 *   settings/<key>.json  media/<file>  bibles/<id>.db
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Plan, Presentation, Song } from '@hosanna/core';
import type { BibleStore } from './bible.js';
import type { Library } from './db.js';
import type { PresentationStore } from './presentations.js';

export type RecordKind = 'songs' | 'plans' | 'presentations' | 'settings';
export const RECORD_KINDS: RecordKind[] = ['songs', 'plans', 'presentations', 'settings'];

/**
 * Settings that belong to one computer and never travel: screen assignments,
 * first-launch progress, backup and sync choices, app updates, and the demo-content marker.
 */
const LOCAL_SETTINGS = new Set(['displays', 'setup', 'backup', 'sync', 'seeded', 'demoIds', 'lastPlan', 'updates', 'autoUpdate']);

export function isLocalSetting(key: string): boolean {
  return LOCAL_SETTINGS.has(key) || key.startsWith('backup.') || key.startsWith('sync.');
}

export const RECORD_ID = /^[A-Za-z0-9_-]{1,80}$/;
export const SETTING_KEY = /^[A-Za-z0-9._-]{1,64}$/;
export const MEDIA_FILE = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,120}\.(jpg|jpeg|png|webp|gif|svg|mp4|webm|mov|m4v|mp3|m4a|aac|wav|ogg|flac|woff2?|ttf|otf)$/i;
export const BIBLE_FILE = /^([A-Za-z0-9_-]{1,32})\.db$/;
export const VIDEO_FILE = /\.(mp4|webm|mov|m4v)$/i;

export interface LibraryParts {
  library: Library;
  presentations: PresentationStore;
  bibles: BibleStore;
  mediaDir: string;
  /** Translations installed from the app's own resources: every computer has them already. */
  bundledBibles: Set<string>;
}

export interface LibRecord {
  kind: RecordKind;
  id: string;
  /** What is written to disk: the record itself, or { value } for a setting. */
  data: unknown;
  hash: string;
  updatedAt: string;
  /** Title or name, for messages about conflicts. */
  label: string;
}

export const keyOf = (kind: RecordKind, id: string) => `${kind}/${id}`;

export function hashOf(data: unknown): string {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 32);
}

export function makeRecord(kind: RecordKind, id: string, data: unknown): LibRecord {
  const d = data as { updatedAt?: string; title?: string; name?: string };
  return {
    kind,
    id,
    data,
    hash: hashOf(data),
    updatedAt: typeof d?.updatedAt === 'string' ? d.updatedAt : '',
    label: kind === 'settings' ? id : String(d?.title ?? d?.name ?? id),
  };
}

/** Every record in the local library, by "kind/id". */
export function collectRecords(parts: LibraryParts): Map<string, LibRecord> {
  const out = new Map<string, LibRecord>();
  const add = (r: LibRecord) => out.set(keyOf(r.kind, r.id), r);
  for (const s of parts.library.allSongs()) if (RECORD_ID.test(s.id)) add(makeRecord('songs', s.id, s));
  for (const p of parts.library.allPlans()) if (RECORD_ID.test(p.id)) add(makeRecord('plans', p.id, p));
  for (const id of parts.presentations.ids()) {
    const p = parts.presentations.get(id);
    if (p && RECORD_ID.test(id)) add(makeRecord('presentations', id, p));
  }
  for (const [key, value] of Object.entries(parts.library.allSettings())) {
    if (isLocalSetting(key) || !SETTING_KEY.test(key)) continue;
    add(makeRecord('settings', key, { value }));
  }
  return out;
}

/** Check that data read from a file really is a record of that kind before it reaches the library. */
export function validRecord(kind: RecordKind, id: string, data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const d = data as Record<string, unknown>;
  switch (kind) {
    case 'songs':
      return d.id === id && typeof d.title === 'string' && Array.isArray(d.sections);
    case 'plans':
      return d.id === id && typeof d.name === 'string' && Array.isArray(d.items);
    case 'presentations':
      return d.id === id && typeof d.title === 'string' && Array.isArray(d.slides);
    case 'settings':
      return 'value' in d && !isLocalSetting(id);
  }
}

/** Put one record into the local library exactly as given. */
export function applyRecord(parts: LibraryParts, kind: RecordKind, id: string, data: unknown): void {
  switch (kind) {
    case 'songs':
      return parts.library.putSongRaw(data as Song);
    case 'plans':
      return parts.library.putPlanRaw(data as Plan);
    case 'presentations':
      return parts.presentations.putRaw(data as Presentation);
    case 'settings':
      return parts.library.setSetting(id, (data as { value: unknown }).value);
  }
}

export function removeRecord(parts: LibraryParts, kind: RecordKind, id: string): void {
  switch (kind) {
    case 'songs':
      parts.library.deleteSong(id);
      return;
    case 'plans':
      parts.library.deletePlan(id);
      return;
    case 'presentations':
      parts.presentations.delete(id);
      return;
    case 'settings':
      parts.library.deleteSetting(id);
      return;
  }
}

/**
 * A copy of a record under a new id with "(name)" after its title: used when
 * two computers changed the same song before syncing, so neither edit is lost.
 */
export function copyWithSuffix(rec: LibRecord, newId: string, suffix: string): unknown {
  const d: Record<string, unknown> = { ...(rec.data as Record<string, unknown>), id: newId };
  if (rec.kind === 'plans') d.name = `${String(d.name)} (${suffix})`;
  else d.title = `${String(d.title)} (${suffix})`;
  return d;
}

export interface FileInfo {
  name: string;
  path: string;
  size: number;
}

export function listMediaFiles(dir: string, opts: { videos?: boolean } = {}): FileInfo[] {
  if (!existsSync(dir)) return [];
  const out: FileInfo[] = [];
  for (const name of readdirSync(dir)) {
    if (!MEDIA_FILE.test(name)) continue;
    if (opts.videos === false && VIDEO_FILE.test(name)) continue;
    const path = join(dir, name);
    const st = statSync(path, { throwIfNoEntry: false });
    if (st?.isFile()) out.push({ name, path, size: st.size });
  }
  return out;
}

/** Bible translations the user added (bundled ones are skipped: every install has them). */
export function listOwnBibles(parts: LibraryParts): Array<{ id: string; path: string }> {
  const out: Array<{ id: string; path: string }> = [];
  for (const b of parts.bibles.list()) {
    if (parts.bundledBibles.has(b.id)) continue;
    const path = parts.bibles.fileOf(b.id);
    if (path && existsSync(path)) out.push({ id: b.id, path });
  }
  return out;
}

/** A short fingerprint of everything that a backup would hold, to skip identical auto backups. */
export function fingerprint(parts: LibraryParts): string {
  const h = createHash('sha256');
  const recs = [...collectRecords(parts).entries()].sort(([a], [b]) => a.localeCompare(b));
  for (const [k, r] of recs) h.update(`${k}=${r.hash};`);
  for (const f of listMediaFiles(parts.mediaDir).sort((a, b) => a.name.localeCompare(b.name))) h.update(`m:${f.name}:${f.size};`);
  for (const b of listOwnBibles(parts)) h.update(`b:${b.id};`);
  return h.digest('hex').slice(0, 32);
}
