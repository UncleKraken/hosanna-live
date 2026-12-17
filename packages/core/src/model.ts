/**
 * Library data model. See design doc section 6.
 *
 * Rules that must not change later (design doc section 13):
 *  - every record has a UUID, created/updated timestamps and a version;
 *  - songs are structured sections + arrangements, slides are generated;
 *  - songs hold parallel translations, aligned section by section;
 *  - every song and Bible carries license / copyright metadata.
 */

import { MEDIA_URL_RE, type SlideDesign } from './design.js';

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
  /** Picture to recognise the song by in lists (an https address; the host keeps a copy). */
  artwork?: string;
  /** A recording of the song, for the team to listen to. */
  youtube?: string;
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
  /**
   * Text boxes, pictures, videos and shapes placed on the slide in the editor,
   * drawn over `image` when both are present.
   */
  design?: SlideDesign;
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
  themeId?: UUID;
  /** The file of a media item (full-screen picture, video or music). */
  media?: MediaRef;
  /**
   * Announcement loop: move to the next slide every this many seconds and
   * start again after the last one, until the operator moves on.
   */
  loopSec?: number;
  /** What a video does when it ends: stop on the last frame, play again, or go on to the next item. */
  videoEnd?: VideoEnd;
}

export type MediaType = 'image' | 'video' | 'audio';
export type VideoEnd = 'stop' | 'loop' | 'next';

/** A file in the media library, as a plan item or a show command refers to it. */
export interface MediaRef {
  /** "/media/<file>", served by the host. */
  url: string;
  mediaType: MediaType;
  /** Name shown to people (the original file name without extension). */
  name?: string;
  /** Length in seconds (videos and music). */
  duration?: number;
}

/** One entry of the media library. */
export interface MediaInfo extends MediaRef {
  name: string;
  size: number;
  /** Still picture for videos ("/media/poster-..."). */
  poster?: string;
  /** ISO time it was added. */
  addedAt: string;
}

/** Validate a media reference from a client. */
export function sanitizeMediaRef(input: unknown): MediaRef | null {
  if (!input || typeof input !== 'object') return null;
  const m = input as Record<string, unknown>;
  if (typeof m.url !== 'string' || !MEDIA_URL_RE.test(m.url)) return null;
  if (m.mediaType !== 'image' && m.mediaType !== 'video' && m.mediaType !== 'audio') return null;
  const out: MediaRef = { url: m.url, mediaType: m.mediaType };
  if (typeof m.name === 'string' && m.name.trim()) out.name = m.name.trim().slice(0, 200);
  if (typeof m.duration === 'number' && Number.isFinite(m.duration) && m.duration > 0) out.duration = Math.min(m.duration, 24 * 3600);
  return out;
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
