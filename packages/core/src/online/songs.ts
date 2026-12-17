/**
 * Online song sources: turn what each source returns into searchable
 * catalog entries and into finished songs. Pure functions, no I/O: the host
 * does the fetching and caching (packages/server/src/online.ts).
 *
 * Sources:
 *  - "asb":    Adhurojmë së Bashku, the Albanian worship songs site (lyrics
 *              with chords and [V1]/[CH] part labels, kept in Supabase).
 *  - "ows":    Open Worship Songs, a community ChordPro collection on GitHub
 *              (English, Spanish, Portuguese; hymns and popular songs).
 *  - "lrclib": LRCLIB, an open lyrics database for apps (lyrics only).
 */
import type { LangCode, Song } from '../model.js';
import { fold } from '../text/fold.js';
import { stripChords } from '../model.js';
import { importLyrics, type LyricsImportResult } from '../import/lyrics.js';
import { buildSong, guessLanguage, type PartInput } from '../import/build.js';
import { isChordLine, mergeChords } from '../import/lyrics.js';
import { chordProToSong } from '../import/formats/chordpro.js';
import { readZip, decodeText } from '../import/zip.js';

export type OnlineSource = 'asb' | 'ows' | 'lrclib';
export const ONLINE_SOURCES: OnlineSource[] = ['asb', 'ows', 'lrclib'];

/** One search result, before the song is fetched and saved. */
export interface OnlineHit {
  source: OnlineSource;
  /** Id inside the source (row id, file path, LRCLIB id). */
  id: string;
  title: string;
  artist?: string;
  firstLine?: string;
  language?: LangCode;
  key?: string;
  hasChords: boolean;
  /** "hymn" or "popular" for Open Worship Songs. */
  kind?: string;
  /** Picture the source shows for the song (an https address). */
  image?: string;
  /** A recording of the song (YouTube address). */
  youtube?: string;
}

/** A searchable entry kept in the host's cache. `text` is the full song in the source's own format. */
export interface CatalogEntry extends OnlineHit {
  /** Other titles to match, e.g. the English original of an Albanian song. */
  alt?: string[];
  text: string;
}

// ---- Adhurojmë së Bashku -------------------------------------------------

/** A row of the site's `songs` table (only the columns we read). */
export interface AsbRow {
  id: number | string;
  title?: string | null;
  original?: string | null;
  artist?: string | null;
  key?: string | null;
  capo?: number | null;
  bpm?: number | null;
  lyrics_guitar?: string | null;
  lyrics_piano?: string | null;
  thumb_url?: string | null;
  youtube?: string | null;
}

export const ASB_COLUMNS = 'id,title,original,artist,key,capo,bpm,lyrics_guitar,lyrics_piano,thumb_url,youtube';

const httpsUrl = (u: string | null | undefined): string | undefined => {
  const t = (u ?? '').trim();
  return /^https:\/\/\S+$/.test(t) ? t : undefined;
};

export function asbEntries(rows: AsbRow[]): CatalogEntry[] {
  const out: CatalogEntry[] = [];
  for (const r of rows) {
    const text = (r.lyrics_guitar || r.lyrics_piano || '').trim();
    const title = (r.title ?? '').trim();
    if (!text || !title) continue;
    out.push({
      source: 'asb',
      id: String(r.id),
      title,
      artist: r.artist?.trim() || undefined,
      alt: unwrap(r.original) ? [unwrap(r.original)!] : undefined,
      key: r.key?.trim() || undefined,
      image: httpsUrl(r.thumb_url),
      youtube: httpsUrl(r.youtube),
      language: 'sq',
      hasChords: hasChordLines(text),
      firstLine: firstLyricLine(text),
      text: [
        text,
        // Keep the extra facts with the text so the cache is one list.
        `\u0000${JSON.stringify({ capo: r.capo || undefined, bpm: r.bpm || undefined })}`,
      ].join('\n'),
    });
  }
  return out;
}

/** The site writes English titles in brackets: "( He is Jehovah )" -> "He is Jehovah". */
function unwrap(s: string | null | undefined): string | undefined {
  const t = (s ?? '').trim().replace(/^\((.*)\)$/s, '$1').trim();
  return t || undefined;
}

