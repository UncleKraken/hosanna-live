import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { UsageLog } from '../src/usage.js';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'hl-usage-'));
  dirs.push(d);
  return d;
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('UsageLog', () => {
  it('counts a song once per service moment and keeps the log on disk', () => {
    const dir = tmp();
    const log = new UsageLog(dir);
    const day = 86_400_000;
    expect(log.record({ at: 1_000, songId: 'a', title: 'Way Maker', ccli: '7115744' })).toBe(true);
    expect(log.record({ at: 1_000 + 10 * 60_000, songId: 'a', title: 'Way Maker' })).toBe(false); // same service
    log.record({ at: 7 * day, songId: 'a', title: 'Way Maker' });
    log.record({ at: 7 * day + 5, songId: 'b', title: 'Mirësia e Zotit' });

    const again = new UsageLog(dir);
    const rows = again.report(0, 30 * day);
    expect(rows.map((r) => [r.title, r.count, r.ccli])).toEqual([
      ['Way Maker', 2, '7115744'],
      ['Mirësia e Zotit', 1, undefined],
    ]);
    expect(again.report(2 * day, 30 * day).map((r) => r.count)).toEqual([1, 1]);
  });
});
