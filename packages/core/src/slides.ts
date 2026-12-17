/**
 * Slide generation. Slides are never stored: they are produced from a song's
 * sections, the chosen arrangement and the theme's lines-per-slide rule, so
 * changing theme or screen re-flows every song (design doc section 6).
 */
import type { LangCode, Line, MediaRef, Presentation, Song, UUID } from './model.js';
import { stripChords } from './model.js';
import { designText, MEDIA_URL_RE, type SlideDesign } from './design.js';

export interface SlideContent {
  /** Lines per language, chords stripped. Primary language first in `languages`. */
  lines: Record<LangCode, string[]>;
  languages: LangCode[];
  /** Short caption such as "Verse 1" (as a translation key + number). */
  labelKey?: string;
  labelNumber?: number;
  /** Bottom line such as a Bible reference or copyright. */
  footer?: string;
  /**
   * Primary-language lines with inline ChordPro chords ("[G]Amazing [C]grace"),
   * present only when the song has chords. Musicians' view shows these.
   */
  chords?: string[];
  /**
   * Set when the chords are written over another language than the one on screen
   * (an Albanian song shown in English only): `chords` are that language's lines,
   * matched line by line, so musicians keep their chords.
   */
  chordsLanguage?: LangCode;
  /** Countdown slide: counts down to this host time (ms since epoch). */
  countdown?: { to: number; seconds: number };
  /**
   * Picture for imported presentation slides. `cover: false` = the picture is
   * the finished slide (drawn whole, no text on top); `cover: true` = a
   * background filling the screen with the lines drawn over it.
   */
  image?: { url: string; cover: boolean };
  /** Speaker notes (preacher and operator only, never on the audience screen). */
  notes?: string;
  /** Designed slide: drawn element by element with its own animations. */
  design?: SlideDesign;
  /**
   * Full-screen video. How far it has played lives in the live state's
   * video layer (layers.video), so every screen and remote stays in step.
   */
  video?: { url: string; name?: string };
  /** Music item: nothing new is drawn; the music layer (layers.audio) plays this. */
  audio?: { url: string; name?: string };
}

export interface Slide extends SlideContent {
  /** Stable id within an item: `${sectionId}#${occurrence}.${part}`. */
  id: string;
  sectionId?: UUID;
  /** Index of the section occurrence in the arrangement order. */
  groupIndex: number;
}

export interface SlideOptions {
  arrangementId?: UUID;
  /** Languages to include, primary first. Defaults to the song's first language. */
  languages?: LangCode[];
  /** Maximum lines (of the primary language) per slide. Default 4. */
  maxLines?: number;
}

/**
 * Split n lines into chunk sizes of at most `max`, never leaving a single
 * stray line, preferring natural pairs of lines when the count is even.
 *
 *   splitSizes(4, 4) -> [4]      splitSizes(6, 4) -> [4, 2]
 *   splitSizes(5, 4) -> [3, 2]   splitSizes(8, 4) -> [4, 4]
 *   splitSizes(9, 4) -> [3, 3, 3]
 */
export function splitSizes(n: number, max: number): number[] {
  if (n <= 0) return [];
  if (max < 1) max = 1;
  if (n <= max) return [n];
  if (n % 2 === 0 && max >= 2) {
    const pairs = n / 2;
    const maxPairs = Math.floor(max / 2);
    const k = Math.ceil(pairs / maxPairs);
    return distribute(pairs, k).map((p) => p * 2);
  }
  const k = Math.ceil(n / max);
  return distribute(n, k);
}

function distribute(total: number, parts: number): number[] {
  const base = Math.floor(total / parts);
  const rem = total % parts;
  return Array.from({ length: parts }, (_, i) => base + (i < rem ? 1 : 0));
}

