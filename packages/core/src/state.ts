/**
 * The live state held by the host. Every screen and controller shows exactly
 * this; nothing else is authoritative (decision 1 in the design doc).
 */
import type { PlanItemType } from './model.js';
import type { SlideContent } from './slides.js';

export interface PlanItemSummary {
  id: string;
  type: PlanItemType;
  title: string;
  notes?: string;
}

export interface SlideSummary {
  id: string;
  /** Translation key such as "section.chorus", plus number. */
  labelKey?: string;
  labelNumber?: number;
  /** Section occurrence index, to group slides visually. */
  groupIndex: number;
  /** First lines of the primary language, for the slide grid. */
  preview: string;
}

export type Background =
  | { kind: 'none' }
  | { kind: 'color'; color: string }
  | { kind: 'media'; url: string; mediaType: 'image' | 'video' };

export interface OutputInfo {
  id: string;
  role: 'audience' | 'stage' | 'lower-third';
  /** "window" for a physical display, "browser" for a remote page. */
  kind: 'window' | 'browser';
  name: string;
  width: number;
  height: number;
}

export interface LiveState {
  rev: number;
  plan: { id: string; name: string; items: PlanItemSummary[] } | null;
  live: {
    itemId: string | null;
    itemTitle: string | null;
    itemType: PlanItemType | null;
    slideIndex: number;
    slides: SlideSummary[];
    /** Fully resolved content of the current slide: renderers draw only this. */
    content: SlideContent | null;
    /** Next slide, for the stage view. */
    next: SlideContent | null;
  };
  preview: { itemId: string | null; slideIndex: number };
  layers: {
    background: Background;
    /** false after "clear content": text hidden, background keeps playing. */
    contentVisible: boolean;
    message: string | null;
    /** Panic button: everything black, always on top. */
    black: boolean;
    /** Show the church logo instead of content. */
    logo: boolean;
  };
  settings: {
    /** Song languages to show, primary first (e.g. ["sq", "en"] for bilingual). */
    languages: string[];
    /** Bible translations to show, primary first (e.g. ["KJV"] or ["ALB", "KJV"]). */
    translations: string[];
  };
  outputs: OutputInfo[];
  /** Host clock at the last change; clients compute clocks from this. */
  hostTime: number;
}

export function initialState(): LiveState {
  return {
    rev: 0,
    plan: null,
    live: { itemId: null, itemTitle: null, itemType: null, slideIndex: 0, slides: [], content: null, next: null },
    preview: { itemId: null, slideIndex: 0 },
    layers: { background: { kind: 'color', color: '#000000' }, contentVisible: true, message: null, black: false, logo: false },
    settings: { languages: [], translations: [] },
    outputs: [],
    hostTime: Date.now(),
  };
}
