/**
 * Draw PDF pages into pictures (PNG) in the browser with pdf.js. Used for
 * imported PDFs and for PowerPoint / Keynote files the host converted to PDF,
 * so slides look exactly like the original. Loaded only when needed.
 */

export interface RenderedPage {
  png: Blob;
  /** Text on the page, line by line (for remotes and search). */
  lines: string[];
  aspect: number;
}

/** Long side of the picture; 1920 keeps 1080p projectors sharp. */
const TARGET_WIDTH = 1920;

export async function renderPdf(data: ArrayBuffer, onPage?: (done: number, total: number) => void): Promise<RenderedPage[]> {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
  const pages: RenderedPage[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(4, TARGET_WIDTH / Math.max(base.width, base.height * (16 / 9)));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
      const content = await page.getTextContent();
      const lines: string[] = [];
      let line = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        line += item.str;
        if (item.hasEOL) {
          if (line.trim()) lines.push(line.trim());
          line = '';
        }
      }
      if (line.trim()) lines.push(line.trim());
      pages.push({ png, lines: lines.slice(0, 40), aspect: base.width / base.height });
      page.cleanup();
      onPage?.(n, doc.numPages);
    }
  } finally {
    await doc.destroy();
  }
  return pages;
}
