/**
 * Turn structured parts from another app (groups, slides, verses) into a
 * Hosanna Live song with sections and an automatic arrangement. Every song
 * importer (FreeShow, ProPresenter, OpenLyrics, OpenSong, SongSelect,
 * ChordPro, PowerPoint lyrics) ends here, so they all behave the same way:
 *   - labels in any language or code ("Verse 1", "v1", "Refren", "C") become kinds;
 *   - identical parts become one section that plays several times;
 *   - with no labels, the part that repeats is the chorus;
 *   - the source's play order is kept; when the chorus is written only once,
 *     the usual V1 C V2 C order is generated.
 */
import { newId, nowIso } from '../ids.js';
import type { Arrangement, LangCode, Section, SectionKind, Song, SongbookRef } from '../model.js';
import { stripChords } from '../model.js';
import { fold } from '../text/fold.js';
import { REVIEW_THRESHOLD, autoArrange, looksAlbanianWithMissingDiaeresis, parseLabel, type ImportIssue, type LyricsImportResult } from './lyrics.js';

export interface PartInput {
  /** Group name as written in the source ("Verse 1", "v1", "Chorus", "C"). */
  label?: string;
  /** Kind when the source states it outright; overrides `label` parsing. */
  kind?: SectionKind;
  number?: number;
  /** Lines (one language) or lines per language. Chords inline as "[G]". */
  lines: string[] | Record<LangCode, string[]>;
  /** Identifier used by the source's order lists (group UUID, "v1", ...). */
  key?: string;
}

export interface SongInput {
  title?: string;
  fallbackTitle?: string;
  authors?: string[];
  copyright?: string;
  ccliNumber?: string;
  key?: string;
  tempo?: number;
  notes?: string;
  songbooks?: SongbookRef[];
  tags?: string[];
  /** Language of single-language lines. Default "und". */
  language?: LangCode;
  /** Parts in source order. */
  parts: PartInput[];
  /** Play order as part keys or labels. When absent, the parts' sequence is the order. */
  order?: string[];
  /** Extra named arrangements from the source (keys or labels). */
  arrangements?: Array<{ name: string; order: string[] }>;
}

interface Resolved {
  kind?: SectionKind;
  number?: number;
  label?: string;
  lines: Record<LangCode, string[]>;
  key?: string;
}

const KNOWN_KINDS: SectionKind[] = ['verse', 'prechorus', 'chorus', 'bridge', 'tag', 'intro', 'outro', 'ending', 'other'];

/** OpenLyrics / OpenSong style codes: v1, c, c2, b, p, t, i, e, o. */
export function codeToKind(code: string): { kind: SectionKind; number?: number } | null {
  const m = code.trim().toLowerCase().match(/^([vcbpptieo])(\d{0,2})([a-z]?)$/);
  if (!m) return null;
  const kind: SectionKind = (
    { v: 'verse', c: 'chorus', b: 'bridge', p: 'prechorus', t: 'tag', i: 'intro', e: 'ending', o: 'other' } as Record<string, SectionKind>
  )[m[1]!]!;
  return { kind, number: m[2] ? Number(m[2]) : undefined };
}

function cleanLines(lines: string[]): string[] {
  return lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => stripChords(l) !== '');
}

function contentKey(lines: Record<LangCode, string[]>, primary: LangCode): string {
  return fold((lines[primary] ?? Object.values(lines)[0] ?? []).map(stripChords).join('\n'));
}

const SQ_WORDS = new Set(['dhe', 'është', 'eshte', 'për', 'per', 'në', 'që', 'qe', 'zot', 'zoti', 'ti', 'jam', 'më', 'unë', 'une', 'ime', 'jote', 'lavdi', 'perëndi', 'jezus', 'jezusi', 'shpirt', 'zemra']);
const EN_WORDS = new Set(['the', 'and', 'you', 'your', 'my', 'me', 'a', 'that', 'is', 'of', 'to', 'for', 'with', 'all', 'lord', 'i', 'we', 'he', 'his', 'in', 'will', 'be', 'jesus', 'god', 'are', 'love']);

/**
 * Guess the language of lyrics: Albanian or English (the two the app ships
 * with), else "und". Only used when the source does not say.
 */
