/**
 * CCLI SongSelect downloads: the .usr "import file" and the plain-text
 * lyrics (.txt) with SongSelect's footer.
 */
import { buildSong } from '../build.js';
import { importLyrics, type LyricsImportOptions, type LyricsImportResult } from '../lyrics.js';

export function isSongSelectUsr(text: string): boolean {
  return /^\s*\[File\]/i.test(text) && /SongSelect/i.test(text.slice(0, 400));
}

export function songSelectUsrToSong(text: string, fallbackTitle?: string): LyricsImportResult {
  const values: Record<string, string> = {};
  let ccli: string | undefined;
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const sec = line.match(/^\s*\[S\s*A?(\d+)\]/i);
    if (sec) ccli = sec[1];
    const kv = line.match(/^([A-Za-z]+)=(.*)$/);
    if (kv) values[kv[1]!.toLowerCase()] = kv[2]!;
  }
  const fields = (values.fields ?? '').split('/t');
  const words = (values.words ?? '').split('/t');
  const parts = words.map((w, i) => ({ label: fields[i] ?? '', lines: w.split('/n') }));
  return buildSong({
    title: values.title,
    fallbackTitle,
    authors: (values.author ?? '').split('|').map((a) => a.trim()),
    copyright: values.copyright ? `© ${values.copyright.replace(/^©\s*/, '')}` : undefined,
    ccliNumber: ccli,
    key: values.keys?.split(/[,|]/)[0],
    tags: (values.themes ?? '').split(/\/t|\|/).map((t) => t.trim()).filter(Boolean),
    parts,
  });
}

const SONGSELECT_FOOTER = /^(?:For use solely with|CCLI License|Note: Reproduction|Terms of Use)/i;

/** Plain-text lyrics, with SongSelect's footer understood when present. */
export function textToSong(text: string, opts: LyricsImportOptions = {}): LyricsImportResult {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const songIdx = lines.findIndex((l) => /^\s*CCLI Song\s*#?\s*\d+/i.test(l));
  if (songIdx < 0) return importLyrics(text, opts);
  const ccli = lines[songIdx]!.match(/(\d+)/)?.[1];
  let bodyEnd = songIdx;
  let authors: string[] = [];
  const splitAuthors = (l: string) => l.split(/\s*[|,]\s*/).map((a) => a.trim()).filter(Boolean);
  // 2023+ layout: the authors line sits right above "CCLI Song #".
  const above = lines[songIdx - 1]?.trim();
  if (above && !(lines[songIdx - 2]?.trim()) && !/^(?:©|\(c\))/i.test(above)) {
    authors = splitAuthors(above);
    bodyEnd = songIdx - 1;
  }
  const copyright: string[] = [];
  for (const l of lines.slice(songIdx + 1)) {
    const t = l.trim();
    if (!t || SONGSELECT_FOOTER.test(t)) continue;
    if (/^(?:©|\(c\))/i.test(t) || copyright.length) copyright.push(t);
    else if (!authors.length) authors = splitAuthors(t);
  }
  const result = importLyrics(lines.slice(0, bodyEnd).join('\n'), opts);
  if (ccli) result.song.ccliNumber = ccli;
  if (authors.length) result.song.authors = authors;
  if (copyright.length) result.song.copyright = copyright.join(' · ');
  return result;
}
