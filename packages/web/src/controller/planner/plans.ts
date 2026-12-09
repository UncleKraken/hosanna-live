/**
 * Shared service-plan actions for the planner, the start screen and the
 * service list: ready-made templates, creating, copying and running plans.
 */
import { newId, planSchedule, formatClock, type Plan, type PlanItem } from '@hosanna/core';
import { app, api } from '../store.svelte';

export type PlanSummary = Pick<Plan, 'id' | 'name' | 'date' | 'version' | 'isTemplate' | 'updatedAt'>;
export type Step = Omit<PlanItem, 'id'>;

export interface BuiltinTemplate {
  id: 'sunday' | 'youth' | 'prayer';
  startTime: string;
  items: () => Step[];
}

const h = (key: string): Step => ({ type: 'header', title: app.t(key) });

/** Ready-made services; titles follow the interface language. */
export const BUILTIN_TEMPLATES: BuiltinTemplate[] = [
  {
    id: 'sunday',
    startTime: '10:00',
    items: () => [
      h('templates.beforeService'),
      { type: 'countdown', title: app.t('templates.startsIn'), durationSec: 300 },
      { type: 'announcement', title: app.t('templates.welcome'), text: app.t('templates.welcomeText') },
      h('templates.worship'),
      h('templates.word'),
      h('templates.response'),
    ],
  },
  {
    id: 'youth',
    startTime: '18:00',
    items: () => [
      { type: 'countdown', title: app.t('templates.startsIn'), durationSec: 600 },
      h('templates.worship'),
      { type: 'announcement', title: app.t('templates.announcements'), text: app.t('templates.announcements') },
      h('templates.word'),
    ],
  },
  {
    id: 'prayer',
    startTime: '19:00',
    items: () => [h('templates.worship'), h('templates.word'), h('templates.prayerTime')],
  },
];

/** "2026-12-13" for the coming Sunday (today if it is Sunday). */
export function nextSunday(from = new Date()): string {
  const d = new Date(from);
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return isoDate(d);
}

export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "Sunday 13 December" in the interface language. */
export function longDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(app.locale, { weekday: 'long', day: 'numeric', month: 'long' });
}

export async function savePlan(plan: Plan): Promise<Plan> {
  return api<Plan>(`/api/plans/${plan.id}`, { method: 'PUT', body: JSON.stringify({ ...plan, expectedVersion: plan.version }) });
}

/** Make a new saved service, optionally filled from steps or a saved template. */
export async function createPlan(opts: {
  name: string;
  date?: string;
  startTime?: string;
  items?: Step[];
  fromTemplate?: string;
  isTemplate?: boolean;
}): Promise<Plan> {
  let plan = await api<Plan>('/api/plans', {
    method: 'POST',
    body: JSON.stringify({ name: opts.name, date: opts.date, fromTemplate: opts.fromTemplate, isTemplate: opts.isTemplate }),
  });
  if (opts.items?.length || opts.startTime) {
    plan = await savePlan({
      ...plan,
      ...(opts.startTime ? { startTime: opts.startTime } : {}),
      items: opts.items?.length ? opts.items.map((i) => ({ ...i, id: newId() }) as PlanItem) : plan.items,
    });
  }
  return plan;
}

/** Load a plan on the host and switch to Live, ready for the first Next. */
export async function runPlan(id: string): Promise<boolean> {
  const r = await app.send({ type: 'plan.load', planId: id });
  if (r.ok) {
    app.mode = 'live';
    app.panel = 'service';
  }
  return r.ok;
}

/** Open the planner on one service. */
export function openPlanner(planId?: string | null) {
  if (planId) app.plannerPlanId = planId;
  app.mode = 'plan';
}

/** Plain-text running order, for WhatsApp or email to the team. */
export function planAsText(plan: Plan): string {
  const { rows, total } = planSchedule(plan.items, plan.startTime);
  const lines = [plan.name];
  const when = [longDate(plan.date), plan.startTime].filter(Boolean).join(' · ');
  if (when) lines.push(when);
  lines.push('');
  plan.items.forEach((item, i) => {
    const row = rows[i]!;
    const title = item.title || app.t(`item.${item.type}`);
    if (item.type === 'header') {
      lines.push('', title.toUpperCase());
      return;
    }
    const time = row.clock ?? `+${formatClock(row.offset)}`;
    const extra = item.type === 'scripture' && item.reference && item.reference !== item.title ? ` (${item.reference})` : '';
    lines.push(`${time}  ${title}${extra} · ${app.t(`item.${item.type}`)} · ${app.t('planner.minutesShort', { count: Math.round(row.minutes) })}`);
    if (item.notes) lines.push(`        ${item.notes}`);
  });
  lines.push('', app.t('planner.totalLength', { time: formatDuration(total) }));
  if (plan.notes) lines.push('', plan.notes);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

/** 95 -> "1 h 35 min" / "35 min". */
export function formatDuration(minutes: number): string {
  const m = Math.round(minutes);
  return m >= 60 ? app.t('planner.hoursMinutes', { h: Math.floor(m / 60), m: m % 60 }) : app.t('planner.minutesShort', { count: m });
}
