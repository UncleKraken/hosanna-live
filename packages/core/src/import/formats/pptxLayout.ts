/**
 * PowerPoint slides as editable designs: every text box, picture, video,
 * shape and background becomes a part of the slide studio's design, placed
 * where it was in PowerPoint. Placeholders take their position and text
 * style from the slide layout and master, as PowerPoint does. Transitions and
 * entrance animations are mapped to the nearest Hosanna ones.
 *
 * Picture, video and music paths inside the file are kept as "import:<zip
 * path>" until the host stores the files.
 */
import { newId } from '../../ids.js';
import {
  CANVAS_H,
  CANVAS_W,
  defaultAnimation,
  defaultTextStyle,
  isShapePath,
  type AnimIn,
  type DesignBackground,
  type FontKey,
  type SlideAudio,
  type SlideDesign,
  type ShapeKind,
  type SlideElement,
  type TextElement,
  type Transition,
  type TransitionKind,
} from '../../design.js';
import { attr, child, descendants, elements, localName, type XmlElement } from '../xml.js';

export type Rel = { id: string; type: string; target: string; external?: boolean };

/** What the layout reader needs from the package. */
export interface PptxPackage {
  xml(path: string): Promise<XmlElement | null>;
  rels(path: string): Promise<Rel[]>;
  /** Slide size in EMU. */
  cx: number;
  cy: number;
}

export interface LayoutResult {
  design: SlideDesign;
  /** Zip paths of the files the design uses. */
  files: string[];
}

const PICTURE_EXT = /\.(png|jpe?g|gif|webp)$/i;
const VIDEO_EXT = /\.(mp4|m4v|mov|webm)$/i;
const AUDIO_EXT = /\.(mp3|m4a|wav|ogg|aac|flac)$/i;
const SKIP_PH = new Set(['sldNum', 'dt', 'ftr', 'hdr', 'sldImg']);
const MAX_ELEMENTS = 60;

// ---------------------------------------------------------------------------
// Theme: colours and fonts

interface Theme {
  colors: Record<string, string>;
  major: string;
  minor: string;
  /** Background fills a slide can point to with bgRef idx 1001+. */
  bgFills: XmlElement[];
  path?: string;
}

const PRESET_COLORS: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00',
  orange: '#ffa500', purple: '#800080', gray: '#808080', grey: '#808080', navy: '#000080', gold: '#ffd700',
  silver: '#c0c0c0', darkBlue: '#00008b', darkRed: '#8b0000', darkGreen: '#006400', lightGray: '#d3d3d3',
};

function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

const toLinear = (c: number): number => {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (l: number): number => 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);

/** Apply PowerPoint's colour changes (lighter, darker, shade, tint). */
function modify(hex: string, el: XmlElement): string {
  let [r, g, b] = hexToRgb(hex);
  for (const m of elements(el)) {
    const v = Number(attr(m, 'val')) / 100000;
    if (!Number.isFinite(v)) continue;
    const n = localName(m.name);
    // Shade and tint work on linear light, as PowerPoint does.
    if (n === 'shade') [r, g, b] = [r, g, b].map((x) => fromLinear(toLinear(x) * v)) as [number, number, number];
    else if (n === 'tint') [r, g, b] = [r, g, b].map((x) => fromLinear(toLinear(x) + (1 - toLinear(x)) * (1 - v))) as [number, number, number];
    else if (n === 'lumMod' || n === 'lumOff') {
      const [h, s, l] = rgbToHsl(r, g, b);
      const nl = n === 'lumMod' ? l * v : l + v;
      [r, g, b] = hslToRgb(h, s, Math.max(0, Math.min(1, nl)));
    }
  }
  return rgbToHex(r, g, b);
}

function alphaOf(el: XmlElement | undefined): number {
  const a = el ? child(el, 'alpha') : undefined;
  const v = Number(attr(a, 'val'));
  return a && Number.isFinite(v) ? Math.max(0, Math.min(1, v / 100000)) : 1;
}

class Colors {
  constructor(
    readonly theme: Theme,
    private readonly map: Record<string, string>,
  ) {}

