/**
 * OpenSong songs (XML without extension, or .xml). Lyrics use OpenSong's own
 * markup: "[V]" tags, "." chord lines, numbered lines for several verses,
 * ";" comments and "|" line breaks.
 */
import { buildSong, type PartInput } from '../build.js';
import { mergeChords, type LyricsImportResult } from '../lyrics.js';
import { child, localName, textOf, type XmlElement } from '../xml.js';

export function isOpenSong(root: XmlElement): boolean {
  return localName(root.name) === 'song' && !!child(root, 'lyrics') && !child(root, 'properties');
}

export function parseOpenSongLyrics(text: string): PartInput[] {
  const parts = new Map<string, PartInput & { lines: string[] }>();
  let tag = 'V';
  let pendingChord: string | null = null;
  const add = (key: string, line: string) => {
    let p = parts.get(key);
    if (!p) {
      p = { key, label: key, lines: [] };
      parts.set(key, p);
    }
    p.lines.push(...line.split(/\|\|?/).map((l) => l.replace(/_/g, '').trim()));
  };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*\[[^\]]+\]\s*$/.test(raw)) {
      tag = raw.trim().slice(1, -1).trim().toUpperCase();
      pendingChord = null;
      continue;
    }
    if (raw.startsWith(';')) continue;
    if (raw.startsWith('.')) {
      pendingChord = raw.slice(1);
      continue;
    }
    const numbered = raw.match(/^(\d)(.*)$/);
    const body = numbered ? numbered[2]! : raw.replace(/^ /, '');
    if (!body.trim()) {
      if (!numbered) pendingChord = null;
      continue;
    }
    const lyric = pendingChord !== null ? mergeChords(pendingChord, body) : body;
    if (numbered) {
      const base = tag.replace(/\d+$/, '');
      add(`${base}${numbered[1]}`, lyric);
    } else {
      add(/\d$/.test(tag) || tag.length > 1 ? tag : tag === 'V' ? 'V1' : tag, lyric);
      pendingChord = null;
    }
  }
  return [...parts.values()];
}

export function openSongToSong(root: XmlElement, fallbackTitle?: string): LyricsImportResult {
  const get = (n: string) => textOf(child(root, n)).trim();
  const parts = parseOpenSongLyrics(textOf(child(root, 'lyrics')));
  const order = get('presentation').toUpperCase().split(/[\s,]+/).filter(Boolean);
  const hymn = get('hymn_number');
  const result = buildSong({
    title: get('title'),
    fallbackTitle,
    authors: get('author').split(/\s*(?:,|&| and )\s*/).filter(Boolean),
    copyright: get('copyright') || undefined,
    ccliNumber: get('ccli') || undefined,
    key: get('key') || undefined,
    songbooks: hymn ? [{ book: 'OpenSong', number: hymn }] : undefined,
    parts,
    order,
  });
  const aka = get('aka');
  if (aka) result.song.alternateTitles.push(aka);
  return result;
}