export function generateSongSlides(song: Song, opts: SlideOptions = {}): Slide[] {
  const maxLines = opts.maxLines ?? 4;
  const languages = (opts.languages?.length ? opts.languages : song.languages.slice(0, 1)).filter(
    (l) => song.languages.includes(l),
  );
  if (languages.length === 0 && song.languages[0]) languages.push(song.languages[0]);
  const primary = languages[0]!;
  const hasChordsIn = (lang: LangCode) =>
    song.sections.some((sec) => (sec.lines[lang] ?? []).some((l) => /\[[^\]]+\]/.test(l)));
  // Chords stay with the language they were written over, whatever is on screen.
  const chordLang = hasChordsIn(primary) ? primary : (song.languages.find(hasChordsIn) ?? primary);

  const arrangement =
    song.arrangements.find((a) => a.id === (opts.arrangementId ?? song.defaultArrangementId)) ??
    song.arrangements[0];
  const order = arrangement?.order ?? song.sections.map((s) => s.id);
  const byId = new Map(song.sections.map((s) => [s.id, s]));
  const seen = new Map<UUID, number>();

  const slides: Slide[] = [];
  order.forEach((sectionId, groupIndex) => {
    const section = byId.get(sectionId);
    if (!section) return;
    const occurrence = seen.get(sectionId) ?? 0;
    seen.set(sectionId, occurrence + 1);

    const rawPrimary = (section.lines[primary] ?? []).filter((l) => stripChords(l) !== '');
    const primaryLines = rawPrimary.map(stripChords);
    const rawChord =
      chordLang === primary ? rawPrimary : (section.lines[chordLang] ?? []).filter((l) => stripChords(l) !== '');
    const hasChords = rawChord.some((l) => /\[[^\]]+\]/.test(l));
    const sizes = splitSizes(primaryLines.length, maxLines);
    let offset = 0;
    sizes.forEach((size, part) => {
      const lines: Record<LangCode, string[]> = {};
      for (const lang of languages) {
        const src: Line[] = (section.lines[lang] ?? []).map(stripChords).filter((l) => l !== '');
        // Translations are aligned line by line when they have the same
        // length; otherwise split them proportionally.
        lines[lang] =
          lang === primary
            ? primaryLines.slice(offset, offset + size)
            : proportionalSlice(src, primaryLines.length, offset, size);
      }
      slides.push({
        id: `${sectionId}#${occurrence}.${part}`,
        sectionId,
        groupIndex,
        lines,
        languages,
        labelKey: section.label ? undefined : `section.${section.kind}`,
        labelNumber: section.number,
        ...(hasChords
          ? chordLang === primary
            ? { chords: rawPrimary.slice(offset, offset + size) }
            : { chords: proportionalSlice(rawChord, primaryLines.length, offset, size), chordsLanguage: chordLang }
          : {}),
      });
      offset += size;
    });
  });
  if (slides.length > 0 && song.copyright) {
    // Copyright is shown on the last slide only (configurable later via theme).
    slides[slides.length - 1]!.footer = song.copyright;
  }
  return slides;
}

function proportionalSlice(src: string[], primaryTotal: number, offset: number, size: number): string[] {
  if (src.length === primaryTotal || primaryTotal === 0) return src.slice(offset, offset + size);
  const start = Math.round((offset / primaryTotal) * src.length);
  const end = Math.round(((offset + size) / primaryTotal) * src.length);
  return src.slice(start, end);
}

/** Slides of an imported presentation, one per slide, as they were made. */
export function generatePresentationSlides(p: Presentation): Slide[] {
  return p.slides.map((s, i) => {
    const image = s.image && MEDIA_URL_RE.test(s.image) ? { url: s.image, cover: !!s.textOnImage } : undefined;
    const design = s.design && (s.design.elements.length || s.design.background) ? s.design : undefined;
    // A designed slide's text lives in its text boxes; `lines` mirrors it for remotes.
    const lines = design && s.lines.length === 0 ? designText(design) : s.lines;
    return {
      id: `${s.id}#0.0`,
      groupIndex: i,
      languages: ['und'],
      lines: { und: lines },
      ...(image ? { image } : {}),
      ...(s.notes ? { notes: s.notes } : {}),
      ...(design ? { design } : {}),
    };
  });
}

/** Split free text into slides: blank lines separate slides, long blocks are split. */
export function generateTextSlides(text: string, maxLines = 6, lang: LangCode = 'und'): Slide[] {
  const blocks = text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean))
    .filter((b) => b.length > 0);
  const slides: Slide[] = [];
  blocks.forEach((block, groupIndex) => {
    let offset = 0;
    splitSizes(block.length, maxLines).forEach((size, part) => {
      slides.push({
        id: `text#${groupIndex}.${part}`,
        groupIndex,
        languages: [lang],
        lines: { [lang]: block.slice(offset, offset + size) },
      });
      offset += size;
    });
  });
  return slides;
}

/** The one slide of a media item: a picture filling the screen, a video, or music. */
export function generateMediaSlides(media: MediaRef | undefined, title: string): Slide[] {
  if (!media || !MEDIA_URL_RE.test(media.url)) return [];
  const name = media.name ?? title;
  const base = { id: `media#${media.mediaType}`, groupIndex: 0, languages: ['und'], lines: { und: [] as string[] } };
  if (media.mediaType === 'image') return [{ ...base, image: { url: media.url, cover: false } }];
  if (media.mediaType === 'video') return [{ ...base, video: { url: media.url, ...(name ? { name } : {}) } }];
  return [{ ...base, audio: { url: media.url, ...(name ? { name } : {}) } }];
}
