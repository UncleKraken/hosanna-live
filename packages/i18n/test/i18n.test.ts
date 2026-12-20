import { describe, expect, it } from 'vitest';
import { IntlMessageFormat } from 'intl-messageformat';
import { coverage, createTranslator, LOCALES, matchLocale, negotiateLocale } from '../src/index.js';

/** Languages that must always be complete. Others fall back to English per key. */
const CORE = ['en', 'sq'];

/** Argument names ({title}, {count}…) used by an ICU message. */
function argNames(msg: string, locale: string): string[] {
  const names = new Set<string>();
  const walk = (els: unknown[]) => {
    for (const el of els as { type: number; value?: string; options?: Record<string, { value: unknown[] }> }[]) {
      if (el.type >= 1 && el.type <= 6 && el.value) names.add(el.value);
      if (el.options) for (const o of Object.values(el.options)) walk(o.value);
    }
  };
  walk(new IntlMessageFormat(msg, locale).getAst());
  return [...names].sort();
}

describe('i18n', () => {
  it('finds every locale file by itself', () => {
    for (const code of ['en', 'sq', 'it', 'el', 'ro', 'es', 'pt', 'de', 'fr']) expect(LOCALES[code], code).toBeDefined();
    expect(Object.keys(LOCALES).slice(0, 2)).toEqual(['en', 'sq']);
    expect(LOCALES.it!.name).toBe('Italiano');
    expect(LOCALES.el!.englishName).toBe('Greek');
  });

  it('core languages have every English key', () => {
    const keys = Object.keys(LOCALES.en!.messages);
    for (const code of CORE) {
      const missing = keys.filter((k) => !(k in LOCALES[code]!.messages));
      expect(missing, `missing in ${code}`).toEqual([]);
    }
  });

  it('every bundled language is (almost) complete', () => {
    for (const code of Object.keys(LOCALES)) expect(coverage(code), code).toBeGreaterThan(0.9);
  });

  it('every message parses and uses the same placeholders as English', () => {
    const en = LOCALES.en!.messages;
    for (const [code, { messages }] of Object.entries(LOCALES)) {
      for (const [key, msg] of Object.entries(messages)) {
        if (key.startsWith('meta.') || !(key in en)) continue;
        expect(() => new IntlMessageFormat(msg, code), `${code} ${key}`).not.toThrow();
        expect(argNames(msg, code), `${code} ${key}`).toEqual(argNames(en[key]!, 'en'));
      }
    }
  });

  it('formats plurals', () => {
    expect(createTranslator('en')('songs.count', { count: 1 })).toBe('1 song');
    expect(createTranslator('en')('songs.count', { count: 3 })).toBe('3 songs');
    expect(createTranslator('sq')('plan.itemCount', { count: 2 })).toBe('2 elementë');
    expect(createTranslator('en')('importFiles.summary', { songs: 1, slides: 0 })).toBe('Added 1 song.');
    expect(createTranslator('en')('importFiles.summary', { songs: 3, slides: 2 })).toBe('Added 3 songs and 2 presentations.');
    expect(createTranslator('sq')('importFiles.summary', { songs: 2, slides: 1 })).toBe('U shtuan 2 këngë dhe 1 prezantim.');
    expect(createTranslator('ro')('songs.count', { count: 1 })).toBe('1 cântare');
    expect(createTranslator('ro')('songs.count', { count: 5 })).toBe('5 cântări');
    expect(createTranslator('ro')('songs.count', { count: 25 })).toBe('25 de cântări');
    expect(createTranslator('fr')('songs.count', { count: 0 })).toBe('0 chant');
    expect(createTranslator('de')('songs.count', { count: 2 })).toBe('2 Lieder');
  });

  it('falls back to English, then the key', () => {
    expect(createTranslator('xx')('live.next')).toBe('Next');
    expect(createTranslator('sq')('no.such.key')).toBe('no.such.key');
  });

  it('negotiates locales', () => {
    expect(negotiateLocale(['sq-AL', 'en'])).toBe('sq');
    expect(negotiateLocale(['de-DE'])).toBe('de');
    expect(negotiateLocale(['pt-BR'])).toBe('pt');
    expect(negotiateLocale(['ja-JP'])).toBe('en');
    expect(matchLocale('EL')).toBe('el');
    expect(createTranslator('it-IT').locale).toBe('it');
  });
});