  /** Colour of a colour element (srgbClr, schemeClr, ...), or of the first one inside `holder`. */
  of(holder: XmlElement | undefined, placeholderColor?: string): string | undefined {
    if (!holder) return undefined;
    const kinds = ['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'scrgbClr', 'hslClr'];
    const el = kinds.includes(localName(holder.name)) ? holder : elements(holder).find((c) => kinds.includes(localName(c.name)));
    if (!el) return undefined;
    let base: string | undefined;
    switch (localName(el.name)) {
      case 'srgbClr':
        base = `#${(attr(el, 'val') ?? '000000').toLowerCase()}`;
        break;
      case 'sysClr':
        base = `#${(attr(el, 'lastClr') ?? (attr(el, 'val') === 'window' ? 'ffffff' : '000000')).toLowerCase()}`;
        break;
      case 'prstClr':
        base = PRESET_COLORS[attr(el, 'val') ?? ''] ?? '#000000';
        break;
      case 'scrgbClr': {
        const p = (k: string) => (Number(attr(el, k)) / 100000) * 255;
        base = rgbToHex(p('r'), p('g'), p('b'));
        break;
      }
      case 'schemeClr': {
        const v = attr(el, 'val') ?? '';
        if (v === 'phClr') base = placeholderColor;
        else base = this.theme.colors[this.map[v] ?? v];
        break;
      }
    }
    if (!base || !/^#[0-9a-f]{6}$/.test(base)) return undefined;
    return modify(base, el);
  }
}

async function readTheme(pkg: PptxPackage, masterPath: string): Promise<Theme> {
  const theme: Theme = { colors: { dk1: '#000000', lt1: '#ffffff', dk2: '#44546a', lt2: '#e7e6e6', accent1: '#4472c4', accent2: '#ed7d31', accent3: '#a5a5a5', accent4: '#ffc000', accent5: '#5b9bd5', accent6: '#70ad47', hlink: '#0563c1', folHlink: '#954f72' }, major: 'Calibri Light', minor: 'Calibri', bgFills: [] };
  const themePath = (await pkg.rels(masterPath)).find((r) => r.type === 'theme')?.target;
  const doc = themePath ? await pkg.xml(themePath) : null;
  if (!doc) return theme;
  const scheme = descendants(doc, 'clrScheme')[0];
  if (scheme) {
    const plain = new Colors(theme, {});
    for (const c of elements(scheme)) {
      const v = plain.of(c);
      if (v) theme.colors[localName(c.name)] = v;
    }
  }
  const major = descendants(doc, 'majorFont')[0];
  const minor = descendants(doc, 'minorFont')[0];
  theme.major = attr(child(major, 'latin'), 'typeface') || theme.major;
  theme.minor = attr(child(minor, 'latin'), 'typeface') || theme.minor;
  const bgList = descendants(doc, 'bgFillStyleLst')[0];
  if (bgList) theme.bgFills = elements(bgList);
  theme.path = themePath;
  return theme;
}

/** Nearest bundled font for a PowerPoint typeface. */
export function fontFor(typeface: string | undefined): FontKey {
  const f = (typeface ?? '').toLowerCase();
  if (!f) return 'sans';
  const direct: Array<[RegExp, FontKey]> = [
    [/montserrat/, 'montserrat'],
    [/oswald/, 'oswald'],
    [/bebas/, 'bebas'],
    [/playfair/, 'playfair'],
    [/lora/, 'lora'],
    [/nunito/, 'nunito'],
    [/caveat|script|hand|brush|kalam|pacifico|dancing|marker|chalk|comic/, 'caveat'],
    [/rounded|quicksand|varela|comfortaa|fredoka/, 'rounded'],
    [/narrow|condensed|impact|league gothic|anton|haettenschweiler|agency/, 'condensed'],
    [/times|georgia|garamond|cambria|palatino|book antiqua|baskerville|bodoni|didot|serif|minion|constantia|century schoolbook|merriweather|cinzel|trajan|perpetua|goudy/, 'serif'],
  ];
  for (const [re, key] of direct) if (re.test(f)) return key;
  return 'sans';
}

// ---------------------------------------------------------------------------
// Geometry

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
  flipH: boolean;
  flipV: boolean;
}

type Mapper = (b: Box) => Box;

function readXfrm(xfrm: XmlElement | undefined): Box | undefined {
  if (!xfrm) return undefined;
  const off = child(xfrm, 'off');
  const ext = child(xfrm, 'ext');
  if (!off || !ext) return undefined;
  return {
    x: Number(attr(off, 'x')) || 0,
    y: Number(attr(off, 'y')) || 0,
    w: Number(attr(ext, 'cx')) || 0,
    h: Number(attr(ext, 'cy')) || 0,
    rot: (Number(attr(xfrm, 'rot')) || 0) / 60000,
    flipH: attr(xfrm, 'flipH') === '1',
    flipV: attr(xfrm, 'flipV') === '1',
  };
}

/** Child coordinates of a group to its parent's. */
function groupMapper(grpSpPr: XmlElement | undefined, parent: Mapper): Mapper {
  const xfrm = child(grpSpPr, 'xfrm');
  const box = readXfrm(xfrm);
  const chOff = child(xfrm, 'chOff');
  const chExt = child(xfrm, 'chExt');
  if (!box || !chOff || !chExt) return parent;
  const cx = Number(attr(chOff, 'x')) || 0;
  const cy = Number(attr(chOff, 'y')) || 0;
  const sx = box.w / (Number(attr(chExt, 'cx')) || box.w || 1);
  const sy = box.h / (Number(attr(chExt, 'cy')) || box.h || 1);
  return (b) => parent({ ...b, x: box.x + (b.x - cx) * sx, y: box.y + (b.y - cy) * sy, w: b.w * sx, h: b.h * sy, rot: b.rot + box.rot });
}

// ---------------------------------------------------------------------------
// Slides, layouts and masters

interface Part {
  path: string;
  doc: XmlElement;
  rels: Rel[];
}

interface Ctx {
  pkg: PptxPackage;
  colors: Colors;
  /** EMU to canvas pixels. */
  k: number;
  ox: number;
  oy: number;
  master: Part;
  layout?: Part;
  files: Set<string>;
  /** Shape id on the slide → element ids made from it (for animations). */
  byShapeId: Map<string, string[]>;
  audio?: SlideAudio;
}

function phOf(sp: XmlElement): { type: string; idx?: string } | undefined {
  const nv = elements(sp).find((c) => localName(c.name).startsWith('nv'));
  const ph = nv ? descendants(nv, 'ph')[0] : undefined;
  if (!ph) return undefined;
  return { type: attr(ph, 'type') ?? 'body', idx: attr(ph, 'idx') };
}

function shapeId(sp: XmlElement): string | undefined {
  const nv = elements(sp).find((c) => localName(c.name).startsWith('nv'));
  const c = nv ? child(nv, 'cNvPr') : undefined;
  return attr(c, 'id');
}

/** The matching placeholder in a layout or master. */
function findPh(part: Part | undefined, ph: { type: string; idx?: string }): XmlElement | undefined {
  if (!part) return undefined;
  const tree = descendants(part.doc, 'spTree')[0];
  if (!tree) return undefined;
  const all = descendants(tree, 'sp').map((sp) => ({ sp, p: phOf(sp) })).filter((x) => x.p);
  const norm = (t: string) => (t === 'ctrTitle' ? 'title' : t === 'obj' ? 'body' : t);
  if (ph.idx !== undefined) {
    const byIdx = all.find((x) => x.p!.idx === ph.idx);
    if (byIdx) return byIdx.sp;
  }
  return all.find((x) => norm(x.p!.type) === norm(ph.type))?.sp ?? (ph.type === 'subTitle' ? all.find((x) => x.p!.type === 'body')?.sp : undefined);
}

function txStyleFor(master: Part, ph: { type: string } | undefined): XmlElement | undefined {
  const styles = descendants(master.doc, 'txStyles')[0];
  if (!styles) return undefined;
  if (!ph) return child(styles, 'otherStyle');
  if (ph.type === 'title' || ph.type === 'ctrTitle') return child(styles, 'titleStyle');
  return child(styles, 'bodyStyle');
}

// ---------------------------------------------------------------------------
// Text

interface RunStyle {
  size?: number;
  bold?: boolean;
  italic?: boolean;
  caps?: boolean;
  color?: string;
  font?: string;
  spacing?: number;
  shadow?: boolean;
  outline?: { color: string; width: number };
}

function runStyle(rPr: XmlElement | undefined, c: Colors): RunStyle {
  if (!rPr) return {};
  const out: RunStyle = {};
  const sz = Number(attr(rPr, 'sz'));
  if (sz) out.size = sz / 100;
  const b = attr(rPr, 'b');
  if (b !== undefined) out.bold = b === '1' || b === 'true';
  const i = attr(rPr, 'i');
  if (i !== undefined) out.italic = i === '1' || i === 'true';
  const cap = attr(rPr, 'cap');
  if (cap) out.caps = cap === 'all';
  const spc = Number(attr(rPr, 'spc'));
  if (spc) out.spacing = spc / 100;
  const fill = child(rPr, 'solidFill');
  const grad = child(rPr, 'gradFill');
  const color = fill ? c.of(fill) : grad ? c.of(descendants(grad, 'gs')[0]) : undefined;
  if (color) out.color = color;
  const latin = child(rPr, 'latin');
  const tf = attr(latin, 'typeface');
  if (tf) out.font = tf;
  if (descendants(rPr, 'outerShdw').length) out.shadow = true;
  const ln = child(rPr, 'ln');
  const lnColor = ln ? c.of(child(ln, 'solidFill')) : undefined;
  if (ln && lnColor) out.outline = { color: lnColor, width: Number(attr(ln, 'w')) || 12700 };
  return out;
}

const merge = (...styles: RunStyle[]): RunStyle => Object.assign({}, ...styles.map((s) => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined))));

