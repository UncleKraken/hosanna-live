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

/** Convert RTF to text. Paragraphs become "\n". Non-RTF input is returned as is. */
export function rtfToText(rtf: string): string {
  if (!rtf.trimStart().startsWith('{\\rtf')) return rtf;
  let out = '';
  let codepage = 1252;
  // Per group: skip this group, unicode skip count.
  const stack: Array<{ skip: boolean; uc: number }> = [];
  let skip = false;
  let uc = 1;
  let pendingSkip = 0; // chars to skip after \uN
  let bytes: number[] = [];
  const flushBytes = () => {
    if (bytes.length) {
      if (!skip) out += decodeBytes(bytes, codepage);
      bytes = [];
    }
  };
  let i = 0;
  const n = rtf.length;
  while (i < n) {
    const c = rtf[i]!;
    if (c === '{') {
      flushBytes();
      stack.push({ skip, uc });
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
        if (!skip) out += String.fromCharCode(param < 0 ? param + 65536 : param);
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
      }
      continue;
    }
    if (c === '\r' || c === '\n') {
      i++;
      continue;
    }
    flushBytes();
    if (pendingSkip > 0) pendingSkip--;
    else if (!skip) out += c;
    i++;
  }
  flushBytes();
  return out.replace(/\u2028|\u2029/g, '\n').replace(/[ \t]+\n/g, '\n');
}
