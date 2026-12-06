import { newId, type Plan, type PlanItem } from '@hosanna/core';
import { app, api } from './store.svelte';

/** Append an item to the loaded service plan (operators can do this mid-service). */
export async function addToPlan(item: Omit<PlanItem, 'id'>): Promise<boolean> {
  const planId = app.live?.plan?.id;
  if (!planId) {
    app.notify(app.t('live.noPlan'));
    return false;
  }
  const plan = await api<Plan>(`/api/plans/${planId}`);
  plan.items.push({ ...item, id: newId() });
  await api(`/api/plans/${planId}`, { method: 'PUT', body: JSON.stringify({ ...plan, expectedVersion: plan.version }) });
  app.notify(app.t('plan.added', { title: item.title }));
  return true;
}
