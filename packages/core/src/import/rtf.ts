/**
 * RTF to plain text. ProPresenter (5, 6 and 7) and EasyWorship store slide
 * text as RTF; we only need the words and the line breaks.
 */

const SKIP_DESTINATIONS = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr',
  'listtable', 'listoverridetable', 'expandedcolortbl', 'themedata', 'colorschememapping', 'latentstyles', 'datastore',
  'xmlnstbl', 'rsidtbl', 'generator', 'mmathPr', 'object', 'fldinst', 'filetbl', 'revtbl', 'pgdsctbl',
]);

// Windows-1252 code points for bytes 0x80..0x9F.
const CP1252 = [
  0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
  0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
];

function decodeBytes(bytes: number[], codepage: number): string {
  if (codepage !== 1252 && typeof TextDecoder !== 'undefined') {
    try {
      return new TextDecoder(codepage === 65001 ? 'utf-8' : `windows-${codepage}`).decode(new Uint8Array(bytes));
    } catch {
      /* fall through to 1252 */
    }
  }
  return String.fromCharCode(...bytes.map((b) => (b >= 0x80 && b <= 0x9f ? CP1252[b - 0x80]! : b)));
}

/** How most of the letters look. Fields the file does not state are left out. */
export interface RtfStyle {
  /** Font name as written in the file. */
  font?: string;
  /** Font size in points. */
  size?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  caps?: boolean;
  align?: 'left' | 'center' | 'right';
}

/**
 * Some programs write accented letters as raw UTF-8 instead of RTF escapes.
 * The input holds one character per byte: turn valid UTF-8 pairs back into letters.
 */
function repairRawUtf8(rtf: string): string {
  return rtf.replace(/(?:[\xc2-\xdf][\x80-\xbf]|[\xe0-\xef][\x80-\xbf]{2}|[\xf0-\xf4][\x80-\xbf]{3})+/g, (run) => {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(run, (c) => c.charCodeAt(0)));
    } catch {
      return run;
    }
  });
}

/** The balanced "{\name ...}" group, without its braces. */
function headerGroup(rtf: string, name: string): string {
  const start = rtf.indexOf(`{\\${name}`);
  if (start < 0) return '';
  let depth = 0;
  for (let i = start; i < rtf.length; i++) {
    if (rtf[i] === '\\') i++;
    else if (rtf[i] === '{') depth++;
    else if (rtf[i] === '}' && --depth === 0) return rtf.slice(start + name.length + 2, i);
  }
  return '';
}

function readFonts(rtf: string): Map<number, string> {
  const fonts = new Map<number, string>();
  for (const m of headerGroup(rtf, 'fonttbl').matchAll(/\\f(\d+)(?:\\[a-z]+-?\d*|\{[^{}]*\}|\s)*([^;{}\\]+);/g)) fonts.set(Number(m[1]), m[2]!.trim());
  return fonts;
}

function readColors(rtf: string): Array<string | undefined> {
  return headerGroup(rtf, 'colortbl')
    .split(';')
    .map((c) => {
      const part = (n: string) => Number(new RegExp(`\\\\${n}(\\d+)`).exec(c)?.[1] ?? NaN);
      const rgb = [part('red'), part('green'), part('blue')];
      if (rgb.some((v) => !(v >= 0 && v <= 255))) return undefined;
      return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    });
}

interface CharStyle {
  f?: number;
  size?: number;
  cf?: number;
  b?: boolean;
  i?: boolean;
  caps?: boolean;
  align?: RtfStyle['align'];
}

/** Convert RTF to text. Paragraphs become "\n". Non-RTF input is returned as is. */
export function rtfToText(rtf: string): string {
  return readRtf(rtf).text;
}

