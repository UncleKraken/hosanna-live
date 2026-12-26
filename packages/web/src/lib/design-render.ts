/**
 * Drawing designed slides: text boxes, pictures, videos, shapes, moving
 * backgrounds, element animations and slide transitions. Shared by the
 * Renderer (projector, TV, previews), the slide editor and thumbnails, so the
 * editor shows exactly what the audience will see.
 *
 * Everything is placed on the unscaled 1920×1080 canvas; the caller scales it.
 */
import type {
  AnimIn,
  AnimOut,
  Background,
  DesignBackground,
  ElementAnimation,
  FontKey,
  MotionPreset,
  ShapeElement,
  SlideDesign,
  SlideElement,
  TextStyle,
  TransitionKind,
} from '@hosanna/core';
import { isLoop, shapeOutline } from '@hosanna/core';
import { buildLoop } from './loops/player';

/** System stacks for the classic names, then the open fonts bundled with the app. */
export const FONT_STACKS: Record<FontKey, string> = {
  sans: '"Segoe UI","Helvetica Neue",Helvetica,Arial,"Noto Sans",sans-serif',
  serif: 'Georgia,"Times New Roman",Cambria,"Noto Serif",serif',
  rounded: '"Arial Rounded MT Bold","SF Pro Rounded",Nunito,"Varela Round","Segoe UI",sans-serif',
  condensed: '"Arial Narrow","Roboto Condensed","Helvetica Neue Condensed","Segoe UI",sans-serif-condensed,sans-serif',
  montserrat: 'Montserrat,"Segoe UI",Arial,sans-serif',
  oswald: 'Oswald,"Arial Narrow",sans-serif',
  bebas: '"Bebas Neue",Oswald,Impact,"Arial Narrow",sans-serif',
  playfair: '"Playfair Display",Georgia,serif',
  lora: 'Lora,Georgia,serif',
  nunito: 'Nunito,"Segoe UI",Arial,sans-serif',
  caveat: 'Caveat,"Segoe Script","Bradley Hand",cursive',
};

