/**
 * ProPresenter documents.
 *   - ProPresenter 4/5/6 (.pro4, .pro5, .pro6, inside .pro6x bundles): XML,
 *     slide text as base64 plain text or RTF.
 *   - ProPresenter 7 (.pro): protocol buffers. Field numbers follow the
 *     community-documented schema (github.com/greyshirtguy/ProPresenter7-Proto).
 *
 * A document becomes a song when its groups look like song parts (Verse,
 * Chorus, ...). Otherwise it becomes a presentation, with the song reading
 * offered as an alternative.
 */
import { buildSong, guessAnyLanguage, type PartInput } from '../build.js';
import { newId, nowIso } from '../../ids.js';
import type { Presentation, PresentationSlide } from '../../model.js';
import { parseLabel, type LyricsImportResult } from '../lyrics.js';
import { PbMessage } from '../protobuf.js';
import { readRtf, rtfToText, type RtfStyle } from '../rtf.js';
import { attr, descendants, elements, localName, textOf, type XmlElement } from '../xml.js';
import { stripChords, type LangCode } from '../../model.js';
import { isShapePath, type ShapeKind } from '../../design.js';
import { boxesToDesign, mediaKind, readingOrder, type BoxFill, type BoxMedia, type BoxSlide, type SlideBox } from './boxes.js';

export interface ProSlide extends BoxSlide {
  /** Text of all boxes, in reading order. */
  lines: string[];
  notes?: string;
  label?: string;
}
export interface ProGroup {
  id: string;
  name: string;
  slides: ProSlide[];
}
export interface ProDocument {
  title?: string;
  category?: string;
  notes?: string;
  authors: string[];
  copyright?: string;
  ccli?: string;
  key?: string;
  groups: ProGroup[];
  arrangements: Array<{ name: string; groupIds: string[] }>;
  selectedArrangement?: string;
}

function b64(s: string): Uint8Array {
  return Uint8Array.from(atob(s.replace(/\s+/g, '')), (c) => c.charCodeAt(0));
}

function latin1(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return s;
}

