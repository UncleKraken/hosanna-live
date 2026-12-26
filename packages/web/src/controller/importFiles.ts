/**
 * Client side of "drop files from other presenter apps": sends the files to
 * the host in batches, then finishes presentations that need drawing (PDF,
 * or PowerPoint / Keynote converted by the host) by rendering each page to a
 * picture here, uploading it and saving the slides.
 */
import type { Presentation, PresentationSlide, Song } from '@hosanna/core';
import { newId } from '@hosanna/core';
import { api, apiRaw } from './store.svelte';

export interface ItemView {
  kind: 'song' | 'presentation';
  song?: Song;
  presentation?: Presentation;
  confidence?: number;
  needsReview: boolean;
  issues?: Array<{ code: string; section?: number }>;
  orderSource?: 'source' | 'generated';
  render?: string;
  /** Pictures and videos the slides use that were not among the files. */
  missing?: string[];
}

export interface ImportItem extends ItemView {
  key: string;
  file: string;
  format: string;
  saved: boolean;
  duplicateOf?: { id: string; title: string };
  alternative?: ItemView;
  /** Client-side state. */
  status?: 'drawing' | 'failed' | 'skipped';
  progress?: string;
}

export interface ImportProblem {
  file: string;
  code: 'unsupported' | 'needs-export' | 'damaged' | 'empty';
  format?: string;
  hint?: string;
}

export interface ImportResult {
  items: ImportItem[];
  problems: ImportProblem[];
  canConvert: boolean;
}

const BATCH_FILES = 40;
const BATCH_BYTES = 150 * 1024 * 1024;

/** File types offered by the file picker. */
export const ACCEPT = [
  '.show', '.project', '.pro', '.probundle', '.proplaylist', '.pro4', '.pro5', '.pro6', '.pro6x', '.pro6plx', '.xml', '.usr', '.txt', '.cho', '.chordpro', '.chopro', '.crd',
  '.pptx', '.ppsx', '.potx', '.ppt', '.pps', '.odp', '.key', '.pdf', '.zip', '.db', '.sqlite', '.json', '.ewsx', '.ews',
].join(',');

function batches(files: File[]): File[][] {
  // EasyWorship's two databases must travel together.
  const sorted = [...files].sort((a, b) => Number(/^song(words)?s?\.db$/i.test(b.name)) - Number(/^song(words)?s?\.db$/i.test(a.name)));
  const out: File[][] = [];
  let cur: File[] = [];
  let size = 0;
  for (const f of sorted) {
    if (cur.length && (cur.length >= BATCH_FILES || size + f.size > BATCH_BYTES) && !/^songwords\.db$/i.test(f.name)) {
      out.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(f);
    size += f.size;
  }
  if (cur.length) out.push(cur);
  return out;
}

export async function uploadFiles(files: File[], onProgress: (done: number, total: number) => void): Promise<ImportResult> {
  const result: ImportResult = { items: [], problems: [], canConvert: false };
  const groups = batches(files);
  let done = 0;
  onProgress(0, files.length);
  for (const group of groups) {
    const form = new FormData();
    for (const f of group) form.append('file', f, f.name);
    const res = await apiRaw('/api/import/files?save=auto', { method: 'POST', body: form });
    if (!res.ok) {
      for (const f of group) result.problems.push({ file: f.name, code: 'damaged' });
    } else {
      const r = (await res.json()) as ImportResult;
      result.items.push(...r.items);
      result.problems.push(...r.problems);
      result.canConvert ||= r.canConvert;
    }
    done += group.length;
    onProgress(done, files.length);
  }
  return result;
}

async function uploadPicture(png: Blob): Promise<string> {
  const res = await apiRaw('/api/media?use=slide', { method: 'POST', body: png, headers: { 'content-type': 'image/png' } });
  if (!res.ok) throw new Error('upload');
  return ((await res.json()) as { url: string }).url;
}

/**
 * Draw the presentation's pages into pictures and save it. When drawing is
 * not possible (no LibreOffice on the host), the slides read from the file
 * are saved as they are; returns false when there is nothing to save.
 */
export async function finishPresentation(view: ItemView, onProgress: (text: string) => void): Promise<Presentation | null> {
  const pres = view.presentation!;
  let slides: PresentationSlide[] = pres.slides;
  if (view.render) {
    const res = await apiRaw(`/api/import/render/${view.render}`);
    if (res.ok) {
      onProgress('…');
      const { renderPdf } = await import('../lib/pdf');
      const pages = await renderPdf(await res.arrayBuffer(), (n, total) => onProgress(`${n}/${total}`));
      const drawn: PresentationSlide[] = [];
      for (let i = 0; i < pages.length; i++) {
        const page = pages[i]!;
        const url = await uploadPicture(page.png);
        // Keep the text and notes read from PowerPoint when the pages line up.
        const native = pres.slides.length === pages.length ? pres.slides[i] : undefined;
        drawn.push({
          id: native?.id ?? newId(),
          image: url,
          lines: native?.lines.length ? native.lines : page.lines,
          ...(native?.notes ? { notes: native.notes } : {}),
          ...(native?.label ? { label: native.label } : {}),
        });
      }
      slides = drawn;
      if (pages[0]) pres.aspect = Math.round(pages[0].aspect * 100) / 100;
    } else if (!pres.slides.length) {
      return null;
    }
  }
  if (!slides.length) return null;
  return api<Presentation>(`/api/presentations/${pres.id}`, { method: 'PUT', body: JSON.stringify({ ...pres, slides }) });
}

export async function saveSong(song: Song): Promise<Song> {
  return api<Song>(`/api/songs/${song.id}`, { method: 'PUT', body: JSON.stringify(song) });
}

type Entry = { isFile: boolean; isDirectory: boolean; name: string; file?: (cb: (f: File) => void, err: (e: unknown) => void) => void; createReader?: () => { readEntries: (cb: (e: Entry[]) => void, err: (e: unknown) => void) => void } };

/** Files from a drop, including whole folders (a FreeShow "Shows" folder, a ProPresenter library). */
export async function filesFromDrop(dt: DataTransfer): Promise<File[]> {
  const entries: Entry[] = [];
  for (const item of Array.from(dt.items ?? [])) {
    const e = (item as DataTransferItem & { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry?.();
    if (e) entries.push(e);
  }
  if (!entries.length) return Array.from(dt.files ?? []);
  const out: File[] = [];
  const walk = async (e: Entry, depth: number): Promise<void> => {
    if (out.length > 5000 || depth > 6 || e.name.startsWith('.')) return;
    if (e.isFile && e.file) {
      out.push(await new Promise<File>((res, rej) => e.file!(res, rej)));
    } else if (e.isDirectory && e.createReader) {
      const reader = e.createReader();
      for (;;) {
        const batch = await new Promise<Entry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const c of batch) await walk(c, depth + 1);
      }
    }
  };
  for (const e of entries) await walk(e, 0);
  return out;
}
