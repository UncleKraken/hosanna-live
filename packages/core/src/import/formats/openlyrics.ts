/**
 * OpenLyrics XML: the export format of OpenLP, also used by several other
 * apps. Supports parallel translations (verse lang attribute), chords (0.8
 * and 0.9 styles), songbooks and the verse order.
 */
import { buildSong, type PartInput } from '../build.js';
import type { LyricsImportResult } from '../lyrics.js';
import { attr, child, elements, localName, textOf, type XmlElement } from '../xml.js';

export function isOpenLyrics(root: XmlElement): boolean {
  return localName(root.name) === 'song' && !!child(root, 'lyrics') && !!child(root, 'properties');
}

function linesText(el: XmlElement): string {
  let s = '';
  for (const c of el.children) {
    if (typeof c === 'string') {
      s += c.replace(/\s*\n\s*/g, ' ');
      continue;
    }
    const n = localName(c.name);
    if (n === 'br') s += '\n';
    else if (n === 'comment') continue;
    else if (n === 'chord') {
      const name = attr(c, 'name') ?? `${attr(c, 'root') ?? ''}${attr(c, 'structure') ? '' : ''}${attr(c, 'bass') ? `/${attr(c, 'bass')}` : ''}`;
      if (name) s += `[${name}]`;
      s += linesText(c);
    } else s += linesText(c);
  }
  return s;
}

export function openLyricsToSong(root: XmlElement, fallbackTitle?: string): LyricsImportResult {
  const props = child(root, 'properties');
  const titles = elements(child(props, 'titles') ?? { name: '', attrs: {}, children: [] }, 'title').map((t) => textOf(t).trim()).filter(Boolean);
  const authors = elements(child(props, 'authors') ?? { name: '', attrs: {}, children: [] }, 'author').map((a) => textOf(a).trim()).filter(Boolean);
  const books = elements(child(props, 'songbooks') ?? { name: '', attrs: {}, children: [] }, 'songbook')
    .map((b) => ({ book: attr(b, 'name') ?? '', number: attr(b, 'entry') ?? '' }))
    .filter((b) => b.book && b.number);
  const lyrics = child(root, 'lyrics')!;
  const byName = new Map<string, PartInput & { lines: Record<string, string[]> }>();
  const langs: string[] = [];
  for (const v of elements(lyrics, 'verse')) {
    const name = (attr(v, 'name') ?? `v${byName.size + 1}`).toLowerCase();
    const lang = attr(v, 'lang') ?? 'und';
    if (!langs.includes(lang)) langs.push(lang);
    const lines = elements(v, 'lines').flatMap((l) => linesText(l).split('\n'));
    let part = byName.get(name);
    if (!part) {
      part = { key: name, label: name, lines: {} };
      byName.set(name, part);
    }
    part.lines[lang] = [...(part.lines[lang] ?? []), ...lines];
  }
  const order = textOf(child(props, 'verseOrder')).trim().toLowerCase().split(/\s+/).filter(Boolean);
  const tempo = Number(textOf(child(props, 'tempo')));
  const result = buildSong({
    title: titles[0],
    fallbackTitle,
    authors,
    copyright: textOf(child(props, 'copyright')).trim() || undefined,
    ccliNumber: textOf(child(props, 'ccliNo')).trim() || undefined,
    key: textOf(child(props, 'key')).trim() || undefined,
    tempo: Number.isFinite(tempo) && tempo > 0 ? tempo : undefined,
    songbooks: books,
    language: langs[0] ?? 'und',
    parts: [...byName.values()],
    order,
  });
  result.song.alternateTitles = titles.slice(1);
  return result;
}
