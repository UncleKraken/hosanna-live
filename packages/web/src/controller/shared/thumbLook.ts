/**
 * Slide thumbnails must look like the real screen: same background, text
 * colour, font, shadow, capitals and position. Drawing a full Renderer per
 * thumbnail is too heavy for a 40-slide song, so this maps a Look and a
 * Background to plain CSS instead.
 */
import type { Background, Look } from '@hosanna/core';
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

export function backgroundCss(bg: Background | undefined, poster = ''): string {
  if (!bg || bg.kind === 'none') return 'background:#000';
  if (bg.kind === 'color') return `background:${bg.color}`;
  if (bg.kind === 'gradient') return `background:linear-gradient(160deg, ${bg.from}, ${bg.to})`;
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
