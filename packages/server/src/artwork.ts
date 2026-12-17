/**
 * Song pictures. A song keeps the address of its picture (song.artwork); the
 * host keeps a copy in data/artwork so lists show it offline and phones on
 * the church network never need the internet. File names come from the
 * address, so any computer that has the song finds or fetches the same file.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MAX_BYTES = 4 * 1024 * 1024;
export const ARTWORK_FILE_RE = /^[0-9a-f]{24}\.(?:jpg|png|webp|gif)$/;

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
export const ARTWORK_TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

/** Stable file stem for an address. */
export function artworkStem(url: string): string {
  return createHash('sha1').update(url).digest('hex').slice(0, 24);
}

export class ArtworkStore {
  private failed = new Set<string>();
  constructor(
    readonly dir: string,
    private fetchFn: typeof fetch = fetch,
  ) {
    mkdirSync(dir, { recursive: true });
  }

  /** The cached file name for an address, if the picture is here. */
  file(url: string | undefined): string | undefined {
    if (!url) return undefined;
    const stem = artworkStem(url);
    for (const ext of Object.values(EXT)) if (existsSync(join(this.dir, `${stem}.${ext}`))) return `${stem}.${ext}`;
    return undefined;
  }

  /** Download the pictures that are not here yet, one at a time. Returns how many arrived. */
  async fetchMissing(urls: Iterable<string | undefined>): Promise<number> {
    let got = 0;
    for (const url of new Set(urls)) {
      if (!url || !/^https:\/\//.test(url) || this.failed.has(url) || this.file(url)) continue;
      try {
        const res = await this.fetchFn(url, { signal: AbortSignal.timeout(20_000) });
        const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim();
        const body = new Uint8Array(await res.arrayBuffer());
        // Sites often say "image/jpeg" for a WebP file: trust the bytes.
        const ext = sniff(body) ?? EXT[type];
        if (!res.ok || !ext || body.byteLength > MAX_BYTES) throw new Error('not a picture');
        writeFileSync(join(this.dir, `${artworkStem(url)}.${ext}`), body);
        got++;
      } catch {
        this.failed.add(url); // try again after a restart
      }
    }
    return got;
  }
}

function sniff(b: Uint8Array): string | undefined {
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif';
  return undefined;
}
