/**
 * Import files from other presenter apps: one entry point for drag and drop.
 * Detects the format of each file (by extension and content), reads it and
 * returns songs and presentations ready to save, plus clear problems for the
 * files we cannot read (with export instructions for closed formats).
 */
import type { Presentation } from '../model.js';
import { newId, nowIso } from '../ids.js';
import { chordProToSong, looksLikeChordPro } from './formats/chordpro.js';
import { easyWorshipToSong, type EasyWorshipSongRow } from './formats/easyworship.js';
import { findFreeShowShows, freeShowToSong } from './formats/freeshow.js';
import { openLpRowToSong, type OpenLpSongRow } from './formats/openlp.js';
import { isOpenLyrics, openLyricsToSong } from './formats/openlyrics.js';
import { isOpenSong, openSongToSong } from './formats/opensong.js';
import { deckLyricScore, deckToPresentation, deckToSong, readPptx } from './formats/pptx.js';
import { isProPresenterXml, proToPresentation, proToSong, readProPresenter7, readProPresenterXml, songLikeness, type ProDocument } from './formats/propresenter.js';
import { isSongSelectUsr, songSelectUsrToSong, textToSong } from './formats/songselect.js';
import type { LyricsImportResult } from './lyrics.js';
import { guessLanguage } from './build.js';
import type { ImportOutcome, ImportedItem, ImportedPresentation, ImportedSong, InputFile, SourceFormat } from './types.js';
import { parseXml } from './xml.js';
import { decodeText, isZip, readZip } from './zip.js';

/** A read-only SQLite database opened by the host. */
export interface SqliteDb {
  all(sql: string): Array<Record<string, unknown>>;
  tables(): string[];
  close(): void;
}

export interface ImportFilesOptions {
  /** Open SQLite bytes (EasyWorship, OpenLP databases). Hosts without SQLite leave it out. */
  openSqlite?: (data: Uint8Array) => SqliteDb | null;
  /** Language of plain-text lyrics. */
  language?: string;
}

/** Extensions the importer understands, for file pickers. */
export const IMPORT_EXTENSIONS = [
  '.show', '.project', '.pro', '.pro4', '.pro5', '.pro6', '.pro6x', '.xml', '.usr', '.txt', '.cho', '.chordpro', '.chopro', '.crd',
  '.pptx', '.ppsx', '.potx', '.ppt', '.pps', '.odp', '.key', '.pdf', '.zip', '.db', '.sqlite', '.json',
];

const MAX_ZIP_ENTRIES = 5000;

const asSong = (r: LyricsImportResult): ImportedSong => ({ kind: 'song', ...r });

function baseName(name: string): string {
  const file = name.split(/[\\/]/).pop() ?? name;
  return file.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || file;
}

function extOf(name: string): string {
  const file = name.split(/[\\/]/).pop() ?? name;
  const i = file.lastIndexOf('.');
  return i > 0 ? file.slice(i).toLowerCase() : '';
}

function emptyPresentation(title: string, fileName: string, source: string): Presentation {
  const now = nowIso();
  return { id: newId(), version: 1, createdAt: now, updatedAt: now, title, slides: [], source, fileName, tags: [] };
}

function proItem(doc: ProDocument, file: string, format: SourceFormat): ImportedItem {
  const title = baseName(file);
  const likeness = songLikeness(doc);
  const song = asSong(proToSong(doc, title));
  const pres: ImportedPresentation = { kind: 'presentation', presentation: proToPresentation(doc, title, file, 'propresenter'), media: [] };
  if (likeness >= 0.5) return { ...song, file, format, alternative: pres };
  // Slides one line each with no group names: lyrics or slides? Ask.
  if (likeness >= 0.25) pres.needsReview = true;
  return { ...pres, file, format, alternative: song };
}

export async function importFiles(files: InputFile[], opts: ImportFilesOptions = {}): Promise<ImportOutcome> {
  const out: ImportOutcome = { items: [], problems: [] };
  const ew: { songs?: InputFile; words?: InputFile } = {};
  for (const f of files) {
    const lower = (f.name.split(/[\\/]/).pop() ?? '').toLowerCase();
    if (lower === 'songs.db') ew.songs = f;
    else if (lower === 'songwords.db') ew.words = f;
    else await importOne(f, opts, out, 0);
  }
  if (ew.songs || ew.words) importEasyWorship(ew, opts, out);
  return out;
}

