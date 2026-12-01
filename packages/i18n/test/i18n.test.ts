import { describe, expect, it } from 'vitest';
import { createTranslator, LOCALES, negotiateLocale } from '../src/index.js';

describe('i18n', () => {
  it('every locale has every English key', () => {
    const keys = Object.keys(LOCALES.en!.messages);
    for (const [code, { messages }] of Object.entries(LOCALES)) {
      const missing = keys.filter((k) => !(k in messages));
      expect(missing, `missing in ${code}`).toEqual([]);
    }
  });

  it('formats plurals', () => {
    expect(createTranslator('en')('songs.count', { count: 1 })).toBe('1 song');
    expect(createTranslator('en')('songs.count', { count: 3 })).toBe('3 songs');
    expect(createTranslator('sq')('plan.itemCount', { count: 2 })).toBe('2 elementë');
  });

  it('falls back to English, then the key', () => {
    expect(createTranslator('fr')('live.next')).toBe('Next');
    expect(createTranslator('sq')('no.such.key')).toBe('no.such.key');
  });

  it('negotiates locales', () => {
    expect(negotiateLocale(['sq-AL', 'en'])).toBe('sq');
    expect(negotiateLocale(['de-DE'])).toBe('en');
  });
});
