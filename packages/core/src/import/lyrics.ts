/**
 * Zero-effort lyrics import (design doc section 7).
 *
 * A volunteer pastes lyrics in any form and gets a finished, correctly
 * arranged song. The importer:
 *   1. cleans up (encoding repair, page numbers, clutter, metadata lines);
 *   2. finds the structure (labels in English or Albanian, otherwise repeated
 *      blocks are the chorus);
 *   3. builds the order (keeps the source order when complete, otherwise the
 *      usual V1 C V2 C B C C) plus a short arrangement;
 *   4. keeps chords as chords (chord-over-lyric lines become inline ChordPro);
 *   5. scores its confidence so only unclear songs need review.
 *
 * Pure function, no I/O: the same code runs in the host, tests and later in
 * a background import worker.
 */
import { newId, nowIso } from '../ids.js';
import type { Arrangement, LangCode, Section, SectionKind, Song } from '../model.js';
import { fold, repairMojibake } from '../text/fold.js';

export interface LyricsImportOptions {
  /** Title to use when none is found in the text (e.g. the file name). */
  fallbackTitle?: string;
  /** Language of the lyrics. Default "und" (unknown) until detected. */
  language?: LangCode;
  /** Songbook name, when importing a songbook. */
  songbook?: string;
}

export interface ImportIssue {
  code:
    | 'no-title'
    | 'no-structure'
    | 'single-line-block'
    | 'long-block'
    | 'possible-missing-e-diaeresis'
    | 'empty';
  /** Section index the issue relates to, if any. */
  section?: number;
}

export interface LyricsImportResult {
  song: Song;
  /** 0..1. Below REVIEW_THRESHOLD the song should be shown in "Check these". */
  confidence: number;
  needsReview: boolean;
  issues: ImportIssue[];
  /** How the arrangement was decided. */
  orderSource: 'source' | 'generated';
}

export const REVIEW_THRESHOLD = 0.75;

export interface Label {
  kind: SectionKind;
  number?: number;
  /** "Chorus x2" / "(Refren 2 herë)" */
  repeat?: number;
}

// Section label words per language. Albanian forms include definite and
// indefinite variants. Order matters: longer / more specific words first.
const LABEL_WORDS: Array<[SectionKind, string[]]> = [
  ['prechorus', ['pre chorus', 'prechorus', 'pre refren', 'para refren', 'pararefren', 'prerefren', 'parakorus', 'pre coro', 'precoro', 'pre refrao', 'prerefrao', 'vorrefrain', 'pre refrain', 'pre ritornello', 'preritornello', 'pre estribillo', 'προρεφρεν']],
  ['chorus', ['chorus', 'refrain', 'refreni', 'refren', 'korusi', 'korus', 'kori', 'kor', 'ref', 'coro', 'estribillo', 'refrao', 'refrein', 'kehrvers', 'ritornello', 'rit', 'chœur', 'choeur', 'ρεφρεν', 'χορωδια', 'ch', 'c']],
  ['verse', ['verse', 'verso', 'vers', 'estrofa', 'strofa', 'strofe', 'strofi', 'strophe', 'vargu', 'couplet', 'στροφη', 'v']],
  ['bridge', ['bridge', 'puente', 'ponte', 'ura', 'kalimi', 'brucke', 'bruecke', 'pont', 'punte', 'puntea', 'γεφυρα', 'b']],
  ['tag', ['tag']],
  ['intro', ['intro', 'introduction', 'introduzione', 'introduccion', 'introducao', 'einleitung', 'εισαγωγη', 'hyrje', 'hyrja']],
  ['outro', ['outro']],
  ['ending', ['ending', 'end', 'ende', 'schluss', 'final', 'finale', 'fin', 'τελος', 'fund', 'fundi', 'mbyllja', 'perfundim']],
];

