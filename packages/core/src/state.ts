/**
 * The live state held by the host. Every screen and controller shows exactly
 * this; nothing else is authoritative (decision 1 in the design doc).
 */
import type { PlanItemType } from './model.js';
import type { SlideContent } from './slides.js';
import { sanitizeMotion, type MotionBackground } from './loops.js';
import { FONT_KEYS, MEDIA_URL_RE, TRANSITIONS, sanitizeDesign, type FontKey, type SlideDesign, type TransitionKind } from './design.js';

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
  /** Planned minutes (resolved: typed, countdown length or default). */
  minutes?: number;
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
  /** Music started by a designed slide: when it stops by itself. */
  scope?: { until: 'slide' | 'item'; itemId: string; slideIndex: number };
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
  | MotionBackground;

export interface OutputInfo {
  id: string;
  role: 'audience' | 'stage' | 'lower-third' | 'stream';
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
  /** What the Logo button shows: the church's picture (from the media library) and/or name. */
  logo?: { url?: string; text?: string };
  /** Shape of the church screen or projector; absent = 16:9. */
  screen?: ScreenShape;
}

/** Screen shapes: wide TVs, 16:10 projectors and older 4:3 projectors. */
export const SCREEN_SHAPES = ['16:9', '16:10', '4:3'] as const;
export type ScreenShape = (typeof SCREEN_SHAPES)[number];

/** Height of the drawing canvas (1920 wide) for a screen shape. Slide designs (1920×1080) sit in its middle. */
export function screenHeight(shape: ScreenShape | undefined): number {
  return shape === '4:3' ? 1440 : shape === '16:10' ? 1200 : 1080;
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
  if (typeof i.screen === 'string' && (SCREEN_SHAPES as readonly string[]).includes(i.screen)) out.screen = i.screen as ScreenShape;
  else if (i.screen === null || i.screen === '16:9') delete out.screen;
  if (typeof i.transition === 'string' && (TRANSITIONS as readonly string[]).includes(i.transition)) out.transition = i.transition as TransitionKind;
  if (typeof i.transitionMs === 'number' && Number.isFinite(i.transitionMs)) out.transitionMs = Math.round(Math.min(2000, Math.max(0, i.transitionMs)));
  if ('logo' in i) {
    const l = i.logo && typeof i.logo === 'object' ? (i.logo as Record<string, unknown>) : null;
    const url = l && typeof l.url === 'string' && MEDIA_URL_RE.test(l.url) ? l.url : undefined;
    const text = l && typeof l.text === 'string' ? l.text.trim().slice(0, 60) : '';
    if (url || text) out.logo = { ...(url ? { url } : {}), ...(text ? { text } : {}) };
    else delete out.logo;
  }
  if ('design' in i) {
    const design = i.design === null ? undefined : sanitizeDesign(i.design, { allowContent: true });
    if (design) out.design = design;
    else delete out.design;
  }
  return out;
}

/**
 * How words look on the livestream (OBS, vMix, YouTube, Facebook). The stream
 * page is a web page with a see-through background, so the camera picture
 * shows through; nothing here changes the audience screen.
 */
export interface StreamLook {
  /** Words appear on the stream at all (a quick "hide on stream" switch). */
  visible: boolean;
  /** bar = words in a box, clean = words with an outline only, full = full-screen slide. */
  style: 'bar' | 'clean' | 'full';
  position: 'bottom' | 'top';
  align: 'center' | 'left';
  font: Look['font'];
  /** Multiplies the auto-fit text size (0.6 to 1.4). */
  scale: number;
  color: string;
  /** Box colour and how solid it is (0 = see-through, 1 = solid). */
  boxColor: string;
  boxOpacity: number;
  /** Dark outline around letters so words read on any camera shot. */
  outline: boolean;
  uppercase: boolean;
  /** What is behind the words: see-through, a key colour, or the audience background (full style). */
  background: 'transparent' | 'green' | 'blue' | 'black' | 'live';
  /** Show the second song language / Bible translation too. */
  twoLanguages: boolean;
  /** Show the song title, Bible reference or copyright line. */
  footer: boolean;
  /** Imported PowerPoint / PDF slides: show the picture on the stream. */
  pictures: boolean;
  /** Countdowns on the stream. */
  countdowns: boolean;
  /** Announcement messages (for example "parents of child 12"): usually only for people in the room. */
  messages: boolean;
  /** Logo layer on the stream. */
  logo: boolean;
}

export const STREAM_STYLES = ['bar', 'clean', 'full'] as const;
export const STREAM_BACKGROUNDS = ['transparent', 'green', 'blue', 'black', 'live'] as const;