/** Paragraph defaults at level 1 from a list style (lstStyle or txStyles). */
function levelStyle(list: XmlElement | undefined, lvl: number, c: Colors): { run: RunStyle; algn?: string; bullet?: boolean; lnSpc?: number } {
  const p = list ? child(list, `lvl${lvl + 1}pPr`) : undefined;
  if (!p) return { run: {} };
  const bullet = child(p, 'buNone') ? false : child(p, 'buChar') || child(p, 'buAutoNum') ? true : undefined;
  const pct = Number(attr(child(child(p, 'lnSpc'), 'spcPct'), 'val'));
  return { run: runStyle(child(p, 'defRPr'), c), algn: attr(p, 'algn'), bullet, ...(pct ? { lnSpc: pct / 100000 } : {}) };
}

interface TextResult {
  text: string;
  style: RunStyle;
  algn?: string;
  lnSpc?: number;
  /** Runs of paragraphs that look different (a big title line over small print). */
  parts?: Array<{ text: string; style: RunStyle; algn?: string }>;
}

function readText(txBody: XmlElement, chain: XmlElement[], master: Part, ph: { type: string } | undefined, c: Colors, fontRefColor?: string): TextResult | undefined {
  // Inherited list styles: shape's own, then layout's and master's placeholders, then master text styles.
  const lists = [child(txBody, 'lstStyle'), ...chain.map((sp) => child(descendants(sp, 'txBody')[0], 'lstStyle')), txStyleFor(master, ph)];
  const inherited = (lvl: number) => {
    const levels = lists.map((l) => levelStyle(l, lvl, c)).reverse();
    return {
      run: merge(...levels.map((l) => l.run)),
      algn: levels.reduce<string | undefined>((a, l) => l.algn ?? a, undefined),
      bullet: levels.reduce<boolean | undefined>((a, l) => l.bullet ?? a, undefined),
      lnSpc: levels.reduce<number | undefined>((a, l) => l.lnSpc ?? a, undefined),
    };
  };
  const lines: string[] = [];
  const paras: Array<{ text: string; style: RunStyle; algn?: string }> = [];
  const weight = new Map<string, { n: number; style: RunStyle }>();
  let algn: string | undefined;
  let lnSpc: number | undefined;
  for (const p of elements(txBody, 'p')) {
    const pPr = child(p, 'pPr');
    const lvl = Number(attr(pPr, 'lvl')) || 0;
    const base = inherited(lvl);
    algn ??= attr(pPr, 'algn') ?? base.algn;
    const pct = Number(attr(child(child(pPr, 'lnSpc'), 'spcPct'), 'val'));
    lnSpc ??= pct ? pct / 100000 : base.lnSpc;
    const bullet = pPr && child(pPr, 'buNone') ? false : pPr && (child(pPr, 'buChar') || child(pPr, 'buAutoNum')) ? true : base.bullet;
    const endStyle = runStyle(child(p, 'endParaRPr'), c);
    const own = new Map<string, { n: number; style: RunStyle }>();
    let line = '';
    for (const r of elements(p)) {
      const n = localName(r.name);
      if (n === 'br') {
        line += '\n';
        continue;
      }
      if (n !== 'r' && n !== 'fld') continue;
      const t = descendants(r, 't').map((x) => x.children.filter((y) => typeof y === 'string').join('')).join('');
      if (!t) continue;
      line += t;
      const style = merge(base.run, fontRefColor ? { color: fontRefColor } : {}, runStyle(child(r, 'rPr'), c));
      const key = JSON.stringify(style);
      const w = weight.get(key) ?? { n: 0, style };
      w.n += t.trim().length;
      weight.set(key, w);
      const o = own.get(key) ?? { n: 0, style };
      o.n += t.trim().length;
      own.set(key, o);
    }
    if (!line.trim() && !weight.size) weight.set('end', { n: 0, style: merge(base.run, fontRefColor ? { color: fontRefColor } : {}, endStyle) });
    const indent = '   '.repeat(Math.min(lvl, 4));
    const text = line.replace(/\t/g, ' ').replace(/[ \u00a0]+/g, ' ').trim();
    const shown = text && bullet && ph && ph.type !== 'title' && ph.type !== 'ctrTitle' && ph.type !== 'subTitle' ? `${indent}• ${text}` : text;
    lines.push(shown);
    const pStyle = [...own.values()].sort((a, b) => b.n - a.n)[0]?.style ?? merge(base.run, fontRefColor ? { color: fontRefColor } : {}, endStyle);
    paras.push({ text: shown, style: pStyle, algn: attr(pPr, 'algn') ?? base.algn });
  }
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  while (lines.length && !lines[0]) lines.shift();
  if (!lines.length) return undefined;
  const dominant = [...weight.values()].sort((a, b) => b.n - a.n)[0]?.style ?? {};
  // Group neighbouring paragraphs that look the same; blank ones join the group above.
  const look = (x: { style: RunStyle; algn?: string }) => JSON.stringify([x.style.size, x.style.color, !!x.style.bold, !!x.style.italic, x.style.font, !!x.style.caps, x.algn]);
  while (paras.length && !paras[paras.length - 1]!.text) paras.pop();
  while (paras.length && !paras[0]!.text) paras.shift();
  const parts: NonNullable<TextResult['parts']> = [];
  for (const para of paras) {
    const last = parts[parts.length - 1];
    if (last && (!para.text || look(last) === look(para))) last.text += `\n${para.text}`;
    else parts.push({ ...para });
  }
  return { text: lines.join('\n'), style: dominant, algn, lnSpc, ...(parts.length > 1 && parts.length <= 6 ? { parts } : {}) };
}

// ---------------------------------------------------------------------------
// Shapes

/** A freeform that is just its box (Canva writes every rectangle like this). */
const PLAIN_BOX = /^M0 0 (?:L100 0 L100 100 L0 100|L0 100 L100 100 L100 0)(?: L0 0)?(?: Z)?$/;