export const CHORD_TOKEN = /^\(?[A-H](?:#|b)?(?:maj|min|m|sus|dim|aug|add|M)?\d{0,2}(?:sus\d|add\d|b\d|#\d)*(?:\/[A-H](?:#|b)?(?:m|sus)?\d{0,2})?\)?$/;

export function isChordLine(line: string): boolean {
  const tokens = line
    .trim()
    // "D /F#" is one chord typed with a space; "( C D )" is a bracketed group.
    .replace(/\s+\/(?=[A-H])/g, '/')
    .split(/\s+/)
    .filter((t) => t !== '|' && t !== '-' && t !== '(' && t !== ')');
  if (tokens.length === 0) return false;
  return tokens.every((t) => CHORD_TOKEN.test(t));
}

/**
 * Parse a label line such as "[Verse 1]", "Strofa 2:", "Refren x2", "(Chorus)", "V1".
 * `lenient` accepts single-letter codes without brackets ("C", "B"): use it
 * for group names that are known to be labels (ProPresenter groups,
 * OpenSong / OpenLyrics codes), never for lines of pasted text.
 */
export function parseLabel(raw: string, lenient = false): Label | null {
  let s = raw.trim().replace(/[_]+/g, ' ');
  if (s.length === 0 || s.length > 40) return null;
  s = s.replace(/^[[({<*#]+|[\])}>*:.\-–]+$/g, '').trim();
  s = s.replace(/[\])}>]+\s*$/, '').trim();
  let f = fold(s);
  let repeat: number | undefined;
  const rep = f.match(/(?:^|\s)(?:x\s*(\d+)|(\d+)\s*x|(\d+)\s*(?:here|times|heresh))$/);
  if (rep) {
    repeat = Number(rep[1] ?? rep[2] ?? rep[3]);
    f = f.slice(0, rep.index).trim();
  }
  for (const [kind, words] of LABEL_WORDS) {
    for (const w of words) {
      // Single letters only count with a number ("v1", "c2") or alone in brackets.
      const re = new RegExp(`^${w.replace(/ /g, '\\s?')}\\s?(\\d{1,2})?$`);
      const m = f.match(re);
      if (!m) continue;
      if (w.length === 1 && !m[1] && !lenient && !/^[[(]/.test(raw.trim())) continue;
      return { kind, number: m[1] ? Number(m[1]) : undefined, repeat };
    }
  }
  return null;
}

const METADATA_PATTERNS: Array<[RegExp, 'copyright' | 'ccli' | 'author']> = [
  [/^\s*(?:©|\(c\)|copyright\b|e drejta e autorit)/i, 'copyright'],
  [/\bccli\b/i, 'ccli'],
  [/^\s*(?:words|music|lyrics|words and music|written|author|authors|autor|autori|fjal[eë]t?|muzika|teksti|kompozuar)\b(?:\s+(?:and music|&\s*music|dhe muzika))?\s*(?:by|nga)?\s*[:\-–]?\s+/i, 'author'],
];

const CLUTTER = [
  /^\s*(?:page|faqe)\s*\d+(?:\s*(?:of|nga)\s*\d+)?\s*$/i,
  /^\s*\d{1,3}\s*$/, // stray page numbers
  /^\s*(?:https?:\/\/|www\.)\S+\s*$/i,
  /^\s*(?:lyrics|tekst(?:i)?|chords|akorde)\s*(?:by|from|nga)?\s*[:\-]?\s*\S*\.(?:com|net|org|al)\s*$/i,
];

interface Block {
  label: Label | null;
  lines: string[];
  /** A bare label with no lines, e.g. "(Refren)" or "Chorus x2": a repeat of an earlier section. */
  isReference: boolean;
}

/**
 * Merge a chord line into the lyric line below it, producing inline ChordPro:
 *   "G       C"  +  "Amazing grace"  ->  "[G]Amazing [C]grace"
 */
export function mergeChords(chordLine: string, lyric: string): string {
  const chords: Array<{ pos: number; chord: string }> = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  // "D /F#" is one chord typed with a space.
  const line = chordLine.replace(/(\S)(\s+)\/([A-H]\S*)/g, (_, c: string, sp: string, bass: string) => `${c}/${bass}${sp}`);
  while ((m = re.exec(line))) {
    const chord = m[0].replace(/[()]/g, '');
    if (chord && chord !== '|' && chord !== '-') chords.push({ pos: m.index + (m[0].startsWith('(') ? 1 : 0), chord });
  }
  let out = '';
  let cursor = 0;
  for (const { pos, chord } of chords) {
    const at = Math.min(pos, lyric.length);
    out += lyric.slice(cursor, at) + `[${chord}]`;
    cursor = at;
  }
  return out + lyric.slice(cursor);
}

function preprocess(text: string): string[] {
  return repairMojibake(text)
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/\t/g, '    ')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''));
}

/** A "first verse line with its number", e.g. "1. Amazing grace" or "2) Ti je". */
const NUMBERED_VERSE = /^\s*(\d{1,2})[.)]\s+(\S.*)$/;

export function importLyrics(text: string, opts: LyricsImportOptions = {}): LyricsImportResult {
  const lang = opts.language ?? 'und';
  const issues: ImportIssue[] = [];
  const meta = { copyright: undefined as string | undefined, ccli: undefined as string | undefined, authors: [] as string[] };

  // ---- 1. clean up -------------------------------------------------------
  const rawLines = preprocess(text);
  const lines: string[] = [];
  for (const line of rawLines) {
    const t = line.trim();
    let consumed = false;
    for (const [re, kind] of METADATA_PATTERNS) {
      if (!re.test(t)) continue;
      if (kind === 'copyright') meta.copyright = t;
      if (kind === 'ccli') {
        const num = t.match(/(\d{4,8})/);
        if (num) meta.ccli = num[1];
        else continue;
      }
      if (kind === 'author') {
        const names = t.replace(re, '').split(/\s*(?:,|&|\band\b|\bdhe\b)\s*/).filter(Boolean);
        meta.authors.push(...names);
      }
      consumed = true;
      break;
    }
    if (consumed) continue;
    if (CLUTTER.some((re) => re.test(t))) continue;
    lines.push(line);
  }

  // ---- title -------------------------------------------------------------
  let title: string | undefined;
  let songbookNumber: string | undefined;
  while (lines.length && lines[0]!.trim() === '') lines.shift();
  const first = lines[0]?.trim();
  const second = lines[1]?.trim();
  if (first && !parseLabel(first) && !isChordLine(first) && (second === '' || second === undefined || parseLabel(second))) {
    // A single short line followed by a blank line (or a label) is a title.
    if (first.length <= 70 && lines.length > 2) {
      title = first;
      lines.shift();
    }
  }
  if (title) {
    const num = title.match(/^#?\s*(\d{1,4}[a-z]?)\s*[.)\-–:]\s*(.+)$/i) ?? title.match(/^#\s*(\d{1,4}[a-z]?)\s+(.+)$/i);
    if (num) {
      songbookNumber = num[1];
      title = num[2]!.trim();
    }
  }

  // ---- 2. blocks ---------------------------------------------------------
  const blocks: Block[] = [];
  let current: Block | null = null;
  const flush = () => {
    if (current && (current.lines.length > 0 || current.label)) {
      current.isReference = current.lines.length === 0;
      blocks.push(current);
    }
    current = null;
  };
  let pendingChord: string | null = null;
  for (const line of lines) {
    const t = line.trim();
    if (t === '') {
      if (pendingChord !== null) pendingChord = null;
      flush();
      continue;
    }
    const label = parseLabel(t);
    if (label) {
      flush();
      current = { label, lines: [], isReference: false };
      continue;
    }
    if (isChordLine(t)) {
      pendingChord = line;
      continue;
    }
    if (!current) current = { label: null, lines: [], isReference: false };
    let lyric = t;
    if (current.lines.length === 0 && !current.label) {
      const nv = lyric.match(NUMBERED_VERSE);
      if (nv) {
        current.label = { kind: 'verse', number: Number(nv[1]) };
        lyric = nv[2]!;
      }
    }
    // Inline repeat marker at end of a line: "Hallelujah (x2)" stays text, but
    // a trailing "(Refren)" on its own line was handled as a label above.
    if (pendingChord !== null) {
      const indent = line.length - line.trimStart().length;
      lyric = mergeChords(pendingChord.slice(Math.min(indent, pendingChord.length)), lyric);
      pendingChord = null;
    }
    current.lines.push(lyric);
  }
  flush();

  // A label followed directly by another label is a reference; a reference
  // label with no previous section of its kind (e.g. "Chorus" then blank then
  // the chorus text) should adopt the next unlabeled block.
  for (let i = 0; i < blocks.length - 1; i++) {
    const b = blocks[i]!;
    const next = blocks[i + 1]!;
    if (b.isReference && !next.label && next.lines.length > 0) {
      const earlier = blocks.slice(0, i).some((x) => x.label?.kind === b.label?.kind && !x.isReference);
      if (!earlier) {
        b.lines = next.lines;
        b.isReference = false;
        blocks.splice(i + 1, 1);
      }
    }
  }

  if (blocks.length === 0) {
    issues.push({ code: 'empty' });
  }

  // ---- 3. structure ------------------------------------------------------
  const hasLabels = blocks.some((b) => b.label);
  const keyOf = (b: Block) => fold(b.lines.join('\n'));
  const counts = new Map<string, number>();
  for (const b of blocks) if (b.lines.length) counts.set(keyOf(b), (counts.get(keyOf(b)) ?? 0) + 1);

  // When nothing is labelled, the block that repeats is the chorus.
  if (!hasLabels) {
    let chorusKey: string | undefined;
    for (const b of blocks) {
      const k = keyOf(b);
      if ((counts.get(k) ?? 0) > 1) {
        chorusKey = k;
        break;
      }
    }
    let verseNo = 0;
    for (const b of blocks) {
      if (chorusKey && keyOf(b) === chorusKey) b.label = { kind: 'chorus' };
      else if ((counts.get(keyOf(b)) ?? 0) > 1 && blocks.some((x) => x !== b && keyOf(x) === keyOf(b) && x.label)) {
        // Second repeated block (e.g. a repeated bridge) keeps the earlier label.
        b.label = blocks.find((x) => x !== b && keyOf(x) === keyOf(b) && x.label)!.label;
      } else if ((counts.get(keyOf(b)) ?? 0) > 1 && blocks.indexOf(b) > 0) {
        b.label = { kind: 'bridge' };
      } else b.label = { kind: 'verse', number: ++verseNo };
    }
  }

  // Build unique sections and the source order.
  const sections: Section[] = [];
  const order: string[] = [];
  const byKey = new Map<string, Section>();
  const byLabel = new Map<string, Section>();
  const labelKey = (l: Label) => `${l.kind}:${l.number ?? ''}`;
  const verseCounter = { n: 0 };

  for (const b of blocks) {
    const label = b.label ?? { kind: 'verse' as SectionKind };
    const times = Math.max(1, label.repeat ?? 1);
    let section: Section | undefined;
    if (b.isReference) {
      section = byLabel.get(labelKey(label)) ?? [...byLabel.values()].find((s) => s.kind === label.kind);
      if (!section) continue;
    } else {
      section = byKey.get(keyOf(b));
      if (!section) {
        let number = label.number;
        if (label.kind === 'verse' && number === undefined) number = ++verseCounter.n;
        else if (label.kind === 'verse' && number !== undefined) verseCounter.n = Math.max(verseCounter.n, number);
        section = { id: newId(), kind: label.kind, number, lines: { [lang]: b.lines } };
        sections.push(section);
        byKey.set(keyOf(b), section);
        byLabel.set(labelKey({ kind: label.kind, number }), section);
        if (!byLabel.has(labelKey({ kind: label.kind }))) byLabel.set(labelKey({ kind: label.kind }), section);
      }
    }
    for (let i = 0; i < times; i++) order.push(section.id);
  }

  // Number sections only when a kind appears more than once.
  for (const kind of new Set(sections.map((s) => s.kind))) {
    const ofKind = sections.filter((s) => s.kind === kind);
    if (ofKind.length === 1 && kind !== 'verse') delete ofKind[0]!.number;
    if (ofKind.length > 1) ofKind.forEach((s, i) => (s.number ??= i + 1));
  }

  // ---- 4. arrangement ----------------------------------------------------
  const { arrangements, orderSource } = autoArrange(sections, order);

  // ---- 5. confidence -----------------------------------------------------
  let confidence = 1;
  if (!title && !opts.fallbackTitle) {
    issues.push({ code: 'no-title' });
    confidence -= 0.1;
  }
  const repeated = [...counts.values()].some((c) => c > 1);
  if (!hasLabels && !repeated && blocks.length > 1) {
    issues.push({ code: 'no-structure' });
    confidence -= 0.35;
  }
  sections.forEach((s, i) => {
    const n = (s.lines[lang] ?? []).length;
    if (n === 1 && s.kind !== 'tag' && s.kind !== 'ending') {
      issues.push({ code: 'single-line-block', section: i });
      confidence -= 0.1;
    }
    if (n > 12) {
      issues.push({ code: 'long-block', section: i });
      confidence -= 0.15;
    }
  });
  if (looksAlbanianWithMissingDiaeresis(sections.flatMap((s) => s.lines[lang] ?? []))) {
    issues.push({ code: 'possible-missing-e-diaeresis' });
    confidence -= 0.05;
  }
  if (sections.length === 0) confidence = 0;
  confidence = Math.max(0, Math.min(1, Math.round(confidence * 100) / 100));

  const now = nowIso();
  const songTitle = title ?? opts.fallbackTitle ?? firstLyricLine(sections, lang) ?? 'Untitled';
  const song: Song = {
    id: newId(),
    version: 1,
    createdAt: now,
    updatedAt: now,
    title: songTitle,
    alternateTitles: [],
    authors: meta.authors,
    songbooks: songbookNumber && opts.songbook ? [{ book: opts.songbook, number: songbookNumber }] : [],
    languages: [lang],
    sections,
    arrangements,
    defaultArrangementId: arrangements[0]!.id,
    tags: [],
    copyright: meta.copyright,
    ccliNumber: meta.ccli,
  };
  if (songbookNumber && !opts.songbook) song.alternateTitles.push(`#${songbookNumber}`);

  return { song, confidence, needsReview: confidence < REVIEW_THRESHOLD, issues, orderSource };
}

/**
 * Build the arrangements from the play order found in the source. When the
 * source lists the chorus only once (the usual way songs are printed), the
 * usual order V1 C V2 C ... B C C is generated instead. A "Short" arrangement
 * (V1 C C) is added for long songs.
 */
export function autoArrange(
  sections: Section[],
  order: string[],
  opts: { explicit?: boolean } = {},
): { arrangements: Arrangement[]; orderSource: 'source' | 'generated' } {
  const chorus = sections.find((s) => s.kind === 'chorus');
  const verses = sections.filter((s) => s.kind === 'verse');
  const chorusPlays = order.filter((id) => id === chorus?.id).length;
  let orderSource: 'source' | 'generated' = 'source';
  let defaultOrder = order.length ? order : sections.map((s) => s.id);
  if (!opts.explicit && chorus && verses.length >= 2 && chorusPlays <= 1) {
    orderSource = 'generated';
    defaultOrder = [];
    const pre = sections.find((s) => s.kind === 'prechorus');
    for (const s of sections) {
      if (s.kind === 'chorus' || s.kind === 'prechorus') continue;
      if (s.kind === 'verse') {
        defaultOrder.push(s.id);
        if (pre) defaultOrder.push(pre.id);
        defaultOrder.push(chorus.id);
      } else if (s.kind === 'bridge') {
        defaultOrder.push(s.id, chorus.id, chorus.id);
      } else defaultOrder.push(s.id);
    }
  }
  const arrangements: Arrangement[] = [{ id: newId(), name: 'Default', order: defaultOrder }];
  if (chorus && verses[0] && defaultOrder.length > 4) {
    arrangements.push({ id: newId(), name: 'Short', order: [verses[0].id, chorus.id, chorus.id] });
  }
  return { arrangements, orderSource };
}

function firstLyricLine(sections: Section[], lang: string): string | undefined {
  const l = sections[0]?.lines[lang]?.[0];
  return l?.replace(/\[[^\]]*\]/g, '').replace(/[,.;:!?]+$/, '').trim();
}

// Common Albanian words that are almost always written with ë; seeing several
// of them without it suggests the text was typed without the diaeresis.
// Flag only, never change silently.
const USUALLY_WITH_E = new Set(['eshte', 'zemer', 'kenge', 'perendi', 'jete', 'gezim', 'nje', 'qe', 'te', 'per']);
export function looksAlbanianWithMissingDiaeresis(lines: string[]): boolean {
  const text = lines.join(' ');
  if (/[ëË]/.test(text)) return false;
  const words = text.toLowerCase().split(/[^a-zç]+/);
  return words.filter((w) => USUALLY_WITH_E.has(w)).length >= 3;
}