export const DESIGN_CSS = `
.hl-el{position:absolute;box-sizing:border-box}
.hl-el-anim,.hl-el-loop{position:absolute;inset:0}
.hl-text{position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;padding:.12em .2em;
  white-space:pre-wrap;overflow-wrap:break-word}
.hl-text.va-top{justify-content:flex-start}.hl-text.va-middle{justify-content:center}.hl-text.va-bottom{justify-content:flex-end}
.hl-text.sh{text-shadow:0 3px 12px rgba(0,0,0,.85)}
.hl-text .hl-u{display:inline-block;white-space:pre}
.hl-text .hl-c{white-space:pre}
.hl-text .hl-ln{display:block}
.hl-media{width:100%;height:100%;display:block;object-fit:contain}
.hl-media.cover{object-fit:cover}
.hl-shape{position:absolute;inset:0;box-sizing:border-box}
.hl-dbg{position:absolute;inset:0;overflow:hidden}
.hl-dbg video,.hl-dbg img{width:100%;height:100%;object-fit:cover}
.loop-slow-zoom{animation:hl-kb 24s ease-in-out infinite alternate}
.loop-float{animation:hl-float 6s ease-in-out infinite}
.loop-pulse{animation:hl-pulse 2.4s ease-in-out infinite}
.loop-spin{animation:hl-spin 24s linear infinite}
@keyframes hl-kb{to{transform:scale(1.14)}}
@keyframes hl-float{50%{transform:translateY(-16px)}}
@keyframes hl-pulse{50%{transform:scale(1.05)}}
@keyframes hl-spin{to{transform:rotate(360deg)}}
/* Moving backgrounds, drawn by the app (no files, nothing to license). */
.hl-motion{position:absolute;inset:0;overflow:hidden}
.hl-motion i{position:absolute;display:block;border-radius:50%;will-change:transform}
.m-aurora{background:linear-gradient(120deg,#0b1a2b,#3a1c4a,#0f3b4a,#1a1030);background-size:300% 300%;animation:hl-aur 16s ease infinite}
.m-aurora::after{content:"";position:absolute;inset:-20%;will-change:transform;
  background:radial-gradient(40% 30% at 30% 40%,rgba(80,200,255,.28),transparent 70%),radial-gradient(35% 30% at 70% 60%,rgba(242,193,78,.2),transparent 70%);
  animation:hl-drift 20s ease-in-out infinite alternate}
@keyframes hl-aur{0%,100%{background-position:0% 50%}50%{background-position:100% 50%}}
@keyframes hl-drift{to{transform:translate(6%,-4%) scale(1.1)}}
.m-bokeh{background:radial-gradient(circle at 50% 120%,#2b1a0b,#0a0a10 70%)}
.m-bokeh i{background:radial-gradient(circle,rgba(255,214,140,.5),rgba(255,214,140,0) 70%);animation:hl-up linear infinite}
@keyframes hl-up{from{transform:translateY(0)}to{transform:translateY(-1500px)}}
.m-rays{background:radial-gradient(ellipse at 50% -10%,#3b5a7a,#0b1420 70%)}
.m-rays::after{content:"";position:absolute;left:-50%;right:-50%;top:0;height:200%;transform-origin:50% 0;will-change:transform;
  background:repeating-conic-gradient(from 0deg at 50% 0%,rgba(255,255,255,.07) 0 6deg,transparent 6deg 18deg);animation:hl-sway 30s ease-in-out infinite alternate}
@keyframes hl-sway{from{transform:rotate(-12deg)}to{transform:rotate(12deg)}}
.m-waves{background:linear-gradient(#081a2e,#0e3350)}
.m-waves::before,.m-waves::after{content:"";position:absolute;left:-50%;width:200%;height:120%;top:62%;border-radius:45%;background:rgba(80,170,255,.16);
  animation:hl-spin 14s linear infinite;will-change:transform}
.m-waves::after{top:70%;background:rgba(242,193,78,.1);animation-duration:21s}
.m-stars{background:radial-gradient(ellipse at 50% 100%,#1b2440,#05060c 75%)}
.m-stars i{background:#fff;animation:hl-tw ease-in-out infinite}
@keyframes hl-tw{0%,100%{opacity:.15}50%{opacity:1}}
.m-glow{background:#120a06}
.m-glow i{filter:blur(40px);animation:hl-glow ease-in-out infinite alternate}
@keyframes hl-glow{from{transform:translate(-80px,40px) scale(.9)}to{transform:translate(80px,-40px) scale(1.15)}}
@media (prefers-reduced-motion: reduce){.hl-motion,.hl-motion *,.hl-motion::before,.hl-motion::after,.hl-el-loop{animation-duration:1ms!important;animation-iteration-count:1!important}}
`;

let cssInjected = false;
export function injectDesignCss() {
  if (cssInjected || typeof document === 'undefined') return;
  const s = document.createElement('style');
  s.textContent = DESIGN_CSS;
  document.head.appendChild(s);
  cssInjected = true;
}

function div(cls: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  return d;
}

