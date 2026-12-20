/** Links for the livestream page. */
import { defaultStreamLook, type StreamLook } from '@hosanna/core';

/**
 * The stream page URL. With a look, the link carries every setting that
 * differs from the defaults, so a second OBS source keeps its own look even
 * when the main stream settings change later.
 */
export function streamUrl(base: string, look?: StreamLook): string {
  const url = `${base.replace(/\/$/, '')}/output/stream`;
  if (!look) return url;
  const d = defaultStreamLook();
  const q = new URLSearchParams();
  const b = (v: boolean) => (v ? '1' : '0');
  if (look.style !== d.style) q.set('style', look.style);
  if (look.position !== d.position) q.set('pos', look.position);
  if (look.align !== d.align) q.set('align', look.align);
  if (look.background !== d.background) q.set('bg', look.background);
  if (look.font !== d.font) q.set('font', look.font);
  if (look.scale !== d.scale) q.set('scale', String(look.scale));
  if (look.color !== d.color) q.set('color', look.color.slice(1));
  if (look.boxColor !== d.boxColor) q.set('box', look.boxColor.slice(1));
  if (look.boxOpacity !== d.boxOpacity) q.set('opacity', String(look.boxOpacity));
  if (look.outline !== d.outline) q.set('outline', b(look.outline));
  if (look.uppercase !== d.uppercase) q.set('upper', b(look.uppercase));
  if (look.twoLanguages !== d.twoLanguages) q.set('langs', look.twoLanguages ? '2' : '1');
  for (const k of ['footer', 'pictures', 'countdowns', 'messages', 'logo'] as const) {
    if (look[k] !== d[k]) q.set(k, b(look[k]));
  }
  const s = q.toString();
  return s ? `${url}?${s}` : url;
}