/** Outline of a freeform shape in a 100 by 100 box. Undefined when it uses formulas instead of plain numbers. */
function freeform(custom: XmlElement): string | undefined {
  const out: string[] = [];
  for (const path of elements(child(custom, 'pathLst') ?? custom, 'path')) {
    const w = Number(attr(path, 'w'));
    const h = Number(attr(path, 'h'));
    if (!(w > 0) || !(h > 0)) return undefined;
    const r = (v: number) => Math.round(v * 1000) / 1000;
    let x = 0;
    let y = 0;
    const show = (px: number, py: number) => `${r((px / w) * 100)} ${r((py / h) * 100)}`;
    for (const cmd of elements(path)) {
      const pts = elements(cmd, 'pt').map((p) => [Number(attr(p, 'x')), Number(attr(p, 'y'))] as const);
      if (pts.some((p) => !p.every(Number.isFinite))) return undefined;
      const end = pts[pts.length - 1];
      const n = localName(cmd.name);
      if (n === 'close') {
        out.push('Z');
      } else if (n === 'arcTo') {
        // Angles in 60000ths of a degree; one curve per quarter turn.
        const [rx, ry, start, sweep] = ['wR', 'hR', 'stAng', 'swAng'].map((a) => Number(attr(cmd, a))) as [number, number, number, number];
        if (![rx, ry, start, sweep].every(Number.isFinite)) return undefined;
        const rad = Math.PI / 180 / 60000;
        const count = Math.max(1, Math.ceil(Math.abs(sweep) / 5400000 - 1e-6));
        const step = (sweep * rad) / count;
        const k = (4 / 3) * Math.tan(step / 4);
        for (let i = 0, a = start * rad; i < count; i++, a += step) {
          const cx = x - rx * Math.cos(a);
          const cy = y - ry * Math.sin(a);
          const b = a + step;
          const ex = cx + rx * Math.cos(b);
          const ey = cy + ry * Math.sin(b);
          out.push(`C${show(x - k * rx * Math.sin(a), y + k * ry * Math.cos(a))} ${show(ex + k * rx * Math.sin(b), ey - k * ry * Math.cos(b))} ${show(ex, ey)}`);
          [x, y] = [ex, ey];
        }
      } else if (end) {
        if (n === 'moveTo') out.push(`M${show(...end)}`);
        else if (n === 'lnTo') out.push(`L${show(...end)}`);
        else if (n === 'cubicBezTo' && pts.length === 3) out.push(`C${pts.map((p) => show(...p)).join(' ')}`);
        else if (n === 'quadBezTo' && pts.length === 2) {
          const [q] = pts as [readonly [number, number], readonly [number, number]];
          out.push(`C${show(x + (2 / 3) * (q[0] - x), y + (2 / 3) * (q[1] - y))} ${show(end[0] + (2 / 3) * (q[0] - end[0]), end[1] + (2 / 3) * (q[1] - end[1]))} ${show(...end)}`);
        } else return undefined;
        [x, y] = end;
      }
    }
  }
  const path = out.join(' ');
  return isShapePath(path) ? path : undefined;
}

/** Turn applied on top of the shape's own rotation (arrows pointing left, up or down). */
function geometry(spPr: XmlElement | undefined): { kind: ShapeKind | null; round: number; turn?: number; path?: string } {
  const g = child(spPr, 'prstGeom');
  const custom = child(spPr, 'custGeom');
  if (!g && custom) {
    const path = freeform(custom);
    return { kind: path ? 'rect' : null, round: 0, ...(path && !PLAIN_BOX.test(path) ? { path } : {}) };
  }
  if (!g) return { kind: 'rect', round: 0 };
  const p = attr(g, 'prst') ?? 'rect';
  if (p === 'rect' || p === 'flowChartProcess' || p === 'flowChartAlternateProcess' || p === 'snip1Rect' || p === 'frame' || p === 'plaque') return { kind: 'rect', round: p === 'flowChartAlternateProcess' ? 0.17 : 0 };
  if (p === 'roundRect' || p === 'round2SameRect' || p === 'round1Rect') {
    const adj = descendants(g, 'gd').find((x) => attr(x, 'name') === 'adj');
    const v = adj ? Number((attr(adj, 'fmla') ?? '').replace(/^val\s+/, '')) : NaN;
    return { kind: 'rect', round: Number.isFinite(v) ? v / 100000 : 0.1667 };
  }
  if (p === 'ellipse' || p === 'flowChartConnector' || p === 'donut' || p === 'pie' || p === 'chord') return { kind: 'ellipse', round: 0 };
  if (p === 'triangle' || p === 'flowChartExtract') return { kind: 'triangle', round: 0 };
  if (p === 'line' || p.includes('Connector')) return { kind: 'line', round: 0 };
  if (p === 'diamond' || p === 'flowChartDecision') return { kind: 'diamond', round: 0 };
  if (p === 'hexagon' || p === 'octagon' || p === 'flowChartPreparation') return { kind: 'hexagon', round: 0 };
  if (/^star\d+$/.test(p) || p === 'star') return { kind: 'star', round: 0 };
  if (p === 'parallelogram' || p === 'flowChartInputOutput') return { kind: 'parallelogram', round: 0 };
  if (p === 'chevron' || p === 'homePlate') return { kind: 'chevron', round: 0 };
  if (p === 'rightArrow' || p === 'notchedRightArrow' || p === 'stripedRightArrow') return { kind: 'arrow', round: 0 };
  if (p === 'leftArrow') return { kind: 'arrow', round: 0, turn: 180 };
  if (p === 'upArrow') return { kind: 'arrow', round: 0, turn: -90 };
  if (p === 'downArrow') return { kind: 'arrow', round: 0, turn: 90 };
  return { kind: null, round: 0 };
}

interface Fill {
  color: string;
  to: string | null;
  alpha: number;
}

/** Fill of a shape: its own spPr, then the theme style it refers to. */
function fillOf(spPr: XmlElement | undefined, style: XmlElement | undefined, c: Colors): Fill | null | undefined {
  if (spPr) {
    if (child(spPr, 'noFill')) return null;
    const solid = child(spPr, 'solidFill');
    if (solid) {
      const col = c.of(solid);
      if (col) return { color: col, to: null, alpha: alphaOf(elements(solid)[0]) };
    }
    const grad = child(spPr, 'gradFill');
    if (grad) {
      const stops = descendants(grad, 'gs');
      const a = c.of(stops[0]);
      const b = c.of(stops[stops.length - 1]);
      if (a) return { color: a, to: b && b !== a ? b : null, alpha: 1 };
    }
    if (child(spPr, 'blipFill') || child(spPr, 'pattFill') || child(spPr, 'grpFill')) return undefined;
  }
  const ref = style ? child(style, 'fillRef') : undefined;
  if (ref && Number(attr(ref, 'idx')) > 0) {
    const col = c.of(ref);
    if (col) return { color: col, to: null, alpha: 1 };
  }
  return undefined;
}

