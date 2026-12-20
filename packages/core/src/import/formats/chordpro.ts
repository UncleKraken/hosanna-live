/** ChordPro (.cho, .chordpro, .chopro, .crd, and .pro text files). */
import { buildSong, type PartInput } from '../build.js';
import type { SectionKind } from '../../model.js';
import { parseLabel, type LyricsImportResult } from '../lyrics.js';

export function looksLikeChordPro(text: string): boolean {
  return /\{\s*(?:title|t|start_of_\w+|so[cvbt]|comment|c)\s*[:}]/i.test(text.slice(0, 4000));
}

export function chordProToSong(text: string, fallbackTitle?: string): LyricsImportResult {
  const meta: Record<string, string> = {};
  const parts: PartInput[] = [];
  const order: string[] = [];
  type Cur = { kind?: SectionKind; label?: string; number?: number; lines: string[]; env: boolean };
  let cur = null as Cur | null;
  let skipping = false;
  let pendingLabel: string | undefined;
  let n = 0;
  const flush = () => {
    const c = cur;
    if (c && c.lines.length) {
      const key = `p${n++}`;
      parts.push({ key, kind: c.kind, label: c.label, number: c.number, lines: c.lines });
      order.push(key);
    }
    cur = null;
  };
  const open = (kind?: SectionKind, label?: string, env = false) => {
    flush();
    const parsed = label ? parseLabel(label, true) : null;
    cur = { kind: parsed?.kind ?? kind, number: parsed?.number, label: parsed || !label ? undefined : label, lines: [], env };
  };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const d = line.trim().match(/^\{\s*([\w-]+)\s*(?::\s*(.*?))?\s*\}$/);
    if (d) {
      const name = d[1]!.toLowerCase();
      const arg = (d[2] ?? '').replace(/^label="?([^"]*)"?$/, '$1').trim();
      if (skipping) {
        if (/^(?:end_of_(?:tab|grid|abc|ly|svg|textblock)|eot|eog)$/.test(name)) skipping = false;
        continue;
      }
      if (/^(?:start_of_(?:tab|grid|abc|ly|svg|textblock)|sot|sog)$/.test(name)) {
        flush();
        skipping = true;
      } else if (name === 'title' || name === 't') meta.title ??= arg;
      else if (name === 'meta') {
        const m = arg.match(/^(\S+)\s+(.*)$/);
        if (m) meta[m[1]!.toLowerCase()] ??= m[2]!;
      } else if (['subtitle', 'st', 'artist', 'composer', 'lyricist', 'copyright', 'ccli', 'key', 'tempo', 'album', 'year'].includes(name)) {
        meta[name === 'st' ? 'subtitle' : name] ??= arg;
      } else if (name === 'start_of_chorus' || name === 'soc') open('chorus', arg || undefined, true);
      else if (name === 'start_of_verse' || name === 'sov') open('verse', arg || pendingLabel, true);
      else if (name === 'start_of_bridge' || name === 'sob') open('bridge', arg || undefined, true);
      else if (name.startsWith('start_of_')) open(undefined, arg || name.slice(9), true);
      else if (name.startsWith('end_of_') || ['eoc', 'eov', 'eob'].includes(name)) flush();
      else if (name === 'chorus') {
        flush();
        const label = arg || 'Chorus';
        parts.push({ key: `p${n}`, label, lines: [] });
        order.push(label);
        n++;
      } else if (['comment', 'c', 'ci', 'comment_italic', 'cb', 'comment_box', 'highlight'].includes(name)) {
        if (parseLabel(arg, true)) {
          if (cur?.env) cur.label = arg;
          else open(undefined, arg);
          pendingLabel = undefined;
        }
      }
      continue;
    }
    if (skipping || line.trim().startsWith('#')) continue;
    if (!line.trim()) {
      if (cur && !cur.env) flush();
      continue;
    }
    // A bare label line ("Verse 1:") starts a section, like in pasted lyrics.
    const label = !cur?.env ? parseLabel(line.trim()) : null;
    if (label) {
      open(undefined, line.trim());
      continue;
    }
    if (!cur) open();
    cur!.lines.push(line.trim());
  }
  flush();
  const tempo = Number(meta.tempo);
  return buildSong({
    title: meta.title,
    fallbackTitle,
    authors: [meta.artist, meta.composer, meta.lyricist].filter((x): x is string => !!x).flatMap((a) => a.split(/\s*[,&|]\s*/)),
    copyright: meta.copyright ? (/^©/.test(meta.copyright) ? meta.copyright : `© ${meta.copyright}`) : undefined,
    ccliNumber: meta.ccli,
    key: meta.key,
    tempo: Number.isFinite(tempo) ? tempo : undefined,
    parts: parts.filter((p) => (Array.isArray(p.lines) ? p.lines.length : 1) > 0),
    order: order.length && parts.some((p) => Array.isArray(p.lines) && p.lines.length === 0) ? order : undefined,
  });
}
