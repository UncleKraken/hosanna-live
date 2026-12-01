/**
 * Accent folding and Albanian-aware text helpers.
 *
 * Search must ignore diacritics so that "kenge" finds "Këngë" and "cfare"
 * finds "çfarë". Sorting follows the Albanian alphabet when the language is
 * Albanian (ç after c, ë after e, dh after d, ...), via Intl.Collator.
 */

/** Lowercase, strip diacritics, collapse whitespace and drop punctuation. */
export function fold(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Fold and remove all spaces: used for matching book names like "1 Kor" vs "1kor". */
export function foldCompact(input: string): string {
  return fold(input).replace(/\s+/g, '');
}

const collators = new Map<string, Intl.Collator>();

/** Language-aware comparison for sorting lists (song titles, book names). */
export function compareText(a: string, b: string, lang = 'en'): number {
  let c = collators.get(lang);
  if (!c) {
    c = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
    collators.set(lang, c);
  }
  return c.compare(a, b);
}

/**
 * Repair the most common mojibake in Albanian text: UTF-8 bytes that were
 * decoded as Windows-1252 / Latin-1 by an old program or website.
 */
const MOJIBAKE: Array<[RegExp, string]> = [
  [/Ã«/g, 'ë'],
  [/Ã‹/g, 'Ë'],
  [/Ã§/g, 'ç'],
  [/Ã‡/g, 'Ç'],
  [/â€™/g, '’'],
  [/â€˜/g, '‘'],
  [/â€œ/g, '“'],
  [/â€\u009d|â€”/g, '”'],
  [/â€“/g, '–'],
  [/â€”/g, '—'],
  [/â€¦/g, '…'],
];

export function repairMojibake(input: string): string {
  let out = input;
  for (const [re, rep] of MOJIBAKE) out = out.replace(re, rep);
  return out;
}