function lineOf(spPr: XmlElement | undefined, style: XmlElement | undefined, c: Colors): { color: string; width: number } | null {
  const ln = spPr ? child(spPr, 'ln') : undefined;
  if (ln && child(ln, 'noFill')) return null;
  const grad = ln ? child(ln, 'gradFill') : undefined;
  const color = ln ? (c.of(child(ln, 'solidFill')) ?? (grad ? c.of(descendants(grad, 'gs')[0]) : undefined)) : undefined;
  const width = Number(attr(ln, 'w')) || 12700;
  if (color) return { color, width };
  const ref = style ? child(style, 'lnRef') : undefined;
  if (ref && Number(attr(ref, 'idx')) > 0) {
    const col = c.of(ref);
    if (col) return { color: col, width };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Building elements

function place(ctx: Ctx, b: Box): { x: number; y: number; w: number; h: number; rotation: number } {
  return {
    x: Math.round(ctx.ox + b.x * ctx.k),
    y: Math.round(ctx.oy + b.y * ctx.k),
    w: Math.max(4, Math.round(b.w * ctx.k)),
    h: Math.max(2, Math.round(b.h * ctx.k)),
    rotation: Math.round(((b.rot + 540) % 360) - 180),
  };
}

const still = () => ({ ...defaultAnimation(), in: 'none' as AnimIn, out: 'none' as const });

function addFile(ctx: Ctx, rels: Rel[], id: string | undefined, re: RegExp): string | undefined {
  const r = id ? rels.find((x) => x.id === id) : undefined;
  if (!r || r.external || !re.test(r.target)) return undefined;
  ctx.files.add(r.target);
  return `import:${r.target}`;
}

function textElement(ctx: Ctx, pos: ReturnType<typeof place>, t: TextResult, bodyPr: XmlElement | undefined, extra: Partial<TextElement>): TextElement {
  const d = defaultTextStyle();
  const pt = 12700 * ctx.k;
  const scale = Number(attr(child(bodyPr, 'normAutofit'), 'fontScale')) || 100000;
  const size = Math.round((t.style.size ?? 18) * pt * (scale / 100000));
  const anchor = attr(bodyPr, 'anchor');
  const outline = t.style.outline;
  return {
    ...d,
    id: newId(),
    kind: 'text',
    ...pos,
    opacity: 1,
    anim: still(),
    text: t.text,
    font: fontFor(t.style.font === '+mj-lt' ? ctx.colors.theme.major : t.style.font === '+mn-lt' ? ctx.colors.theme.minor : t.style.font ?? ctx.colors.theme.minor),
    size: Math.max(8, Math.min(600, size)),
    color: t.style.color ?? '#000000',
    bold: !!t.style.bold,
    italic: !!t.style.italic,
    uppercase: !!t.style.caps,
    align: t.algn === 'ctr' ? 'center' : t.algn === 'r' ? 'right' : 'left',
    valign: anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top',
    lineHeight: Math.max(0.7, Math.min(3, 1.2 * (t.lnSpc ?? 1))),
    letterSpacing: t.style.spacing && t.style.size ? Math.max(-0.05, Math.min(0.5, t.style.spacing / t.style.size)) : 0,
    shadow: !!t.style.shadow,
    outlineColor: outline?.color ?? '#000000',
    outlineWidth: outline ? Math.min(20, Math.max(1, Math.round(outline.width * ctx.k))) : 0,
    fill: null,
    radius: 0,
    autoFit: true,
    ...extra,
  };
}

/** One text part per look; several stacked parts when the box mixes sizes or colours. */
function textElements(ctx: Ctx, pos: ReturnType<typeof place>, t: TextResult, bodyPr: XmlElement | undefined): TextElement[] {
  if (!t.parts) return [textElement(ctx, pos, t, bodyPr, {})];
  const first = textElement(ctx, pos, t, bodyPr, {});
  const pieces = t.parts.map((p) => {
    const el = textElement(ctx, pos, { text: p.text, style: p.style, algn: p.algn, lnSpc: t.lnSpc }, bodyPr, {});
    const width = Math.max(40, pos.w * 0.92);
    const rows = p.text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil((l.length * el.size * 0.5) / width)), 0);
    return { el, natural: rows * el.size * el.lineHeight + el.size * 0.3 };
  });
  const total = pieces.reduce((n, p) => n + p.natural, 0);
  const k = Math.min(1, pos.h / total);
  let y = first.valign === 'middle' ? pos.y + (pos.h - total * k) / 2 : first.valign === 'bottom' ? pos.y + pos.h - total * k : pos.y;
  return pieces.map(({ el, natural }) => {
    const h = Math.max(8, Math.round(natural * k));
    const out = { ...el, y: Math.round(y), h, valign: 'top' as const };
    y += natural * k;
    return out;
  });
}

/** Where PowerPoint's default layouts put a placeholder that has no position in the file. */
function defaultPhBox(ctx: Ctx, type: string): Box {
  const { cx, cy } = ctx.pkg;
  const title = type === 'title' || type === 'ctrTitle';
  return { x: cx * 0.07, y: title ? cy * 0.05 : cy * 0.27, w: cx * 0.86, h: title ? cy * 0.18 : cy * 0.64, rot: 0, flipH: false, flipV: false };
}