/** Deterministic pseudo-random numbers, so a background looks the same everywhere. */
function rand(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

export function buildMotion(preset: MotionPreset): HTMLDivElement {
  const m = div(`hl-motion m-${preset}`);
  const r = rand(preset.length * 7919 + 13);
  if (preset === 'bokeh') {
    for (let i = 0; i < 18; i++) {
      const size = 90 + r() * 260;
      const dot = document.createElement('i');
      dot.style.cssText = `left:${r() * 100}%;top:${1080 + r() * 300}px;width:${size}px;height:${size}px;animation-duration:${14 + r() * 16}s;animation-delay:-${r() * 30}s;opacity:${0.4 + r() * 0.6}`;
      m.append(dot);
    }
  } else if (preset === 'stars') {
    for (let i = 0; i < 110; i++) {
      const size = 2 + r() * 4;
      const dot = document.createElement('i');
      dot.style.cssText = `left:${r() * 100}%;top:${r() * 100}%;width:${size}px;height:${size}px;animation-duration:${2 + r() * 5}s;animation-delay:-${r() * 6}s`;
      m.append(dot);
    }
  } else if (preset === 'glow') {
    const colors = ['rgba(242,150,60,.55)', 'rgba(229,72,77,.4)', 'rgba(242,193,78,.45)', 'rgba(120,60,200,.35)'];
    colors.forEach((c, i) => {
      const dot = document.createElement('i');
      const size = 700 + r() * 400;
      dot.style.cssText = `left:${10 + i * 22}%;top:${20 + r() * 40}%;width:${size}px;height:${size}px;margin:-${size / 2}px;background:radial-gradient(circle,${c},transparent 65%);animation-duration:${9 + r() * 8}s;animation-delay:-${r() * 10}s`;
      m.append(dot);
    });
  }
  return m;
}

/** A full-screen background node (screen background or a slide's own). */
export function buildBackground(b: Background | DesignBackground, opts: { play?: boolean } = {}): HTMLDivElement {
  const node = div('hl-dbg');
  switch (b.kind) {
    case 'color':
      node.style.background = b.color;
      break;
    case 'gradient':
      node.style.background = `linear-gradient(160deg, ${b.from}, ${b.to})`;
      break;
    case 'media': {
      node.style.background = '#000';
      if (b.mediaType === 'video') {
        const v = document.createElement('video');
        Object.assign(v, { muted: true, loop: true, playsInline: true, autoplay: opts.play !== false, preload: 'auto' });
        v.src = b.url;
        node.append(v);
      } else {
        const img = document.createElement('img');
        img.src = b.url;
        img.alt = '';
        node.append(img);
      }
      break;
    }
    case 'motion':
      node.append(isLoop(b.preset) ? buildLoop(b.preset, { colors: b.colors, speed: b.speed, play: opts.play }) : buildMotion(b.preset));
      break;
    default:
      node.style.background = '#000';
  }
  return node;
}

/** Apply a text style (font, colour, outline, box) to a text container. */
export function applyTextStyle(node: HTMLElement, st: TextStyle) {
  const s = node.style;
  s.fontFamily = FONT_STACKS[st.font] ?? FONT_STACKS.sans;
  s.color = st.color;
  s.fontWeight = st.bold ? '700' : '400';
  s.fontStyle = st.italic ? 'italic' : 'normal';
  s.textTransform = st.uppercase ? 'uppercase' : 'none';
  s.textAlign = st.align;
  s.lineHeight = String(st.lineHeight);
  s.letterSpacing = st.letterSpacing ? `${st.letterSpacing}em` : 'normal';
  s.background = st.fill ? withAlpha(st.fill, st.fillOpacity ?? 1) : 'transparent';
  s.borderRadius = `${st.radius}px`;
  // Glow: soft light in the glow colour, under the usual dark shadow if that is on too.
  const glow = st.glow ? `0 0 0.12em ${st.glow}, 0 0 0.35em ${st.glow}, 0 0 0.8em ${withAlpha(st.glow, 0.6)}` : '';
  s.textShadow = glow ? (st.shadow ? `${glow}, 0 0.05em 0.12em rgba(0,0,0,.6)` : glow) : '';
  // Gradient letters: painted with background-clip, so the box (if any) moves to a pseudo layer.
  if (st.gradientTo) {
    s.backgroundImage = `linear-gradient(180deg, ${st.color}, ${st.gradientTo})`;
    s.setProperty('-webkit-background-clip', 'text');
    s.backgroundClip = 'text';
    s.color = 'transparent';
    s.textShadow = 'none'; // a shadow would show through the see-through letters
    s.filter = st.shadow ? 'drop-shadow(0 0.04em 0.06em rgba(0,0,0,.7))' : '';
  } else {
    s.backgroundImage = '';
    s.removeProperty('-webkit-background-clip');
    s.backgroundClip = '';
    s.filter = '';
  }
  if (st.outlineWidth > 0) {
    s.setProperty('-webkit-text-stroke', `${st.outlineWidth * 2}px ${st.outlineColor}`);
    s.setProperty('paint-order', 'stroke fill');
  } else {
    s.removeProperty('-webkit-text-stroke');
  }
  node.classList.toggle('sh', st.shadow);
  node.classList.remove('va-top', 'va-middle', 'va-bottom');
  node.classList.add(`va-${st.valign}`);
}

/** "#rrggbb" plus an opacity, as rgba(). */
export function withAlpha(hex: string, a: number): string {
  if (a >= 1) return hex;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Largest font size (≤ max) at which the text fits its box. */
export function fitFont(node: HTMLElement, max: number, min = 12) {
  const fits = () => node.scrollHeight <= node.clientHeight + 1 && node.scrollWidth <= node.clientWidth + 1;
  node.style.fontSize = `${max}px`;
  if (!node.isConnected || fits()) return;
  let lo = min;
  let hi = max;
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2;
    node.style.fontSize = `${mid}px`;
    if (fits()) lo = mid;
    else hi = mid;
  }
  node.style.fontSize = `${Math.floor(lo)}px`;
}

export interface BuildOptions {
  /** Play videos (false in thumbnails). */
  play?: boolean;
  /** Let videos with sound on play it (audience screen only). */
  sound?: boolean;
}

/**
 * One element as DOM. Structure: .hl-el (place, rotation, opacity) >
 * .hl-el-anim (in/out animations) > .hl-el-loop (looping motion) > content.
 */
let gradientId = 0;

/** Stars, arrows and imported outlines: drawn as SVG so that they can have a border. */
function outlineSvg(el: ShapeElement, outline: string): SVGSVGElement {
  const make = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const svg = make('svg', { viewBox: `0 0 ${el.w} ${el.h}`, preserveAspectRatio: 'none', width: '100%', height: '100%' });
  svg.style.cssText = 'display:block;overflow:visible';
  let fill = el.fill === 'transparent' ? 'none' : el.fill;
  if (el.fillTo) {
    const id = `hl-grad-${++gradientId}`;
    const g = make('linearGradient', { id, x1: '0', y1: '0', x2: '1', y2: '1' });
    g.append(make('stop', { offset: '0', 'stop-color': el.fill }), make('stop', { offset: '1', 'stop-color': el.fillTo }));
    svg.append(g);
    fill = `url(#${id})`;
  }
  const path = make('path', { d: outline, fill, 'fill-rule': 'evenodd' });
  if (el.strokeWidth > 0) {
    path.setAttribute('stroke', el.strokeColor);
    path.setAttribute('stroke-width', String(el.strokeWidth));
  }
  svg.append(path);
  return svg;
}

export function buildElement(el: SlideElement, opts: BuildOptions = {}): HTMLDivElement {
  const outer = div(`hl-el k-${el.kind}`);
  outer.dataset.id = el.id;
  const s = outer.style;
  s.left = `${el.x}px`;
  s.top = `${el.y}px`;
  s.width = `${el.w}px`;
  s.height = `${el.h}px`;
  if (el.rotation) s.transform = `rotate(${el.rotation}deg)`;
  if (el.opacity < 1) s.opacity = String(el.opacity);
  const anim = div('hl-el-anim');
  const loop = div(`hl-el-loop${el.anim.loop !== 'none' ? ` loop-${el.anim.loop}` : ''}`);
  anim.append(loop);
  outer.append(anim);
  switch (el.kind) {
    case 'text':
    case 'content': {
      const t = div('hl-text');
      applyTextStyle(t, el);
      t.style.fontSize = `${el.size}px`;
      t.textContent = el.kind === 'text' ? el.text : '';
      loop.append(t);
      break;
    }
    case 'image': {
      const img = document.createElement('img');
      img.className = `hl-media${el.fit === 'cover' ? ' cover' : ''}`;
      img.src = el.url;
      img.alt = '';
      img.draggable = false;
      if (el.radius) img.style.borderRadius = `${el.radius}px`;
      loop.append(img);
      break;
    }
    case 'video': {
      const v = document.createElement('video');
      v.className = `hl-media${el.fit === 'cover' ? ' cover' : ''}`;
      const play = opts.play !== false;
      Object.assign(v, { muted: !(opts.sound && el.sound), loop: el.loop, playsInline: true, autoplay: play, preload: play ? 'auto' : 'metadata' });
      v.src = play ? el.url : `${el.url}#t=0.5`;
      if (el.radius) v.style.borderRadius = `${el.radius}px`;
      loop.append(v);
      break;
    }
    case 'shape': {
      const sh = div('hl-shape');
      const st = sh.style;
      const outline = shapeOutline(el, el.w, el.h);
      if (outline) {
        sh.append(outlineSvg(el, outline));
        loop.append(sh);
        break;
      }
      st.background = el.fillTo ? `linear-gradient(135deg, ${el.fill}, ${el.fillTo})` : el.fill;
      if (el.shape === 'ellipse') st.borderRadius = '50%';
      else if (el.shape === 'rect') st.borderRadius = `${el.radius}px`;
      else if (el.shape === 'line') st.borderRadius = `${Math.min(el.h, el.w) / 2}px`;
      if (el.strokeWidth > 0) st.border = `${el.strokeWidth}px solid ${el.strokeColor}`;
      loop.append(sh);
      break;
    }
  }
  return outer;
}

/** Fit auto-sized text boxes; call once the elements are in the document. */
export function fitElements(root: HTMLElement, design: SlideDesign) {
  for (const el of design.elements) {
    if (el.kind !== 'text' || !el.autoFit) continue;
    const t = root.querySelector<HTMLElement>(`.hl-el[data-id="${CSS.escape(el.id)}"] .hl-text`);
    if (t) fitFont(t, el.size);
  }
}

/** Draw a whole design (its own background, then the elements) into `root`. */
export function buildDesign(root: HTMLElement, design: SlideDesign, opts: BuildOptions = {}): void {
  injectDesignCss();
  if (design.background) root.append(buildBackground(design.background, opts));
  for (const el of design.elements) {
    if (el.kind === 'content') continue;
    root.append(buildElement(el, opts));
  }
  fitElements(root, design);
}

// ---------------------------------------------------------------------------
// Animations

type KF = Keyframe[];
const EASE_IN = 'cubic-bezier(.2,.8,.2,1)';
const EASE_OUT = 'cubic-bezier(.5,0,.75,0)';

const IN_KF: Record<Exclude<AnimIn, 'none' | 'typewriter' | 'words' | 'lines'>, KF> = {
  fade: [{ opacity: 0 }, { opacity: 1 }],
  rise: [{ opacity: 0, transform: 'translateY(80px)' }, { opacity: 1, transform: 'none' }],
  drop: [{ opacity: 0, transform: 'translateY(-80px)' }, { opacity: 1, transform: 'none' }],
  zoom: [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }],
  pop: [{ opacity: 0, transform: 'scale(.3)' }, { opacity: 1, transform: 'scale(1.1)', offset: 0.7 }, { opacity: 1, transform: 'none' }],
  'slide-left': [{ opacity: 0, transform: 'translateX(-240px)' }, { opacity: 1, transform: 'none' }],
  'slide-right': [{ opacity: 0, transform: 'translateX(240px)' }, { opacity: 1, transform: 'none' }],
  blur: [{ opacity: 0, filter: 'blur(24px)' }, { opacity: 1, filter: 'blur(0)' }],
};

