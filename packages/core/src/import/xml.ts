/**
 * A small, tolerant XML reader for the file formats we import (OpenLyrics,
 * OpenSong, ProPresenter 6, PowerPoint). Pure TypeScript so it runs in the
 * host, the browser and tests alike. It is not a validating parser: it reads
 * elements, attributes, text and CDATA, and skips everything else.
 */

export interface XmlElement {
  /** Tag name as written, including any namespace prefix ("a:t"). */
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}
export type XmlNode = XmlElement | string;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Parse an XML document and return its root element. Throws on hopeless input. */
export function parseXml(text: string): XmlElement {
  const root: XmlElement = { name: '#document', attrs: {}, children: [] };
  const stack: XmlElement[] = [root];
  let i = 0;
  const n = text.length;
  if (text.charCodeAt(0) === 0xfeff) i = 1;
  while (i < n) {
    const lt = text.indexOf('<', i);
    const top = stack[stack.length - 1]!;
    if (lt < 0) {
      pushText(top, text.slice(i));
      break;
    }
    if (lt > i) pushText(top, text.slice(i, lt));
    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      i = end < 0 ? n : end + 3;
    } else if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9);
      top.children.push(text.slice(lt + 9, end < 0 ? n : end));
      i = end < 0 ? n : end + 3;
    } else if (text[lt + 1] === '?' || text[lt + 1] === '!') {
      // <?xml ...?>, <!DOCTYPE ...>
      const end = text.indexOf('>', lt);
      i = end < 0 ? n : end + 1;
    } else if (text[lt + 1] === '/') {
      const end = text.indexOf('>', lt);
      const name = text.slice(lt + 2, end < 0 ? n : end).trim();
      // Pop to the matching element; tolerate stray closing tags.
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k]!.name === name) {
          stack.length = k;
          break;
        }
      }
      i = end < 0 ? n : end + 1;
    } else {
      // Start tag: find its end, honouring quoted attribute values.
      let j = lt + 1;
      let quote = '';
      while (j < n) {
        const c = text[j]!;
        if (quote) {
          if (c === quote) quote = '';
        } else if (c === '"' || c === "'") quote = c;
        else if (c === '>') break;
        j++;
      }
      const raw = text.slice(lt + 1, j);
      const selfClosing = raw.endsWith('/');
      const body = selfClosing ? raw.slice(0, -1) : raw;
      const m = body.match(/^\s*([^\s/>]+)/);
      if (m) {
        const el: XmlElement = { name: m[1]!, attrs: {}, children: [] };
        const attrRe = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
        let a: RegExpExecArray | null;
        const rest = body.slice(m[0].length);
        while ((a = attrRe.exec(rest))) el.attrs[a[1]!] = decodeEntities(a[3] ?? a[4] ?? '');
        top.children.push(el);
        if (!selfClosing) stack.push(el);
      }
      i = j + 1;
    }
  }
  const first = root.children.find((c): c is XmlElement => typeof c !== 'string');
  if (!first) throw new Error('not xml');
  return first;
}

function pushText(el: XmlElement, raw: string) {
  if (raw.length) el.children.push(decodeEntities(raw));
}

/** Tag name without namespace prefix. */
export function localName(name: string): string {
  const k = name.indexOf(':');
  return k < 0 ? name : name.slice(k + 1);
}

export function elements(el: XmlElement, name?: string): XmlElement[] {
  return el.children.filter((c): c is XmlElement => typeof c !== 'string' && (!name || localName(c.name) === name));
}

export function child(el: XmlElement | undefined, name: string): XmlElement | undefined {
  return el ? elements(el, name)[0] : undefined;
}

/** All descendants (depth first, document order) with this local name. */
export function descendants(el: XmlElement, name: string, out: XmlElement[] = []): XmlElement[] {
  for (const c of el.children) {
    if (typeof c === 'string') continue;
    if (localName(c.name) === name) out.push(c);
    descendants(c, name, out);
  }
  return out;
}

/** Concatenated text of an element and its descendants. */
export function textOf(el: XmlElement | undefined): string {
  if (!el) return '';
  let s = '';
  for (const c of el.children) s += typeof c === 'string' ? c : textOf(c);
  return s;
}

/** Attribute lookup ignoring namespace prefixes ("r:embed" matches "embed"). */
export function attr(el: XmlElement | undefined, name: string): string | undefined {
  if (!el) return undefined;
  if (name in el.attrs) return el.attrs[name];
  for (const [k, v] of Object.entries(el.attrs)) if (localName(k) === name) return v;
  return undefined;
}
