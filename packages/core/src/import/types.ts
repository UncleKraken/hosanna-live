/** Shared types for file imports from other presenter apps. */
import type { Presentation, Song } from '../model.js';
import type { ImportIssue } from './lyrics.js';

export type SourceFormat =
  | 'freeshow'
  | 'propresenter6'
  | 'propresenter7'
  | 'openlyrics'
  | 'opensong'
  | 'songselect'
  | 'chordpro'
  | 'easyworship'
  | 'pptx'
  | 'pdf'
  | 'keynote'
  | 'text';

export interface ImportedSong {
  kind: 'song';
  song: Song;
  confidence: number;
  needsReview: boolean;
  issues: ImportIssue[];
  orderSource: 'source' | 'generated';
}

/** A file stored with an imported presentation (picture on a slide). */
export interface ImportedMedia {
  /** Placeholder used in slide.image until the host stores the file: "import:<ref>". */
  ref: string;
  name: string;
  data: Uint8Array;
}

export interface ImportedPresentation {
  kind: 'presentation';
  presentation: Presentation;
  media: ImportedMedia[];
  /**
   * The finished look can only come from rendering the file (PDF, or an
   * office file converted to PDF): the host or the browser renders pages to
   * pictures and puts them on the slides.
   */
  render?: 'pdf' | 'office';
  /** The original file, kept when it still needs drawing (see `render`). */
  renderData?: Uint8Array;
  /** Unsure whether this is slides or a song: ask the user. */
  needsReview?: boolean;
  /** Names of pictures, videos and sounds the slides use that were not among the files. */
  missing?: string[];
}

export type ImportedItem = (ImportedSong | ImportedPresentation) & {
  /** File the item came from (inside a zip: "archive.zip/song.xml"). */
  file: string;
  format: SourceFormat;
  /**
   * PowerPoint files can be songs or sermon slides. When both readings are
   * possible the other one is offered here, and the user can switch.
   */
  alternative?: ImportedSong | ImportedPresentation;
};

export type ProblemCode =
  /** Not a file we know. */
  | 'unsupported'
  /** A closed format: export it from the old app first (hint says how). */
  | 'needs-export'
  /** Known format but the file could not be read. */
  | 'damaged'
  /** Read fine but nothing to import. */
  | 'empty';

export interface ImportProblem {
  file: string;
  code: ProblemCode;
  format?: SourceFormat;
  /** i18n key with export instructions, e.g. "importFiles.hint.keynote". */
  hint?: string;
  detail?: string;
}

export interface ImportOutcome {
  items: ImportedItem[];
  problems: ImportProblem[];
}

export interface InputFile {
  name: string;
  data: Uint8Array;
}
