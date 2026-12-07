/**
 * Service planning helpers: how long each part of a service takes, when it
 * starts, and the slide for a picture or video item. Pure functions, shared
 * by the host and every controller.
 */
import type { PlanItem, PlanItemType } from './model.js';
import type { Slide } from './slides.js';

/** Typical length in minutes of each kind of item when none was entered. */
export const DEFAULT_MINUTES: Record<PlanItemType, number> = {
  song: 4,
  scripture: 3,
  presentation: 30,
  announcement: 2,
  custom: 2,
  media: 2,
  countdown: 5,
  header: 0,
};

/** Planned minutes of one item: what the planner typed, else the countdown length, else the default. */
export function itemMinutes(item: Pick<PlanItem, 'type' | 'minutes' | 'durationSec'>): number {
  if (typeof item.minutes === 'number' && Number.isFinite(item.minutes) && item.minutes >= 0) return item.minutes;
  if (item.type === 'countdown' && item.durationSec && item.durationSec > 0) return item.durationSec / 60;
  return DEFAULT_MINUTES[item.type] ?? 0;
}

/** "10:30" -> 630; anything else -> undefined. */
export function parseClock(text: string | undefined): number | undefined {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text?.trim() ?? '');
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : undefined;
}

/** 630 -> "10:30" (wraps past midnight). */
export function formatClock(minutes: number): string {
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export interface ScheduleRow {
  id: string;
  /** Minutes from the start of the service. */
  offset: number;
  minutes: number;
  /** Clock time ("10:05") when the service has a start time. */
  clock?: string;
}

/**
 * Running order with start offsets. Section headers take no time; a header's
 * row carries the total length of the section under it in `minutes`.
 */
export function planSchedule(
  items: ReadonlyArray<Pick<PlanItem, 'id' | 'type' | 'minutes' | 'durationSec'>>,
  startTime?: string,
): { rows: ScheduleRow[]; total: number } {
  const start = parseClock(startTime);
  const rows: ScheduleRow[] = [];
  let offset = 0;
  let header: ScheduleRow | null = null;
  for (const item of items) {
    const minutes = item.type === 'header' ? 0 : itemMinutes(item);
    const row: ScheduleRow = { id: item.id, offset, minutes, ...(start !== undefined ? { clock: formatClock(start + offset) } : {}) };
    rows.push(row);
    if (item.type === 'header') header = row;
    else if (header) header.minutes += minutes;
    offset += minutes;
  }
  return { rows, total: offset };
}

const MEDIA_URL = /^\/media\/[A-Za-z0-9._-]+$/;

/** One full-screen slide for a picture or video item. */
export function mediaSlides(item: Pick<PlanItem, 'media' | 'title'>): Slide[] {
  const m = item.media;
  if (!m || !MEDIA_URL.test(m.url)) return [];
  return [
    {
      id: 'media#0.0',
      groupIndex: 0,
      languages: ['und'],
      // Lines are for remotes and search only: the picture is the slide.
      lines: { und: item.title ? [item.title] : [] },
      image: { url: m.url, cover: false, ...(m.mediaType === 'video' ? { video: true } : {}) },
    },
  ];
}
