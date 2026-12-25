import { describe, expect, it } from 'vitest';
import { CHRISTMAS_LOOKS, defaultLook, isChristmasBackground, isChristmasSeason, sanitizeBackground, sanitizeLook, withSeasonalLook } from '../src/index.js';

describe('Christmas looks', () => {
  it('survive the checks the host makes, unchanged', () => {
    for (const s of CHRISTMAS_LOOKS) {
      const look = withSeasonalLook(defaultLook(), s);
      expect(sanitizeLook(look), s.id).toEqual(look);
      expect(sanitizeBackground(s.background), s.id).toEqual(s.background);
      expect(isChristmasBackground(s.background), s.id).toBe(true);
    }
  });

  it('keep the logo, screen shape and transition, and drop the song design', () => {
    const own = { ...defaultLook(), screen: '4:3' as const, logo: { text: 'Kisha' }, transition: 'zoom' as const, design: { elements: [] } };
    const look = withSeasonalLook(own, CHRISTMAS_LOOKS[0]!);
    expect(look).toMatchObject({ screen: '4:3', logo: { text: 'Kisha' }, transition: 'zoom' });
    expect('design' in look).toBe(false);
  });

  it('are offered from mid-November to 10 January', () => {
    const on = (m: number, d: number) => isChristmasSeason(new Date(2026, m - 1, d));
    expect([on(11, 14), on(11, 15), on(12, 25), on(1, 7), on(1, 10), on(1, 11), on(7, 1)]).toEqual([false, true, true, true, true, false, false]);
  });
});