function shapeElements(ctx: Ctx, sp: XmlElement, map: Mapper, part: Part, onSlide: boolean): SlideElement[] {
  const ph = phOf(sp);
  if (ph && SKIP_PH.has(ph.type)) return [];
  // Placeholders on layouts and masters are empty frames; only the slide's own count.
  if (ph && !onSlide) return [];
  const chain = ph ? [findPh(ctx.layout, ph), findPh(ctx.master, ph)].filter((x): x is XmlElement => !!x) : [];
  const spPr = child(sp, 'spPr');
  const box = readXfrm(child(spPr, 'xfrm')) ?? chain.map((x) => readXfrm(child(child(x, 'spPr'), 'xfrm'))).find((x) => x) ?? (ph || child(sp, 'txBody') ? defaultPhBox(ctx, ph?.type ?? 'body') : undefined);
  if (!box) return [];
  const pos = place(ctx, map(box));
  const style = child(sp, 'style');
  const txBody = child(sp, 'txBody');
  // Body settings: the shape's own, filling gaps from the layout and master placeholders.
  const bodies = [child(txBody, 'bodyPr'), ...chain.map((x) => child(descendants(x, 'txBody')[0], 'bodyPr'))].filter((x): x is XmlElement => !!x);
  const anchor = bodies.map((b) => attr(b, 'anchor')).find((a) => a);
  const bodyPr: XmlElement | undefined = bodies[0] ? { ...bodies[0], attrs: { ...bodies[0].attrs, ...(anchor ? { anchor } : {}) } } : undefined;
  const fontRefColor = style ? ctx.colors.of(child(style, 'fontRef')) : undefined;
  const text = txBody ? readText(txBody, chain, ctx.master, ph, ctx.colors, fontRefColor) : undefined;
  const geo = geometry(spPr);
  const fill = fillOf(spPr, style, ctx.colors) ?? (ph ? fillOf(child(chain[0], 'spPr'), undefined, ctx.colors) : undefined);
  const line = lineOf(spPr, style, ctx.colors);
  const out: SlideElement[] = [];
  const id = shapeId(sp);
  // A shape filled with a picture: the picture, cut to the shape.
  const blip = child(spPr, 'blipFill') ? descendants(child(spPr, 'blipFill')!, 'blip')[0] : undefined;
  const picUrl = blip ? addFile(ctx, part.rels, attr(blip, 'embed'), PICTURE_EXT) : undefined;
  if (picUrl && geo.kind !== 'line') {
    out.push({ id: newId(), kind: 'image', url: picUrl, fit: 'cover', radius: geo.kind === 'ellipse' ? Math.round(Math.min(pos.w, pos.h) / 2) : Math.round(geo.round * Math.min(pos.w, pos.h)), opacity: 1, anim: still(), ...pos });
  }
  const hasFill = !!fill && fill.alpha > 0.02 && !picUrl;
  // A plain or rounded box with text: one text part with a coloured box behind it.
  if (text && hasFill && geo.kind === 'rect' && !geo.path && !fill!.to && !line && !picUrl) {
    out.push(
      textElement(ctx, pos, text, bodyPr, {
        fill: fill!.color,
        radius: Math.round(geo.round * Math.min(pos.w, pos.h)),
        ...(fill!.alpha < 1 ? { fillOpacity: Math.max(0.1, fill!.alpha) } : {}),
      }),
    );
  } else {
    if (geo.kind && (hasFill || (line && !picUrl))) {
      if (geo.kind === 'line') {
        const w = Math.max(2, Math.round((line?.width ?? 12700) * ctx.k));
        const horiz = pos.h <= pos.w;
        out.push({
          id: newId(), kind: 'shape', shape: 'line', anim: still(), opacity: 1, rotation: pos.rotation,
          x: pos.x, y: horiz ? Math.round(pos.y + pos.h / 2 - w / 2) : pos.y, w: horiz ? pos.w : w, h: horiz ? w : pos.h,
          fill: line?.color ?? fill?.color ?? '#000000', fillTo: null, strokeColor: '#ffffff', strokeWidth: 0, radius: 0,
        });
      } else {
        // Arrows that point another way: the right arrow turned, in a box turned with it.
        const turned = geo.turn === 90 || geo.turn === -90;
        const box = turned ? { ...pos, x: Math.round(pos.x + (pos.w - pos.h) / 2), y: Math.round(pos.y + (pos.h - pos.w) / 2), w: pos.h, h: pos.w } : pos;
        out.push({
          id: newId(), kind: 'shape', shape: geo.kind, ...(geo.path ? { path: geo.path } : {}), anim: still(), ...box, rotation: ((pos.rotation + (geo.turn ?? 0) + 540) % 360) - 180,
          opacity: hasFill ? Math.max(0.05, fill!.alpha) : 1,
          fill: hasFill ? fill!.color : 'transparent', fillTo: hasFill ? fill!.to : null,
          strokeColor: line?.color ?? '#ffffff', strokeWidth: line ? Math.min(60, Math.max(1, Math.round(line.width * ctx.k))) : 0,
          radius: geo.kind === 'rect' ? Math.round(geo.round * Math.min(pos.w, pos.h)) : 0,
        });
      }
    }
    if (text) out.push(...textElements(ctx, pos, text, bodyPr));
  }
  if (id && onSlide) ctx.byShapeId.set(id, out.map((e) => e.id));
  return out;
}

function pictureElements(ctx: Ctx, pic: XmlElement, map: Mapper, part: Part, onSlide: boolean): SlideElement[] {
  const ph = phOf(pic);
  if (ph && !onSlide) return [];
  const spPr = child(pic, 'spPr');
  const chain = ph ? [findPh(ctx.layout, ph), findPh(ctx.master, ph)].filter((x): x is XmlElement => !!x) : [];
  const box = readXfrm(child(spPr, 'xfrm')) ?? chain.map((x) => readXfrm(child(child(x, 'spPr'), 'xfrm'))).find((x) => x);
  if (!box) return [];
  const pos = place(ctx, map(box));
  const nv = child(pic, 'nvPicPr');
  const nvPr = child(nv, 'nvPr');
  const id = shapeId(pic);
  let out: SlideElement[] = [];
  const videoRef = descendants(nvPr ?? pic, 'videoFile')[0];
  const audioRef = descendants(nvPr ?? pic, 'audioFile')[0];
  const mediaEl = descendants(nvPr ?? pic, 'media')[0];
  const mediaUrl = (re: RegExp) => addFile(ctx, part.rels, attr(mediaEl, 'embed'), re) ?? addFile(ctx, part.rels, attr(videoRef ?? audioRef, 'link'), re);
  if (videoRef) {
    const url = mediaUrl(VIDEO_EXT);
    if (url) out = [{ id: newId(), kind: 'video', url, fit: 'cover', radius: 0, loop: false, sound: true, opacity: 1, anim: still(), ...pos }];
  } else if (audioRef) {
    const url = mediaUrl(AUDIO_EXT);
    if (url && onSlide && !ctx.audio) {
      const name = url.split('/').pop()?.replace(/\.[^.]+$/, '');
      ctx.audio = { url, ...(name ? { name } : {}), volume: 0.8, loop: false, until: 'slide' };
    }
    return [];
  }
  if (!out.length) {
    const blip = descendants(child(pic, 'blipFill') ?? pic, 'blip')[0];
    const url = addFile(ctx, part.rels, attr(blip, 'embed'), PICTURE_EXT);
    if (url) {
      const round = geometry(spPr).kind === 'ellipse';
      out = [{ id: newId(), kind: 'image', url, fit: 'cover', radius: round ? Math.round(Math.min(pos.w, pos.h) / 2) : 0, opacity: 1, anim: still(), ...pos }];
    }
  }
  if (id && onSlide) ctx.byShapeId.set(id, out.map((e) => e.id));
  return out;
}

