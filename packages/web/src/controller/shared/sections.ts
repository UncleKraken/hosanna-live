/** Song part colours and grouping, shared by the operator and the remotes. */
import type { PlanItemType, SlideSummary } from '@hosanna/core';

const KIND_COLORS: Record<string, string> = {
  verse: '#2f62c9',
  prechorus: '#7d4bc2',
  chorus: '#b5462d',
  bridge: '#1f8a80',
  tag: '#2d7a4f',
  ending: '#2d7a4f',
  outro: '#2d7a4f',
  intro: '#4f5b70',
  other: '#4f5b70',
};

export const TYPE_COLORS: Partial<Record<PlanItemType, string>> = {
  scripture: '#8a6d1f',
  countdown: '#4f5b70',
  announcement: '#3b4a63',
  custom: '#3b4a63',
};

export function kindOf(labelKey?: string): string | undefined {
  return labelKey?.startsWith('section.') ? labelKey.slice(8) : undefined;
}

export function colorFor(labelKey: string | undefined, itemType?: PlanItemType | null): string {
  const kind = kindOf(labelKey);
  if (kind) return KIND_COLORS[kind] ?? KIND_COLORS.other!;
  return (itemType && TYPE_COLORS[itemType]) || '#3b4a63';
}

export interface SlideGroup {
  groupIndex: number;
  label: string;
  color: string;
  /** Index of the group's first slide. */
  first: number;
  count: number;
}

/** One entry per song part occurrence: Verse 1, Chorus, Verse 2, Chorus... */
export function groupSlides(
  slides: SlideSummary[],
  label: (key?: string, n?: number) => string,
  itemType?: PlanItemType | null,
): SlideGroup[] {
  const out: SlideGroup[] = [];
  slides.forEach((s, i) => {
    const last = out[out.length - 1];
    if (last && last.groupIndex === s.groupIndex) {
      last.count++;
      return;
    }
    out.push({
      groupIndex: s.groupIndex,
      label: label(s.labelKey, s.labelNumber) || String(out.length + 1),
      color: colorFor(s.labelKey, itemType),
      first: i,
      count: 1,
    });
  });
  return out;
}

import type { IconName } from './Icon.svelte';

export const ITEM_ICONS: Record<string, IconName> = {
  song: 'song',
  scripture: 'bible',
  announcement: 'info',
  custom: 'text',
  header: 'header',
  media: 'image',
  countdown: 'timer',
  presentation: 'slides',
};
