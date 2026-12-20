/**
 * One-click looks for words and one-click animation styles for whole slides,
 * so a first-timer gets a polished result without touching ten settings.
 */
import type { AnimIn, AnimLoop, AnimOut, PresentationSlide, SlideDesign, SlideElement, TextStyle } from '@hosanna/core';

export type TextEffectId = 'plain' | 'shadow' | 'outline' | 'glow' | 'neon' | 'gold' | 'box' | 'soft-box';

type EffectPatch = Partial<TextStyle>;

const RESET: EffectPatch = { shadow: false, outlineWidth: 0, fill: null, glow: null, gradientTo: null, fillOpacity: 1 };

export const TEXT_EFFECTS: Record<TextEffectId, EffectPatch> = {
  plain: { ...RESET },
  shadow: { ...RESET, shadow: true },
  outline: { ...RESET, outlineWidth: 3, outlineColor: '#000000' },
  glow: { ...RESET, glow: '#ffd88a', color: '#ffffff' },
  neon: { ...RESET, glow: '#29b6ff', color: '#e8f8ff' },
  gold: { ...RESET, shadow: true, color: '#fff1bf', gradientTo: '#c98a1e' },
  box: { ...RESET, fill: '#000000', fillOpacity: 0.6, radius: 24 },
  'soft-box': { ...RESET, fill: '#ffffff', fillOpacity: 0.85, radius: 40, color: '#111111' },
};

export const TEXT_EFFECT_IDS = Object.keys(TEXT_EFFECTS) as TextEffectId[];

/** Which one-click look the words have now, if any. */
export function currentEffect(st: TextStyle): TextEffectId | null {
  const has = (p: EffectPatch) =>
    !!st.shadow === !!p.shadow &&
    (st.outlineWidth > 0) === ((p.outlineWidth ?? 0) > 0) &&
    (st.fill ?? null) === (p.fill ?? null) &&
    (st.glow ?? null) === (p.glow ?? null) &&
    !!st.gradientTo === !!p.gradientTo;
  return TEXT_EFFECT_IDS.find((id) => has(TEXT_EFFECTS[id])) ?? null;
}

/** CSS for the little "Aa" sample on each effect button. */
export function effectSample(id: TextEffectId): string {
  const p = TEXT_EFFECTS[id];
  const css: string[] = [`color:${p.color ?? '#ffffff'}`];
  if (p.shadow) css.push('text-shadow:0 2px 6px rgba(0,0,0,.85)');
  if (p.outlineWidth) css.push(`-webkit-text-stroke:2px ${p.outlineColor};paint-order:stroke fill`);
  if (p.glow) css.push(`text-shadow:0 0 4px ${p.glow},0 0 10px ${p.glow}`);
  if (p.gradientTo) css.push(`background:linear-gradient(180deg,${p.color},${p.gradientTo});-webkit-background-clip:text;background-clip:text;color:transparent`);
  if (p.fill) css.push(`background:${p.fill === '#ffffff' ? 'rgba(255,255,255,.85)' : 'rgba(0,0,0,.6)'};padding:0 6px;border-radius:5px`);
  return css.join(';');
}

// ---- animation styles ---------------------------------------------------------

export type AnimStyleId = 'gentle' | 'rise' | 'bold' | 'cinematic' | 'words' | 'none';

interface AnimStyle {
  textIn: AnimIn;
  otherIn: AnimIn;
  out: AnimOut;
  durationMs: number;
  /** Wait between one part and the next. */
  staggerMs: number;
  /** Slow motion for pictures and videos while the slide is up. */
  pictureLoop: AnimLoop;
}

export const ANIM_STYLES: Record<AnimStyleId, AnimStyle> = {
  gentle: { textIn: 'fade', otherIn: 'fade', out: 'fade', durationMs: 900, staggerMs: 250, pictureLoop: 'none' },
  rise: { textIn: 'rise', otherIn: 'fade', out: 'fade', durationMs: 800, staggerMs: 200, pictureLoop: 'none' },
  bold: { textIn: 'pop', otherIn: 'zoom', out: 'zoom', durationMs: 500, staggerMs: 150, pictureLoop: 'none' },
  cinematic: { textIn: 'blur', otherIn: 'fade', out: 'blur', durationMs: 1500, staggerMs: 450, pictureLoop: 'slow-zoom' },
  words: { textIn: 'words', otherIn: 'fade', out: 'fade', durationMs: 1400, staggerMs: 300, pictureLoop: 'none' },
  none: { textIn: 'none', otherIn: 'none', out: 'none', durationMs: 600, staggerMs: 0, pictureLoop: 'none' },
};

export const ANIM_STYLE_IDS = Object.keys(ANIM_STYLES) as AnimStyleId[];

/** Give every part of a slide the style's animation, one after another from the top. */
export function applyAnimStyle(design: SlideDesign, id: AnimStyleId): SlideDesign {
  const st = ANIM_STYLES[id];
  // Parts come in top to bottom, the way people read.
  const order = [...design.elements].filter((e) => e.kind !== 'content').sort((a, b) => a.y - b.y || a.x - b.x);
  const delay = new Map(order.map((e, i) => [e.id, i * st.staggerMs]));
  const elements = design.elements.map((e): SlideElement => {
    const isText = e.kind === 'text' || e.kind === 'content';
    const picture = e.kind === 'image' || e.kind === 'video';
    return {
      ...e,
      anim: {
        ...e.anim,
        in: isText ? st.textIn : st.otherIn,
        out: st.out,
        durationMs: st.durationMs,
        delayMs: e.kind === 'content' ? e.anim.delayMs : (delay.get(e.id) ?? 0),
        loop: picture ? st.pictureLoop : e.kind === 'shape' ? e.anim.loop : e.anim.loop === 'slow-zoom' ? 'none' : e.anim.loop,
      },
    } as SlideElement;
  });
  return { ...design, elements };
}

export function applyAnimStyleToAll(slides: PresentationSlide[], id: AnimStyleId): PresentationSlide[] {
  return slides.map((s) => (s.design ? { ...s, design: applyAnimStyle(s.design, id) } : s));
}