async function importOne(f: InputFile, opts: ImportFilesOptions, out: ImportOutcome, depth: number): Promise<void> {
  const ext = extOf(f.name);
  const file = f.name;
  const title = baseName(file);
  const push = (item: ImportedSong | ImportedPresentation, format: SourceFormat): void => {
    out.items.push({ ...item, file, format });
  };
  try {
    if (f.data.length === 0) {
      out.problems.push({ file, code: 'empty' });
      return;
    }
    // ---- office documents and archives ----------------------------------
    if (['.pptx', '.ppsx', '.potx', '.pptm'].includes(ext)) {
      const entries = readZip(f.data);
      const deck = await readPptx(entries);
      if (!deck.slides.length) {
        out.problems.push({ file, code: 'empty', format: 'pptx' });
        return;
      }
      const built = deckToPresentation(deck, title, file);
      const byName = new Map(entries.map((e) => [e.name, e]));
      const media = [];
      for (const path of built.images) {
        const e = byName.get(path);
        if (e) media.push({ ref: `import:${path}`, name: path.split('/').pop()!, data: await e.read() });
      }
      const pres: ImportedPresentation = { kind: 'presentation', presentation: built.presentation, media, render: 'office', renderData: f.data };
      const score = deckLyricScore(deck);
      if (score >= 0.6) {
        const song = asSong(deckToSong(deck, title));
        // The user chose "song or slides" by the deck's look; keep review when unsure.
        if (score < 0.75) song.needsReview = true;
        out.items.push({ ...song, file, format: 'pptx', alternative: pres });
      } else {
        // Clearly slides: no song reading offered. In between: ask.
        const song = score >= 0.35 ? asSong(deckToSong(deck, title)) : undefined;
        if (song) pres.needsReview = true;
        out.items.push({ ...pres, file, format: 'pptx', ...(song ? { alternative: song } : {}) });
      }
      return;
    }
    if (['.ppt', '.pps', '.odp', '.key'].includes(ext)) {
      // Closed or binary formats: the host converts them when LibreOffice is installed.
      const format: SourceFormat = ext === '.key' ? 'keynote' : 'pptx';
      push({ kind: 'presentation', presentation: emptyPresentation(title, file, format), media: [], render: 'office', renderData: f.data }, format);
      return;
    }
    if (ext === '.pdf' || (f.data[0] === 0x25 && f.data[1] === 0x50 && f.data[2] === 0x44 && f.data[3] === 0x46)) {
      push({ kind: 'presentation', presentation: emptyPresentation(title, file, 'pdf'), media: [], render: 'pdf', renderData: f.data }, 'pdf');
      return;
    }
    if (ext === '.ewsx' || ext === '.ews' || ext === '.ewp') {
      out.problems.push({ file, code: 'needs-export', format: 'easyworship', hint: 'importFiles.hint.easyworship' });
      return;
    }
    if (isZip(f.data)) {
      if (depth >= 2) return;
      const entries = readZip(f.data).filter((e) => !/(^|\/)(__MACOSX|\.)/.test(e.name));
      if (ext === '.key' || entries.some((e) => e.name.startsWith('Index/') && e.name.endsWith('.iwa'))) {
        push({ kind: 'presentation', presentation: emptyPresentation(title, file, 'keynote'), media: [], render: 'office', renderData: f.data }, 'keynote');
        return;
      }
      const inner: InputFile[] = [];
      for (const e of entries.slice(0, MAX_ZIP_ENTRIES)) inner.push({ name: `${file}/${e.name}`, data: await e.read() });
      const before = out.items.length + out.problems.length;
      const res = await importFiles(inner, opts);
      out.items.push(...res.items);
      // Inside archives, skip files we do not know (pictures, fonts).
      out.problems.push(...res.problems.filter((p) => p.code !== 'unsupported'));
      if (out.items.length + out.problems.length === before) out.problems.push({ file, code: 'empty' });
      return;
    }
    if (ext === '.sqlite' || ext === '.db' || ext === '.sqlite3') {
      importOpenLpDb(f, opts, out);
      return;
    }
    // ---- ProPresenter 7 (binary .pro) ------------------------------------
    const isText = looksLikeText(f.data);
    if (ext === '.pro' && !isText) {
      out.items.push(proItem(readProPresenter7(f.data), file, 'propresenter7'));
      return;
    }
    if (!isText) {
      out.problems.push({ file, code: 'unsupported' });
      return;
    }
    // ---- text formats ----------------------------------------------------
    const text = decodeText(f.data);
    const trimmed = text.trimStart();
    if (ext === '.show' || ext === '.project' || ext === '.json' || /^[[{]/.test(trimmed)) {
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
      if (json !== undefined) {
        const shows = findFreeShowShows(json);
        if (!shows.length) {
          out.problems.push({ file, code: ext === '.show' || ext === '.project' ? 'empty' : 'unsupported', format: 'freeshow' });
          return;
        }
        for (const show of shows) push(asSong(freeShowToSong(show, title)), 'freeshow');
        return;
      }
    }
    if (trimmed.startsWith('<')) {
      const root = parseXml(text);
      if (isProPresenterXml(root)) {
        out.items.push(proItem(readProPresenterXml(root), file, 'propresenter6'));
        return;
      }
      if (isOpenLyrics(root)) return push(asSong(openLyricsToSong(root, title)), 'openlyrics');
      if (isOpenSong(root)) return push(asSong(openSongToSong(root, title)), 'opensong');
      out.problems.push({ file, code: 'unsupported' });
      return;
    }
    if (isSongSelectUsr(text)) return push(asSong(songSelectUsrToSong(text, title)), 'songselect');
    if (['.cho', '.chordpro', '.chopro', '.crd', '.pro'].includes(ext) || looksLikeChordPro(text)) {
      return push(asSong(chordProToSong(text, title)), 'chordpro');
    }
    if (ext === '.txt' || ext === '.text' || ext === '') {
      const language = opts.language ?? guessLanguage(text.split('\n').slice(0, 60));
      const r = textToSong(text, { fallbackTitle: title, language });
      return push(asSong(r), /CCLI Song/i.test(text) ? 'songselect' : 'text');
    }
    out.problems.push({ file, code: 'unsupported' });
  } catch (err) {
    out.problems.push({ file, code: 'damaged', detail: err instanceof Error ? err.message : String(err) });
  }
}

function looksLikeText(data: Uint8Array): boolean {
  const n = Math.min(data.length, 4096);
  if (data[0] === 0xff && data[1] === 0xfe) return true;
  if (data[0] === 0xfe && data[1] === 0xff) return true;
  let bad = 0;
  for (let i = 0; i < n; i++) {
    const b = data[i]!;
    if (b === 0) return false;
    if (b < 9 || (b > 13 && b < 32)) bad++;
  }
  return bad / Math.max(1, n) < 0.02;
}

function str(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v instanceof Uint8Array) return decodeText(v);
  return v == null ? '' : String(v);
}

function importEasyWorship(ew: { songs?: InputFile; words?: InputFile }, opts: ImportFilesOptions, out: ImportOutcome) {
  const file = ew.songs?.name ?? ew.words!.name;
  if (!ew.songs || !ew.words) {
    out.problems.push({ file, code: 'needs-export', format: 'easyworship', hint: 'importFiles.hint.easyworshipBoth' });
    return;
  }
  if (!opts.openSqlite) {
    out.problems.push({ file, code: 'unsupported', format: 'easyworship' });
    return;
  }
  const songsDb = opts.openSqlite(ew.songs.data);
  const wordsDb = opts.openSqlite(ew.words.data);
  try {
    if (!songsDb || !wordsDb || !songsDb.tables().includes('song') || !wordsDb.tables().includes('word')) {
      out.problems.push({ file, code: 'needs-export', format: 'easyworship', hint: 'importFiles.hint.easyworship' });
      return;
    }
    const words = new Map<number, string>();
    for (const w of wordsDb.all('SELECT song_id, words FROM word')) words.set(Number(w.song_id), str(w.words));
    for (const s of songsDb.all('SELECT rowid AS id, * FROM song')) {
      const row: EasyWorshipSongRow = {
        id: Number(s.id),
        title: str(s.title),
        author: str(s.author),
        copyright: str(s.copyright),
        administrator: str(s.administrator),
        reference_number: str(s.reference_number),
        vendor_id: str(s.vendor_id),
        description: str(s.description),
      };
      const w = words.get(row.id);
      if (!w) continue;
      out.items.push({ ...asSong(easyWorshipToSong(row, w)), file: `${file}#${row.title}`, format: 'easyworship' });
    }
  } finally {
    songsDb?.close();
    wordsDb?.close();
  }
}

function importOpenLpDb(f: InputFile, opts: ImportFilesOptions, out: ImportOutcome) {
  const db = opts.openSqlite?.(f.data);
  if (!db) {
    out.problems.push({ file: f.name, code: 'unsupported' });
    return;
  }
  try {
    const tables = db.tables();
    if (!tables.includes('songs') || !tables.includes('authors')) {
      out.problems.push({ file: f.name, code: 'unsupported' });
      return;
    }
    const authors = new Map<number, string[]>();
    if (tables.includes('authors_songs')) {
      for (const a of db.all('SELECT s.song_id AS song_id, a.display_name AS name FROM authors_songs s JOIN authors a ON a.id = s.author_id')) {
        const list = authors.get(Number(a.song_id)) ?? [];
        list.push(str(a.name));
        authors.set(Number(a.song_id), list);
      }
    }
    for (const s of db.all('SELECT * FROM songs')) {
      const row: OpenLpSongRow = {
        id: Number(s.id),
        title: str(s.title),
        alternate_title: str(s.alternate_title),
        lyrics: str(s.lyrics),
        verse_order: str(s.verse_order),
        copyright: str(s.copyright),
        ccli_number: str(s.ccli_number),
        comments: str(s.comments),
      };
      out.items.push({ ...asSong(openLpRowToSong(row, authors.get(row.id) ?? [])), file: `${f.name}#${row.title}`, format: 'openlyrics' });
    }
  } finally {
    db.close();
  }
}
