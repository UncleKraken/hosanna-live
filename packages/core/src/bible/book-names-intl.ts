/**
 * Bible book names in more languages, so people can type a reference the way
 * they say it ("Giovanni 3:16", "Ioan 3:16", "Ιωάννης 3:16"). One list per
 * language, in canonical order (Genesis … Revelation). Only full names are
 * listed: a unique prefix such as "Giov" or "Röm" already finds the book, and
 * leaving out short abbreviations avoids clashes between languages.
 */
import { BOOK_CODES, BOOK_NAMES, type BookCode } from './books.js';

const LISTS: Record<string, string[]> = {
  it: [
    'Genesi', 'Esodo', 'Levitico', 'Numeri', 'Deuteronomio', 'Giosuè', 'Giudici', 'Rut', '1 Samuele', '2 Samuele',
    '1 Re', '2 Re', '1 Cronache', '2 Cronache', 'Esdra', 'Neemia', 'Ester', 'Giobbe', 'Salmi', 'Proverbi',
    'Ecclesiaste', 'Cantico dei Cantici', 'Isaia', 'Geremia', 'Lamentazioni', 'Ezechiele', 'Daniele', 'Osea',
    'Gioele', 'Amos', 'Abdia', 'Giona', 'Michea', 'Naum', 'Abacuc', 'Sofonia', 'Aggeo', 'Zaccaria', 'Malachia',
    'Matteo', 'Marco', 'Luca', 'Giovanni', 'Atti', 'Romani', '1 Corinzi', '2 Corinzi', 'Galati', 'Efesini',
    'Filippesi', 'Colossesi', '1 Tessalonicesi', '2 Tessalonicesi', '1 Timoteo', '2 Timoteo', 'Tito', 'Filemone',
    'Ebrei', 'Giacomo', '1 Pietro', '2 Pietro', '1 Giovanni', '2 Giovanni', '3 Giovanni', 'Giuda', 'Apocalisse',
  ],
  es: [
    'Génesis', 'Éxodo', 'Levítico', 'Números', 'Deuteronomio', 'Josué', 'Jueces', 'Rut', '1 Samuel', '2 Samuel',
    '1 Reyes', '2 Reyes', '1 Crónicas', '2 Crónicas', 'Esdras', 'Nehemías', 'Ester', 'Job', 'Salmos', 'Proverbios',
    'Eclesiastés', 'Cantares', 'Isaías', 'Jeremías', 'Lamentaciones', 'Ezequiel', 'Daniel', 'Oseas', 'Joel',
    'Amós', 'Abdías', 'Jonás', 'Miqueas', 'Nahúm', 'Habacuc', 'Sofonías', 'Hageo', 'Zacarías', 'Malaquías',
    'Mateo', 'Marcos', 'Lucas', 'Juan', 'Hechos', 'Romanos', '1 Corintios', '2 Corintios', 'Gálatas', 'Efesios',
    'Filipenses', 'Colosenses', '1 Tesalonicenses', '2 Tesalonicenses', '1 Timoteo', '2 Timoteo', 'Tito', 'Filemón',
    'Hebreos', 'Santiago', '1 Pedro', '2 Pedro', '1 Juan', '2 Juan', '3 Juan', 'Judas', 'Apocalipsis',
  ],
  pt: [
    'Gênesis', 'Êxodo', 'Levítico', 'Números', 'Deuteronômio', 'Josué', 'Juízes', 'Rute', '1 Samuel', '2 Samuel',
    '1 Reis', '2 Reis', '1 Crônicas', '2 Crônicas', 'Esdras', 'Neemias', 'Ester', 'Jó', 'Salmos', 'Provérbios',
    'Eclesiastes', 'Cânticos', 'Isaías', 'Jeremias', 'Lamentações', 'Ezequiel', 'Daniel', 'Oseias', 'Joel',
    'Amós', 'Obadias', 'Jonas', 'Miqueias', 'Naum', 'Habacuque', 'Sofonias', 'Ageu', 'Zacarias', 'Malaquias',
    'Mateus', 'Marcos', 'Lucas', 'João', 'Atos', 'Romanos', '1 Coríntios', '2 Coríntios', 'Gálatas', 'Efésios',
    'Filipenses', 'Colossenses', '1 Tessalonicenses', '2 Tessalonicenses', '1 Timóteo', '2 Timóteo', 'Tito', 'Filemom',
    'Hebreus', 'Tiago', '1 Pedro', '2 Pedro', '1 João', '2 João', '3 João', 'Judas', 'Apocalipse',
  ],
  de: [
    '1 Mose', '2 Mose', '3 Mose', '4 Mose', '5 Mose', 'Josua', 'Richter', 'Rut', '1 Samuel', '2 Samuel',
    '1 Könige', '2 Könige', '1 Chronik', '2 Chronik', 'Esra', 'Nehemia', 'Ester', 'Hiob', 'Psalmen', 'Sprüche',
    'Prediger', 'Hoheslied', 'Jesaja', 'Jeremia', 'Klagelieder', 'Hesekiel', 'Daniel', 'Hosea', 'Joel', 'Amos',
    'Obadja', 'Jona', 'Micha', 'Nahum', 'Habakuk', 'Zefanja', 'Haggai', 'Sacharja', 'Maleachi',
    'Matthäus', 'Markus', 'Lukas', 'Johannes', 'Apostelgeschichte', 'Römer', '1 Korinther', '2 Korinther',
    'Galater', 'Epheser', 'Philipper', 'Kolosser', '1 Thessalonicher', '2 Thessalonicher', '1 Timotheus',
    '2 Timotheus', 'Titus', 'Philemon', 'Hebräer', 'Jakobus', '1 Petrus', '2 Petrus', '1 Johannes', '2 Johannes',
    '3 Johannes', 'Judas', 'Offenbarung',
  ],
  fr: [
    'Genèse', 'Exode', 'Lévitique', 'Nombres', 'Deutéronome', 'Josué', 'Juges', 'Ruth', '1 Samuel', '2 Samuel',
    '1 Rois', '2 Rois', '1 Chroniques', '2 Chroniques', 'Esdras', 'Néhémie', 'Esther', 'Job', 'Psaumes', 'Proverbes',
    'Ecclésiaste', 'Cantique des cantiques', 'Ésaïe', 'Jérémie', 'Lamentations', 'Ézéchiel', 'Daniel', 'Osée',
    'Joël', 'Amos', 'Abdias', 'Jonas', 'Michée', 'Nahoum', 'Habacuc', 'Sophonie', 'Aggée', 'Zacharie', 'Malachie',
    'Matthieu', 'Marc', 'Luc', 'Jean', 'Actes', 'Romains', '1 Corinthiens', '2 Corinthiens', 'Galates', 'Éphésiens',
    'Philippiens', 'Colossiens', '1 Thessaloniciens', '2 Thessaloniciens', '1 Timothée', '2 Timothée', 'Tite',
    'Philémon', 'Hébreux', 'Jacques', '1 Pierre', '2 Pierre', '1 Jean', '2 Jean', '3 Jean', 'Jude', 'Apocalypse',
  ],
  ro: [
    'Geneza', 'Exodul', 'Leviticul', 'Numeri', 'Deuteronomul', 'Iosua', 'Judecători', 'Rut', '1 Samuel', '2 Samuel',
    '1 Împărați', '2 Împărați', '1 Cronici', '2 Cronici', 'Ezra', 'Neemia', 'Estera', 'Iov', 'Psalmii', 'Proverbe',
    'Eclesiastul', 'Cântarea Cântărilor', 'Isaia', 'Ieremia', 'Plângerile', 'Ezechiel', 'Daniel', 'Osea', 'Ioel',
    'Amos', 'Obadia', 'Iona', 'Mica', 'Naum', 'Habacuc', 'Țefania', 'Hagai', 'Zaharia', 'Maleahi',
    'Matei', 'Marcu', 'Luca', 'Ioan', 'Faptele Apostolilor', 'Romani', '1 Corinteni', '2 Corinteni', 'Galateni',
    'Efeseni', 'Filipeni', 'Coloseni', '1 Tesaloniceni', '2 Tesaloniceni', '1 Timotei', '2 Timotei', 'Tit', 'Filimon',
    'Evrei', 'Iacov', '1 Petru', '2 Petru', '1 Ioan', '2 Ioan', '3 Ioan', 'Iuda', 'Apocalipsa',
  ],
  el: [
    'Γένεσις', 'Έξοδος', 'Λευιτικόν', 'Αριθμοί', 'Δευτερονόμιον', 'Ιησούς του Ναυή', 'Κριταί', 'Ρουθ',
    'Α Σαμουήλ', 'Β Σαμουήλ', 'Α Βασιλέων', 'Β Βασιλέων', 'Α Χρονικών', 'Β Χρονικών', 'Έσδρας', 'Νεεμίας',
    'Εσθήρ', 'Ιώβ', 'Ψαλμοί', 'Παροιμίαι', 'Εκκλησιαστής', 'Άσμα Ασμάτων', 'Ησαΐας', 'Ιερεμίας', 'Θρήνοι',
    'Ιεζεκιήλ', 'Δανιήλ', 'Ωσηέ', 'Ιωήλ', 'Αμώς', 'Οβδιού', 'Ιωνάς', 'Μιχαίας', 'Ναούμ', 'Αββακούμ', 'Σοφονίας',
    'Αγγαίος', 'Ζαχαρίας', 'Μαλαχίας',
    'Ματθαίος', 'Μάρκος', 'Λουκάς', 'Ιωάννης', 'Πράξεις', 'Ρωμαίους', 'Α Κορινθίους', 'Β Κορινθίους', 'Γαλάτας',
    'Εφεσίους', 'Φιλιππησίους', 'Κολοσσαείς', 'Α Θεσσαλονικείς', 'Β Θεσσαλονικείς', 'Α Τιμόθεον', 'Β Τιμόθεον',
    'Τίτον', 'Φιλήμονα', 'Εβραίους', 'Ιακώβου', 'Α Πέτρου', 'Β Πέτρου', 'Α Ιωάννου', 'Β Ιωάννου', 'Γ Ιωάννου',
    'Ιούδα', 'Αποκάλυψις',
  ],
};

export const INTL_BOOK_NAMES: Record<string, Record<BookCode, string[]>> = Object.fromEntries(
  Object.entries(LISTS).map(([lang, names]) => {
    if (names.length !== BOOK_CODES.length) throw new Error(`book names for ${lang}: ${names.length}`);
    return [lang, Object.fromEntries(BOOK_CODES.map((c, i) => [c, [names[i]!]])) as Record<BookCode, string[]>];
  }),
);

// Register them, without replacing a language that books.ts already defines in full.
for (const [lang, table] of Object.entries(INTL_BOOK_NAMES)) BOOK_NAMES[lang] ??= table;