/** A table: one part per cell, coloured like PowerPoint's default table style when the cell has no colour of its own. */
function tableElements(ctx: Ctx, frame: XmlElement, map: Mapper): SlideElement[] {
  const xfrm = readXfrm(child(frame, 'xfrm'));
  const tbl = descendants(frame, 'tbl')[0];
  if (!xfrm || !tbl) return [];
  const tblPr = child(tbl, 'tblPr');
  // PowerPoint's default table style (Medium Style 2, Accent 1); other styles keep only the colours set on cells.
  const styleId = (child(tblPr, 'tableStyleId')?.children.find((x) => typeof x === 'string') as string | undefined) ?? '';
  const styled = styleId.includes('5C22544A-7EE6-4342-B048-85BDC9FD1C3A');
  const firstRow = attr(tblPr, 'firstRow') === '1';
  const banded = attr(tblPr, 'bandRow') === '1';
  const accent = ctx.colors.theme.colors.accent1 ?? '#4472c4';
  const light = (amt: number) => modify(accent, { name: 'x', attrs: {}, children: [{ name: 'a:tint', attrs: { val: String(amt) }, children: [] }] });
  const cols = elements(child(tbl, 'tblGrid') ?? tbl, 'gridCol').map((g) => Number(attr(g, 'w')) || 0);
  const rows = elements(tbl, 'tr');
  const out: SlideElement[] = [];
  let y = xfrm.y;
  rows.forEach((tr, ri) => {
    const rh = Number(attr(tr, 'h')) || 370840;
    let x = xfrm.x;
    let ci = 0;
    for (const tc of elements(tr, 'tc')) {
      const span = Number(attr(tc, 'gridSpan')) || 1;
      const rowSpan = Number(attr(tc, 'rowSpan')) || 1;
      const w = cols.slice(ci, ci + span).reduce((a, b) => a + b, 0);
      const h = rows.slice(ri, ri + rowSpan).reduce((a, r2) => a + (Number(attr(r2, 'h')) || 370840), 0);
      const merged = attr(tc, 'hMerge') === '1' || attr(tc, 'vMerge') === '1';
      if (!merged) {
        const pos = place(ctx, map({ x, y, w, h, rot: 0, flipH: false, flipV: false }));
        const cell = { ...pos, x: pos.x + 1, y: pos.y + 1, w: Math.max(4, pos.w - 2), h: Math.max(2, pos.h - 2) };
        const tcPr = child(tc, 'tcPr');
        const header = styled && firstRow && ri === 0;
        const own = child(tcPr, 'noFill') ? null : ctx.colors.of(child(tcPr, 'solidFill'));
        const fill = own !== undefined ? own : !styled ? null : header ? accent : banded && (ri - (firstRow ? 1 : 0)) % 2 === 0 ? light(40000) : light(20000);
        const body = child(tc, 'txBody');
        const text = body ? readText(body, [], ctx.master, undefined, ctx.colors, header ? '#ffffff' : undefined) : undefined;
        if (text) {
          out.push(textElement(ctx, cell, text, child(body, 'bodyPr'), { fill: fill ?? null, valign: attr(tcPr, 'anchor') === 'ctr' ? 'middle' : attr(tcPr, 'anchor') === 'b' ? 'bottom' : 'top', bold: header || !!text.style.bold, autoFit: true }));
        } else if (fill) {
          out.push({ id: newId(), kind: 'shape', shape: 'rect', anim: still(), ...cell, opacity: 1, fill, fillTo: null, strokeColor: '#ffffff', strokeWidth: 0, radius: 0 });
        }
      }
      x += cols[ci] ?? 0;
      ci += 1;
      if (span > 1) {
        x += cols.slice(ci, ci + span - 1).reduce((a, b) => a + b, 0);
        ci += span - 1;
      }
    }
    y += rh;
  });
  return out;
}

