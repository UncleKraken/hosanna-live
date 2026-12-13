/**
 * UI translations. Every word in the UI comes from locales/<code>.json in
 * ICU message format (plurals, genders), so volunteers can add a language
 * without touching code: drop a new locales/<code>.json next to en.json and
 * it shows up in every language picker. Missing keys fall back to English,
 * then to the key. See packages/i18n/README.md.
 */
import { IntlMessageFormat } from 'intl-messageformat';

export type Messages = Record<string, string>;

export interface LocaleInfo {
  /** Name of the language in itself, e.g. "Italiano". From meta.name. */
  name: string;
  /** Name in English, e.g. "Italian". From meta.englishName. */
  englishName: string;
  /** Text direction. From meta.dir ("rtl" for Arabic, Hebrew, Farsi…). */
  dir: 'ltr' | 'rtl';
  messages: Messages;
}

export const FALLBACK_LOCALE = 'en';

/** Languages listed first in pickers; the rest follow alphabetically by native name. */
const PINNED = ['en', 'sq'];

const files = import.meta.glob<Messages>('../locales/*.json', { eager: true, import: 'default' });

function buildLocales(): Record<string, LocaleInfo> {
  const found: [string, LocaleInfo][] = [];
  for (const [path, messages] of Object.entries(files)) {
    const code = path.slice(path.lastIndexOf('/') + 1, -'.json'.length);
    found.push([
      code,
      {
        name: messages['meta.name'] ?? code,
        englishName: messages['meta.englishName'] ?? code,
        dir: messages['meta.dir'] === 'rtl' ? 'rtl' : 'ltr',
        messages,
      },
    ]);
  }
  const rank = (c: string) => (PINNED.includes(c) ? PINNED.indexOf(c) : PINNED.length);
  found.sort(([a, la], [b, lb]) => rank(a) - rank(b) || la.name.localeCompare(lb.name));
  return Object.fromEntries(found);
}

export const LOCALES: Record<string, LocaleInfo> = buildLocales();

export type Translator = ((key: string, values?: Record<string, unknown>) => string) & { locale: string; dir: 'ltr' | 'rtl' };

/** Normalise a tag such as "pt-BR" or "PT" to a supported code, or null. */
export function matchLocale(tag: string): string | null {
  const lower = tag.toLowerCase();
  if (LOCALES[lower]) return lower;
  const base = lower.split(/[-_]/)[0]!;
  return LOCALES[base] ? base : null;
}

/** Pick the best supported locale from a list such as navigator.languages. */
export function negotiateLocale(preferred: readonly string[]): string {
  for (const p of preferred) {
    const m = matchLocale(p);
    if (m) return m;
  }
  return FALLBACK_LOCALE;
}

/** Share of English keys a locale translates, 0..1. */
export function coverage(locale: string): number {
  const en = Object.keys(LOCALES[FALLBACK_LOCALE]!.messages);
  const msgs = LOCALES[locale]?.messages;
  if (!msgs) return 0;
  return en.filter((k) => k in msgs).length / en.length;
}

export function createTranslator(locale: string): Translator {
  const loc = matchLocale(locale) ?? FALLBACK_LOCALE;
  const cache = new Map<string, IntlMessageFormat>();
  const t = ((key: string, values?: Record<string, unknown>) => {
    const own = LOCALES[loc]!.messages[key];
    const msg = own ?? LOCALES[FALLBACK_LOCALE]!.messages[key];
    if (msg === undefined) return key;
    if (!values && !msg.includes('{')) return msg;
    let fmt = cache.get(key);
    if (!fmt) {
      try {
        fmt = new IntlMessageFormat(msg, own === undefined ? FALLBACK_LOCALE : loc);
      } catch {
        // A broken translation must never break the screen: use English.
        fmt = new IntlMessageFormat(LOCALES[FALLBACK_LOCALE]!.messages[key] ?? key, FALLBACK_LOCALE);
      }
      cache.set(key, fmt);
    }
    return String(fmt.format(values as Record<string, string | number>));
  }) as Translator;
  t.locale = loc;
  t.dir = LOCALES[loc]!.dir;
  return t;
}