export function guessLanguage(lines: string[]): LangCode {
  const words = lines.join(' ').toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  if (words.length < 4) return 'und';
  let sq = 0;
  let en = 0;
  for (const w of words) {
    if (SQ_WORDS.has(w) || /[ëç]/.test(w)) sq++;
    if (EN_WORDS.has(w)) en++;
  }
  if (sq / words.length >= 0.08 && sq > en) return 'sq';
  if (en / words.length >= 0.08 && en > sq) return 'en';
  return 'und';
}

// Common words of the other languages the app speaks, for the second language of bilingual songs.
const OTHER_WORDS: Record<LangCode, string[]> = {
  de: ['und', 'der', 'die', 'das', 'ich', 'du', 'dein', 'deine', 'mein', 'ist', 'nicht', 'mich', 'dich', 'herr', 'wir', 'zu', 'den', 'auf'],
  it: ['il', 'che', 'di', 'tuo', 'tua', 'mio', 'mia', 'sei', 'signore', 'gesù', 'io', 'nel', 'per', 'non', 'con', 'noi'],
  es: ['el', 'que', 'tu', 'mi', 'señor', 'jesús', 'los', 'en', 'eres', 'yo', 'con', 'por', 'no', 'dios', 'es', 'y'],
  pt: ['o', 'que', 'teu', 'tua', 'meu', 'minha', 'senhor', 'jesus', 'não', 'em', 'és', 'eu', 'com', 'deus', 'os', 'é'],
  fr: ['le', 'la', 'les', 'et', 'je', 'tu', 'ton', 'ta', 'mon', 'ma', 'est', 'seigneur', 'dieu', 'nous', 'dans', 'pour', 'jésus'],
  ro: ['și', 'în', 'este', 'tu', 'meu', 'mea', 'tău', 'ta', 'doamne', 'domnul', 'isus', 'eu', 'pe', 'cu', 'sunt', 'nu', 'să'],
};

/** Like guessLanguage, but also tells the app's other languages apart. */
export function guessAnyLanguage(lines: string[]): LangCode {
  const known = guessLanguage(lines);
  const words = lines.join(' ').toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  if (words.length < 4) return known;
  if (words.filter((w) => /\p{Script=Greek}/u.test(w)).length > words.length / 2) return 'el';
  const share = (set: Set<string>) => words.filter((w) => set.has(w)).length / words.length;
  let best = known;
  let score = known === 'en' ? share(EN_WORDS) : known === 'sq' ? share(SQ_WORDS) + words.filter((w) => /ë/.test(w)).length / words.length : 0.1;
  for (const [lang, list] of Object.entries(OTHER_WORDS)) {
    const s = share(new Set(list));
    if (s > score) {
      best = lang;
      score = s;
    }
  }
  return best;
}

