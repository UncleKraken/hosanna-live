/**
 * Install the songbooks that ship with the app (resources/songbooks).
 * See resources/songbooks/README.md for the folder format.
 *
 * Each songbook is installed once per manifest version. Songs get a stable id
 * derived from the songbook id and the song number, so a newer app version
 * only adds the songs a church does not have yet and never overwrites songs
 * the church has edited.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { importLyrics, type LangCode, type Song } from '@hosanna/core';
import type { Library } from './db.js';

export interface SongbookManifest {
  /** Stable id, also the folder name, e.g. "adhurojme-se-bashku". */
  id: string;
  /** Display name stored on each song, e.g. "Adhurojmë së bashku". */
  name: string;
  language: LangCode;
  /** Bumped whenever songs are added or fixed. */
  version: number;
  license?: string;
  copyright?: string;
  authors?: string[];
  tags?: string[];
}

export interface SongbookInstallResult {
  id: string;
  added: number;
  skipped: number;
}

const SETTING = 'songbooks.installed';
const SONG_FILE = /\.(txt|cho|chordpro|crd)$/i;

/** UUID-shaped id that is the same on every install for this book + number. */
export function songbookSongId(bookId: string, number: string): string {
  const h = createHash('sha1').update(`hosanna-songbook:${bookId}:${number}`).digest('hex');
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** "012 Ti je i madh.txt" → { number: "012" → "12", title: "Ti je i madh" } */
function fromFileName(file: string): { number?: string; title?: string } {
  const stem = basename(file, extname(file));
  const m = stem.match(/^(\d{1,4}[a-z]?)(?:[\s._-]+(.+))?$/i);
  if (!m) return { title: stem };
  return { number: m[1]!.replace(/^0+(?=\d)/, ''), title: m[2]?.trim() };
}

/**
 * Light ChordPro support for bundled files: {title}, {key}, {artist}/{author},
 * {copyright} and the section directives become the plain-text form the
 * lyrics importer reads. Files without directives pass through unchanged.
 */
export function chordproToText(src: string): { text: string; title?: string; key?: string; authors: string[]; copyright?: string } {
  const out: string[] = [];
  const authors: string[] = [];
  let title: string | undefined;
  let key: string | undefined;
  let copyright: string | undefined;
  for (const line of src.replace(/\r\n?/g, '\n').split('\n')) {
    const d = line.trim().match(/^\{\s*([a-z_-]+)\s*(?::\s*(.*?))?\s*\}$/i);
    if (!d) {
      if (!line.trim().startsWith('#')) out.push(line);
      continue;
    }
    const name = d[1]!.toLowerCase();
    const value = d[2]?.trim() ?? '';
    if (name === 'title' || name === 't') title = value;
    else if (name === 'key') key = value;
    else if (name === 'artist' || name === 'author' || name === 'composer' || name === 'lyricist') authors.push(value);
    else if (name === 'copyright') copyright = value;
    else if (name === 'soc' || name === 'start_of_chorus') out.push('', value || 'Chorus');
    else if (name === 'sov' || name === 'start_of_verse') out.push('', value || 'Verse');
    else if (name === 'sob' || name === 'start_of_bridge') out.push('', value || 'Bridge');
    else if (name.startsWith('eo') || name.startsWith('end_of_')) out.push('');
    else if (name === 'chorus') out.push('', 'Chorus', '');
    else if (name === 'c' || name === 'comment' || name === 'ci' || name === 'comment_italic') out.push('', value);
  }
  return { text: out.join('\n'), title, key, authors, copyright };
}

/** Build songs for one songbook folder. Pure apart from reading the files. */
export function readSongbook(dir: string): { manifest: SongbookManifest; songs: Song[] } {
  const manifest = JSON.parse(readFileSync(join(dir, 'songbook.json'), 'utf8')) as SongbookManifest;
  const songsDir = existsSync(join(dir, 'songs')) ? join(dir, 'songs') : dir;
  const files = readdirSync(songsDir)
    .filter((f) => SONG_FILE.test(f))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const songs: Song[] = [];
  for (const file of files) {
    const raw = readFileSync(join(songsDir, file), 'utf8').replace(/^﻿/, '');
    const cp = chordproToText(raw);
    const named = fromFileName(file);
    // Put the title back on top so the importer also reads a "12. Title" number.
    const text = cp.title ? `${cp.title}\n\n${cp.text}` : cp.text;
    const { song } = importLyrics(text, {
      language: manifest.language,
      songbook: manifest.name,
      fallbackTitle: named.title,
    });
    const number = song.songbooks[0]?.number ?? named.number;
    if (!number) throw new Error(`${manifest.id}/${file}: no song number in file name or title`);
    song.id = songbookSongId(manifest.id, number);
    song.songbooks = [{ book: manifest.name, number }];
    if (cp.key) song.key = cp.key;
    if (cp.authors.length) song.authors = cp.authors;
    if (!song.authors.length && manifest.authors) song.authors = [...manifest.authors];
    song.copyright = cp.copyright ?? song.copyright ?? manifest.copyright;
    song.license = manifest.license ?? 'permission';
    song.tags = [...new Set([...(manifest.tags ?? []), manifest.name])];
    songs.push(song);
  }
  return { manifest, songs };
}

export function installBundledSongbooks(library: Library, dir: string): SongbookInstallResult[] {
  if (!existsSync(dir)) return [];
  const installed = library.getSetting<Record<string, number>>(SETTING, {});
  const results: SongbookInstallResult[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !existsSync(join(dir, entry.name, 'songbook.json'))) continue;
    const { manifest, songs } = readSongbook(join(dir, entry.name));
    if ((installed[manifest.id] ?? 0) >= manifest.version) continue;
    let added = 0;
    for (const song of songs) {
      if (library.getSong(song.id)) continue;
      library.saveSong(song);
      added++;
    }
    installed[manifest.id] = manifest.version;
    results.push({ id: manifest.id, added, skipped: songs.length - added });
  }
  if (results.length) library.setSetting(SETTING, installed);
  return results;
}
