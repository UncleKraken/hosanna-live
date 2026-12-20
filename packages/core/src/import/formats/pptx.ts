/**
 * PowerPoint (.pptx, .ppsx, .potx) reader. Reads slide text, pictures,
 * backgrounds and speaker notes straight from the file. Churches keep both
 * song lyrics and sermon slides in PowerPoint, so a deck can become either a
 * song (with sections and arrangement) or a presentation.
 */
import { newId, nowIso } from '../../ids.js';
import type { Presentation, PresentationSlide } from '../../model.js';
import type { SlideDesign } from '../../design.js';
import { readSlideLayout, type Rel } from './pptxLayout.js';
import { buildSong } from '../build.js';
import { fold } from '../../text/fold.js';
import { parseLabel, type LyricsImportResult } from '../lyrics.js';
import type { ImportedMedia } from '../types.js';
import { attr, child, descendants, elements, localName, parseXml, type XmlElement } from '../xml.js';
import { decodeText, type ZipEntry } from '../zip.js';

export interface DeckSlide {
  title?: string;
  lines: string[];
  notes?: string;
  /** Zip path of the main picture (largest picture, or the background). */
  image?: string;
  /** Share of the slide the picture covers (0..1); 1 for backgrounds. */
  imageCover: number;
  hasTitlePlaceholder: boolean;
  /** The slide as editable parts, placed as in PowerPoint. */
  design?: SlideDesign;
  /** Zip paths of the pictures, videos and music the design uses. */
  files?: string[];
}

export interface Deck {
  slides: DeckSlide[];
  aspect: number;
}

const PICTURE_EXT = /\.(png|jpe?g|gif|webp)$/i;
const SKIP_PLACEHOLDERS = new Set(['sldNum', 'dt', 'ftr', 'hdr']);

function resolvePath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

function relsPath(path: string): string {
  const i = path.lastIndexOf('/');
  return `${path.slice(0, i)}/_rels/${path.slice(i + 1)}.rels`;
}

