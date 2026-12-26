/**
 * Slides from ProPresenter as editable designs. The ProPresenter readers
 * describe each slide as a list of boxes in the document's own coordinates;
 * this module scales them to the 1920×1080 canvas and turns them into the
 * slide studio's text boxes, shapes, pictures and videos.
 *
 * Pictures and videos are kept as "import:<file name>" until the importer
 * finds the files (inside a bundle, or dropped together with the document).
 */
import { newId } from '../../ids.js';
import {
  CANVAS_H,
  CANVAS_W,
  defaultAnimation,
  defaultTextStyle,
  newElement,
  type DesignBackground,
  type ShapeKind,
  type SlideDesign,
  type SlideElement,
} from '../../design.js';
import type { RtfStyle } from '../rtf.js';
import { fontFor } from './pptxLayout.js';

export type MediaKind = 'image' | 'video' | 'audio';

export interface BoxMedia {
  /** Path or URL as written in the document. */
  path: string;
  kind: MediaKind;
}

export interface BoxFill {
  color: string;
  to?: string;
  /** 0 to 1. */
  alpha: number;
}

export interface SlideBox {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees, clockwise. */
  rotation: number;
  opacity: number;
  /** null: a drawn shape the slide studio does not have. */
  shape: ShapeKind | null;
  /** Outline in a 100 by 100 box, when the shape is not a box or an ellipse. */
  path?: string;
  /** Corner radius, in document units. */
  radius: number;
  fill?: BoxFill;
  stroke?: { color: string; width: number };
  media?: BoxMedia & { fit: 'contain' | 'cover' };
  text?: string;
  style?: RtfStyle & {
    valign: 'top' | 'middle' | 'bottom';
    shadow?: boolean;
    outline?: { color: string; width: number };
    lineHeight?: number;
  };
}

export interface BoxSlide {
  boxes: SlideBox[];
  width: number;
  height: number;
  /** Colour behind the slide. */
  color?: string;
  /** Picture or video behind the slide. */
  background?: BoxMedia;
  audio?: BoxMedia;
  /** The slide stops the background that was playing. */
  clearsBackground?: boolean;
}

const PICTURE_EXT = /\.(png|jpe?g|gif|webp|tiff?|bmp|heic|psd|svg)$/i;
const VIDEO_EXT = /\.(mp4|m4v|mov|webm|avi|wmv|mpe?g|mkv)$/i;
const AUDIO_EXT = /\.(mp3|m4a|wav|ogg|aac|flac|aiff?)$/i;

export function mediaKind(path: string): MediaKind | undefined {
  return PICTURE_EXT.test(path) ? 'image' : VIDEO_EXT.test(path) ? 'video' : AUDIO_EXT.test(path) ? 'audio' : undefined;
}

export const mediaRef = (path: string): string => `import:${path}`;

/** Text boxes in reading order: top to bottom, then left to right. */
export function readingOrder(boxes: SlideBox[]): SlideBox[] {
  return boxes.filter((b) => b.text?.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const still = () => ({ ...defaultAnimation(), in: 'none' as const, out: 'none' as const });

export function boxesToDesign(slide: BoxSlide): SlideDesign | undefined {
  const W = slide.width > 0 ? slide.width : CANVAS_W;
  const H = slide.height > 0 ? slide.height : CANVAS_H;
  const k = Math.min(CANVAS_W / W, CANVAS_H / H);
  const ox = (CANVAS_W - W * k) / 2;
  const oy = (CANVAS_H - H * k) / 2;
  const elements: SlideElement[] = [];
  for (const b of slide.boxes) {
    // A straight line has no height (or width).
    if (Math.max(b.w, b.h) <= 0 || (Math.min(b.w, b.h) <= 0 && !b.path)) continue;
    const base = {
      x: Math.round(ox + b.x * k),
      y: Math.round(oy + b.y * k),
      w: Math.max(4, Math.round(b.w * k)),
      h: Math.max(2, Math.round(b.h * k)),
      rotation: Math.round(((b.rotation % 360) + 540) % 360) - 180,
      opacity: clamp(b.opacity, 0, 1),
    };
    const radius = Math.round(clamp(b.radius * k, 0, 540));
    const text = b.text?.trim() ? b.text : undefined;
    const fill = b.fill && b.fill.alpha > 0.01 ? b.fill : undefined;
    const stroke = b.stroke && b.stroke.width > 0 ? b.stroke : undefined;
    // A plain box behind text is part of the text; anything else is a shape of its own.
    const ownFill = !!text && !!fill && !fill.to && !stroke && b.shape === 'rect' && !b.path;
    if (b.media) {
      const url = mediaRef(b.media.path);
      if (b.media.kind === 'image') elements.push(newElement('image', { ...base, url, fit: b.media.fit, radius, anim: still() }));
      else if (b.media.kind === 'video') elements.push(newElement('video', { ...base, url, fit: b.media.fit, radius, anim: still() }));
    } else if ((b.shape || b.path) && (fill || stroke) && !ownFill) {
      elements.push(
        newElement('shape', {
          ...base,
          opacity: base.opacity * (fill?.alpha ?? 1),
          shape: b.shape ?? 'rect',
          ...(b.path ? { path: b.path } : {}),
          fill: fill?.color ?? 'transparent',
          fillTo: fill?.to ?? null,
          strokeColor: stroke?.color ?? '#ffffff',
          strokeWidth: stroke ? Math.max(1, Math.round(stroke.width * k)) : 0,
          radius,
          anim: still(),
        }),
      );
    }
    if (text) {
      const s = b.style ?? { valign: 'middle' as const };
      const outline = s.outline && s.outline.width > 0 ? s.outline : undefined;
      elements.push({
        ...defaultTextStyle(),
        ...base,
        id: newId(),
        kind: 'text',
        anim: still(),
        text,
        font: fontFor(s.font),
        size: Math.round(clamp((s.size ?? 60) * k, 8, 600)),
        color: s.color ?? '#ffffff',
        bold: !!s.bold,
        italic: !!s.italic,
        uppercase: !!s.caps,
        align: s.align ?? 'left',
        valign: s.valign,
        lineHeight: clamp(1.2 * (s.lineHeight || 1), 0.7, 3),
        shadow: !!s.shadow,
        outlineColor: outline?.color ?? '#000000',
        outlineWidth: outline ? clamp(Math.round(outline.width * k), 1, 20) : 0,
        ...(ownFill ? { fill: fill!.color, fillOpacity: fill!.alpha, radius } : {}),
      });
    }
  }
  let background: DesignBackground | undefined;
  if (slide.background && slide.background.kind !== 'audio') background = { kind: 'media', url: mediaRef(slide.background.path), mediaType: slide.background.kind };
  else if (slide.color) background = { kind: 'color', color: slide.color };
  if (!elements.length && !background && !slide.audio) return undefined;
  return {
    elements,
    ...(background ? { background } : {}),
    ...(slide.audio ? { audio: { url: mediaRef(slide.audio.path), name: fileName(slide.audio.path), volume: 1, loop: false, until: 'item' as const } } : {}),
  };
}

/** File name of a path or URL from any system ("file:///…/My%20Loop.mp4", "C:\\…\\loop.mov"). */
export function fileName(path: string): string {
  let p = path;
  try {
    p = decodeURIComponent(path);
  } catch {
    /* a plain path with a % in it */
  }
  return (p.split(/[\\/]/).pop() ?? p).normalize('NFC');
}
