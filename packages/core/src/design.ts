/**
 * Designed slides: free-placed text boxes, pictures, videos and shapes on a
 * 1920×1080 canvas, with animations, a per-slide background and a slide
 * transition. Used by presentation slides made in Prepare mode, and by the
 * song look (where a "content" box says where lyrics and verses go).
 *
 * Everything that arrives from a client goes through sanitizeDesign(): media
 * must be served by the host, colours are #rrggbb, numbers are clamped.
 */
import { newId } from './ids.js';

export const CANVAS_W = 1920;
export const CANVAS_H = 1080;

/** Font families. System stacks plus open fonts bundled with the app (works offline). */
export const FONT_KEYS = [
  'sans',
  'serif',
  'rounded',
  'condensed',
  'montserrat',
  'oswald',
  'bebas',
  'playfair',
  'lora',
  'nunito',
  'caveat',
] as const;
export type FontKey = (typeof FONT_KEYS)[number];

export const ANIM_IN = ['none', 'fade', 'rise', 'drop', 'zoom', 'pop', 'slide-left', 'slide-right', 'blur', 'typewriter', 'words', 'lines'] as const;
export const ANIM_OUT = ['none', 'fade', 'sink', 'rise', 'zoom', 'slide-left', 'slide-right', 'blur'] as const;
export const ANIM_LOOP = ['none', 'slow-zoom', 'float', 'pulse', 'spin'] as const;
export type AnimIn = (typeof ANIM_IN)[number];
export type AnimOut = (typeof ANIM_OUT)[number];
export type AnimLoop = (typeof ANIM_LOOP)[number];
/** Text-only entrances: they split the text into letters, words or lines. */
export const TEXT_ONLY_IN: readonly AnimIn[] = ['typewriter', 'words', 'lines'];

export const TRANSITIONS = ['cut', 'fade', 'smart', 'rise', 'push', 'cover', 'zoom', 'blur', 'flash', 'wipe', 'iris', 'spin', 'dip'] as const;
export type TransitionKind = (typeof TRANSITIONS)[number];

import { MOTION_PRESETS, sanitizeMotion, type MotionBackground, type MotionPreset } from './loops.js';
export { MOTION_PRESETS, type MotionPreset };

export interface ElementAnimation {
  in: AnimIn;
  out: AnimOut;
  loop: AnimLoop;
  /** Wait before coming in, in ms. */
  delayMs: number;
  /** Length of the in and out animations, in ms. */
  durationMs: number;
}

export interface Transition {
  kind: TransitionKind;
  ms: number;
}

interface ElementBase {
  id: string;
  /** Position and size in canvas pixels (1920×1080). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees, clockwise. */
  rotation: number;
  /** 0 (invisible) to 1. */
  opacity: number;
  anim: ElementAnimation;
  /** Same part on another slide (set when a slide is duplicated), for Smart move. */
  link?: string;
}

export interface TextStyle {
  font: FontKey;
  /** Font size in canvas pixels; with autoFit, the largest size tried. */
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  uppercase: boolean;
  align: 'left' | 'center' | 'right';
  valign: 'top' | 'middle' | 'bottom';
  /** Line height as a multiple of the font size. */
  lineHeight: number;
  /** Extra space between letters, in em (−0.05 to 0.5). */
  letterSpacing: number;
  shadow: boolean;
  /** Text outline; width 0 = none. */
  outlineColor: string;
  outlineWidth: number;
  /** Box behind the text; null = transparent. */
  fill: string | null;
  /** Corner radius of the box, in canvas pixels. */
  radius: number;
  /** Shrink the text until it fits the box. */
  autoFit: boolean;
  /** Soft light around the letters; null/absent = none. */
  glow?: string | null;
  /** Letters fade from `color` (top) to this colour (bottom); null/absent = plain. */
  gradientTo?: string | null;
  /** How solid the box behind the text is, 0.1 to 1; absent = 1. */
  fillOpacity?: number;
}

export interface TextElement extends ElementBase, TextStyle {
  kind: 'text';
  text: string;
}

/**
 * Placeholder for the slide's own text (song lyrics, Bible verses, announcement
 * text) in the song look. Only meaningful in a look design.
 */
export interface ContentElement extends ElementBase, TextStyle {
  kind: 'content';
}

