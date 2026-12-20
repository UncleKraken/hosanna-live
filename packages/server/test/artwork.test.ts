import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { asbEntries, entryToSong } from '@hosanna/core';
import { ArtworkStore, artworkStem } from '../src/artwork.js';

const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2, 3]);
let dir = "";
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

describe('song pictures', () => {
  it('keeps the site picture and recording on the song', () => {
    const [e] = asbEntries([{ id: 7, title: 'Kënga', lyrics_piano: '[V1]\nRresht', thumb_url: 'https://example.org/a.jpeg', youtube: 'https://www.youtube.com/watch?v=x' }]);
    const song = entryToSong(e!).song;
    expect(song.artwork).toBe('https://example.org/a.jpeg');
    expect(song.youtube).toBe('https://www.youtube.com/watch?v=x');
  });

  it('stores a copy named after the address, by what the bytes are', async () => {
    dir = mkdtempSync(join(tmpdir(), 'hosanna-art-'));
    const calls: string[] = [];
    const fake = (async (url: string) => {
      calls.push(url);
      if (url.endsWith('bad')) return new Response('<html>', { headers: { 'content-type': 'text/html' } });
      return new Response(WEBP, { headers: { 'content-type': 'image/jpeg' } });
    }) as unknown as typeof fetch;
    const store = new ArtworkStore(dir, fake);
    const url = 'https://example.org/a.jpeg';
    expect(await store.fetchMissing([url, url, 'https://example.org/bad', 'http://insecure/x', undefined])).toBe(1);
    expect(store.file(url)).toBe(`${artworkStem(url)}.webp`);
    expect(store.file('https://example.org/bad')).toBeUndefined();
    expect(await store.fetchMissing([url, 'https://example.org/bad'])).toBe(0);
    expect(calls).toEqual([url, 'https://example.org/bad']);
  });
});