export function buildSong(input: SongInput): LyricsImportResult {
  let lang = input.language ?? 'und';
  if (lang === 'und') {
    lang = guessLanguage(input.parts.flatMap((p) => (Array.isArray(p.lines) ? p.lines : (p.lines.und ?? []))).map(stripChords));
    // Re-key single-language parts given as { und: [...] }.
    if (lang !== 'und') {
      for (const p of input.parts) if (!Array.isArray(p.lines) && p.lines.und && Object.keys(p.lines).length === 1) p.lines = p.lines.und;
    }
  }
  const issues: ImportIssue[] = [];

  // ---- resolve labels and lines -----------------------------------------
  const resolved: Resolved[] = [];
  for (const p of input.parts) {
    const byLang: Record<LangCode, string[]> = Array.isArray(p.lines) ? { [lang]: p.lines } : p.lines;
    const lines: Record<LangCode, string[]> = {};
    for (const [l, ls] of Object.entries(byLang)) {
      const c = cleanLines(ls);
      if (c.length) lines[l] = c;
    }
    if (Object.keys(lines).length === 0) continue;
    let kind = p.kind && KNOWN_KINDS.includes(p.kind) ? p.kind : undefined;
    let number = p.number;
    let label: string | undefined;
    if (!kind && p.label?.trim()) {
      const parsed = parseLabel(p.label, true) ?? codeToKind(p.label);
      if (parsed) {
        kind = parsed.kind;
        number = parsed.number;
      } else {
        kind = 'other';
        label = p.label.trim();
      }
    }
    resolved.push({ kind, number, label, lines, key: p.key });
  }
  const languages = [...new Set(resolved.flatMap((r) => Object.keys(r.lines)))];
  const primary = languages.includes(lang) ? lang : (languages[0] ?? lang);
  if (languages[0] !== primary) languages.sort((a, b) => (a === primary ? -1 : b === primary ? 1 : 0));

  // ---- no labels at all: find the structure from repeats ----------------
  const hasLabels = resolved.some((r) => r.kind);
  const parts = hasLabels ? resolved : mergeRepeatedRuns(stanzas(resolved, primary), primary);
  const counts = new Map<string, number>();
  for (const r of parts) counts.set(contentKey(r.lines, primary), (counts.get(contentKey(r.lines, primary)) ?? 0) + 1);
  if (!hasLabels) {
    let chorusKey: string | undefined;
    for (const r of parts) {
      const k = contentKey(r.lines, primary);
      const repeated = (counts.get(k) ?? 0) > 1;
      if (repeated && (chorusKey === undefined || chorusKey === k)) {
        chorusKey = k;
        r.kind = 'chorus';
      } else if (repeated) {
        r.kind = 'bridge';
      } else r.kind = 'verse';
    }
  }

  // ---- unique sections ---------------------------------------------------
  const sections: Section[] = [];
  const sequence: string[] = [];
  const byKey = new Map<string, Section>();
  const byContent = new Map<string, Section>();
  for (const r of parts) {
    const ck = `${r.kind}|${r.label ?? ''}|${contentKey(r.lines, primary)}`;
    let section = (r.key !== undefined ? byKey.get(r.key) : undefined) ?? byContent.get(ck);
    if (!section) {
      section = { id: newId(), kind: r.kind ?? 'verse', number: r.number, lines: r.lines };
      if (r.label) section.label = r.label;
      sections.push(section);
      byContent.set(ck, section);
    }
    if (r.key !== undefined && !byKey.has(r.key)) byKey.set(r.key, section);
    sequence.push(section.id);
  }

  // Number sections only when a kind appears more than once; verses always.
  for (const kind of new Set(sections.map((s) => s.kind))) {
    const ofKind = sections.filter((s) => s.kind === kind && !s.label);
    if (kind === 'verse') {
      let n = 0;
      for (const s of ofKind) {
        if (s.number === undefined) s.number = ++n;
        else n = Math.max(n, s.number);
      }
    } else if (ofKind.length === 1 && ofKind[0]!.number === 1) delete ofKind[0]!.number;
    else if (ofKind.length > 1) {
      const used = new Set(ofKind.map((s) => s.number));
      if (used.size < ofKind.length) ofKind.forEach((s, i) => (s.number = i + 1));
    }
  }

  // ---- order -------------------------------------------------------------
  const resolveOrder = (list: string[]): string[] => {
    const out: string[] = [];
    for (const entry of list) {
      const s = byKey.get(entry) ?? findByLabel(sections, entry);
      if (s) out.push(s.id);
    }
    return out;
  };
  let order = sequence;
  let explicit = false;
  if (input.order?.length) {
    const o = resolveOrder(input.order);
    if (o.length) {
      order = o;
      explicit = true;
    }
  }
  // A source that plays the chorus several times is already a full order.
  const { arrangements, orderSource } = autoArrange(sections, order, { explicit });
  for (const a of input.arrangements ?? []) {
    const o = resolveOrder(a.order);
    if (!o.length) continue;
    const name = a.name.trim() || `Arrangement ${arrangements.length + 1}`;
    const same = arrangements.find((x) => x.order.join() === o.join());
    if (same) {
      if (same.name === 'Default' && name !== 'Default') same.name = name;
      continue;
    }
    arrangements.push({ id: newId(), name, order: o } satisfies Arrangement);
  }

  // ---- confidence --------------------------------------------------------
  let confidence = 1;
  const title = input.title?.trim() || undefined;
  if (!title && !input.fallbackTitle) {
    issues.push({ code: 'no-title' });
    confidence -= 0.1;
  }
  const repeated = [...counts.values()].some((c) => c > 1);
  if (!hasLabels && !repeated && parts.length > 1) {
    issues.push({ code: 'no-structure' });
    confidence -= 0.35;
  }
  sections.forEach((s, i) => {
    const n = (s.lines[primary] ?? []).length;
    if (n > 16) {
      issues.push({ code: 'long-block', section: i });
      confidence -= 0.15;
    }
  });
  if (looksAlbanianWithMissingDiaeresis(sections.flatMap((s) => s.lines[primary] ?? []))) {
    issues.push({ code: 'possible-missing-e-diaeresis' });
    confidence -= 0.05;
  }
  if (sections.length === 0) {
    issues.push({ code: 'empty' });
    confidence = 0;
  }
  confidence = Math.max(0, Math.min(1, Math.round(confidence * 100) / 100));

  const now = nowIso();
  const first = sections[0]?.lines[primary]?.[0];
  const song: Song = {
    id: newId(),
    version: 1,
    createdAt: now,
    updatedAt: now,
    title: title ?? input.fallbackTitle ?? (first ? stripChords(first).replace(/[,.;:!?]+$/, '') : 'Untitled'),
    alternateTitles: [],
    authors: (input.authors ?? []).map((a) => a.trim()).filter(Boolean),
    songbooks: input.songbooks ?? [],
    languages: languages.length ? languages : [lang],
    sections,
    arrangements,
    defaultArrangementId: arrangements[0]!.id,
    tags: input.tags ?? [],
  };
  if (input.copyright?.trim()) song.copyright = input.copyright.trim();
  if (input.ccliNumber?.trim()) song.ccliNumber = input.ccliNumber.trim();
  if (input.key?.trim()) song.key = input.key.trim();
  if (input.tempo && input.tempo > 0) song.tempo = input.tempo;
  if (input.notes?.trim()) song.notes = input.notes.trim();
  return { song, confidence, needsReview: confidence < REVIEW_THRESHOLD, issues, orderSource };
}