export interface ImageElement extends ElementBase {
  kind: 'image';
  url: string;
  fit: 'contain' | 'cover';
  radius: number;
}

export interface VideoElement extends ElementBase {
  kind: 'video';
  url: string;
  fit: 'contain' | 'cover';
  radius: number;
  loop: boolean;
  /** Play the video's sound (audience screen only; previews are always silent). */
  sound: boolean;
}

export const SHAPES = ['rect', 'ellipse', 'triangle', 'line', 'diamond', 'hexagon', 'star', 'arrow', 'chevron', 'parallelogram'] as const;
export type ShapeKind = (typeof SHAPES)[number];

/** Outline of the shapes drawn with a CSS clip path (the rest use borders and rounding). */
export const SHAPE_CLIP: Partial<Record<ShapeKind, string>> = {
  triangle: 'polygon(50% 0, 100% 100%, 0 100%)',
  diamond: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)',
  hexagon: 'polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%)',
  star: 'polygon(50% 0, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)',
  arrow: 'polygon(0 25%, 62% 25%, 62% 0, 100% 50%, 62% 100%, 62% 75%, 0 75%)',
  chevron: 'polygon(0 0, 75% 0, 100% 50%, 75% 100%, 0 100%, 25% 50%)',
  parallelogram: 'polygon(25% 0, 100% 0, 75% 100%, 0 100%)',
};

/**
 * Outline drawn inside a 100 by 100 box ("M0 0 L100 50 L0 100 Z"; only M, L, C
 * and Z, absolute numbers), scaled to the size of the shape.
 */
const SHAPE_PATH_RE = /^M(?:[MLCZ ]|-?\d{1,4}(?:\.\d{1,3})?(?=[MLCZ ]|$))+$/;
export const MAX_SHAPE_PATH = 20_000;

export function isShapePath(v: unknown): v is string {
  return typeof v === 'string' && v.length <= MAX_SHAPE_PATH && SHAPE_PATH_RE.test(v);
}

/** The outline of a shape for a box of w by h, or undefined for shapes drawn with borders and rounding. */
export function shapeOutline(el: Pick<ShapeElement, 'shape' | 'path'>, w: number, h: number): string | undefined {
  const clip = SHAPE_CLIP[el.shape];
  const path = el.path ?? (clip && `M${clip.replace(/^polygon\(|\)$|%/g, '').split(',').map((p) => p.trim()).join(' L')} Z`);
  if (!path) return undefined;
  let i = 0;
  return path.replace(/-?\d+(?:\.\d+)?/g, (n) => String(Math.round(Number(n) * (i++ % 2 ? h : w)) / 100));
}

export interface ShapeElement extends ElementBase {
  kind: 'shape';
  shape: ShapeKind;
  /** Outline of an imported shape that is not one of SHAPES; drawn instead of `shape`. */
  path?: string;
  /** Hex colour, or "transparent" for an outline only. */
  fill: string;
  /** Second colour for a gradient fill; null = solid. */
  fillTo: string | null;
  strokeColor: string;
  strokeWidth: number;
  radius: number;
}

export type SlideElement = TextElement | ContentElement | ImageElement | VideoElement | ShapeElement;
export type ElementKind = SlideElement['kind'];

export type DesignBackground =
  | { kind: 'color'; color: string }
  | { kind: 'gradient'; from: string; to: string }
  | { kind: 'media'; url: string; mediaType: 'image' | 'video' }
  | MotionBackground;

export interface SlideDesign {
  /** Back to front: later elements are drawn on top. */
  elements: SlideElement[];
  /** Background for this slide only; absent = the screen's background keeps playing. */
  background?: DesignBackground;
  /** How this slide comes in; absent = the look's transition. */
  transition?: Transition;
  /** Music or a sound that starts with this slide. */
  audio?: SlideAudio;
}

/** How long a slide's sound plays. */
export const AUDIO_UNTIL = ['slide', 'item', 'service'] as const;
export type AudioUntil = (typeof AUDIO_UNTIL)[number];

export interface SlideAudio {
  url: string;
  name?: string;
  /** Seconds, when known. */
  duration?: number;
  /** 0.05 to 1. */
  volume: number;
  /** Start again at the end. */
  loop: boolean;
  /** "slide": stops when the slide changes; "item": plays to the end of these slides; "service": until stopped. */
  until: AudioUntil;
}

