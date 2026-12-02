/**
 * FreeShow shows (.show, JSON) and project exports that embed shows.
 * A show is `[id, show]`; slides are groups (with child slides), layouts
 * hold the play order.
 */
import { buildSong, type PartInput } from '../build.js';
import type { SectionKind } from '../../model.js';
import type { LyricsImportResult } from '../lyrics.js';

interface FsLine {
  text?: Array<{ value?: string }>;
  chords?: Array<{ pos?: number; key?: string }>;
}
interface FsItem {
  type?: string;
  lines?: FsLine[];
}
interface FsSlide {
  group?: string | null;
  globalGroup?: string;
  items?: FsItem[];
  children?: string[];
  notes?: string;
}
interface FsLayout {
  name?: string;
  slides?: Array<{ id: string; disabled?: boolean; children?: Record<string, { disabled?: boolean }> }>;
}
export interface FsShow {
  name?: string;
  category?: string;
  settings?: { activeLayout?: string };
  meta?: Record<string, string | undefined>;
  metadata?: { tags?: string[] };
  slides?: Record<string, FsSlide>;
  layouts?: Record<string, FsLayout>;
}

const GLOBAL_GROUPS: Record<string, SectionKind> = {
  verse: 'verse',
  chorus: 'chorus',
  pre_chorus: 'prechorus',
  bridge: 'bridge',
  tag: 'tag',
  intro: 'intro',
  outro: 'outro',
  ending: 'ending',
};

function lineText(line: FsLine): string {
  let text = (line.text ?? []).map((t) => t.value ?? '').join('');
  const chords = [...(line.chords ?? [])].filter((c) => c.key).sort((a, b) => (b.pos ?? 0) - (a.pos ?? 0));
  for (const c of chords) {
    const at = Math.max(0, Math.min(text.length, c.pos ?? 0));
    text = `${text.slice(0, at)}[${c.key}]${text.slice(at)}`;
  }
  return text;
}

function slideLines(slide: FsSlide | undefined): string[] {
  if (!slide) return [];
  const out: string[] = [];
  for (const item of slide.items ?? []) {
    if (item.type && item.type !== 'text') continue;
    for (const line of item.lines ?? []) out.push(...lineText(line).split(/\r?\n/));
  }
  return out;
}

/** Find shows in parsed JSON: a `.show` file or a project export. */
export function findFreeShowShows(json: unknown): FsShow[] {
  const isShow = (v: unknown): v is FsShow => !!v && typeof v === 'object' && 'slides' in v && 'layouts' in v;
  if (Array.isArray(json) && json.length === 2 && typeof json[0] === 'string' && isShow(json[1])) return [json[1]];
  if (isShow(json)) return [json];
  if (json && typeof json === 'object' && 'shows' in json) {
    const shows = (json as { shows: unknown }).shows;
    const list = Array.isArray(shows) ? shows : shows && typeof shows === 'object' ? Object.values(shows) : [];
    return list.filter(isShow);
  }
  return [];
}

export function freeShowToSong(show: FsShow, fallbackTitle?: string): LyricsImportResult {
  const slides = show.slides ?? {};
  const layouts = Object.entries(show.layouts ?? {});
  const active = layouts.find(([id]) => id === show.settings?.activeLayout) ?? layouts[0];
  const parts: PartInput[] = [];
  const partOf = (id: string): PartInput | null => {
    const s = slides[id];
    if (!s) return null;
    const lines = [...slideLines(s), ...(s.children ?? []).flatMap((c) => slideLines(slides[c]))];
    const kind = s.globalGroup ? GLOBAL_GROUPS[s.globalGroup] : undefined;
    return { key: id, kind, label: kind ? undefined : (s.group ?? undefined), lines };
  };
  const layoutOrder = (l: FsLayout) => (l.slides ?? []).filter((x) => !x.disabled).map((x) => x.id);
  // Parts in the order of the active layout, then any group it does not use.
  const seen = new Set<string>();
  for (const id of [...(active ? layoutOrder(active[1]) : []), ...Object.keys(slides)]) {
    if (seen.has(id) || !slides[id] || slides[id]!.group === null) continue;
    // Child slides belong to their parent group.
    if (Object.values(slides).some((p) => p.children?.includes(id))) continue;
    seen.add(id);
    const p = partOf(id);
    if (p) parts.push(p);
  }
  const meta = show.meta ?? {};
  const authors = [meta.author, meta.artist, meta.composer].filter((x): x is string => !!x?.trim());
  const result = buildSong({
    title: meta.title?.trim() || show.name,
    fallbackTitle,
    authors: [...new Set(authors)],
    copyright: meta.copyright || (meta.publisher ? `© ${meta.year ? `${meta.year} ` : ''}${meta.publisher}` : undefined),
    ccliNumber: meta.CCLI ?? meta.ccli,
    key: meta.key,
    tags: show.metadata?.tags,
    parts,
    order: active ? layoutOrder(active[1]) : undefined,
    arrangements: layouts.filter((l) => l !== active).map(([, l]) => ({ name: l.name ?? '', order: layoutOrder(l) })),
  });
  if (meta.number) result.song.alternateTitles.push(`#${meta.number}`);
  return result;
}