const OUT_KF: Record<Exclude<AnimOut, 'none'>, KF> = {
  fade: [{ opacity: 1 }, { opacity: 0 }],
  sink: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(80px)' }],
  rise: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-80px)' }],
  zoom: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(1.3)' }],
  'slide-left': [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-240px)' }],
  'slide-right': [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(240px)' }],
  blur: [{ opacity: 1, filter: 'blur(0)' }, { opacity: 0, filter: 'blur(24px)' }],
};

/** Split a text container into units (letters, words or lines) and animate them in one after another. */
function animateTextUnits(text: HTMLElement, mode: 'typewriter' | 'words' | 'lines', a: ElementAnimation, extraDelay: number) {
  const source = text.textContent ?? '';
  const blocks = text.querySelectorAll('.hl-lines');
  // Song look: lyrics are in blocks of lines; animate the lines inside them.
  const targets: HTMLElement[] = [];
  const split = (host: HTMLElement, value: string) => {
    host.replaceChildren();
    if (mode === 'lines') {
      for (const line of value.split('\n')) {
        const ln = document.createElement('span');
        ln.className = 'hl-ln hl-u';
        ln.textContent = line || ' ';
        host.append(ln);
        targets.push(ln);
      }
      return;
    }
    for (const part of value.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        host.append(document.createTextNode(part));
        continue;
      }
      if (mode === 'words') {
        const w = document.createElement('span');
        w.className = 'hl-u';
        w.textContent = part;
        host.append(w);
        targets.push(w);
      } else {
        for (const ch of part) {
          const c = document.createElement('span');
          c.className = 'hl-c';
          c.textContent = ch;
          host.append(c);
          targets.push(c);
        }
      }
    }
  };
  if (blocks.length) {
    for (const block of blocks) {
      for (const line of block.querySelectorAll<HTMLElement>('.hl-line')) {
        if (mode === 'lines') targets.push(line);
        else split(line, line.textContent ?? '');
      }
    }
  } else {
    split(text, source);
  }
  if (!targets.length) return;
  const total = Math.max(a.durationMs, 1);
  const step = total / targets.length;
  targets.forEach((t, i) => {
    const kf = mode === 'typewriter' ? [{ opacity: 0 }, { opacity: 1 }] : IN_KF.rise;
    t.animate(kf, {
      duration: mode === 'typewriter' ? 1 : Math.min(500, Math.max(200, step * 3)),
      delay: extraDelay + a.delayMs + i * step,
      fill: 'backwards',
      easing: EASE_IN,
    });
  });
}