/** Text of an RTF document and the look of most of its letters. */
export function readRtf(input: string): { text: string; style: RtfStyle } {
  if (!input.trimStart().startsWith('{\\rtf')) return { text: input, style: {} };
  const rtf = repairRawUtf8(input);
  let cur: CharStyle = {};
  const weights = new Map<string, { style: CharStyle; n: number }>();
  const count = (s: string) => {
    const n = s.replace(/\s/g, '').length;
    if (!n) return;
    const key = JSON.stringify([cur.f, cur.size, cur.cf, cur.b, cur.i, cur.caps, cur.align]);
    const w = weights.get(key);
    if (w) w.n += n;
    else weights.set(key, { style: { ...cur }, n });
  };
  let out = '';
  let codepage = 1252;
  // Per group: skip this group, unicode skip count.
  const stack: Array<{ skip: boolean; uc: number; style: CharStyle }> = [];
  let skip = false;
  let uc = 1;
  let pendingSkip = 0; // chars to skip after \uN
  let bytes: number[] = [];
  const flushBytes = () => {
    if (bytes.length) {
      if (!skip) {
        const t = decodeBytes(bytes, codepage);
        out += t;
        count(t);
      }
      bytes = [];
    }
  };
  let i = 0;
  const n = rtf.length;
  while (i < n) {
    const c = rtf[i]!;
    if (c === '{') {
      flushBytes();
      stack.push({ skip, uc, style: { ...cur } });
      i++;
      // "{\*\dest ...}" is an optional destination: skip it unless known.
      if (rtf.startsWith('\\*', i)) skip = true;
      continue;
    }
    if (c === '}') {
      flushBytes();
      const s = stack.pop();
      if (s) {
        skip = s.skip;
        uc = s.uc;
        cur = s.style;
      }
      i++;
      continue;
    }
    if (c === '\\') {
      const next = rtf[i + 1] ?? '';
      if (next === "'") {
        const hex = rtf.slice(i + 2, i + 4);
        i += 4;
        if (pendingSkip > 0) {
          pendingSkip--;
          continue;
        }
        bytes.push(parseInt(hex, 16));
        continue;
      }
      flushBytes();
      if (next === '\\' || next === '{' || next === '}') {
        if (pendingSkip > 0) pendingSkip--;
        else if (!skip) out += next;
        i += 2;
        continue;
      }
      if (next === '\n' || next === '\r') {
        if (!skip) out += '\n';
        i += 2;
        continue;
      }
      if (!/[a-z]/i.test(next)) {
        // Control symbol: \~ nbsp, \- optional hyphen, \_ hyphen, \* handled above.
        if (!skip && next === '~') out += ' ';
        if (!skip && next === '_') out += '-';
        i += 2;
        continue;
      }
      const m = /^\\([a-z]+)(-?\d+)? ?/i.exec(rtf.slice(i, i + 40));
      if (!m) {
        i++;
        continue;
      }
      i += m[0].length;
      const word = m[1]!;
      const param = m[2] !== undefined ? Number(m[2]) : undefined;
      if (SKIP_DESTINATIONS.has(word)) {
        skip = true;
        continue;
      }
      if (word === 'ansicpg' && param) codepage = param;
      else if (word === 'uc' && param !== undefined) uc = param;
      else if (word === 'u' && param !== undefined) {
        if (!skip) {
          const ch = String.fromCharCode(param < 0 ? param + 65536 : param);
          out += ch;
          count(ch);
        }
        pendingSkip = uc;
      } else if (!skip) {
        if (word === 'par' || word === 'line' || word === 'sect' || word === 'page') out += '\n';
        else if (word === 'sdslidemarker') out += '\n\n';
        else if (word === 'tab') out += ' ';
        else if (word === 'emdash') out += '—';
        else if (word === 'endash') out += '–';
        else if (word === 'lquote') out += '‘';
        else if (word === 'rquote') out += '’';
        else if (word === 'ldblquote') out += '“';
        else if (word === 'rdblquote') out += '”';
        else if (word === 'bullet') out += '•';
        else if (word === 'plain') cur = { align: cur.align };
        else if (word === 'pard') cur = { ...cur, align: undefined };
        else if (word === 'f' && param !== undefined) cur.f = param;
        else if (word === 'fs' && param) cur.size = param / 2;
        else if (word === 'fsmilli' && param) cur.size = param / 1000;
        else if (word === 'cf') cur.cf = param ?? 0;
        else if (word === 'b') cur.b = param !== 0;
        else if (word === 'i') cur.i = param !== 0;
        else if (word === 'caps') cur.caps = param !== 0;
        else if (word === 'qc') cur.align = 'center';
        else if (word === 'qr') cur.align = 'right';
        else if (word === 'ql' || word === 'qj') cur.align = 'left';
      }
      continue;
    }
    if (c === '\r' || c === '\n') {
      i++;
      continue;
    }
    flushBytes();
    if (pendingSkip > 0) pendingSkip--;
    else if (!skip) {
      out += c;
      count(c);
    }
    i++;
  }
  flushBytes();
  const text = out.replace(/\u2028|\u2029/g, '\n').replace(/[ \t]+\n/g, '\n');
  const main = [...weights.values()].sort((a, b) => b.n - a.n)[0]?.style ?? {};
  const style: RtfStyle = {};
  const font = main.f !== undefined ? readFonts(rtf).get(main.f) : undefined;
  // Colour 0 is "automatic": leave it to the caller.
  const color = main.cf ? readColors(rtf)[main.cf] : undefined;
  if (font) style.font = font;
  if (main.size) style.size = main.size;
  if (color) style.color = color;
  if (main.b || /bold|black|heavy/i.test(font ?? '')) style.bold = true;
  if (main.i || /italic|oblique/i.test(font ?? '')) style.italic = true;
  if (main.caps) style.caps = true;
  if (main.align) style.align = main.align;
  return { text, style };
}
