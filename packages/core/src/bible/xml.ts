/**
 * Tiny streaming XML tokenizer, enough for Bible files (OSIS, Zefania,
 * OpenSong, Beblia). No DTDs or namespaces; entities and CDATA are decoded.
 * Kept dependency-free so core runs in the browser and in Node.
 */

export type XmlEvent =
  | { type: 'open'; name: string; attrs: Record<string, string>; selfClosing: boolean }
  | { type: 'close'; name: string }
  | { type: 'text'; text: string };

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : all;
    }
    return NAMED[e.toLowerCase()] ?? all;
  });
}

const ATTR_RE = /([^\s=/>]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

/** Local element name, lower-cased, without namespace prefix. */
function local(name: string): string {
  const i = name.indexOf(':');
  return (i >= 0 ? name.slice(i + 1) : name).toLowerCase();
}

export function* xmlEvents(src: string): Generator<XmlEvent> {
  let i = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt < 0) {
      const t = src.slice(i);
      if (t) yield { type: 'text', text: decodeEntities(t) };
      return;
    }
    if (lt > i) yield { type: 'text', text: decodeEntities(src.slice(i, lt)) };
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4);
      i = end < 0 ? n : end + 3;
    } else if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt + 9);
      yield { type: 'text', text: src.slice(lt + 9, end < 0 ? n : end) };
      i = end < 0 ? n : end + 3;
    } else if (src[lt + 1] === '?' || src[lt + 1] === '!') {
      const end = src.indexOf('>', lt);
      i = end < 0 ? n : end + 1;
    } else if (src[lt + 1] === '/') {
      const end = src.indexOf('>', lt);
      yield { type: 'close', name: local(src.slice(lt + 2, end < 0 ? n : end).trim()) };
      i = end < 0 ? n : end + 1;
    } else {
      // Find the end of the tag, skipping '>' inside quoted attribute values.
      let j = lt + 1;
      let q = '';
      for (; j < n; j++) {
        const c = src[j];
        if (q) {
          if (c === q) q = '';
        } else if (c === '"' || c === "'") q = c;
        else if (c === '>') break;
      }
      let inner = src.slice(lt + 1, j);
      const selfClosing = inner.endsWith('/');
      if (selfClosing) inner = inner.slice(0, -1);
      const sp = inner.search(/\s/);
      const name = local(sp < 0 ? inner : inner.slice(0, sp));
      const attrs: Record<string, string> = {};
      if (sp >= 0) {
        ATTR_RE.lastIndex = 0;
        const rest = inner.slice(sp);
        let m: RegExpExecArray | null;
        while ((m = ATTR_RE.exec(rest))) attrs[local(m[1]!)] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
      }
      yield { type: 'open', name, attrs, selfClosing };
      i = j + 1;
    }
  }
}
