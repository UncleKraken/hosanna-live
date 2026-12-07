/**
 * Library data model. See design doc section 6.
 *
 * Rules that must not change later (design doc section 13):
 *  - every record has a UUID, created/updated timestamps and a version;
 *  - songs are structured sections + arrangements, slides are generated;
 *  - songs hold parallel translations, aligned section by section;
 *  - every song and Bible carries license / copyright metadata.
 */

export type UUID = string;

/** BCP-47 language code, e.g. "sq" (Albanian), "en". */
export type LangCode = string;

export interface Record_ {
  id: UUID;
  /** Incremented on every save; used for optimistic concurrency checks. */
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type SectionKind =
  | 'verse'
  | 'prechorus'
  | 'chorus'
  | 'bridge'
  | 'tag'
  | 'intro'
  | 'outro'
  | 'ending'
  | 'other';

/**
 * One lyric line. Chords, when present, are stored inline in ChordPro style:
 * "[G]Amazing [C]grace". Use stripChords() to get the plain lyric text.
 */
export type Line = string;

export interface Section {
  id: UUID;
  kind: SectionKind;
  /** 1-based number for repeated kinds (Verse 1, Verse 2). Omitted when unique. */
  number?: number;
  /** Optional custom label that overrides the generated one (e.g. "Tag 2"). */
  label?: string;
  /** Lines per language. The song's first language is the primary one. */
  lines: Record<LangCode, Line[]>;
}

export interface Arrangement {
  id: UUID;
  name: string;
  /** Section ids in play order; a section may appear many times. */
  order: UUID[];
}

export interface SongbookRef {
  /** Songbook name, e.g. "Adhurojmë së bashku". */
  book: string;
  /** Number within the book, kept as a string ("123", "45a"). */
  number: string;
}

export interface LicenseInfo {
  /** Copyright line shown on screen where the license requires it. */
  copyright?: string;
  ccliNumber?: string;
  /** e.g. "public-domain", "ccli", "own-work", "permission". */
  license?: string;
}

export interface Song extends Record_, LicenseInfo {
  title: string;
  alternateTitles: string[];
  authors: string[];
  songbooks: SongbookRef[];
  /** Languages present in sections, primary first. */
  languages: LangCode[];
  sections: Section[];
  arrangements: Arrangement[];
  defaultArrangementId: UUID;
  key?: string;
  tempo?: number;
  tags: string[];
  notes?: string;
  themeId?: UUID;
}

/**
 * One slide of an imported presentation (PowerPoint, PDF, Keynote,
 * ProPresenter slides). Presentations keep their slides as they were made;
 * songs, by contrast, are re-flowed from sections.
 */
export interface PresentationSlide {
  id: UUID;
  /** Picture of the slide or on the slide, served by the host ("/media/..."). */
  image?: string;
  /**
   * true: `image` is a background and `lines` are drawn over it with the
   * current look. false/absent: `image` is the whole finished slide (a page
   * rendered from PDF/PowerPoint) and `lines` are only for remotes and search.
   */
  textOnImage?: boolean;
  /** Slide text, line by line (title first). */
  lines: string[];
  /** Speaker notes, shown to the preacher and operator only. */
  notes?: string;
  /** Group name from the source app, if any ("Intro", "Point 1"). */
  label?: string;
}

export interface Presentation extends Record_ {
  title: string;
  slides: PresentationSlide[];
  /** Where it came from: "pptx", "pdf", "keynote", "propresenter", ... */
  source?: string;
  /** Original file name. */
  fileName?: string;
  /** Width / height of the original slides (16:9 = 1.78). */
  aspect?: number;
  tags: string[];
}

export type PlanItemType =
  | 'song'
  | 'scripture'
  | 'media'
  | 'announcement'
  | 'countdown'
  | 'custom'
  | 'header'
  | 'presentation';

export interface PlanItem {
  id: UUID;
  type: PlanItemType;
  /** Display title in the plan (song title, "John 3:16-18", ...). */
  title: string;
  /** Library reference: song id, media hash, presentation id. */
  refId?: UUID;
  /** Scripture reference text, e.g. "JHN 3:16-18". */
  reference?: string;
  /** Bible translation ids to show, primary first (e.g. ["KJV", "ALB"]). */
  translations?: string[];
  /** Song arrangement override. */
  arrangementId?: UUID;
  /** Languages to show for songs, primary first. */
  languages?: LangCode[];
  /** Free text for custom / announcement slides; blank lines split slides. */
  text?: string;
  /** Private notes for the operator. */
  notes?: string;
  /** Countdown length in seconds (countdown items). */
  durationSec?: number;
  /** Planned length in minutes, for the service timeline. Omitted = a sensible default per type. */
  minutes?: number;
  /** Picture or video for media items, served by the host ("/media/..."). */
  media?: { url: string; mediaType: 'image' | 'video' };
  themeId?: UUID;
}

export interface Plan extends Record_ {
  name: string;
  /** ISO date of the service, if any. */
  date?: string;
  /** Start time of the service, "HH:MM" (24 h), for the timeline. */
  startTime?: string;
  /** Notes for the whole service (who preaches, who leads worship). */
  notes?: string;
  items: PlanItem[];
  isTemplate?: boolean;
}

export function stripChords(line: Line): string {
  return line.replace(/\[[^\]]*\]/g, '').replace(/\s{2,}/g, ' ').trim();
}

export function sectionLabelKey(section: Pick<Section, 'kind'>): string {
  return `section.${section.kind}`;
}
