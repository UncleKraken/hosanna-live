/**
 * Song usage: which songs went on the church screen and when, for CCLI
 * reporting and for planning (not singing the same song every week).
 *
 * One JSON line per use in <data>/usage.jsonl. A song counts once per service
 * moment: showing it again within 30 minutes is the same use. Practice mode
 * does not count.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface UsageEntry {
  at: number;
  songId: string;
  title: string;
  ccli?: string;
}

export interface UsageRow {
  songId: string;
  title: string;
  ccli?: string;
  count: number;
  first: number;
  last: number;
}

const SAME_USE_MS = 30 * 60_000;

export class UsageLog {
  private readonly file: string;
  private entries: UsageEntry[] = [];

  constructor(dataDir: string) {
    this.file = join(dataDir, 'usage.jsonl');
    if (existsSync(this.file)) {
      for (const line of readFileSync(this.file, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        try {
          const e = JSON.parse(line) as UsageEntry;
          if (typeof e.at === 'number' && typeof e.songId === 'string') this.entries.push(e);
        } catch {
          /* a half-written last line after a power cut: skip it */
        }
      }
    }
  }

  /** Record that a song went on screen. Returns false when it counts as the same use. */
  record(entry: UsageEntry): boolean {
    let recent: UsageEntry | undefined;
    for (let i = this.entries.length - 1; i >= 0 && !recent; i--) if (this.entries[i]!.songId === entry.songId) recent = this.entries[i];
    if (recent && entry.at - recent.at < SAME_USE_MS) return false;
    this.entries.push(entry);
    appendFileSync(this.file, JSON.stringify(entry) + '\n');
    return true;
  }

  /** Songs used between `from` and `to` (host time, ms), most used first. */
  report(from: number, to: number = Date.now()): UsageRow[] {
    const rows = new Map<string, UsageRow>();
    for (const e of this.entries) {
      if (e.at < from || e.at > to) continue;
      const r = rows.get(e.songId);
      if (r) {
        r.count++;
        r.last = Math.max(r.last, e.at);
        r.first = Math.min(r.first, e.at);
        r.title = e.title;
        if (e.ccli) r.ccli = e.ccli;
      } else rows.set(e.songId, { songId: e.songId, title: e.title, ...(e.ccli ? { ccli: e.ccli } : {}), count: 1, first: e.at, last: e.at });
    }
    return [...rows.values()].sort((a, b) => b.count - a.count || b.last - a.last || a.title.localeCompare(b.title));
  }
}