/** Run an element's entrance. `node` is the .hl-el (or, for lyrics, the text box). */
export function animateIn(node: HTMLElement, a: ElementAnimation, extraDelay = 0) {
  if (a.in === 'none') return;
  if (a.in === 'typewriter' || a.in === 'words' || a.in === 'lines') {
    const text = node.classList.contains('hl-text') || node.classList.contains('hl-box') ? node : node.querySelector<HTMLElement>('.hl-text');
    if (text) {
      animateTextUnits(text, a.in, a, extraDelay);
      return;
    }
    a = { ...a, in: 'fade' };
  }
  const target = node.querySelector<HTMLElement>(':scope > .hl-el-anim') ?? node;
  target.animate(IN_KF[a.in as keyof typeof IN_KF], { duration: Math.max(a.durationMs, 1), delay: extraDelay + a.delayMs, fill: 'backwards', easing: EASE_IN });
}

/** Run an element's exit; returns how long it takes in ms. */
export function animateOut(node: HTMLElement, a: ElementAnimation): number {
  if (a.out === 'none') return 0;
  const target = node.querySelector<HTMLElement>(':scope > .hl-el-anim') ?? node;
  const duration = Math.max(Math.min(a.durationMs, 1500), 1);
  target.animate(OUT_KF[a.out], { duration, fill: 'forwards', easing: EASE_OUT });
  return duration;
}

