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
import { buildSong, type PartInput } from '../build.js';
import { newId, nowIso } from '../../ids.js';
import type { Presentation, PresentationSlide } from '../../model.js';
import { parseLabel, type LyricsImportResult } from '../lyrics.js';
import { PbMessage } from '../protobuf.js';
import { rtfToText } from '../rtf.js';
import { attr, descendants, elements, localName, textOf, type XmlElement } from '../xml.js';

export interface ProSlide {
  lines: string[];
  notes?: string;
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
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\u2028|\u2029/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

// ---- ProPresenter 4/5/6 (XML) ---------------------------------------------

export function isProPresenterXml(root: XmlElement): boolean {
  return localName(root.name) === 'RVPresentationDocument';
}

function textElementLines(el: XmlElement): string[] {
  const ns = elements(el, 'NSString');
  const plain = ns.find((n) => attr(n, 'rvXMLIvarName') === 'PlainText');
  if (plain && textOf(plain).trim()) {
    try {
      return splitLines(new TextDecoder().decode(b64(textOf(plain))));
    } catch {
      /* fall back to RTF */
    }
  }
  const rtfNode = ns.find((n) => attr(n, 'rvXMLIvarName') === 'RTFData');
  const rtf64 = rtfNode ? textOf(rtfNode) : attr(el, 'RTFData');
  if (rtf64?.trim()) {
    try {
      return splitLines(rtfToText(latin1(b64(rtf64))));
    } catch {
      return [];
    }
  }
  return [];
}

export function readProPresenterXml(root: XmlElement): ProDocument {
  const slideOf = (s: XmlElement): ProSlide => ({
    lines: descendants(s, 'RVTextElement').flatMap(textElementLines),
    notes: attr(s, 'notes') || undefined,
  });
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
    authors: [attr(root, 'CCLIAuthor'), attr(root, 'CCLIArtistCredits')].filter((x): x is string => !!x?.trim()),
    copyright: publisher || year ? `© ${[year, publisher].filter(Boolean).join(' ')}` : undefined,
    ccli: attr(root, 'CCLISongNumber') || undefined,
    groups,
    arrangements,
  };
}

// ---- ProPresenter 7 (protobuf) ----------------------------------------------

const uuidOf = (m: PbMessage | undefined) => m?.string(1) ?? '';

export function readProPresenter7(data: Uint8Array): ProDocument {
  const p = new PbMessage(data);
  const cues = new Map<string, ProSlide>();
  for (const cue of p.messages(13)) {
    const lines: string[] = [];
    let notes: string | undefined;
    for (const action of cue.messages(10)) {
      const pres = action.message(23)?.message(2);
      if (!pres) continue;
      for (const el of pres.message(1)?.messages(1) ?? []) {
        const rtf = el.message(1)?.message(13)?.bytesOf(5);
        if (rtf?.length) lines.push(...splitLines(rtfToText(latin1(rtf))));
      }
      const n = pres.message(2)?.bytesOf(1);
      if (n?.length) notes = rtfToText(latin1(n)).trim() || undefined;
    }
    cues.set(uuidOf(cue.message(1)), { lines, notes });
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
    authors: [ccli?.string(1), ccli?.string(2)].filter((x): x is string => !!x?.trim()),
    copyright: publisher || year ? `© ${[year || '', publisher].filter(Boolean).join(' ')}` : undefined,
    ccli: songNumber ? String(songNumber) : undefined,
    key: p.string(22) || p.message(23)?.string(2) || p.message(23)?.string(1) || undefined,
    groups,
    arrangements,
    selectedArrangement: arrangements.find((a) => a.id === selected)?.name,
  };
}

// ---- shared ---------------------------------------------------------------

/** How much the document looks like a song (0..1). */
export function songLikeness(doc: ProDocument): number {
  if (/sermon|presentation|announcement|predikim|njoftim/i.test(doc.category ?? '')) return 0;
  const withText = doc.groups.filter((g) => g.slides.some((s) => s.lines.length));
  if (withText.length === 0) return 0;
  const labelled = withText.filter((g) => parseLabel(g.name, true)).length / withText.length;
  const slides = withText.flatMap((g) => g.slides).filter((s) => s.lines.length);
  const shortSlides = slides.filter((s) => s.lines.length <= 8 && s.lines.every((l) => l.length <= 70)).length / slides.length;
  return Math.round((labelled * 0.7 + shortSlides * 0.3) * 100) / 100;
}

export function proToSong(doc: ProDocument, fallbackTitle?: string): LyricsImportResult {
  // Named groups are song parts; slides of an unnamed group are read one by one.
  const parts: PartInput[] = doc.groups.flatMap((g): PartInput[] =>
    g.name.trim()
      ? [{ key: g.id, label: g.name, lines: g.slides.flatMap((s) => s.lines) }]
      : g.slides.map((s) => ({ lines: s.lines })),
  );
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
    parts,
    order: chosen?.groupIds,
    arrangements: arr.filter((a) => a !== chosen).map((a) => ({ name: a.name, order: a.groupIds })),
  });
}

export function proToPresentation(doc: ProDocument, title: string, fileName: string, source: string): Presentation {
  const slides: PresentationSlide[] = [];
  for (const g of doc.groups) {
    g.slides.forEach((s, i) => {
      if (!s.lines.length && !s.notes) return;
      slides.push({ id: newId(), lines: s.lines, ...(s.notes ? { notes: s.notes } : {}), ...(i === 0 && g.name ? { label: g.name } : {}) });
    });
  }
  const now = nowIso();
  return { id: newId(), version: 1, createdAt: now, updatedAt: now, title: doc.title || title, slides, source, fileName, tags: [] };
}
