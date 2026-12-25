/**
 * Moving backgrounds ("loops") that come with the app. They are drawn live by
 * the app itself (CSS for the classic ones, WebGL for the rest), so they need
 * no download, look sharp at any screen size and are free to share: Hosanna
 * Live made them, under the app's own licence.
 *
 * A church can also use any video of its own as a loop (a media background).
 */

/** Drawn with CSS; kept for older services and weak computers. */
export const CLASSIC_MOTION = ['aurora', 'bokeh', 'rays', 'waves', 'stars', 'glow'] as const;

export type LoopGroup = 'worship' | 'nature' | 'abstract' | 'christmas' | 'seasons';

export interface LoopInfo {
  id: string;
  group: LoopGroup;
  /** Three colours the loop is drawn with; the church can change them. */
  colors: [string, string, string];
  /** True when words on top read best in dark text (a light loop). */
  light?: boolean;
}

/** Drawn with WebGL shaders (see web/src/lib/loops). Order = order in the library. */
export const LOOPS: readonly LoopInfo[] = [
  { id: 'light-rays', group: 'worship', colors: ['#0a1630', '#1f4a8a', '#f2c879'] },
  { id: 'worship-haze', group: 'worship', colors: ['#1d0b2e', '#6a2c91', '#d0607e'] },
  { id: 'stage-lights', group: 'worship', colors: ['#05060c', '#3b6cff', '#ff4fa3'] },
  { id: 'cross-dawn', group: 'worship', colors: ['#1b1f4a', '#c4587a', '#f7b05b'] },
  { id: 'golden-bokeh', group: 'worship', colors: ['#1a0f05', '#7a4a12', '#ffd27a'] },
  { id: 'particles', group: 'worship', colors: ['#040c1f', '#16346b', '#a8d8ff'] },
  { id: 'flowing-lines', group: 'worship', colors: ['#060b1a', '#2a5bd7', '#8fe3ff'] },
  { id: 'fire', group: 'worship', colors: ['#120302', '#c8320c', '#ffc34d'] },
  { id: 'clouds', group: 'nature', colors: ['#2a4a80', '#8fb0de', '#ffffff'] },
  { id: 'ocean', group: 'nature', colors: ['#021826', '#0b5c7c', '#64d0e0'] },
  { id: 'water-light', group: 'nature', colors: ['#03253a', '#0f6e8f', '#c9f4ff'] },
  { id: 'aurora-sky', group: 'nature', colors: ['#020b14', '#18c49a', '#7a4be0'] },
  { id: 'starfield', group: 'nature', colors: ['#01030a', '#0f1a3d', '#ffffff'] },
  { id: 'nebula', group: 'nature', colors: ['#030312', '#5b2a9a', '#e86fb0'] },
  { id: 'sunrise-hills', group: 'nature', colors: ['#2b1d4a', '#e0697a', '#ffc46b'] },
  { id: 'gradient-flow', group: 'abstract', colors: ['#14213d', '#7b2cbf', '#00b4d8'] },
  { id: 'smoke', group: 'abstract', colors: ['#08090c', '#3a3f4b', '#9aa3b5'] },
  { id: 'light-leak', group: 'abstract', colors: ['#120804', '#c4501a', '#ffd08a'] },
  { id: 'geometric', group: 'abstract', colors: ['#0b0f1e', '#24345e', '#5fa8ff'] },
  { id: 'soft-pastel', group: 'abstract', colors: ['#f7e6ef', '#d7e8fb', '#fff4dc'], light: true },
  { id: 'holy-night', group: 'christmas', colors: ['#050b24', '#1f3f7d', '#ffe2a0'] },
  { id: 'candlelight', group: 'christmas', colors: ['#0d0503', '#7a2f10', '#ffc46a'] },
  { id: 'red-gold', group: 'christmas', colors: ['#2a0308', '#7d0f1c', '#ffd27a'] },
  { id: 'winter-forest', group: 'christmas', colors: ['#0a1a30', '#4a7296', '#eef7ff'] },
  { id: 'garland', group: 'christmas', colors: ['#04140d', '#17603a', '#ffd070'] },
  { id: 'snow', group: 'christmas', colors: ['#0b1a33', '#23497a', '#ffffff'] },
  { id: 'christmas-lights', group: 'christmas', colors: ['#06110b', '#ff3b3b', '#ffd65c'] },
  { id: 'easter-morning', group: 'seasons', colors: ['#fbe7c6', '#f4a3b5', '#ffffff'], light: true },
  { id: 'autumn-leaves', group: 'seasons', colors: ['#1a0d06', '#c4561c', '#f2b13c'] },
];

export const LOOP_IDS = LOOPS.map((l) => l.id);

export const MOTION_PRESETS = [...CLASSIC_MOTION, ...LOOP_IDS] as const;
export type MotionPreset = string;

export const isLoop = (preset: string): boolean => LOOP_IDS.includes(preset);
export const loopInfo = (preset: string): LoopInfo | undefined => LOOPS.find((l) => l.id === preset);

export interface MotionBackground {
  kind: 'motion';
  preset: MotionPreset;
  /** Colours for a WebGL loop; absent = the loop's own. */
  colors?: [string, string, string];
  /** 0.25 (slow) to 3 (fast); absent = 1. */
  speed?: number;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Check a moving background read from a file or the network. */
export function sanitizeMotion(b: Record<string, unknown>): MotionBackground | null {
  if (b.kind !== 'motion' || typeof b.preset !== 'string' || !(MOTION_PRESETS as readonly string[]).includes(b.preset)) return null;
  const out: MotionBackground = { kind: 'motion', preset: b.preset };
  if (Array.isArray(b.colors) && b.colors.length === 3 && b.colors.every((c) => typeof c === 'string' && HEX.test(c))) {
    out.colors = [b.colors[0], b.colors[1], b.colors[2]] as [string, string, string];
  }
  if (typeof b.speed === 'number' && Number.isFinite(b.speed)) out.speed = Math.min(3, Math.max(0.25, b.speed));
  return out;
}