// The site's own section tags: [V1] [CH] [BR] [PR] [INTRO] [OUTRO] [TAG],
// chord-only [INST] [IL] [SOLO], and Albanian words (Strofa 2, Refreni, Ura).
// Typed by hand, so a space before the number ([BR 1]) and a bare [V] occur.
const ASB_TAG = /^\[?(V\s*\d*|CH\s*\d*|BR\s*\d*|PR\s*\d*|INST\s*\d*|INTRO\s*\d*|OUTRO\s*\d*|IL\s*\d*|TAG\s*\d*|SOLO\s*\d*|Strofa\s*\d*|Refreni\s*(?:Fund)?\s*\d*|Ura\s*\d*|ParaRefreni\s*\d*|Hyrja|Fundi)\]?\s*:?\s*$/i;

function asbPart(tag: string): Pick<PartInput, 'kind' | 'number' | 'label'> | null {
  const t = tag.replace(/\s+/g, '').toUpperCase();
  const n = Number(t.match(/(\d+)$/)?.[1]) || undefined;
  if (/^(?:INST|IL|SOLO)/.test(t)) return null; // chord-only, nothing to project
  if (/^(?:V|STROFA)/.test(t)) return { kind: 'verse', number: n }; // unnumbered: counted by the caller
  if (/^PARAREFRENI|^PR/.test(t)) return { kind: 'prechorus', number: n };
  if (/^(?:CH|REFRENI)/.test(t)) return { kind: 'chorus', number: n && n > 1 ? n : undefined };
  if (/^(?:BR|URA)/.test(t)) return { kind: 'bridge', number: n && n > 1 ? n : undefined };
  if (/^(?:INTRO|HYRJA)/.test(t)) return { kind: 'intro' };
  if (/^(?:OUTRO|FUNDI)/.test(t)) return { kind: 'ending' };
  if (/^TAG/.test(t)) return { kind: 'tag' };
  return { label: tag };
}

/**
 * Read a song as the site stores it: chord lines above lyric lines, and an
 * optional English line in brackets under each Albanian line, which becomes
 * the song's second language.
 */
export function asbTextToSong(text: string, title: string): LyricsImportResult {
  type Cur = { part: Pick<PartInput, 'kind' | 'number' | 'label'> | null; sq: string[]; en: Array<string | undefined>; chord?: string };
  const parts: Cur[] = [];
  let cur: Cur | null = null;
  let lastVerse = 0;
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const tag = line.trim().match(ASB_TAG);
    if (tag) {
      const part = asbPart(tag[1]!);
      // A bare [V] is the next verse.
      if (part?.kind === 'verse') lastVerse = part.number ??= lastVerse + 1;
      cur = { part, sq: [], en: [] };
      parts.push(cur);
      continue;
    }
    if (!line.trim()) continue;
    if (!cur) {
      cur = { part: { kind: 'verse', number: (lastVerse = 1) }, sq: [], en: [] };
      parts.push(cur);
    }
    if (isChordLine(line)) {
      cur.chord = line;
    } else if (/^\s*\(/.test(line) && cur.sq.length) {
      // "(English line)"; the closing bracket is sometimes forgotten.
      cur.en[cur.sq.length - 1] = line.trim().replace(/^\(|\)$/g, '').trim();
    } else {
      cur.sq.push(cur.chord ? mergeChords(cur.chord, line.trim()) : line.trim());
      cur.en.push(undefined);
      cur.chord = undefined;
    }
  }
  // A repeated line often has its translation written only the first time.
  const known = new Map<string, string>();
  const plain = (l: string) => fold(stripChords(l));
  for (const p of parts) p.sq.forEach((l, i) => p.en[i] && known.set(plain(l), p.en[i]!));
  for (const p of parts) p.sq.forEach((l, i) => (p.en[i] ??= known.get(plain(l))));
  const input: PartInput[] = [];
  parts.forEach((p, i) => {
    if (!p.part || !p.sq.length) return;
    // A translation is used only when every line of the part has one.
    const en = p.en.every((l) => !!l) ? (p.en as string[]) : null;
    input.push({ ...p.part, key: `p${i}`, lines: en ? { sq: p.sq, en } : { sq: p.sq } });
  });
  if (!input.length) return importLyrics(text, { fallbackTitle: title, language: 'sq' });
  return buildSong({ title, language: 'sq', parts: input });
}