export function sanitizeSlideAudio(input: unknown): SlideAudio | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const a = input as Record<string, unknown>;
  const url = typeof a.url === 'string' && MEDIA_URL_RE.test(a.url) ? a.url : null;
  if (!url) return undefined;
  return {
    url,
    ...(typeof a.name === 'string' && a.name ? { name: a.name.slice(0, 200) } : {}),
    ...(typeof a.duration === 'number' && Number.isFinite(a.duration) && a.duration > 0 ? { duration: a.duration } : {}),
    volume: typeof a.volume === 'number' && Number.isFinite(a.volume) ? Math.min(1, Math.max(0.05, a.volume)) : 1,
    loop: a.loop === true,
    until: (AUDIO_UNTIL as readonly string[]).includes(a.until as string) ? (a.until as AudioUntil) : 'item',
  };
}

export const MEDIA_URL_RE = /^\/media\/[A-Za-z0-9._-]+$/;
const HEX_RE = /^#[0-9a-f]{6}$/i;
const MAX_ELEMENTS = 60;
const MAX_TEXT = 4000;

export function defaultAnimation(): ElementAnimation {
  return { in: 'fade', out: 'fade', loop: 'none', delayMs: 0, durationMs: 600 };
}

export function defaultTextStyle(): TextStyle {
  return {
    font: 'sans',
    size: 96,
    color: '#ffffff',
    bold: true,
    italic: false,
    uppercase: false,
    align: 'center',
    valign: 'middle',
    lineHeight: 1.15,
    letterSpacing: 0,
    shadow: true,
    outlineColor: '#000000',
    outlineWidth: 0,
    fill: null,
    radius: 0,
    autoFit: true,
  };
}

/** A new element of the given kind, centred on the canvas. */
export function newElement(kind: 'text', extra?: Partial<TextElement>): TextElement;
export function newElement(kind: 'content', extra?: Partial<ContentElement>): ContentElement;
export function newElement(kind: 'image', extra?: Partial<ImageElement>): ImageElement;
export function newElement(kind: 'video', extra?: Partial<VideoElement>): VideoElement;
export function newElement(kind: 'shape', extra?: Partial<ShapeElement>): ShapeElement;
export function newElement(kind: ElementKind, extra: Partial<SlideElement> = {}): SlideElement {
  const base = { id: newId(), rotation: 0, opacity: 1, anim: defaultAnimation() };
  const box = (w: number, h: number) => ({ x: Math.round((CANVAS_W - w) / 2), y: Math.round((CANVAS_H - h) / 2), w, h });
  let el: SlideElement;
  switch (kind) {
    case 'text':
      el = { ...base, ...box(1200, 240), ...defaultTextStyle(), kind: 'text', text: '' };
      break;
    case 'content':
      el = { ...base, x: 120, y: 90, w: 1680, h: 840, ...defaultTextStyle(), size: 96, bold: true, kind: 'content', anim: { ...defaultAnimation(), out: 'fade', durationMs: 300 } };
      break;
    case 'image':
      el = { ...base, ...box(640, 360), kind: 'image', url: '', fit: 'contain', radius: 0, anim: { ...defaultAnimation(), in: 'fade' } };
      break;
    case 'video':
      el = { ...base, ...box(960, 540), kind: 'video', url: '', fit: 'cover', radius: 0, loop: true, sound: false };
      break;
    case 'shape':
      el = { ...base, ...box(600, 300), kind: 'shape', shape: 'rect', fill: '#f2c14e', fillTo: null, strokeColor: '#ffffff', strokeWidth: 0, radius: 24 };
      break;
  }
  return { ...el, ...extra } as SlideElement;
}

/** The song look's default design: one content box where the lyrics go. */
export function defaultLookDesign(): SlideDesign {
  return { elements: [newElement('content', { id: 'content' })] };
}

// ---------------------------------------------------------------------------
// Validation