export function defaultStreamLook(): StreamLook {
  return {
    visible: true,
    style: 'bar',
    position: 'bottom',
    align: 'center',
    font: 'sans',
    scale: 1,
    color: '#ffffff',
    boxColor: '#0a0c14',
    boxOpacity: 0.82,
    outline: true,
    uppercase: false,
    background: 'transparent',
    twoLanguages: true,
    footer: true,
    pictures: false,
    countdowns: true,
    messages: false,
    logo: false,
  };
}

/** The valid fields of a partial stream look; bad or unknown values are dropped. */
export function pickStreamLook(input: unknown): Partial<StreamLook> {
  const out: Partial<StreamLook> = {};
  if (!input || typeof input !== 'object') return out;
  const i = input as Record<string, unknown>;
  const hex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  if ((STREAM_STYLES as readonly unknown[]).includes(i.style)) out.style = i.style as StreamLook['style'];
  if (i.position === 'bottom' || i.position === 'top') out.position = i.position;
  if (i.align === 'center' || i.align === 'left') out.align = i.align;
  if (typeof i.font === 'string' && (LOOK_FONTS as readonly string[]).includes(i.font)) out.font = i.font as Look['font'];
  if (typeof i.scale === 'number' && Number.isFinite(i.scale)) out.scale = Math.min(1.4, Math.max(0.6, i.scale));
  if (hex(i.color)) out.color = i.color.toLowerCase();
  if (hex(i.boxColor)) out.boxColor = i.boxColor.toLowerCase();
  if (typeof i.boxOpacity === 'number' && Number.isFinite(i.boxOpacity)) out.boxOpacity = Math.min(1, Math.max(0, Math.round(i.boxOpacity * 100) / 100));
  if ((STREAM_BACKGROUNDS as readonly unknown[]).includes(i.background)) out.background = i.background as StreamLook['background'];
  for (const k of ['visible', 'outline', 'uppercase', 'twoLanguages', 'footer', 'pictures', 'countdowns', 'messages', 'logo'] as const) {
    if (typeof i[k] === 'boolean') out[k] = i[k] as boolean;
  }
  return out;
}

/** Validate a partial stream look from a client; bad values keep the base value. */
export function sanitizeStreamLook(input: unknown, base: StreamLook = defaultStreamLook()): StreamLook {
  return { ...base, ...pickStreamLook(input) };
}

/**
 * Read per-page overrides from a stream page URL, so one church can run two
 * OBS sources with different looks, e.g.
 * /output/stream?style=clean&pos=top&bg=green&langs=1
 */
export function streamOverridesFromQuery(q: URLSearchParams): Partial<StreamLook> {
  const raw: Record<string, unknown> = {};
  const bool = (v: string | null) => (v === null ? undefined : v === '1' || v === 'true' || v === 'yes' || v === 'on');
  const hex = (v: string | null) => (v ? (v.startsWith('#') ? v : `#${v}`) : undefined);
  raw.style = q.get('style') ?? undefined;
  raw.position = q.get('pos') ?? q.get('position') ?? undefined;
  raw.align = q.get('align') ?? undefined;
  raw.background = q.get('bg') ?? q.get('background') ?? undefined;
  raw.font = q.get('font') ?? undefined;
  const num = (v: string | null) => (v === null || v.trim() === '' ? undefined : Number(v));
  raw.scale = num(q.get('scale') ?? q.get('size'));
  raw.color = hex(q.get('color'));
  raw.boxColor = hex(q.get('box'));
  const op = num(q.get('opacity'));
  raw.boxOpacity = op !== undefined && op > 1 ? op / 100 : op;
  raw.outline = bool(q.get('outline'));
  raw.uppercase = bool(q.get('upper'));
  const langs = q.get('langs');
  raw.twoLanguages = langs === '1' ? false : langs === '2' ? true : undefined;
  raw.footer = bool(q.get('footer'));
  raw.pictures = bool(q.get('pictures'));
  raw.countdowns = bool(q.get('countdowns'));
  raw.messages = bool(q.get('messages'));
  raw.logo = bool(q.get('logo'));
  // Only valid keys: the operator's settings fill the rest. "Hide on stream" always wins.
  const { visible: _v, ...out } = pickStreamLook(raw);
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
  return sanitizeMotion(b);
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
  plan: { id: string; name: string; startTime?: string; items: PlanItemSummary[] } | null;
  live: {
    itemId: string | null;
    itemTitle: string | null;
    itemType: PlanItemType | null;
    /** Languages the live song has, primary first, so the operator can pick which to show. */
    itemLanguages?: string[];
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
  /** Livestream page look (/output/stream). */
  stream: StreamLook;
  /** Stage screens: messages to the team, the shared timer, layout. */
  stage: StageState;
  /**
   * Practice mode: the band and operators run the service as usual, but the
   * church screen and the livestream stay dark and silent.
   */
  practice: boolean;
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
    stream: defaultStreamLook(),
    stage: initialStage(),
    practice: false,
    outputs: [],
    devices: 0,
    hostTime: Date.now(),
  };
}