// ---- Open Worship Songs ----------------------------------------------------

const OWS_LANG: Record<string, LangCode> = { en: 'en', es: 'es', pt: 'pt' };

/** Read the repository zip (GitHub "Download ZIP") into catalog entries. */
export async function owsEntriesFromZip(zip: Uint8Array): Promise<CatalogEntry[]> {
  const out: CatalogEntry[] = [];
  for (const e of readZip(zip)) {
    // "open-worship-songs-main/en/popular/way-maker.cho" -> "en/popular/way-maker.cho"
    const m = e.name.match(/^[^/]+\/((en|es|pt)\/([^/]+)\/[^/]+\.cho)$/);
    if (!m) continue;
    const entry = owsEntry(m[1]!, decodeText(await e.read()));
    if (entry) out.push(entry);
  }
  return out;
}

export function owsEntry(path: string, text: string): CatalogEntry | null {
  const [lang, folder] = path.split('/');
  const dir = (name: string) => text.match(new RegExp(`^\\{\\s*(?:${name})\\s*:\\s*(.*?)\\s*\\}\\s*$`, 'mi'))?.[1]?.trim();
  const title = dir('title|t') || path.split('/').pop()!.replace(/\.cho$/, '').replace(/-/g, ' ');
  if (!text.trim()) return null;
  return {
    source: 'ows',
    id: path,
    title,
    artist: dir('artist|subtitle|st') || undefined,
    key: dir('key') || undefined,
    language: OWS_LANG[lang ?? ''] ?? 'und',
    kind: /^(?:hymns|himnos|hinos)$/.test(folder ?? '') ? 'hymn' : 'popular',
    hasChords: /\[[A-H][^\]]{0,8}\]/.test(text),
    firstLine: firstLyricLine(text.replace(/^\{.*\}\s*$/gm, '')),
    text,
  };
}

// ---- LRCLIB --------------------------------------------------------------------

/** An item of https://lrclib.net/api/search. */
export interface LrclibItem {
  id: number;
  trackName?: string;
  name?: string;
  artistName?: string;
  albumName?: string;
  instrumental?: boolean;
  plainLyrics?: string | null;
}