/** Entrances of every element of a design drawn by buildDesign. */
export function animateDesignIn(root: HTMLElement, design: SlideDesign, extraDelay = 0) {
  for (const el of design.elements) {
    if (el.kind === 'content') continue;
    const node = root.querySelector<HTMLElement>(`:scope > .hl-el[data-id="${CSS.escape(el.id)}"]`);
    if (node) animateIn(node, el.anim, extraDelay);
  }
}

/** Exits of every element of a design; returns the longest one in ms. */
export function animateDesignOut(root: HTMLElement, design: SlideDesign): number {
  let longest = 0;
  for (const el of design.elements) {
    if (el.kind === 'content') continue;
    const node = root.querySelector<HTMLElement>(`:scope > .hl-el[data-id="${CSS.escape(el.id)}"]`);
    if (node) longest = Math.max(longest, animateOut(node, el.anim));
  }
  return longest;
}

/** Keyframes for the incoming and outgoing slide of a transition. */
export function transitionFrames(kind: TransitionKind): { in: KF; out: KF; outFirst?: boolean } {
  switch (kind) {
    case 'cut':
      return { in: [{ opacity: 1 }, { opacity: 1 }], out: [{ opacity: 0 }, { opacity: 0 }] };
    case 'rise':
      return { in: [{ opacity: 0, transform: 'translateY(60px)' }, { opacity: 1, transform: 'none' }], out: [{ opacity: 1 }, { opacity: 0 }] };
    case 'push':
      return { in: [{ transform: 'translateX(100%)' }, { transform: 'none' }], out: [{ transform: 'none' }, { transform: 'translateX(-100%)' }] };
    case 'zoom':
      return { in: [{ opacity: 0, transform: 'scale(.85)' }, { opacity: 1, transform: 'none' }], out: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(1.15)' }] };
    case 'blur':
      return { in: [{ opacity: 0, filter: 'blur(30px)' }, { opacity: 1, filter: 'blur(0)' }], out: [{ opacity: 1, filter: 'blur(0)' }, { opacity: 0, filter: 'blur(30px)' }] };
    case 'wipe':
      return { in: [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], out: [{ opacity: 1 }, { opacity: 1 }] };
    case 'dip':
      return { in: [{ opacity: 0 }, { opacity: 1 }], out: [{ opacity: 1 }, { opacity: 0 }], outFirst: true };
    case 'flash':
      return {
        in: [{ opacity: 0, filter: 'brightness(3)' }, { opacity: 1, filter: 'brightness(2)', offset: 0.35 }, { opacity: 1, filter: 'brightness(1)' }],
        out: [{ opacity: 1, filter: 'brightness(1)' }, { opacity: 0, filter: 'brightness(3)' }],
      };
    case 'iris':
      return { in: [{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(75% at 50% 50%)' }], out: [{ opacity: 1 }, { opacity: 1 }] };
    case 'cover':
      return { in: [{ transform: 'translateY(100%)' }, { transform: 'none' }], out: [{ opacity: 1, transform: 'none' }, { opacity: 0.4, transform: 'scale(.94)' }] };
    case 'spin':
      return { in: [{ opacity: 0, transform: 'rotate(-8deg) scale(.7)' }, { opacity: 1, transform: 'none' }], out: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'rotate(8deg) scale(1.3)' }] };
    case 'smart':
    case 'fade':
    default:
      return { in: [{ opacity: 0 }, { opacity: 1 }], out: [{ opacity: 1 }, { opacity: 0 }] };
  }
}

/** Two elements are "the same" for Smart move when linked, or the same words or picture. */
function sameElement(a: SlideElement, b: SlideElement): boolean {
  if (a.id === b.id || (a.link && (a.link === b.link || a.link === b.id)) || (b.link && b.link === a.id)) return true;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'text' && b.kind === 'text') return a.text.trim() !== '' && a.text.trim() === b.text.trim();
  if ((a.kind === 'image' || a.kind === 'video') && (b.kind === 'image' || b.kind === 'video')) return a.url === b.url;
  return false;
}

/**
 * Smart move (like Keynote's Magic Move): parts that are on both slides glide
 * from where they were to where they are now; the rest fades. `oldRoot` and
 * `newRoot` are the two .hl-design nodes, both drawn and on top of each other.
 * Returns false when the slides share nothing, so a plain fade is used instead.
 */
export function smartMove(oldRoot: HTMLElement, newRoot: HTMLElement, from: SlideDesign, to: SlideDesign, ms: number): boolean {
  const pairs: Array<[SlideElement, SlideElement]> = [];
  const used = new Set<string>();
  for (const b of to.elements) {
    if (b.kind === 'content') continue;
    const a = from.elements.find((x) => x.kind !== 'content' && !used.has(x.id) && sameElement(x, b));
    if (a) {
      used.add(a.id);
      pairs.push([a, b]);
    }
  }
  if (!pairs.length) return false;
  const q = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`:scope > .hl-el[data-id="${CSS.escape(id)}"]`);
  const ease = 'cubic-bezier(.65,0,.35,1)';
  const matchedNew = new Set(pairs.map(([, b]) => b.id));
  for (const [a, b] of pairs) {
    const oldNode = q(oldRoot, a.id);
    const node = q(newRoot, b.id);
    if (oldNode) oldNode.style.visibility = 'hidden';
    if (!node) continue;
    const dx = a.x + a.w / 2 - (b.x + b.w / 2);
    const dy = a.y + a.h / 2 - (b.y + b.h / 2);
    const sx = b.w ? a.w / b.w : 1;
    const sy = b.h ? a.h / b.h : 1;
    node.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) rotate(${a.rotation}deg) scale(${sx}, ${sy})`, opacity: a.opacity },
        { transform: `rotate(${b.rotation}deg)`, opacity: b.opacity },
      ],
      { duration: Math.max(ms, 1), easing: ease },
    );
  }
  // Everything else: old parts fade away, new ones fade in a little later.
  for (const node of Array.from(oldRoot.querySelectorAll<HTMLElement>(':scope > .hl-el'))) {
    if (node.style.visibility !== 'hidden') node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: Math.max(ms * 0.5, 1), fill: 'forwards' });
  }
  for (const node of Array.from(newRoot.querySelectorAll<HTMLElement>(':scope > .hl-el'))) {
    if (!matchedNew.has(node.dataset.id ?? '')) node.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], { duration: Math.max(ms, 1), fill: 'backwards' });
  }
  if (JSON.stringify(from.background ?? null) !== JSON.stringify(to.background ?? null)) {
    newRoot.querySelector<HTMLElement>(':scope > .hl-dbg')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: Math.max(ms, 1), fill: 'backwards' });
  }
  return true;
}