const num = (v: unknown, min: number, max: number, dflt: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : dflt;
const hex = (v: unknown, dflt: string): string => (typeof v === 'string' && HEX_RE.test(v) ? v.toLowerCase() : dflt);
const pick = <T extends string>(v: unknown, list: readonly T[], dflt: T): T => (typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : dflt);
const bool = (v: unknown, dflt: boolean): boolean => (typeof v === 'boolean' ? v : dflt);
const media = (v: unknown): string | null => (typeof v === 'string' && MEDIA_URL_RE.test(v) ? v : null);

export function sanitizeAnimation(input: unknown): ElementAnimation {
  const d = defaultAnimation();
  if (!input || typeof input !== 'object') return d;
  const a = input as Record<string, unknown>;
  return {
    in: pick(a.in, ANIM_IN, d.in),
    out: pick(a.out, ANIM_OUT, d.out),
    loop: pick(a.loop, ANIM_LOOP, d.loop),
    delayMs: Math.round(num(a.delayMs, 0, 20000, d.delayMs)),
    durationMs: Math.round(num(a.durationMs, 0, 10000, d.durationMs)),
  };
}

export function sanitizeTransition(input: unknown): Transition | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const t = input as Record<string, unknown>;
  if (typeof t.kind !== 'string' || !(TRANSITIONS as readonly string[]).includes(t.kind)) return undefined;
  return { kind: t.kind as TransitionKind, ms: Math.round(num(t.ms, 0, 5000, 500)) };
}

export function sanitizeDesignBackground(input: unknown): DesignBackground | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const b = input as Record<string, unknown>;
  if (b.kind === 'color' && typeof b.color === 'string' && HEX_RE.test(b.color)) return { kind: 'color', color: b.color };
  if (b.kind === 'gradient' && typeof b.from === 'string' && HEX_RE.test(b.from) && typeof b.to === 'string' && HEX_RE.test(b.to)) {
    return { kind: 'gradient', from: b.from, to: b.to };
  }
  const url = media(b.url);
  if (b.kind === 'media' && url && (b.mediaType === 'image' || b.mediaType === 'video')) return { kind: 'media', url, mediaType: b.mediaType };
  return sanitizeMotion(b) ?? undefined;
}

function sanitizeTextStyle(e: Record<string, unknown>): TextStyle {
  const d = defaultTextStyle();
  return {
    font: pick(e.font, FONT_KEYS, d.font),
    size: Math.round(num(e.size, 8, 600, d.size)),
    color: hex(e.color, d.color),
    bold: bool(e.bold, d.bold),
    italic: bool(e.italic, d.italic),
    uppercase: bool(e.uppercase, d.uppercase),
    align: pick(e.align, ['left', 'center', 'right'] as const, d.align),
    valign: pick(e.valign, ['top', 'middle', 'bottom'] as const, d.valign),
    lineHeight: num(e.lineHeight, 0.7, 3, d.lineHeight),
    letterSpacing: num(e.letterSpacing, -0.05, 0.5, d.letterSpacing),
    shadow: bool(e.shadow, d.shadow),
    outlineColor: hex(e.outlineColor, d.outlineColor),
    outlineWidth: num(e.outlineWidth, 0, 20, d.outlineWidth),
    fill: e.fill === null || e.fill === undefined ? null : typeof e.fill === 'string' && HEX_RE.test(e.fill) ? e.fill.toLowerCase() : null,
    radius: num(e.radius, 0, 540, d.radius),
    autoFit: bool(e.autoFit, d.autoFit),
    ...(typeof e.glow === 'string' && HEX_RE.test(e.glow) ? { glow: e.glow.toLowerCase() } : {}),
    ...(typeof e.gradientTo === 'string' && HEX_RE.test(e.gradientTo) ? { gradientTo: e.gradientTo.toLowerCase() } : {}),
    ...(typeof e.fillOpacity === 'number' && Number.isFinite(e.fillOpacity) && e.fillOpacity < 1 ? { fillOpacity: Math.max(0.1, e.fillOpacity) } : {}),
  };
}

