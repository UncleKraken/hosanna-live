/**
 * Bible books, identified by standard USFM codes (decision 5 in the design
 * doc). Local names and abbreviations come per language; adding a language is
 * adding one entry to BOOK_NAMES (later: one file per language).
 */

export interface BookInfo {
  code: string;
  /** Canonical order, 1-based (Protestant canon). */
  order: number;
  testament: 'OT' | 'NT';
}

export const BOOK_CODES = [
  'GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'JOS', 'JDG', 'RUT', '1SA', '2SA', '1KI', '2KI', '1CH', '2CH',
  'EZR', 'NEH', 'EST', 'JOB', 'PSA', 'PRO', 'ECC', 'SNG', 'ISA', 'JER', 'LAM', 'EZK', 'DAN', 'HOS',
  'JOL', 'AMO', 'OBA', 'JON', 'MIC', 'NAM', 'HAB', 'ZEP', 'HAG', 'ZEC', 'MAL',
  'MAT', 'MRK', 'LUK', 'JHN', 'ACT', 'ROM', '1CO', '2CO', 'GAL', 'EPH', 'PHP', 'COL', '1TH', '2TH',
  '1TI', '2TI', 'TIT', 'PHM', 'HEB', 'JAS', '1PE', '2PE', '1JN', '2JN', '3JN', 'JUD', 'REV',
] as const;

export type BookCode = (typeof BOOK_CODES)[number];

export const BOOKS: Record<string, BookInfo> = Object.fromEntries(
  BOOK_CODES.map((code, i) => [code, { code, order: i + 1, testament: i < 39 ? 'OT' : 'NT' }]),
);

