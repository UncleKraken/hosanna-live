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
  /** Song id for song items. */
  refId?: string;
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
  /** All lines of the primary language, for big slide thumbnails. */
  text: string[];
  /** Countdown length, for countdown slides. */
  countdownSec?: number;
  /** Picture of an imported presentation slide, for thumbnails. */
  image?: string;
  /** The picture is the whole slide (no text drawn over it). */
  imageOnly?: boolean;
}

export type Background =
  | { kind: 'none' }
  | { kind: 'color'; color: string }
  | { kind: 'gradient'; from: string; to: string }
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

/**
 * How text looks on the audience screen. Fonts are named families mapped to
 * system font stacks so the show never depends on an internet connection.
 */
export interface Look {
  font: 'sans' | 'serif' | 'rounded' | 'condensed';
  /** Multiplies the auto-fit maximum text size (0.6 to 1.4). */
  scale: number;
  color: string;
  shadow: boolean;
  uppercase: boolean;
  /** Where the text sits on the screen. */
  position: 'center' | 'bottom';
  transition: 'fade' | 'cut' | 'rise';
  /** Transition length in ms. */
  transitionMs: number;
}

export const LOOK_FONTS = ['sans', 'serif', 'rounded', 'condensed'] as const;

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
  if (i.transition === 'fade' || i.transition === 'cut' || i.transition === 'rise') out.transition = i.transition;
  if (typeof i.transitionMs === 'number' && Number.isFinite(i.transitionMs)) out.transitionMs = Math.round(Math.min(2000, Math.max(0, i.transitionMs)));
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
  return null;
}

/** What a stage screen shows. Each screen can override it on its own. */
export type StageLayout = 'lyrics' | 'chords' | 'slides' | 'clock';
export const STAGE_LAYOUTS: readonly StageLayout[] = ['lyrics', 'chords', 'slides', 'clock'];

/**
 * The shared timer: one for the whole team, so the operator, the preacher's
 * tablet and every stage screen show the same time. Count down from
 * `durationSec`, or count up when it is 0.
 */
export interface StageTimer {
  /** Optional name ("Sermon"). */
  label: string;
  /** Countdown length; 0 = count up (a stopwatch). */
  durationSec: number;
  /** Host time it was (re)started, or null while paused. */
  startedAt: number | null;
  /** Time already run before the last start. */
  elapsedMs: number;
}

/** Elapsed ms of a timer at host time `now`. */
export function timerElapsed(t: StageTimer, now: number): number {
  return t.elapsedMs + (t.startedAt ? Math.max(0, now - t.startedAt) : 0);
}

/** Remaining ms of a countdown timer (negative once over), or elapsed for a stopwatch. */
export function timerValue(t: StageTimer, now: number): number {
  const e = timerElapsed(t, now);
  return t.durationSec > 0 ? t.durationSec * 1000 - e : e;
}

export interface StageState {
  /** Private note from the operator to the band and preacher; never on the audience screen. */
  message: { text: string; at: number } | null;
  timer: StageTimer;
  /** Layout for stage screens that follow the operator. */
  layout: StageLayout;
  /** Host time the service (or the preacher's slot) should end, if set. */
  endsAt: number | null;
}

export function initialStage(): StageState {
  return {
    message: null,
    timer: { label: '', durationSec: 0, startedAt: null, elapsedMs: 0 },
    layout: 'lyrics',
    endsAt: null,
  };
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
    /** Most lines of lyrics on one slide (song slides). */
    maxLines: number;
  };
  look: Look;
  /** Stage screens: messages to the team, the shared timer, layout. */
  stage: StageState;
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
    live: { itemId: null, itemTitle: null, itemType: null, slideIndex: 0, slides: [], content: null, next: null },
    preview: { itemId: null, slideIndex: 0 },
    layers: { background: { kind: 'color', color: '#000000' }, contentVisible: true, message: null, black: false, logo: false },
    settings: { languages: [], translations: [], maxLines: 4 },
    look: defaultLook(),
    stage: initialStage(),
    outputs: [],
    devices: 0,
    hostTime: Date.now(),
  };
}