function walkTree(ctx: Ctx, tree: XmlElement, map: Mapper, part: Part, onSlide: boolean): SlideElement[] {
  const out: SlideElement[] = [];
  for (const c of elements(tree)) {
    const n = localName(c.name);
    if (n === 'sp' || n === 'cxnSp') out.push(...shapeElements(ctx, c, map, part, onSlide));
    else if (n === 'pic') out.push(...pictureElements(ctx, c, map, part, onSlide));
    else if (n === 'grpSp') {
      const inner = walkTree(ctx, c, groupMapper(child(c, 'grpSpPr'), map), part, onSlide);
      const id = shapeId(c);
      if (id && onSlide) ctx.byShapeId.set(id, inner.map((e) => e.id));
      out.push(...inner);
    } else if (n === 'AlternateContent') {
      const choice = child(c, 'Choice') ?? child(c, 'Fallback');
      if (choice) out.push(...walkTree(ctx, choice, map, part, onSlide));
    } else if (n === 'graphicFrame' && descendants(c, 'tbl')[0]) {
      out.push(...tableElements(ctx, c, map));
    } else if (n === 'graphicFrame') {
      // Charts and diagrams: keep their text in place.
      const xfrm = readXfrm(child(c, 'xfrm'));
      const text = descendants(c, 'txBody')
        .flatMap((b) => elements(b, 'p'))
        .map((p) => descendants(p, 't').map((t) => t.children.filter((x) => typeof x === 'string').join('')).join('').trim())
        .filter(Boolean);
      if (xfrm && text.length) {
        const pos = place(ctx, map(xfrm));
        out.push(textElement(ctx, pos, { text: text.join('\n'), style: { size: 18, color: ctx.colors.of({ name: 'a:schemeClr', attrs: { val: 'tx1' }, children: [] }) } }, undefined, {}));
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Background, transition, animation

async function backgroundOf(ctx: Ctx, part: Part): Promise<DesignBackground | undefined> {
  const bg = descendants(part.doc, 'bg')[0];
  if (!bg) return undefined;
  const pr = child(bg, 'bgPr');
  if (pr) {
    const blip = descendants(pr, 'blip')[0];
    if (blip) {
      const url = addFile(ctx, part.rels, attr(blip, 'embed'), PICTURE_EXT);
      if (url) return { kind: 'media', url, mediaType: 'image' };
    }
    const grad = child(pr, 'gradFill');
    if (grad) {
      const stops = descendants(grad, 'gs');
      const a = ctx.colors.of(stops[0]);
      const b = ctx.colors.of(stops[stops.length - 1]);
      if (a && b) return { kind: 'gradient', from: a, to: b };
    }
    const col = ctx.colors.of(child(pr, 'solidFill'));
    if (col) return { kind: 'color', color: col };
  }
  const ref = child(bg, 'bgRef');
  const col = ref ? ctx.colors.of(ref) : undefined;
  const style = ctx.colors.theme.bgFills[(Number(attr(ref, 'idx')) || 0) - 1001];
  if (style && localName(style.name) === 'gradFill') {
    const stops = descendants(style, 'gs');
    const a = ctx.colors.of(stops[0], col);
    const b = ctx.colors.of(stops[stops.length - 1], col);
    if (a && b) return { kind: 'gradient', from: a, to: b };
  }
  if (style && localName(style.name) === 'blipFill' && ctx.colors.theme.path) {
    const blip = descendants(style, 'blip')[0];
    const url = addFile(ctx, await ctx.pkg.rels(ctx.colors.theme.path), attr(blip, 'embed'), PICTURE_EXT);
    if (url) return { kind: 'media', url, mediaType: 'image' };
  }
  if (col) return { kind: 'color', color: col };
  return undefined;
}

const TRANSITION_MAP: Record<string, TransitionKind> = {
  fade: 'fade', dissolve: 'fade', cut: 'cut',
  push: 'push', pan: 'push', conveyor: 'push', ferris: 'push', gallery: 'push',
  wipe: 'wipe', strips: 'wipe', randomBar: 'wipe', blinds: 'wipe', checker: 'wipe', comb: 'wipe', split: 'wipe', doors: 'wipe', window: 'wipe', shred: 'wipe',
  cover: 'cover', pull: 'cover', reveal: 'cover',
  zoom: 'zoom', newsflash: 'zoom', flythrough: 'zoom', warp: 'zoom', ripple: 'zoom', honeycomb: 'zoom', glitter: 'fade',
  circle: 'iris', diamond: 'iris', plus: 'iris', wedge: 'iris', wheel: 'spin', wheelReverse: 'spin', vortex: 'spin', switch: 'spin', flip: 'spin', prism: 'spin', cube: 'spin',
  flash: 'flash', morph: 'smart',
};

function transitionOf(doc: XmlElement): Transition | undefined {
  const t = descendants(doc, 'transition')[0];
  if (!t) return undefined;
  const effect = elements(t).find((e) => !['sndAc', 'extLst'].includes(localName(e.name)));
  if (!effect) return undefined;
  const name = localName(effect.name);
  let kind = TRANSITION_MAP[name] ?? 'fade';
  if (name === 'fade' && attr(effect, 'thruBlk') === '1') kind = 'dip';
  const dur = Number(attr(t, 'dur'));
  const spd = attr(t, 'spd');
  const ms = dur > 0 ? dur : spd === 'fast' ? 500 : spd === 'slow' ? 1000 : 750;
  return { kind, ms: Math.min(5000, Math.round(ms)) };
}

function entranceFor(presetId: number, subtype: number): AnimIn {
  switch (presetId) {
    case 1:
      return 'fade';
    case 2: // fly in
    case 12: // peek in
    case 47: // descend
      return subtype === 1 ? 'drop' : subtype === 8 ? 'slide-left' : subtype === 2 ? 'slide-right' : presetId === 47 ? 'drop' : 'rise';
    case 42: // ascend
    case 37: // rise up
      return 'rise';
    case 23: // zoom
    case 53: // grow and turn / basic zoom
    case 31: // spinner
    case 49:
      return 'zoom';
    case 26: // bounce
    case 21: // wheel
      return 'pop';
    case 22: // wipe
    case 16: // split
      return 'fade';
    default:
      return 'fade';
  }
}

function applyAnimations(ctx: Ctx, doc: XmlElement, elementsOut: SlideElement[]): void {
  const timing = descendants(doc, 'timing')[0];
  if (!timing) return;
  const byId = new Map(elementsOut.map((e) => [e.id, e]));
  let order = 0;
  for (const ctn of descendants(timing, 'cTn')) {
    if (attr(ctn, 'presetClass') !== 'entr') continue;
    const target = descendants(ctn, 'spTgt')[0];
    const ids = ctx.byShapeId.get(attr(target, 'spid') ?? '');
    if (!ids?.length) continue;
    const kind = entranceFor(Number(attr(ctn, 'presetID')) || 10, Number(attr(ctn, 'presetSubtype')) || 0);
    const effectDur = Number(attr(descendants(ctn, 'cTn').find((x) => Number(attr(x, 'dur')) > 0), 'dur')) || 500;
    const delay = 300 + order * 400;
    for (const id of ids) {
      const el = byId.get(id);
      if (!el || el.anim.in !== 'none') continue;
      el.anim = { ...el.anim, in: kind, out: 'fade', delayMs: delay, durationMs: Math.min(3000, Math.max(200, effectDur)) };
    }
    order++;
  }
}

async function part(pkg: PptxPackage, path: string | undefined): Promise<Part | undefined> {
  if (!path) return undefined;
  const doc = await pkg.xml(path);
  return doc ? { path, doc, rels: await pkg.rels(path) } : undefined;
}

/** Read one slide as an editable design. */
export async function readSlideLayout(pkg: PptxPackage, slidePath: string): Promise<LayoutResult | undefined> {
  const slide = await part(pkg, slidePath);
  if (!slide) return undefined;
  const layout = await part(pkg, slide.rels.find((r) => r.type === 'slideLayout')?.target);
  const master = (await part(pkg, layout?.rels.find((r) => r.type === 'slideMaster')?.target)) ?? layout ?? slide;
  const theme = await readTheme(pkg, master.path);
  const clrMap = descendants(master.doc, 'clrMap')[0];
  const override = descendants(slide.doc, 'overrideClrMapping')[0] ?? (layout ? descendants(layout.doc, 'overrideClrMapping')[0] : undefined);
  const mapAttrs = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2', ...(clrMap?.attrs ?? {}), ...(override?.attrs ?? {}) };
  const map = Object.fromEntries(Object.entries(mapAttrs).map(([k, v]) => [localName(k), v]));
  const k = Math.min(CANVAS_W / pkg.cx, CANVAS_H / pkg.cy);
  const ctx: Ctx = {
    pkg,
    colors: new Colors(theme, map),
    k,
    ox: (CANVAS_W - pkg.cx * k) / 2,
    oy: (CANVAS_H - pkg.cy * k) / 2,
    master,
    ...(layout && layout !== master ? { layout } : {}),
    files: new Set(),
    byShapeId: new Map(),
  };
  const identity: Mapper = (b) => b;
  const treeOf = (p: Part) => descendants(p.doc, 'spTree')[0];
  const own = treeOf(slide) ? walkTree(ctx, treeOf(slide)!, identity, slide, true) : [];
  // Logos, lines and pictures drawn on the layout and master show under the slide's own parts.
  const decor: SlideElement[] = [];
  const showMaster = (p: Part | undefined) => attr(p?.doc, 'showMasterSp') !== '0';
  if (showMaster(slide)) {
    if (ctx.layout && showMaster(ctx.layout) && master !== slide) decor.push(...walkTree(ctx, treeOf(master) ?? master.doc, identity, master, false));
    if (ctx.layout && treeOf(ctx.layout)) decor.push(...walkTree(ctx, treeOf(ctx.layout)!, identity, ctx.layout, false));
  }
  const room = Math.max(0, MAX_ELEMENTS - own.length);
  const elementsOut = [...decor.slice(Math.max(0, decor.length - room)), ...own].slice(-MAX_ELEMENTS);
  applyAnimations(ctx, slide.doc, elementsOut);
  const background = (await backgroundOf(ctx, slide)) ?? (ctx.layout ? await backgroundOf(ctx, ctx.layout) : undefined) ?? (await backgroundOf(ctx, master)) ?? { kind: 'color', color: theme.colors[map.bg1 ?? 'lt1'] ?? '#ffffff' };
  const transition = transitionOf(slide.doc);
  // A sound that plays across slides keeps going through the deck.
  if (ctx.audio) {
    const across = descendants(slide.doc, 'cMediaNode').some((n) => Number(attr(n, 'numSld')) > 1);
    const loops = descendants(slide.doc, 'cMediaNode').some((n) => attr(child(n, 'cTn'), 'repeatCount') === 'indefinite');
    ctx.audio = { ...ctx.audio, until: across ? 'item' : 'slide', loop: loops };
  }
  const design: SlideDesign = {
    elements: elementsOut,
    background,
    ...(transition ? { transition } : {}),
    ...(ctx.audio ? { audio: ctx.audio } : {}),
  };
  return { design, files: [...ctx.files] };
}
