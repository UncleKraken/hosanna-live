/**
 * Per-screen stage preferences. Each stage screen (the band's monitor, the
 * drummer's tablet, the preacher's confidence screen) chooses its own layout
 * and text size. URL parameters win, so a screen can be set up once with a
 * bookmark like /stage?layout=chords&size=1.2 and never touched again.
 */
import type { StageLayout } from '@hosanna/core';

export type LayoutChoice = 'auto' | StageLayout;

export interface StagePrefs {
  layout: LayoutChoice;
  /** Text size multiplier, 0.7 to 1.6. */
  size: number;
  /** Show the next slide under the current one (lyrics and chords layouts). */
  next: boolean;
  /** Semitones to move chords on this screen (−11 to 11). */
  transpose: number;
  /** Interface language, or '' to follow the computer. */
  lang: string;
}

const KEY = 'hosanna.stage';
const LAYOUTS: LayoutChoice[] = ['auto', 'lyrics', 'chords', 'slides', 'clock'];
export const SIZES = [0.7, 0.85, 1, 1.15, 1.3, 1.6];

export function defaults(): StagePrefs {
  return { layout: 'auto', size: 1, next: true, transpose: 0, lang: '' };
}

export function clean(input: Partial<Record<keyof StagePrefs, unknown>>, base: StagePrefs = defaults()): StagePrefs {
  const out = { ...base };
  if (typeof input.layout === 'string' && (LAYOUTS as string[]).includes(input.layout)) out.layout = input.layout as LayoutChoice;
  const size = Number(input.size);
  if (input.size !== undefined && input.size !== '' && Number.isFinite(size)) out.size = Math.min(1.6, Math.max(0.7, size));
  if (input.next !== undefined) out.next = !(input.next === false || input.next === '0' || input.next === 'false');
  const tr = Number(input.transpose);
  if (input.transpose !== undefined && input.transpose !== '' && Number.isFinite(tr)) out.transpose = Math.max(-11, Math.min(11, Math.round(tr)));
  if (typeof input.lang === 'string' && /^[a-z]{0,3}$/.test(input.lang)) out.lang = input.lang;
  return out;
}

/** Saved preferences, then anything in the address (?layout=chords&size=1.2&next=0&transpose=2&lang=sq). */
export function load(search = location.search): { prefs: StagePrefs; fromUrl: boolean } {
  let saved: Partial<StagePrefs> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<StagePrefs>;
  } catch {
    /* private mode or bad JSON */
  }
  const params = Object.fromEntries(new URLSearchParams(search));
  const fromUrl = ['layout', 'size', 'next', 'transpose', 'lang'].some((k) => k in params);
  return { prefs: clean(params, clean(saved)), fromUrl };
}

export function save(prefs: StagePrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

/** Address that opens a stage screen with these settings. */
export function urlFor(prefs: StagePrefs, origin = location.origin): string {
  const d = defaults();
  const q = new URLSearchParams();
  if (prefs.layout !== d.layout) q.set('layout', prefs.layout);
  if (prefs.size !== d.size) q.set('size', String(prefs.size));
  if (prefs.next !== d.next) q.set('next', '0');
  if (prefs.transpose) q.set('transpose', String(prefs.transpose));
  if (prefs.lang) q.set('lang', prefs.lang);
  const s = q.toString();
  return `${origin}/stage${s ? `?${s}` : ''}`;
}

export function formatClock(ms: number): string {
  const neg = ms < 0;
  const total = Math.floor(Math.abs(ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const body = h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  return `${neg ? '−' : ''}${body}`;
}
