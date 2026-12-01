/**
 * UI translations. Every word in the UI comes from locales/<code>.json in
 * ICU message format (plurals, genders), so volunteers can add a language
 * without touching code. Missing keys fall back to English, then to the key.
 */
import { IntlMessageFormat } from 'intl-messageformat';
import en from '../locales/en.json' with { type: 'json' };
import sq from '../locales/sq.json' with { type: 'json' };

export type Messages = Record<string, string>;

export const LOCALES: Record<string, { name: string; messages: Messages }> = {
  en: { name: 'English', messages: en },
  sq: { name: 'Shqip', messages: sq },
};

export const FALLBACK_LOCALE = 'en';

export type Translator = ((key: string, values?: Record<string, unknown>) => string) & { locale: string };

/** Pick the best supported locale from a list such as navigator.languages. */
export function negotiateLocale(preferred: readonly string[]): string {
  for (const p of preferred) {
    const base = p.toLowerCase().split('-')[0]!;
    if (LOCALES[base]) return base;
  }
  return FALLBACK_LOCALE;
}

export function createTranslator(locale: string): Translator {
  const loc = LOCALES[locale] ? locale : FALLBACK_LOCALE;
  const cache = new Map<string, IntlMessageFormat>();
  const t = ((key: string, values?: Record<string, unknown>) => {
    const msg = LOCALES[loc]!.messages[key] ?? LOCALES[FALLBACK_LOCALE]!.messages[key];
    if (msg === undefined) return key;
    if (!values && !msg.includes('{')) return msg;
    let fmt = cache.get(key);
    if (!fmt) {
      fmt = new IntlMessageFormat(msg, loc);
      cache.set(key, fmt);
    }
    return String(fmt.format(values as Record<string, string | number>));
  }) as Translator;
  t.locale = loc;
  return t;
}
