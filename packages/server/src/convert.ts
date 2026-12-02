/**
 * Convert office files (PowerPoint, Keynote, OpenDocument) to PDF with
 * LibreOffice, when it is installed on the church computer. The PDF is then
 * drawn page by page, so imported slides look exactly like the original.
 * Without LibreOffice, PowerPoint files are still imported (text, pictures,
 * notes); Keynote users get export instructions.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CANDIDATES = [
  process.env.HOSANNA_SOFFICE,
  'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
  'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
  '/usr/bin/soffice',
  '/usr/local/bin/soffice',
  '/opt/homebrew/bin/soffice',
  '/snap/bin/libreoffice',
];

let found: string | null | undefined;

/** Path of LibreOffice's soffice, or null when it is not installed. */
export function findSoffice(): string | null {
  if (found !== undefined) return found;
  found = CANDIDATES.find((p): p is string => !!p && existsSync(p)) ?? null;
  return found;
}

/** For tests: forget the cached lookup. */
export function resetSofficeLookup(): void {
  found = undefined;
}

let queue: Promise<unknown> = Promise.resolve();

/** Convert to PDF. One conversion at a time (LibreOffice dislikes parallel runs). */
export function convertToPdf(fileName: string, data: Uint8Array, timeoutMs = 180_000): Promise<Uint8Array> {
  const soffice = findSoffice();
  if (!soffice) return Promise.reject(new Error('no-converter'));
  const run = async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hosanna-convert-'));
    try {
      const safe = fileName.replace(/[^\w.\- ]+/g, '_').replace(/^\.+/, '') || 'slides';
      const input = join(dir, safe);
      writeFileSync(input, data);
      await new Promise<void>((resolve, reject) => {
        execFile(
          soffice,
          ['--headless', '--norestore', `-env:UserInstallation=${pathToFileURL(join(dir, 'profile')).href}`, '--convert-to', 'pdf', '--outdir', dir, input],
          { timeout: timeoutMs, windowsHide: true },
          (err) => (err ? reject(err) : resolve()),
        );
      });
      const pdf = readdirSync(dir).find((f) => f.toLowerCase().endsWith('.pdf'));
      if (!pdf) throw new Error('conversion failed');
      return new Uint8Array(readFileSync(join(dir, pdf)));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const p = queue.then(run, run);
  queue = p.catch(() => undefined);
  return p;
}
