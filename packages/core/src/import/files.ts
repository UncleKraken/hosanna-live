/**
 * Import files from other presenter apps: one entry point for drag and drop.
 * Detects the format of each file (by extension and content), reads it and
 * returns songs and presentations ready to save, plus clear problems for the
 * files we cannot read (with export instructions for closed formats).
 */
import type { Presentation } from '../model.js';
import { newId, nowIso } from '../ids.js';
import { chordProToSong, looksLikeChordPro } from './formats/chordpro.js';
import { fileName, mediaKind, mediaRef } from './formats/boxes.js';
import { easyWorshipSchedule, easyWorshipToSong, type EasyWorshipSongRow } from './formats/easyworship.js';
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

interface InnerOptions extends ImportFilesOptions {
  pool?: MediaPool;
}

/** Extensions the importer understands, for file pickers. */
export const IMPORT_EXTENSIONS = [
  '.show', '.project', '.pro', '.probundle', '.proplaylist', '.pro4', '.pro5', '.pro6', '.pro6x', '.pro6plx', '.xml', '.usr', '.txt', '.cho', '.chordpro', '.chopro', '.crd',
  '.pptx', '.ppsx', '.potx', '.ppt', '.pps', '.odp', '.key', '.pdf', '.zip', '.db', '.sqlite', '.json', '.ewsx', '.ews',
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

/** Pictures, videos and sounds that came with the documents, by lower-case file name. */
type MediaPool = Map<string, Array<{ path: string; read(): Promise<Uint8Array> }>>;

/** Kinds of file the host can store and show. */
const USABLE_MEDIA = /\.(png|jpe?g|gif|webp|mp4|m4v|mov|webm|mp3|m4a|wav|ogg|aac|flac)$/i;

function poolOf(entries: Array<{ name: string; read(): Promise<Uint8Array> }>): MediaPool {
  const pool: MediaPool = new Map();
  for (const e of entries) {
    if (!USABLE_MEDIA.test(e.name)) continue;
    const key = fileName(e.name).toLowerCase();
    pool.set(key, [...(pool.get(key) ?? []), { path: e.name, read: e.read }]);
  }
  return pool;
}

/** The file a document points to. Paths come from another computer, so the file name decides; folders settle ties. */
function findMedia(pool: MediaPool | undefined, path: string) {
  const list = pool?.get(fileName(path).toLowerCase()) ?? [];
  if (list.length < 2) return list[0];
  const parts = (p: string) => {
    try {
      p = decodeURIComponent(p);
    } catch {
      /* keep as written */
    }
    return p.toLowerCase().split(/[\\/]/).reverse();
  };
  const want = parts(path);
  const score = (p: string) => {
    const have = parts(p);
    let n = 0;
    while (n < want.length && want[n] === have[n]) n++;
    return n;
  };
  return [...list].sort((a, b) => score(b.path) - score(a.path))[0];
}

/** Attach the files the slides use, and list the ones that are not there. */
async function attachMedia(pres: ImportedPresentation, pool: MediaPool | undefined): Promise<void> {
  const paths = new Set<string>();
  for (const s of pres.presentation.slides) {
    const d = s.design;
    if (!d) continue;
    const urls = [...d.elements.map((e) => (e.kind === 'image' || e.kind === 'video' ? e.url : '')), d.background?.kind === 'media' ? d.background.url : '', d.audio?.url ?? ''];
    for (const u of urls) if (u.startsWith('import:')) paths.add(u.slice('import:'.length));
  }
  const missing = new Set<string>();
  for (const path of paths) {
    const hit = findMedia(pool, path);
    if (hit) pres.media.push({ ref: mediaRef(path), name: fileName(hit.path), data: await hit.read() });
    else missing.add(fileName(path));
  }
  if (missing.size) pres.missing = [...missing];
}

async function proItem(doc: ProDocument, file: string, format: SourceFormat, pool: MediaPool | undefined): Promise<ImportedItem | null> {
  const title = baseName(file);
  const likeness = songLikeness(doc);
  const song = asSong(proToSong(doc, title));
  const pres: ImportedPresentation = { kind: 'presentation', presentation: proToPresentation(doc, title, file, 'propresenter'), media: [] };
  if (!pres.presentation.slides.length) return null;
  await attachMedia(pres, pool);
  if (likeness >= 0.5) return { ...song, file, format, alternative: pres };
  // Slides one line each with no group names: lyrics or slides? Ask.
  if (likeness >= 0.25) pres.needsReview = true;
  return { ...pres, file, format, alternative: song };
}

export async function importFiles(files: InputFile[], options: ImportFilesOptions = {}): Promise<ImportOutcome> {
  return importAll(files, { ...options, pool: poolOf(files.map((f) => ({ name: f.name, read: async () => f.data }))) });
}

async function importAll(files: InputFile[], opts: InnerOptions): Promise<ImportOutcome> {
  const out: ImportOutcome = { items: [], problems: [] };
  const ew: { songs?: InputFile; words?: InputFile } = {};
  for (const f of files) {
    const lower = (f.name.split(/[\\/]/).pop() ?? '').toLowerCase();
    if (lower === 'songs.db') ew.songs = f;
    else if (lower === 'songwords.db') ew.words = f;
    else await importOne(f, opts, out, 0);
  }
  if (ew.songs || ew.words) {
    try {
      importEasyWorship(ew, opts, out);
    } catch (err) {
      out.problems.push({ file: (ew.songs ?? ew.words)!.name, code: 'damaged', format: 'easyworship', detail: err instanceof Error ? err.message : String(err) });
    }
  }
  // Pictures and videos dropped next to a presentation that uses them are not problems.
  const used = new Set(
    out.items.flatMap((i) => [i, i.alternative]).flatMap((i) => (i?.kind === 'presentation' ? i.media.map((m) => m.name.toLowerCase()) : [])),
  );
  out.problems = out.problems.filter((p) => !(p.code === 'unsupported' && mediaKind(p.file) && used.has(fileName(p.file).toLowerCase())));
  return out;
}

async function importOne(f: InputFile, opts: InnerOptions, out: ImportOutcome, depth: number): Promise<void> {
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
        // Slides: kept straight away as editable slides. A deck needs repeated
        // or labelled parts (chorus, verse) before it is read as a song.
        out.items.push({ ...pres, file, format: 'pptx' });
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
    if (ext === '.ewsx' && isZip(f.data) && opts.openSqlite) {
      const entry = readZip(f.data).find((e) => fileName(e.name).toLowerCase() === 'main.db');
      const db = entry ? opts.openSqlite(await entry.read()) : null;
      if (db) {
        try {
          const found = easyWorshipSchedule(db, file);
          for (const item of found) out.items.push({ ...item.item, file: `${file}#${item.title}`, format: 'easyworship' });
          if (!found.length) out.problems.push({ file, code: 'empty', format: 'easyworship' });
        } finally {
          db.close();
        }
        return;
      }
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
      // Pictures and videos are only unpacked when a document uses them.
      const media = entries.filter((e) => mediaKind(e.name));
      for (const e of entries.slice(0, MAX_ZIP_ENTRIES)) if (!mediaKind(e.name)) inner.push({ name: `${file}/${e.name}`, data: await e.read() });
      const before = out.items.length + out.problems.length;
      const res = await importAll(inner, { ...opts, pool: poolOf(media) });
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
      const item = await proItem(readProPresenter7(f.data), file, 'propresenter7', opts.pool);
      if (item) out.items.push(item);
      else out.problems.push({ file, code: 'empty', format: 'propresenter7' });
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
        const item = await proItem(readProPresenterXml(root), file, 'propresenter6', opts.pool);
        if (item) out.items.push(item);
        else out.problems.push({ file, code: 'empty', format: 'propresenter6' });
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
  if (![ew.songs, ew.words].every((f) => new TextDecoder().decode(f.data.subarray(0, 15)) === 'SQLite format 3')) {
    // EasyWorship 2009 and older: the same names, another kind of database.
    out.problems.push({ file, code: 'needs-export', format: 'easyworship', hint: 'importFiles.hint.easyworship' });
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