function splitLines(text: string): string[] {
  return cleanText(text)
    .replace(/\r\n?/g, '\n')
    .replace(/\u2028|\u2029/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

/**
 * Slides made by ProPresenter's old song import start with a tiny stray `',`
 * that nobody sees on the screen. Leave it out.
 */
function cleanText(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/^\s*',[ \t]*\n?/, '');
}

function withLines(slide: BoxSlide, extra: { notes?: string; label?: string }): ProSlide {
  return { ...slide, ...extra, lines: readingOrder(slide.boxes).flatMap((b) => splitLines(b.text!)) };
}

/** "0.2 0.6 0.6 1" or numbers 0..1 to a colour. */
function rgb(parts: number[]): string {
  return `#${parts.slice(0, 3).map((v) => Math.round(Math.min(1, Math.max(0, v || 0)) * 255).toString(16).padStart(2, '0')).join('')}`;
}

const xmlTrue = (v: string | undefined) => v === 'true' || v === '1';

// ---- ProPresenter 4/5/6 (XML) ---------------------------------------------

export function isProPresenterXml(root: XmlElement): boolean {
  return localName(root.name) === 'RVPresentationDocument';
}

function textElement(el: XmlElement): { text: string; style: RtfStyle } | undefined {
  const ns = elements(el, 'NSString');
  const rtfNode = ns.find((n) => attr(n, 'rvXMLIvarName') === 'RTFData');
  const rtf64 = rtfNode ? textOf(rtfNode) : attr(el, 'RTFData');
  let rtf: { text: string; style: RtfStyle } | undefined;
  if (rtf64?.trim()) {
    try {
      rtf = readRtf(latin1(b64(rtf64)));
    } catch {
      /* plain text below */
    }
  }
  const plain = ns.find((n) => attr(n, 'rvXMLIvarName') === 'PlainText');
  if (plain && textOf(plain).trim()) {
    try {
      return { text: new TextDecoder().decode(b64(textOf(plain))), style: rtf?.style ?? {} };
    } catch {
      /* keep the RTF */
    }
  }
  return rtf;
}

const colorParts = (v: string | undefined): number[] | undefined => {
  const p = (v ?? '').trim().split(/\s+/).map(Number);
  return p.length >= 3 && p.every(Number.isFinite) ? p : undefined;
};

/** Box position: `{x y z w h}` text in ProPresenter 6, attributes in 4 and 5. */
function xmlRect(el: XmlElement): { x: number; y: number; w: number; h: number } | undefined {
  const v6 = elements(el, 'RVRect3D').find((r) => attr(r, 'rvXMLIvarName') === 'position');
  if (v6) {
    const p = textOf(v6).replace(/[{}]/g, ' ').trim().split(/[\s,]+/).map(Number);
    if (p.length >= 5 && p.every(Number.isFinite)) return { x: p[0]!, y: p[1]!, w: p[3]!, h: p[4]! };
  }
  const v5 = elements(el).find((r) => r.name.includes('RVRect3D'));
  if (v5 && attr(v5, 'width')) return { x: Number(attr(v5, 'x')) || 0, y: Number(attr(v5, 'y')) || 0, w: Number(attr(v5, 'width')) || 0, h: Number(attr(v5, 'height')) || 0 };
  return undefined;
}

function xmlStroke(el: XmlElement): SlideBox['stroke'] {
  if (!xmlTrue(attr(el, 'drawingStroke'))) return undefined;
  const value = (key: string): string | undefined => {
    for (const n of elements(el).flatMap((c) => elements(c))) {
      if (attr(n, 'rvXMLDictionaryKey') === key || attr(n, 'serialization-dictionary-key') === key) return attr(n, 'serialization-native-value') ?? textOf(n);
    }
    return undefined;
  };
  const c = colorParts(value('RVShapeElementStrokeColorKey'));
  const width = Number(value('RVShapeElementStrokeWidthKey'));
  return c && width > 0 ? { color: rgb(c), width } : undefined;
}

function xmlMedia(el: XmlElement | undefined): BoxMedia | undefined {
  const path = attr(el, 'source')?.trim();
  if (!el || !path) return undefined;
  const kind = mediaKind(path) ?? (el.name === 'RVVideoElement' ? 'video' : el.name === 'RVAudioElement' ? 'audio' : 'image');
  return { path, kind };
}

function xmlBox(el: XmlElement, slideW: number, slideH: number): SlideBox | undefined {
  const type = localName(el.name);
  if (!['RVTextElement', 'RVImageElement', 'RVVideoElement', 'RVShapeElement'].includes(type)) return undefined;
  const fillColor = xmlTrue(attr(el, 'drawingFill')) ? colorParts(attr(el, 'fillColor')) : undefined;
  const fill: BoxFill | undefined = fillColor ? { color: rgb(fillColor), alpha: fillColor[3] ?? 1 } : undefined;
  const box: SlideBox = {
    ...(xmlRect(el) ?? { x: 0, y: 0, w: slideW, h: slideH }),
    name: attr(el, 'displayName') ?? '',
    rotation: Number(attr(el, 'rotation')) || 0,
    opacity: Number(attr(el, 'opacity') ?? 1),
    shape: 'rect',
    radius: Number(attr(el, 'bezelRadius')) || 0,
    ...(fill ? { fill } : {}),
  };
  if (!Number.isFinite(box.opacity)) box.opacity = 1;
  const stroke = xmlStroke(el);
  if (stroke) box.stroke = stroke;
  if (type === 'RVTextElement') {
    const t = textElement(el);
    if (t) {
      box.text = cleanText(t.text).trim();
      // 0 is ProPresenter's default, text in the middle of its box.
      const v = attr(el, 'verticalAlignment');
      box.style = { ...t.style, valign: v === '1' ? 'top' : v === '2' ? 'bottom' : 'middle', shadow: xmlTrue(attr(el, 'drawingShadow')) };
    }
  } else if (type !== 'RVShapeElement') {
    const media = xmlMedia(el);
    if (!media) return undefined;
    box.media = { ...media, fit: attr(el, 'scaleBehavior') === '1' ? 'cover' : 'contain' };
  }
  return box;
}

export function readProPresenterXml(root: XmlElement): ProDocument {
  const width = Number(attr(root, 'width')) || 1920;
  const height = Number(attr(root, 'height')) || 1080;
  const colorOf = (el: XmlElement) => (xmlTrue(attr(el, 'drawingBackgroundColor')) ? colorParts(attr(el, 'backgroundColor')) : undefined);
  const slideOf = (s: XmlElement): ProSlide => {
    const list = elements(s).find((e) => localName(e.name) === 'displayElements' || attr(e, 'rvXMLIvarName') === 'displayElements');
    const slide: BoxSlide = {
      width,
      height,
      boxes: (list ? elements(list) : descendants(s, 'RVTextElement')).map((e) => xmlBox(e, width, height)).filter((b): b is SlideBox => !!b),
    };
    const color = colorOf(s) ?? colorOf(root);
    if (color) slide.color = rgb(color);
    for (const cue of descendants(s, 'RVMediaCue')) {
      const media = xmlMedia([...descendants(cue, 'RVVideoElement'), ...descendants(cue, 'RVImageElement'), ...descendants(cue, 'RVAudioElement')][0]);
      if (media?.kind === 'audio') slide.audio ??= media;
      else if (media) slide.background ??= media;
    }
    return withLines(slide, { notes: attr(s, 'notes') || undefined, label: attr(s, 'label') || undefined });
  };
  const groupEls = descendants(root, 'RVSlideGrouping');
  // ProPresenter 4 has no groups: every slide stands alone.
  const groups: ProGroup[] = groupEls.length === 0
    ? descendants(root, 'RVDisplaySlide').map((s, i) => ({ id: `s${i}`, name: attr(s, 'label') ?? '', slides: [slideOf(s)] }))
    : groupEls.map((g, i) => ({
    id: attr(g, 'uuid') ?? `g${i}`,
    name: attr(g, 'name') ?? '',
    slides: descendants(g, 'RVDisplaySlide')
      .filter((s) => attr(s, 'enabled') !== 'false' && attr(s, 'enabled') !== '0')
      .map(slideOf),
  }));
  const arrangements = descendants(root, 'RVSongArrangement').map((a) => ({
    name: attr(a, 'name') ?? '',
    groupIds: descendants(a, 'NSString').map((n) => textOf(n).trim()).filter(Boolean),
  }));
  const year = attr(root, 'CCLICopyrightYear') ?? attr(root, 'CCLICopyrightInfo');
  const publisher = attr(root, 'CCLIPublisher');
  return {
    title: attr(root, 'CCLISongTitle') || undefined,
    category: attr(root, 'category'),
    notes: attr(root, 'notes'),
    authors: splitAuthors([attr(root, 'CCLIAuthor'), attr(root, 'CCLIArtistCredits')]),
    copyright: copyrightLine(year, publisher),
    ccli: attr(root, 'CCLISongNumber') || undefined,
    groups,
    arrangements,
  };
}

/** "Joel Houston, Matt Crocker" / "Robert Robinson | John Wyeth" to a list without repeats. */
function splitAuthors(fields: Array<string | undefined>): string[] {
  return [...new Set(fields.flatMap((f) => (f ?? '').split(/\s*[|;,]\s*|\s+&\s+/)).map((a) => a.trim()).filter(Boolean))];
}

function copyrightLine(year: string | number | undefined, publisher: string | undefined): string | undefined {
  const y = year ? String(year) : '';
  const p = publisher?.trim() ?? '';
  if (!y && !p) return undefined;
  // The publisher field often repeats the year ("2012 Hillsong Music").
  return `© ${[y && p.startsWith(y) ? '' : y, p.replace(/^©\s*/, '')].filter(Boolean).join(' ')}`;
}

// ---- ProPresenter 7 (protobuf) ----------------------------------------------

const uuidOf = (m: PbMessage | undefined) => m?.string(1) ?? '';
/** proto3 leaves out numbers that are 0. */
const num = (m: PbMessage | undefined, field: number) => m?.number(field) ?? 0;
const pbColor = (m: PbMessage) => rgb([num(m, 1), num(m, 2), num(m, 3)]);

const PRO7_SHAPES: Record<number, ShapeKind | null> = {
  1: 'rect', 2: 'ellipse', 3: 'triangle', 4: 'triangle', 5: 'diamond', 6: 'star', 7: 'hexagon', 8: null, 9: 'arrow', 10: 'arrow', 11: 'rect',
};

/** rv.data.Media: where the file is and what it is. */
function pro7Media(m: PbMessage | undefined): (BoxMedia & { fit: 'contain' | 'cover' }) | undefined {
  const url = m?.message(2);
  if (!m || !url) return undefined;
  const path = url.message(4)?.string(2) || url.message(5)?.string(3) || url.string(1) || url.string(2);
  if (!path) return undefined;
  const props = m.message(5) ?? m.message(6);
  const kind = mediaKind(path) ?? (m.message(6) ? 'video' : m.message(4) ? 'audio' : m.message(5) ? 'image' : undefined);
  if (!kind) return undefined;
  return { path, kind, fit: num(props?.message(1), 1) === 0 ? 'contain' : 'cover' };
}

function pro7Fill(fill: PbMessage | undefined): BoxFill | undefined {
  if (!num(fill, 4)) return undefined;
  const color = fill!.message(1);
  if (color) return { color: pbColor(color), alpha: num(color, 4) };
  const stops = (fill!.message(2)?.messages(4) ?? []).map((s) => s.message(1)).filter((c): c is PbMessage => !!c);
  if (!stops.length) return undefined;
  const from = pbColor(stops[0]!);
  const to = pbColor(stops[stops.length - 1]!);
  return { color: from, alpha: Math.max(...stops.map((s) => num(s, 4))), ...(to !== from ? { to } : {}) };
}

/** rv.data.Graphics.Path: points from 0 to 1, with the handles before (q0) and after (q1) each one. */
function pro7Path(path: PbMessage | undefined): string | undefined {
  const points = (path?.messages(2) ?? []).map((p) => {
    const at = (field: number) => {
      const m = p.message(field) ?? p.message(1);
      return `${pct(num(m, 1))} ${pct(num(m, 2))}`;
    };
    const curved = !!num(p, 4);
    return { at: at(1), before: curved ? at(2) : at(1), after: curved ? at(3) : at(1) };
  });
  if (points.length < 2) return undefined;
  const closed = !!num(path, 1);
  const to = (a: (typeof points)[number], b: (typeof points)[number]) =>
    a.after === a.at && b.before === b.at ? `L${b.at}` : `C${a.after} ${b.before} ${b.at}`;
  const steps = points.slice(1).map((p, i) => to(points[i]!, p));
  if (closed) steps.push(to(points[points.length - 1]!, points[0]!), 'Z');
  const out = `M${points[0]!.at} ${steps.join(' ')}`;
  return isShapePath(out) ? out : undefined;
}

const pct = (v: number) => Math.round(v * 100_000) / 1000;

/** rv.data.Graphics.Element */
function pro7Box(g: PbMessage | undefined): SlideBox | undefined {
  if (!g || num(g, 16)) return undefined;
  const bounds = g.message(3);
  const path = g.message(8);
  const shape = path?.message(3);
  const w = num(bounds?.message(2), 1);
  const h = num(bounds?.message(2), 2);
  const box: SlideBox = {
    name: g.string(2),
    x: num(bounds?.message(1), 1),
    y: num(bounds?.message(1), 2),
    w,
    h,
    rotation: num(g, 4),
    opacity: g.number(5) ?? 1,
    shape: shape ? (PRO7_SHAPES[num(shape, 1)] ?? null) : 'rect',
    radius: num(shape?.message(2), 1) * Math.min(w, h),
  };
  if (shape && ![1, 2, 11].includes(num(shape, 1))) {
    const outline = pro7Path(path);
    if (outline) box.path = outline;
  }
  const fill = g.message(9);
  const media = num(fill, 4) ? pro7Media(fill?.message(3)) : undefined;
  if (media && media.kind !== 'audio') box.media = media;
  const plain = pro7Fill(fill);
  if (plain) box.fill = plain;
  const stroke = g.message(10);
  const strokeColor = stroke?.message(3);
  if (num(stroke, 5) && strokeColor) box.stroke = { color: pbColor(strokeColor), width: num(stroke, 2) };
  const text = g.message(13);
  const rtf = text?.bytesOf(5);
  if (text && rtf?.length) {
    const r = readRtf(latin1(rtf));
    const attrs = text.message(3);
    const font = attrs?.message(1);
    const para = attrs?.message(6);
    const solid = attrs?.message(3);
    const size = r.style.size ?? (num(font, 2) || undefined);
    const outline = attrs?.message(12);
    // The stroke is written as a percentage of the letter size.
    const outlineWidth = (Math.abs(num(attrs, 11)) / 200) * (size ?? 0);
    box.text = cleanText(r.text).trim();
    box.style = {
      font: r.style.font ?? font?.string(1),
      size,
      color: r.style.color ?? (solid ? pbColor(solid) : undefined),
      bold: r.style.bold ?? !!num(font, 8),
      italic: r.style.italic ?? !!num(font, 4),
      caps: r.style.caps || num(attrs, 2) === 1,
      align: r.style.align ?? (['left', 'right', 'center'] as const)[num(para, 1)] ?? 'left',
      valign: (['top', 'middle', 'bottom'] as const)[num(text, 6)] ?? 'top',
      shadow: !!num(text.message(4), 7) || !!num(g.message(11), 7),
      lineHeight: num(para, 5) || undefined,
      ...(outline && outlineWidth > 0 ? { outline: { color: pbColor(outline), width: outlineWidth } } : {}),
    };
  }
  return box;
}

const ACTION_CLEAR = 5;

export function readProPresenter7(data: Uint8Array): ProDocument {
  const p = new PbMessage(data);
  const cues = new Map<string, ProSlide>();
  const docBackground = p.message(8);
  const docColor = num(docBackground, 3) ? docBackground!.message(1) : undefined;
  const allCues = p.messages(13);
  // Switched-off cues have no "enabled" mark; files from other tools may leave it out everywhere.
  const marksEnabled = allCues.some((c) => c.number(12) === 1);
  for (const cue of allCues) {
    if (marksEnabled && !num(cue, 12)) continue;
    const slide: BoxSlide = { boxes: [], width: 0, height: 0 };
    let notes: string | undefined;
    let label: string | undefined;
    for (const action of cue.messages(10)) {
      if (num(action, 9) === ACTION_CLEAR && num(action.message(26), 2) <= 2 && num(action.message(26), 2) !== 1) slide.clearsBackground = true;
      const mediaAction = action.message(20);
      const media = pro7Media(mediaAction?.message(5));
      if (media?.kind === 'audio') slide.audio ??= media;
      else if (media) slide.background = media;
      const pres = action.message(23)?.message(2);
      if (!pres) continue;
      label = action.message(3)?.string(2) || label;
      const base = pres.message(1);
      const size = base?.message(6);
      slide.width = num(size, 1);
      slide.height = num(size, 2);
      const color = num(base, 4) ? base!.message(5) : docColor;
      if (color && num(color, 4) > 0) slide.color = pbColor(color);
      for (const el of base?.messages(1) ?? []) {
        const box = pro7Box(el.message(1));
        if (box) slide.boxes.push(box);
      }
      const n = pres.message(2)?.bytesOf(1);
      if (n?.length) notes = rtfToText(latin1(n)).trim() || undefined;
    }
    cues.set(uuidOf(cue.message(1)), withLines(slide, { notes, label }));
  }
  const groups: ProGroup[] = p.messages(12).map((cg, i) => {
    const g = cg.message(1);
    return {
      id: uuidOf(g?.message(1)) || `g${i}`,
      name: g?.string(2) ?? '',
      slides: cg.messages(2).map((u) => cues.get(uuidOf(u))).filter((s): s is ProSlide => !!s),
    };
  });
  const arrangements = p.messages(11).map((a) => ({
    id: uuidOf(a.message(1)),
    name: a.string(2),
    groupIds: a.messages(3).map(uuidOf),
  }));
  const ccli = p.message(14);
  const year = ccli?.number(5);
  const publisher = ccli?.string(4);
  const songNumber = ccli?.number(6);
  const selected = uuidOf(p.message(10));
  return {
    title: ccli?.string(3) || p.string(3) || undefined,
    category: p.string(6),
    notes: p.string(7),
    authors: splitAuthors([ccli?.string(1), ccli?.string(2)]),
    copyright: copyrightLine(year, publisher),
    ccli: songNumber ? String(songNumber) : undefined,
    key: p.string(22) || p.message(23)?.string(2) || p.message(23)?.string(1) || undefined,
    groups,
    arrangements,
    selectedArrangement: arrangements.find((a) => a.id === selected)?.name,
  };
}

// ---- shared ---------------------------------------------------------------

/** Group names that say nothing about the part of the song. */
const PLAIN_GROUP = /^(?:group|song|slides?|blank|untitled|lyrics|default|copyright|title)?\s*\d*$/i;

/** How much the document looks like a song (0..1). */
export function songLikeness(doc: ProDocument): number {
  if (/sermon|presentation|announcement|predikim|njoftim|scripture|bible/i.test(doc.category ?? '')) return 0;
  const withText = doc.groups.filter((g) => g.slides.some((s) => s.lines.length));
  if (withText.length === 0) return 0;
  const labelled = withText.filter((g) => parseLabel(g.name, true)).length / withText.length;
  const slides = withText.flatMap((g) => g.slides).filter((s) => s.lines.length);
  const shortSlides = slides.filter((s) => s.lines.length <= 8 && s.lines.every((l) => l.length <= 70)).length / slides.length;
  const score = labelled * 0.7 + shortSlides * 0.3;
  // Filled-in song details or a song category settle it when the parts have no names.
  const songInfo = !!doc.ccli || doc.authors.length > 0 || /song|hymn|worship|praise|lied|canto|cântec|këng|keng|himn|adhurim/i.test(doc.category ?? '');
  return Math.round((songInfo && shortSlides >= 0.7 ? Math.max(score, 0.6) : score) * 100) / 100;
}

/**
 * Slides with the same two text boxes on (almost) every slide show the song
 * in two languages. Returns the lines of a slide per language, or null when
 * the song has one language.
 */
function bilingual(doc: ProDocument): ((s: ProSlide) => Record<LangCode, string[]>) | null {
  const slides = doc.groups.flatMap((g) => g.slides).filter((s) => s.lines.length);
  const pairs = slides.map((s) => readingOrder(s.boxes)).filter((b) => b.length === 2);
  if (pairs.length < 2 || pairs.length < slides.length * 0.5) return null;
  const names = pairs[0]!.map((b) => b.name);
  const byName = names[0] !== names[1] && names.every((n) => n) && pairs.every((p) => names.every((n) => p.some((b) => b.name === n)));
  const pick = (s: ProSlide, i: number): string[] => {
    const boxes = readingOrder(s.boxes);
    if (boxes.length !== 2) return i === 0 ? s.lines : [];
    return splitLines((byName ? boxes.find((b) => b.name === names[i]) : boxes[i])?.text ?? '');
  };
  const paired = slides.filter((s) => readingOrder(s.boxes).length === 2);
  const [first, second] = [0, 1].map((i) => paired.map((s) => pick(s, i)));
  const count = (x: string[][]) => x.reduce((n, l) => n + l.length, 0);
  const ratio = count(second!) / Math.max(1, count(first!));
  // A footer (copyright, page) repeats or is much shorter than the lyrics.
  if (ratio < 0.5 || ratio > 2 || new Set(second!.map((l) => l.join('\n'))).size < paired.length * 0.5) return null;
  const [a, b] = [first!, second!].map((x) => guessAnyLanguage(x.flat().map(stripChords)));
  // One unknown language is fine, but a few slides are not enough to be sure of it.
  if (a === b || ((a === 'und' || b === 'und') && paired.length < 4)) return null;
  return (s) => {
    const out: Record<LangCode, string[]> = { [a!]: pick(s, 0) };
    const other = pick(s, 1);
    if (other.length) out[b!] = other;
    return out;
  };
}

function joinLines(slides: ProSlide[], split: ((s: ProSlide) => Record<LangCode, string[]>) | null): PartInput['lines'] {
  if (!split) return slides.flatMap((s) => s.lines);
  const out: Record<LangCode, string[]> = {};
  for (const s of slides) for (const [l, lines] of Object.entries(split(s))) out[l] = [...(out[l] ?? []), ...lines];
  return out;
}

export function proToSong(doc: ProDocument, fallbackTitle?: string): LyricsImportResult {
  const split = bilingual(doc);
  // With no part names at all, slides are read one by one to find the structure.
  const named = doc.groups.some((g) => parseLabel(g.name, true));
  const parts: PartInput[] = doc.groups.flatMap((g): PartInput[] =>
    (named ? g.name.trim() : !PLAIN_GROUP.test(g.name.trim()))
      ? [{ key: g.id, label: g.name, lines: joinLines(g.slides, split) }]
      : g.slides.map((s) => ({ lines: joinLines([s], split) })),
  );
  const primary = split ? Object.keys(joinLines(doc.groups.flatMap((g) => g.slides), split))[0] : undefined;
  const arr = doc.arrangements.filter((a) => a.groupIds.length);
  const chosen = arr.find((a) => a.name === doc.selectedArrangement) ?? arr[0];
  return buildSong({
    title: doc.title,
    fallbackTitle,
    authors: doc.authors,
    copyright: doc.copyright,
    ccliNumber: doc.ccli,
    key: doc.key,
    notes: doc.notes,
    ...(primary ? { language: primary } : {}),
    parts,
    order: chosen?.groupIds,
    arrangements: arr.filter((a) => a !== chosen).map((a) => ({ name: a.name, order: a.groupIds })),
  });
}

export function proToPresentation(doc: ProDocument, title: string, fileName: string, source: string): Presentation {
  const slides: PresentationSlide[] = [];
  // In ProPresenter a background keeps playing until another one replaces it.
  let background: BoxMedia | undefined;
  for (const g of doc.groups) {
    let first = true;
    for (const s of g.slides) {
      if (s.background) background = s.background;
      else if (s.clearsBackground) background = undefined;
      const design = boxesToDesign({ ...s, background });
      const label = s.label || (first ? g.name : '');
      if (!s.lines.length && !s.notes && !design?.elements.length && !s.background && !s.audio) continue;
      first = false;
      slides.push({ id: newId(), lines: s.lines, ...(s.notes ? { notes: s.notes } : {}), ...(label ? { label } : {}), ...(design ? { design } : {}) });
    }
  }
  const now = nowIso();
  return { id: newId(), version: 1, createdAt: now, updatedAt: now, title: doc.title || title, slides, source, fileName, tags: [] };
}
