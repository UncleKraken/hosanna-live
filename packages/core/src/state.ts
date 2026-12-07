/**
 * The live state held by the host. Every screen and controller shows exactly
 * this; nothing else is authoritative (decision 1 in the design doc).
 */
import type { PlanItemType } from './model.js';
import type { SlideContent } from './slides.js';
import { FONT_KEYS, MOTION_PRESETS, TRANSITIONS, sanitizeDesign, type FontKey, type MotionPreset, type SlideDesign, type TransitionKind } from './design.js';

export interface PlanItemSummary {
  id: string;
  type: PlanItemType;
  title: string;
  /** Song id for song items. */
  refId?: string;
  notes?: string;
  /** Media items: picture, video or music (for the right icon). */
  mediaType?: 'image' | 'video' | 'audio';
  /** Announcement loop: seconds per slide. */
  loopSec?: number;
  /** Media items: what happens when the video or music ends. */
  videoEnd?: 'stop' | 'loop' | 'next';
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
  /** All lines of the primary language, for big slide thumbnails. */
  text: string[];
  /** Countdown length, for countdown slides. */
  countdownSec?: number;
  /** Picture of an imported presentation slide, for thumbnails. */
  image?: string;
  /** The picture is the whole slide (no text drawn over it). */
  imageOnly?: boolean;
  /** Designed slide (text boxes, pictures, shapes), for thumbnails. */
  design?: SlideDesign;
  /** Full-screen video slide: the video's address (thumbnails show its first frame). */
  video?: string;
  /** Music item: the file's address. */
  audio?: string;
}

/**
 * A playing video or piece of music. The host owns it; screens compute where
 * they should be from `position` at host time `at`, so a projector, a TV and
 * a phone all show the same moment, and a screen that reconnects catches up.
 */
export interface Playback {
  url: string;
  name?: string;
  playing: boolean;
  /** Seconds into the file at host time `at`. */
  position: number;
  /** Host time (ms since epoch) of `position`. */
  at: number;
  /** Length in seconds, when known. */
  duration?: number;
  /** Start again at the end. */
  loop: boolean;
  /** 0 to 1. */
  volume: number;
  /** Music only: fading out, gone at this host time. */
  stopAt?: number;
}

/** Where a playback is now, in seconds (host time `now`). */
export function playbackPosition(p: Playback, now: number): number {
  let pos = p.position + (p.playing ? Math.max(0, now - p.at) / 1000 : 0);
  if (p.duration && p.duration > 0) {
    if (p.loop) pos %= p.duration;
    else pos = Math.min(pos, p.duration);
  }
  return Math.max(0, pos);
}

export type Background =
  | { kind: 'none' }
  | { kind: 'color'; color: string }
  | { kind: 'gradient'; from: string; to: string }
  | { kind: 'media'; url: string; mediaType: 'image' | 'video' }
  /** Moving background drawn by the app itself (no file needed). */
  | { kind: 'motion'; preset: MotionPreset };

export interface OutputInfo {
  id: string;
  role: 'audience' | 'stage' | 'lower-third';
  /** "window" for a physical display, "browser" for a remote page. */
  kind: 'window' | 'browser';
  name: string;
  width: number;
  height: number;
}

/**
 * How text looks on the audience screen. Fonts are named families mapped to
 * system font stacks so the show never depends on an internet connection.
 */
export interface Look {
  font: FontKey;
  /** Multiplies the auto-fit maximum text size (0.6 to 1.4). */
  scale: number;
  color: string;
  shadow: boolean;
  uppercase: boolean;
  /** Where the text sits on the screen. */
  position: 'center' | 'bottom';
  transition: TransitionKind;
  /** Transition length in ms. */
  transitionMs: number;
  /**
   * Song look design: where the text box sits (the "content" element, with its
   * own font and animation) plus extra pictures, shapes or text on every song,
   * Bible and text slide. Absent = the classic centred layout above.
   */
  design?: SlideDesign;
}

export const LOOK_FONTS = FONT_KEYS;

