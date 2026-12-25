/**
 * Christmas looks: a font, a text colour and a moving background that go
 * together, so a church can dress its songs and verses for Christmas in one
 * click. They are ordinary Look and Background values, nothing special to
 * draw or store.
 */
import { loopInfo, type MotionBackground } from './loops.js';
import type { Background, Look } from './state.js';

export interface SeasonalLook {
  id: string;
  font: Look['font'];
  color: string;
  background: MotionBackground;
}

export const CHRISTMAS_LOOKS: readonly SeasonalLook[] = [
  { id: 'holy-night', font: 'playfair', color: '#ffffff', background: { kind: 'motion', preset: 'holy-night' } },
  { id: 'candlelight', font: 'lora', color: '#fff4d6', background: { kind: 'motion', preset: 'candlelight' } },
  { id: 'red-gold', font: 'playfair', color: '#ffe9b8', background: { kind: 'motion', preset: 'red-gold' } },
  { id: 'winter-forest', font: 'montserrat', color: '#ffffff', background: { kind: 'motion', preset: 'winter-forest' } },
];

/** The look with a Christmas look's text style; screen shape, logo and transition stay the church's own. */
export function withSeasonalLook(look: Look, s: SeasonalLook): Look {
  const { design: _own, ...rest } = look;
  return { ...rest, font: s.font, color: s.color, shadow: true, uppercase: false };
}

export const isChristmasBackground = (b: Background | undefined): boolean => b?.kind === 'motion' && loopInfo(b.preset)?.group === 'christmas';

/** 15 November to 10 January: Advent, 25 December and the Orthodox Christmas on 7 January. */
export function isChristmasSeason(d: Date = new Date()): boolean {
  const md = (d.getMonth() + 1) * 100 + d.getDate();
  return md >= 1115 || md <= 110;
}
