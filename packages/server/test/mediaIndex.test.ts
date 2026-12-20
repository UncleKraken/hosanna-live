import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mergeMediaIndex } from '../src/media.js';

describe('media index merge (backups and sync)', () => {
  it('brings names from the other computer and keeps names this side already has', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hl-mi-'));
    const here = join(dir, 'here.json');
    const there = join(dir, 'there.json');
    writeFileSync(here, JSON.stringify({ 'a.mp4': { name: 'Welcome (renamed)' } }));
    writeFileSync(there, JSON.stringify({ 'a.mp4': { name: 'Welcome', duration: 30 }, 'b.jpg': { name: 'Picnic' }, '../x': { name: 'bad' } }));
    expect(mergeMediaIndex(here, there)).toBe(true);
    const out = JSON.parse(readFileSync(here, 'utf8'));
    expect(out['a.mp4']).toEqual({ name: 'Welcome (renamed)', duration: 30 });
    expect(out['b.jpg']).toEqual({ name: 'Picnic' });
    expect(out['../x']).toBeUndefined();
    expect(mergeMediaIndex(here, there)).toBe(false);
  });
});