export function defaultLook(): Look {
  return { font: 'sans', scale: 1, color: '#ffffff', shadow: true, uppercase: false, position: 'center', transition: 'fade', transitionMs: 300 };
}

/** Validate a partial look from a client; unknown or bad values are dropped. */
export function sanitizeLook(input: unknown, base: Look = defaultLook()): Look {
  const out: Look = { ...base };
  if (!input || typeof input !== 'object') return out;
  const i = input as Record<string, unknown>;
  if (typeof i.font === 'string' && (LOOK_FONTS as readonly string[]).includes(i.font)) out.font = i.font as Look['font'];
  if (typeof i.scale === 'number' && Number.isFinite(i.scale)) out.scale = Math.min(1.4, Math.max(0.6, i.scale));
  if (typeof i.color === 'string' && /^#[0-9a-f]{6}$/i.test(i.color)) out.color = i.color;
  if (typeof i.shadow === 'boolean') out.shadow = i.shadow;
  if (typeof i.uppercase === 'boolean') out.uppercase = i.uppercase;
  if (i.position === 'center' || i.position === 'bottom') out.position = i.position;
  if (typeof i.transition === 'string' && (TRANSITIONS as readonly string[]).includes(i.transition)) out.transition = i.transition as TransitionKind;
  if (typeof i.transitionMs === 'number' && Number.isFinite(i.transitionMs)) out.transitionMs = Math.round(Math.min(2000, Math.max(0, i.transitionMs)));
  if ('design' in i) {
    const design = i.design === null ? undefined : sanitizeDesign(i.design, { allowContent: true });
    if (design) out.design = design;
    else delete out.design;
  }
  return out;
}

/** Validate a background from a client. Media URLs must be served by the host. */
export function sanitizeBackground(input: unknown): Background | null {
  if (!input || typeof input !== 'object') return null;
  const b = input as Record<string, unknown>;
  const hex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  if (b.kind === 'none') return { kind: 'none' };
  if (b.kind === 'color' && hex(b.color)) return { kind: 'color', color: b.color };
  if (b.kind === 'gradient' && hex(b.from) && hex(b.to)) return { kind: 'gradient', from: b.from, to: b.to };
  if (b.kind === 'media' && typeof b.url === 'string' && /^\/media\/[A-Za-z0-9._-]+$/.test(b.url) && (b.mediaType === 'image' || b.mediaType === 'video')) {
    return { kind: 'media', url: b.url, mediaType: b.mediaType };
  }
  if (b.kind === 'motion' && typeof b.preset === 'string' && (MOTION_PRESETS as readonly string[]).includes(b.preset)) {
    return { kind: 'motion', preset: b.preset as MotionPreset };
  }
  return null;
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
    /** Announcement loop: the next slide comes by itself at host time `at`. */
    autoAdvance: { everySec: number; at: number; paused: boolean } | null;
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
    /** The full-screen video on screen now, with its play position. */
    video: Playback | null;
    /** Music playing under everything (walk-in music, announcements). */
    audio: Playback | null;
  };
  settings: {
    /** Song languages to show, primary first (e.g. ["sq", "en"] for bilingual). */
    languages: string[];
    /** Bible translations to show, primary first (e.g. ["KJV"] or ["ALB", "KJV"]). */
    translations: string[];
    /** Most lines of lyrics on one slide (song slides). */
    maxLines: number;
  };
  look: Look;
  outputs: OutputInfo[];
  /** Phones, tablets and computers connected as controllers. */
  devices: number;
  /** Host clock at the last change; clients compute clocks from this. */
  hostTime: number;
}

export function initialState(): LiveState {
  return {
    rev: 0,
    plan: null,
    live: { itemId: null, itemTitle: null, itemType: null, slideIndex: 0, slides: [], content: null, next: null, autoAdvance: null },
    preview: { itemId: null, slideIndex: 0 },
    layers: { background: { kind: 'color', color: '#000000' }, contentVisible: true, message: null, black: false, logo: false, video: null, audio: null },
    settings: { languages: [], translations: [], maxLines: 4 },
    look: defaultLook(),
    outputs: [],
    devices: 0,
    hostTime: Date.now(),
  };
}
