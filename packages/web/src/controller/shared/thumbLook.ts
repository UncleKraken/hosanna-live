/**
 * Slide thumbnails must look like the real screen: same background, text
 * colour, font, shadow, capitals and position. Drawing a full Renderer per
 * thumbnail is too heavy for a 40-slide song, so this maps a Look and a
 * Background to plain CSS instead.
 */
import { isLoop, type Background, type Look, type MotionBackground } from '@hosanna/core';
import { drawLoopFrame } from '../../lib/loops/player';
import { FONT_STACKS } from '../../lib/renderer';

export interface ThumbLook {
  /** CSS for the thumbnail screen (background). */
  screen: string;
  /** CSS for the text block. */
  text: string;
  bottom: boolean;
}

const videoFrames = new Map<string, string>();
const pending = new Map<string, Promise<string>>();

/** First frame of a video background, captured once and cached. */
export function videoPoster(url: string): Promise<string> {
  const done = videoFrames.get(url);
  if (done) return Promise.resolve(done);
  let p = pending.get(url);
  if (!p) {
    p = new Promise<string>((resolve) => {
      const v = document.createElement('video');
      v.muted = true;
      v.preload = 'auto';
      v.crossOrigin = 'anonymous';
      v.src = url;
      const fail = () => resolve('');
      v.onerror = fail;
      v.onloadeddata = () => {
        v.currentTime = Math.min(0.5, (v.duration || 1) / 2);
      };
      v.onseeked = () => {
        try {
          const c = document.createElement('canvas');
          c.width = 320;
          c.height = 180;
          c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
          const data = c.toDataURL('image/jpeg', 0.7);
          videoFrames.set(url, data);
          resolve(data);
        } catch {
          fail();
        }
      };
    });
    pending.set(url, p);
  }
  return p;
}

const loopFrames = new Map<string, string>();

/** A still of one of the app's own loops, painted once per loop and colours. */
function loopStill(bg: MotionBackground): string {
  const key = JSON.stringify([bg.preset, bg.colors]);
  let css = loopFrames.get(key);
  if (css === undefined) {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 180;
    drawLoopFrame(c, bg.preset, bg.colors);
    css = `background:#000 url("${c.toDataURL('image/jpeg', 0.8)}") center/cover no-repeat`;
    // Trying out colours makes many stills; keep only recent ones.
    if (loopFrames.size > 60) loopFrames.clear();
    loopFrames.set(key, css);
  }
  return css;
}

/** Still picture of each classic moving background, close to its main colours. */
const MOTION_THUMB: Record<string, string> = {
  aurora: 'background:radial-gradient(ellipse at 30% 30%, #1f8a70 0%, transparent 60%), radial-gradient(ellipse at 70% 60%, #5b3fb8 0%, transparent 60%), #06121c',
  bokeh: 'background:radial-gradient(circle at 25% 40%, rgba(255,200,120,.5) 0 6%, transparent 7%), radial-gradient(circle at 70% 60%, rgba(255,160,90,.4) 0 9%, transparent 10%), #1a0f08',
  rays: 'background:conic-gradient(from 200deg at 50% 0%, #2a1c05, #c08a2c, #2a1c05, #c08a2c, #2a1c05)',
  waves: 'background:linear-gradient(180deg, #071a33, #0e3d6e 60%, #071a33)',
  stars: 'background:radial-gradient(circle at 20% 30%, #fff 0 1px, transparent 2px), radial-gradient(circle at 60% 70%, #fff 0 1px, transparent 2px), radial-gradient(circle at 80% 20%, #fff 0 1px, transparent 2px), #02030a',
  glow: 'background:radial-gradient(circle at 50% 55%, #b5527a 0%, #2a0d26 55%, #0a0510 100%)',
};

export function backgroundCss(bg: Background | undefined, poster = ''): string {
  if (!bg || bg.kind === 'none') return 'background:#000';
  if (bg.kind === 'color') return `background:${bg.color}`;
  if (bg.kind === 'gradient') return `background:linear-gradient(160deg, ${bg.from}, ${bg.to})`;
  if (bg.kind === 'motion' && isLoop(bg.preset)) return loopStill(bg);
  if (bg.kind === 'motion') return MOTION_THUMB[bg.preset] ?? 'background:#000';
  const img = bg.mediaType === 'image' ? bg.url : poster;
  return img ? `background:#000 url("${img.replace(/"/g, '%22')}") center/cover no-repeat` : 'background:#000';
}

export function thumbLook(look: Look | undefined, bg: Background | undefined, poster = ''): ThumbLook {
  const l = look;
  const text = l
    ? [
        `color:${l.color}`,
        `font-family:${FONT_STACKS[l.font] ?? FONT_STACKS.sans}`,
        l.shadow ? 'text-shadow:0 1px 4px rgba(0,0,0,.85)' : 'text-shadow:none',
        l.uppercase ? 'text-transform:uppercase' : '',
      ]
        .filter(Boolean)
        .join(';')
    : 'color:#fff';
  return { screen: backgroundCss(bg, poster), text, bottom: l?.position === 'bottom' };
}