export function lrclibHits(items: LrclibItem[], limit = 12): CatalogEntry[] {
  const seen = new Set<string>();
  const out: CatalogEntry[] = [];
  for (const it of items) {
    const title = (it.trackName || it.name || '').trim();
    const text = (it.plainLyrics ?? '').trim();
    if (!title || !text || it.instrumental) continue;
    // The same song appears once per album: keep the first.
    const k = `${fold(title)}|${fold(it.artistName ?? '')}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const lines = text.split('\n').filter((l) => l.trim());
    out.push({
      source: 'lrclib',
      id: String(it.id),
      title,
      artist: it.artistName?.trim() || undefined,
      language: guessLanguage(lines.slice(0, 30)),
      hasChords: false,
      firstLine: lines[0]?.trim(),
      text,
    });
    if (out.length >= limit) break;
  }
  return out;
}

// ---- search ----------------------------------------------------------------------

/**
 * Search a catalog. Every word must match somewhere (title, other titles,
 * artist or lyrics); title matches rank first. Accents are ignored, so
 * "adhurojme" finds "Adhurojmë".
 */
export function searchCatalog(entries: CatalogEntry[], query: string, limit = 20): CatalogEntry[] {
  // "10,000" and "10000" are the same number.
  const norm = (s: string) => fold(s.replace(/(\d)[,.](\d{3})/g, '$1$2'));
  const q = norm(query).trim();
  if (!q) return [];
  const words = q.split(/\s+/).filter(Boolean);
  const scored: Array<[number, CatalogEntry]> = [];
  for (const e of entries) {
    const title = norm(e.title);
    const alts = (e.alt ?? []).map(norm);
    const artist = norm(e.artist ?? '');
    let score = 0;
    if (title === q || alts.includes(q)) score = 100;
    else if (title.startsWith(q) || alts.some((a) => a.startsWith(q))) score = 80;
    else if (title.includes(q) || alts.some((a) => a.includes(q))) score = 60;
    else {
      const body = fold(stripChords(e.text.split('\u0000')[0]!));
      const head = `${title} ${alts.join(' ')}`;
      let all = true;
      let inHead = 0;
      for (const w of words) {
        if (head.includes(w)) inHead++;
        else if (!artist.includes(w) && !body.includes(w)) {
          all = false;
          break;
        }
      }
      if (!all) continue;
      score = 20 + inHead * 5 + (body.includes(q) ? 10 : 0);
    }
    scored.push([score, e]);
  }
  scored.sort((a, b) => b[0] - a[0] || a[1].title.localeCompare(b[1].title));
  return scored.slice(0, limit).map(([, e]) => e);
}

export function toHit(e: CatalogEntry): OnlineHit {
  const { text: _t, alt: _a, ...hit } = e;
  return hit;
}

// ---- entry -> song ---------------------------------------------------------------

const SOURCE_NAMES: Record<OnlineSource, string> = {
  asb: 'Adhurojmë së Bashku',
  ows: 'Open Worship Songs',
  lrclib: 'LRCLIB',
};

export function sourceName(s: OnlineSource): string {
  return SOURCE_NAMES[s];
}

/** Build a finished, arranged song from a catalog entry. */
export function entryToSong(e: CatalogEntry): LyricsImportResult {
  const [body, extraJson] = e.text.split('\n\u0000');
  let result: LyricsImportResult;
  if (e.source === 'ows') {
    result = chordProToSong(body!, e.title);
  } else if (e.source === 'asb') {
    result = asbTextToSong(body!, e.title);
  } else {
    result = importLyrics(body!, { fallbackTitle: e.title, language: e.language ?? 'und' });
  }
  const song: Song = result.song;
  song.title = e.title;
  if (e.alt?.length) song.alternateTitles = [...new Set([...song.alternateTitles, ...e.alt])];
  if (e.artist && !song.authors.length) song.authors = [e.artist];
  if (e.key && !song.key) song.key = e.key;
  if (e.image) song.artwork = e.image;
  if (e.youtube) song.youtube = e.youtube;
  let extra: { capo?: number; bpm?: number } = {};
  try {
    extra = extraJson ? JSON.parse(extraJson) : {};
  } catch {
    /* ignore */
  }
  if (extra.bpm && !song.tempo) song.tempo = extra.bpm;
  const notes = [`${SOURCE_NAMES[e.source]}`, extra.capo ? `Capo ${extra.capo}` : ''].filter(Boolean).join(' · ');
  song.notes = song.notes ? `${song.notes}\n${notes}` : notes;
  song.tags = [...new Set([...song.tags, `online:${e.source}`])];
  if (e.source === 'asb') song.license ??= 'permission';
  return result;
}

// ---- helpers -----------------------------------------------------------------------

function hasChordLines(text: string): boolean {
  return /^\s*(?:[A-H](?:#|b)?(?:m|maj|min|sus|dim|aug|add)?\d{0,2}(?:\/[A-H](?:#|b)?)?\s*){1,12}$/m.test(text) || /\[[A-H][^\]]{0,8}\]/.test(text);
}

function firstLyricLine(text: string): string | undefined {
  for (const raw of text.split('\n')) {
    const l = stripChords(raw).trim();
    if (!l || /^[[({]/.test(l) || l.length < 4) continue;
    if (/^(?:[A-H](?:#|b)?\S{0,6}\s*)+$/.test(l)) continue; // chord line
    if (/^(?:verse|chorus|bridge|strofa|refren|v\d|ch|c\d)\b/i.test(l)) continue;
    return l;
  }
  return undefined;
}