/** Display name first, then extra names/abbreviations accepted when typing. */
export const BOOK_NAMES: Record<string, Record<BookCode, string[]>> = {
  en: {
    GEN: ['Genesis', 'Gen', 'Gn'], EXO: ['Exodus', 'Exod', 'Ex'], LEV: ['Leviticus', 'Lev', 'Lv'],
    NUM: ['Numbers', 'Num', 'Nm'], DEU: ['Deuteronomy', 'Deut', 'Dt'], JOS: ['Joshua', 'Josh', 'Jos'],
    JDG: ['Judges', 'Judg', 'Jdg'], RUT: ['Ruth', 'Rut', 'Ru'], '1SA': ['1 Samuel', '1 Sam', '1 Sa'],
    '2SA': ['2 Samuel', '2 Sam', '2 Sa'], '1KI': ['1 Kings', '1 Kgs', '1 Ki'], '2KI': ['2 Kings', '2 Kgs', '2 Ki'],
    '1CH': ['1 Chronicles', '1 Chron', '1 Chr'], '2CH': ['2 Chronicles', '2 Chron', '2 Chr'],
    EZR: ['Ezra', 'Ezr'], NEH: ['Nehemiah', 'Neh'], EST: ['Esther', 'Esth', 'Est'], JOB: ['Job', 'Jb'],
    PSA: ['Psalms', 'Psalm', 'Ps', 'Psa', 'Pss'], PRO: ['Proverbs', 'Prov', 'Pr', 'Prv'],
    ECC: ['Ecclesiastes', 'Eccl', 'Ecc', 'Qoh'], SNG: ['Song of Solomon', 'Song of Songs', 'Song', 'SoS', 'Sg'],
    ISA: ['Isaiah', 'Isa', 'Is'], JER: ['Jeremiah', 'Jer', 'Jr'], LAM: ['Lamentations', 'Lam'],
    EZK: ['Ezekiel', 'Ezek', 'Ezk', 'Eze'], DAN: ['Daniel', 'Dan', 'Dn'], HOS: ['Hosea', 'Hos'],
    JOL: ['Joel', 'Jl'], AMO: ['Amos', 'Am'], OBA: ['Obadiah', 'Obad', 'Ob'], JON: ['Jonah', 'Jon', 'Jnh'],
    MIC: ['Micah', 'Mic'], NAM: ['Nahum', 'Nah'], HAB: ['Habakkuk', 'Hab'], ZEP: ['Zephaniah', 'Zeph', 'Zep'],
    HAG: ['Haggai', 'Hag'], ZEC: ['Zechariah', 'Zech', 'Zec'], MAL: ['Malachi', 'Mal'],
    MAT: ['Matthew', 'Matt', 'Mt'], MRK: ['Mark', 'Mk', 'Mrk'], LUK: ['Luke', 'Lk', 'Luk'],
    JHN: ['John', 'Jn', 'Jhn', 'Joh'], ACT: ['Acts', 'Ac'], ROM: ['Romans', 'Rom', 'Rm'],
    '1CO': ['1 Corinthians', '1 Cor', '1 Co'], '2CO': ['2 Corinthians', '2 Cor', '2 Co'],
    GAL: ['Galatians', 'Gal'], EPH: ['Ephesians', 'Eph'], PHP: ['Philippians', 'Phil', 'Php'],
    COL: ['Colossians', 'Col'], '1TH': ['1 Thessalonians', '1 Thess', '1 Th'],
    '2TH': ['2 Thessalonians', '2 Thess', '2 Th'], '1TI': ['1 Timothy', '1 Tim', '1 Ti'],
    '2TI': ['2 Timothy', '2 Tim', '2 Ti'], TIT: ['Titus', 'Tit'], PHM: ['Philemon', 'Phlm', 'Phm'],
    HEB: ['Hebrews', 'Heb'], JAS: ['James', 'Jas', 'Jm'], '1PE': ['1 Peter', '1 Pet', '1 Pe'],
    '2PE': ['2 Peter', '2 Pet', '2 Pe'], '1JN': ['1 John', '1 Jn', '1 Jo'], '2JN': ['2 John', '2 Jn', '2 Jo'],
    '3JN': ['3 John', '3 Jn', '3 Jo'], JUD: ['Jude', 'Jud'], REV: ['Revelation', 'Rev', 'Rv', 'Apocalypse'],
  },
  sq: {
    GEN: ['Zanafilla', 'Zan', 'Zanafilli', 'Gjeneza'], EXO: ['Eksodi', 'Eks', 'Dalja'], LEV: ['Levitiku', 'Lev'],
    NUM: ['Numrat', 'Num'], DEU: ['Ligji i Përtërirë', 'Ligji', 'LiP', 'Ligj', 'Përtërirë'],
    JOS: ['Jozueu', 'Joz', 'Jozue'], JDG: ['Gjyqtarët', 'Gjy', 'Gjyqtaret'], RUT: ['Ruthi', 'Ruth'],
    '1SA': ['1 Samuelit', '1 Sam', '1 Samueli'], '2SA': ['2 Samuelit', '2 Sam', '2 Samueli'],
    '1KI': ['1 Mbretërve', '1 Mbr', '1 Mbretërit'], '2KI': ['2 Mbretërve', '2 Mbr', '2 Mbretërit'],
    '1CH': ['1 Kronikave', '1 Kr', '1 Kron'], '2CH': ['2 Kronikave', '2 Kr', '2 Kron'],
    EZR: ['Esdra', 'Esd'], NEH: ['Nehemia', 'Neh'], EST: ['Esteri', 'Est'], JOB: ['Jobi', 'Job'],
    PSA: ['Psalmet', 'Ps', 'Psalmi', 'Psal'], PRO: ['Fjalët e urta', 'Fjalet', 'Fj', 'Proverbat'],
    ECC: ['Predikuesi', 'Pred', 'Eklisiastiu'], SNG: ['Kantiku i Kantikëve', 'Kantiku', 'Kant', 'Kënga e Këngëve'],
    ISA: ['Isaia', 'Is', 'Isaija'], JER: ['Jeremia', 'Jer'], LAM: ['Vajtimet', 'Vaj'],
    EZK: ['Ezekieli', 'Ez', 'Ezek'], DAN: ['Danieli', 'Dan'], HOS: ['Osea', 'Os'], JOL: ['Joeli', 'Jl'],
    AMO: ['Amosi', 'Am'], OBA: ['Abdia', 'Abd'], JON: ['Jona', 'Jon'], MIC: ['Mikea', 'Mik'],
    NAM: ['Nahumi', 'Nah'], HAB: ['Habakuku', 'Hab'], ZEP: ['Sofonia', 'Sof'], HAG: ['Hagai', 'Hag'],
    ZEC: ['Zakaria', 'Zak'], MAL: ['Malakia', 'Mal'],
    MAT: ['Mateu', 'Mt', 'Mat'], MRK: ['Marku', 'Mk', 'Mar'], LUK: ['Luka', 'Lk', 'Luk'],
    JHN: ['Gjoni', 'Gj', 'Gjon', 'Gjn'], ACT: ['Veprat e Apostujve', 'Veprat', 'Vep', 'Vap'],
    ROM: ['Romakëve', 'Rom', 'Romakeve', 'Romakët'], '1CO': ['1 Korintasve', '1 Kor'], '2CO': ['2 Korintasve', '2 Kor'],
    GAL: ['Galatasve', 'Gal'], EPH: ['Efesianëve', 'Ef', 'Efes'], PHP: ['Filipianëve', 'Fil', 'Filip'],
    COL: ['Kolosianëve', 'Kol'], '1TH': ['1 Thesalonikasve', '1 Th', '1 Thes', '1 Sel'],
    '2TH': ['2 Thesalonikasve', '2 Th', '2 Thes', '2 Sel'], '1TI': ['1 Timoteut', '1 Tim'],
    '2TI': ['2 Timoteut', '2 Tim'], TIT: ['Titit', 'Tit', 'Titi'], PHM: ['Filemonit', 'Flm', 'Filemoni'],
    HEB: ['Hebrenjve', 'Heb', 'Hebrenjtë'], JAS: ['Jakobit', 'Jak', 'Jakobi'], '1PE': ['1 Pjetrit', '1 Pj', '1 Pjetri'],
    '2PE': ['2 Pjetrit', '2 Pj', '2 Pjetri'], '1JN': ['1 Gjonit', '1 Gj', '1 Gjoni'], '2JN': ['2 Gjonit', '2 Gj', '2 Gjoni'],
    '3JN': ['3 Gjonit', '3 Gj', '3 Gjoni'], JUD: ['Juda', 'Jud'], REV: ['Zbulesa', 'Zb', 'Apokalipsi', 'Zbul'],
  },
};

/** Display name of a book in a language, falling back to English, then the code. */
export function bookName(code: string, lang = 'en'): string {
  const table = BOOK_NAMES[lang] ?? BOOK_NAMES.en!;
  return (table as Record<string, string[]>)[code]?.[0] ?? (BOOK_NAMES.en as Record<string, string[]>)[code]?.[0] ?? code;
}