function paragraphs(txBody: XmlElement): string[] {
  const out: string[] = [];
  for (const p of elements(txBody, 'p')) {
    let line = '';
    for (const c of p.children) {
      if (typeof c === 'string') continue;
      const n = localName(c.name);
      if (n === 'r' || n === 'fld') line += descendants(c, 't').map((t) => t.children.filter((x) => typeof x === 'string').join('')).join('');
      else if (n === 'br') line += '\n';
    }
    out.push(...line.split('\n'));
  }
  return out.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

export async function readPptx(entries: ZipEntry[]): Promise<Deck> {
  const byName = new Map(entries.map((e) => [e.name, e]));
  const cache = new Map<string, XmlElement | null>();
  const xml = async (path: string): Promise<XmlElement | null> => {
    if (cache.has(path)) return cache.get(path)!;
    const e = byName.get(path);
    let v: XmlElement | null = null;
    if (e) {
      try {
        v = parseXml(decodeText(await e.read()));
      } catch {
        v = null;
      }
    }
    cache.set(path, v);
    return v;
  };
  const rels = async (path: string): Promise<Rel[]> => {
    const r = await xml(relsPath(path));
    if (!r) return [];
    return elements(r, 'Relationship').map((x) => {
      const external = attr(x, 'TargetMode') === 'External';
      return {
        id: attr(x, 'Id') ?? '',
        type: (attr(x, 'Type') ?? '').split('/').pop() ?? '',
        target: external ? '' : resolvePath(path, attr(x, 'Target') ?? ''),
        ...(external ? { external } : {}),
      };
    });
  };

  const pres = await xml('ppt/presentation.xml');
  if (!pres) throw new Error('not a presentation');
  const size = child(pres, 'sldSz');
  const cx = Number(attr(size, 'cx')) || 12192000;
  const cy = Number(attr(size, 'cy')) || 6858000;
  const presRels = await rels('ppt/presentation.xml');
  const slidePaths = descendants(pres, 'sldId')
    .map((s) => presRels.find((r) => r.id === (Object.entries(s.attrs).find(([k]) => k.endsWith(':id'))?.[1] ?? ''))?.target)
    .filter((p): p is string => !!p);

  const backgroundOf = async (path: string, depth = 0): Promise<string | undefined> => {
    const doc = await xml(path);
    if (!doc || depth > 2) return undefined;
    const r = await rels(path);
    const bg = descendants(doc, 'bg')[0];
    const blip = bg ? descendants(bg, 'blip')[0] : undefined;
    const target = blip ? r.find((x) => x.id === attr(blip, 'embed'))?.target : undefined;
    if (target && PICTURE_EXT.test(target)) return target;
    if (bg) return undefined; // solid/gradient background set here
    const parent = r.find((x) => x.type === 'slideLayout' || x.type === 'slideMaster')?.target;
    return parent ? backgroundOf(parent, depth + 1) : undefined;
  };

  const slides: DeckSlide[] = [];
  for (const path of slidePaths) {
    const doc = await xml(path);
    if (!doc || attr(doc, 'show') === '0') continue;
    const r = await rels(path);
    let title: string | undefined;
    let hasTitlePlaceholder = false;
    const body: string[] = [];
    let image: string | undefined;
    let imageCover = 0;
    const walk = (el: XmlElement) => {
      for (const c of elements(el)) {
        const n = localName(c.name);
        if (n === 'grpSp') walk(c);
        else if (n === 'sp' || n === 'graphicFrame') {
          const ph = descendants(c, 'ph')[0];
          const type = ph ? (attr(ph, 'type') ?? 'body') : undefined;
          if (type && SKIP_PLACEHOLDERS.has(type)) continue;
          const text = descendants(c, 'txBody').flatMap(paragraphs);
          if (type === 'title' || type === 'ctrTitle') {
            hasTitlePlaceholder = true;
            if (text.length && !title) {
              title = text.join(' ');
              continue;
            }
          }
          body.push(...text);
        } else if (n === 'pic') {
          const blip = descendants(c, 'blip')[0];
          const target = blip ? r.find((x) => x.id === attr(blip, 'embed'))?.target : undefined;
          const ext = descendants(c, 'ext').find((e) => attr(e, 'cx'));
          const cover = ext ? Math.min(1, (Number(attr(ext, 'cx')) * Number(attr(ext, 'cy'))) / (cx * cy)) : 0;
          if (target && PICTURE_EXT.test(target) && cover > imageCover) {
            image = target;
            imageCover = cover;
          }
        }
      }
    };
    const tree = descendants(doc, 'spTree')[0];
    if (tree) walk(tree);
    if (imageCover < 0.5) {
      const bg = await backgroundOf(path);
      if (bg) {
        image = bg;
        imageCover = 1;
      }
    }
    let notes: string | undefined;
    const notesPath = r.find((x) => x.type === 'notesSlide')?.target;
    const notesDoc = notesPath ? await xml(notesPath) : null;
    if (notesDoc) {
      const parts = descendants(notesDoc, 'sp')
        .filter((s) => attr(descendants(s, 'ph')[0], 'type') === 'body')
        .flatMap((s) => descendants(s, 'txBody').flatMap(paragraphs));
      notes = parts.join('\n').trim() || undefined;
    }
    let layout: Awaited<ReturnType<typeof readSlideLayout>>;
    try {
      layout = await readSlideLayout({ xml, rels, cx, cy }, path);
    } catch {
      layout = undefined;
    }
    slides.push({ title, lines: title ? [title, ...body] : body, notes, image, imageCover, hasTitlePlaceholder, ...(layout ? { design: layout.design, files: layout.files } : {}) });
  }
  return { slides, aspect: Math.round((cx / cy) * 100) / 100 };
}

/** 0..1: how much the deck looks like song lyrics rather than sermon slides. */
export function deckLyricScore(deck: Deck): number {
  const text = deck.slides.filter((s) => s.lines.length);
  if (text.length < 2) return 0;
  const short = text.filter((s) => s.lines.length <= 8 && s.lines.every((l) => l.length <= 70)).length / text.length;
  const keys = text.map((s) => fold(s.lines.join('\n')));
  const repeats = keys.length - new Set(keys).size > 0 ? 1 : 0;
  const labelled = text.some((s) => parseLabel(s.lines[0] ?? '')) ? 1 : 0;
  const titled = text.filter((s) => s.title && s.lines.length > 1).length / text.length;
  const noted = text.filter((s) => s.notes).length / text.length;
  const score = short * 0.25 + Math.max(repeats, labelled) * 0.45 + (1 - titled) * 0.2 + (1 - noted) * 0.1;
  return Math.round(score * 100) / 100;
}

export function deckToSong(deck: Deck, fileTitle: string): LyricsImportResult {
  const slides = deck.slides.filter((s) => s.lines.length);
  let title: string | undefined;
  const first = slides[0];
  const firstKey = first ? fold(first.lines.join('\n')) : '';
  // A first slide with one or two short lines that never comes back is the title slide.
  if (first && first.lines.length <= 2 && first.lines[0]!.length <= 60 && slides.filter((s) => fold(s.lines.join('\n')) === firstKey).length === 1 && slides.length > 2) {
    title = first.lines[0];
    slides.shift();
  }
  const parts = slides.map((s) => {
    const label = parseLabel(s.lines[0] ?? '');
    return label ? { label: s.lines[0], lines: s.lines.slice(1) } : { lines: s.lines };
  });
  return buildSong({ title, fallbackTitle: fileTitle, parts });
}

/**
 * The deck as a presentation. Editable (the default): every slide keeps its
 * text boxes, pictures, videos and shapes as parts of the slide studio. Not
 * editable: the text and the main picture only (used before drawing an exact
 * copy).
 */
export function deckToPresentation(deck: Deck, title: string, fileName: string, source = 'pptx', editable = true): { presentation: Presentation; media: ImportedMedia[]; images: string[] } {
  const images = new Set<string>();
  const slides: PresentationSlide[] = deck.slides.map((s) => {
    // Editable when the design kept the slide's words (it always should; this guards odd files).
    const kept = s.design && (s.lines.length === 0 || s.design.elements.some((e) => e.kind === 'text'));
    if (editable && s.design && kept && (s.design.elements.length || s.design.background)) {
      for (const f of s.files ?? []) images.add(f);
      return { id: newId(), lines: [], design: s.design, ...(s.notes ? { notes: s.notes } : {}) };
    }
    const slide: PresentationSlide = { id: newId(), lines: s.lines };
    if (s.notes) slide.notes = s.notes;
    if (s.image && (s.imageCover >= 0.35 || !s.lines.length)) {
      images.add(s.image);
      slide.image = `import:${s.image}`;
      slide.textOnImage = s.lines.length > 0;
    }
    return slide;
  });
  const now = nowIso();
  const deckTitle = deck.slides[0]?.title && deck.slides[0].title.length <= 80 ? deck.slides[0].title : title;
  return {
    presentation: { id: newId(), version: 1, createdAt: now, updatedAt: now, title: deckTitle || title, slides, source, fileName, aspect: deck.aspect, tags: [] },
    media: [],
    images: [...images],
  };
}