function findByLabel(sections: Section[], entry: string): Section | undefined {
  const parsed = parseLabel(entry, true) ?? codeToKind(entry);
  if (parsed) {
    const ofKind = sections.filter((s) => s.kind === parsed.kind);
    return ofKind.find((s) => (s.number ?? 1) === (parsed.number ?? 1)) ?? (parsed.number === undefined ? ofKind[0] : undefined);
  }
  const f = fold(entry);
  return sections.find((s) => s.label && fold(s.label) === f);
}

/**
 * Lyrics shown one line per slide (common in ProPresenter and PowerPoint):
 * when no slide repeats and every slide has one or two lines, group them into
 * four-line stanzas so the song gets real verses.
 */
function stanzas(parts: Resolved[], primary: LangCode): Resolved[] {
  if (parts.length < 6 || parts.some((p) => Object.keys(p.lines).length > 1 || (p.lines[primary]?.length ?? 0) > 2)) return parts;
  const keys = parts.map((p) => contentKey(p.lines, primary));
  if (new Set(keys).size !== keys.length) return parts;
  const lines = parts.flatMap((p) => p.lines[primary] ?? []);
  if (lines.length % 4 !== 0) return parts;
  const out: Resolved[] = [];
  for (let i = 0; i < lines.length; i += 4) out.push({ lines: { [primary]: lines.slice(i, i + 4) } });
  return out;
}

/**
 * Slides of a song often split a chorus over two slides that always come
 * together. Merge such runs so the chorus becomes one section.
 */
function mergeRepeatedRuns(parts: Resolved[], primary: LangCode): Resolved[] {
  const keys = parts.map((p) => contentKey(p.lines, primary));
  const count = new Map<string, number>();
  for (const k of keys) count.set(k, (count.get(k) ?? 0) + 1);
  const out: Resolved[] = [];
  for (let i = 0; i < parts.length; i++) {
    const cur = { ...parts[i]!, lines: { ...parts[i]!.lines } };
    let k = keys[i]!;
    while (i + 1 < parts.length && (count.get(k) ?? 0) > 1) {
      const nk = keys[i + 1]!;
      if (nk === k || count.get(nk) !== count.get(keys[i]!)) break;
      // Every occurrence of this part is followed by the same next part?
      const always = keys.every((x, j) => x !== keys[i] || keys[j + 1] === nk);
      if (!always) break;
      for (const [l, ls] of Object.entries(parts[i + 1]!.lines)) cur.lines[l] = [...(cur.lines[l] ?? []), ...ls];
      i++;
      k = `${k}\n${nk}`;
    }
    out.push(cur);
  }
  return out;
}