export function sanitizeElement(input: unknown, opts: { allowContent?: boolean } = {}): SlideElement | null {
  if (!input || typeof input !== 'object') return null;
  const e = input as Record<string, unknown>;
  const kind = e.kind;
  const w = num(e.w, 4, CANVAS_W * 3, 400);
  const h = num(e.h, 2, CANVAS_H * 3, 200);
  const base = {
    id: typeof e.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(e.id) ? e.id : newId(),
    x: num(e.x, -CANVAS_W * 2, CANVAS_W * 3, 0),
    y: num(e.y, -CANVAS_H * 2, CANVAS_H * 3, 0),
    w,
    h,
    rotation: num(e.rotation, -360, 360, 0),
    opacity: num(e.opacity, 0, 1, 1),
    anim: sanitizeAnimation(e.anim),
    ...(typeof e.link === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(e.link) ? { link: e.link } : {}),
  };
  switch (kind) {
    case 'text':
      return { ...base, ...sanitizeTextStyle(e), kind: 'text', text: typeof e.text === 'string' ? e.text.slice(0, MAX_TEXT) : '' };
    case 'content':
      if (!opts.allowContent) return null;
      return { ...base, ...sanitizeTextStyle(e), kind: 'content' };
    case 'image': {
      const url = media(e.url);
      if (!url) return null;
      if (TEXT_ONLY_IN.includes(base.anim.in)) base.anim.in = 'fade';
      return { ...base, kind: 'image', url, fit: pick(e.fit, ['contain', 'cover'] as const, 'contain'), radius: num(e.radius, 0, 540, 0) };
    }
    case 'video': {
      const url = media(e.url);
      if (!url) return null;
      if (TEXT_ONLY_IN.includes(base.anim.in)) base.anim.in = 'fade';
      return {
        ...base,
        kind: 'video',
        url,
        fit: pick(e.fit, ['contain', 'cover'] as const, 'cover'),
        radius: num(e.radius, 0, 540, 0),
        loop: bool(e.loop, true),
        sound: bool(e.sound, false),
      };
    }
    case 'shape':
      if (TEXT_ONLY_IN.includes(base.anim.in)) base.anim.in = 'fade';
      return {
        ...base,
        kind: 'shape',
        shape: pick(e.shape, SHAPES, 'rect'),
        ...(isShapePath(e.path) ? { path: e.path } : {}),
        // "transparent": an outline only (PowerPoint shapes with no fill).
        fill: e.fill === 'transparent' ? 'transparent' : hex(e.fill, '#f2c14e'),
        fillTo: typeof e.fillTo === 'string' && HEX_RE.test(e.fillTo) ? e.fillTo.toLowerCase() : null,
        strokeColor: hex(e.strokeColor, '#ffffff'),
        strokeWidth: num(e.strokeWidth, 0, 60, 0),
        radius: num(e.radius, 0, 540, 0),
      };
    default:
      return null;
  }
}

/**
 * Validate a design from a client. Returns undefined when there is nothing to
 * keep. `allowContent` permits the content placeholder (song look only); a
 * look design always ends up with exactly one content box.
 */
export function sanitizeDesign(input: unknown, opts: { allowContent?: boolean } = {}): SlideDesign | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const d = input as Record<string, unknown>;
  const seen = new Set<string>();
  let elements = (Array.isArray(d.elements) ? d.elements : [])
    .slice(0, MAX_ELEMENTS)
    .map((e) => sanitizeElement(e, opts))
    .filter((e): e is SlideElement => !!e)
    .filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true)));
  if (opts.allowContent) {
    const first = elements.findIndex((e) => e.kind === 'content');
    elements = elements.filter((e, i) => e.kind !== 'content' || i === first);
    if (first < 0) elements.push(newElement('content', { id: 'content' }));
  }
  const background = sanitizeDesignBackground(d.background);
  const transition = sanitizeTransition(d.transition);
  const audio = sanitizeSlideAudio(d.audio);
  if (elements.length === 0 && !background && !transition && !audio) return undefined;
  return { elements, ...(background ? { background } : {}), ...(transition ? { transition } : {}), ...(audio ? { audio } : {}) };
}

/** Plain text of a design, top to bottom, for remotes, the stage view and search. */
export function designText(design: SlideDesign | undefined): string[] {
  if (!design) return [];
  return design.elements
    .filter((e): e is TextElement => e.kind === 'text' && e.text.trim() !== '')
    .slice()
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .flatMap((e) => e.text.split('\n').map((l) => l.trim()).filter(Boolean));
}

/** Media files a design uses, so the host can preload them. */
export function designMedia(design: SlideDesign | undefined): string[] {
  if (!design) return [];
  const out = new Set<string>();
  for (const e of design.elements) if (e.kind === 'image' || e.kind === 'video') out.add(e.url);
  if (design.background?.kind === 'media') out.add(design.background.url);
  return [...out];
}
