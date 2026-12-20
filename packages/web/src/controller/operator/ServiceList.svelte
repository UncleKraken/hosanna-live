<script lang="ts">
  import Icon from '../shared/Icon.svelte';
  import { hint } from '../shared/hint';
  /** The service order. Live mode: tap to put on screen. Prepare: select, reorder, remove. */
  import type { Plan } from '@hosanna/core';
  import { app, api } from '../store.svelte';
  import { ITEM_ICONS } from '../shared/sections';
  import { planSchedule } from '@hosanna/core';
  import { openPlanner } from '../planner/plans';

  let {
    editable = false,
    selectedId = null,
    onselect,
  }: { editable?: boolean; selectedId?: string | null; onselect?: (id: string) => void } = $props();

  type PlanSummary = Pick<Plan, 'id' | 'name' | 'date' | 'version'>;
  let plans = $state<PlanSummary[]>([]);
  let newName = $state('');
  let creating = $state(false);

  const plan = $derived(app.live?.plan);
  const live = $derived(app.live?.live);
  const schedule = $derived(plan ? planSchedule(plan.items, plan.startTime) : null);
  /** Items before the one on screen are done (Live only). */
  const liveIndex = $derived(plan && live?.itemId ? plan.items.findIndex((i) => i.id === live.itemId) : -1);

  $effect(() => {
    void app.libraryVersion.plans;
    if (app.token) api<PlanSummary[]>('/api/plans').then((p) => (plans = p)).catch(() => {});
  });

  async function choose(id: string) {
    if (id) await app.send({ type: 'plan.load', planId: id });
  }

  async function createPlan() {
    const p = await api<Plan>('/api/plans', { method: 'POST', body: JSON.stringify({ name: newName }) });
    newName = '';
    creating = false;
    await choose(p.id);
  }

  async function editPlan(change: (p: Plan) => void) {
    if (!plan) return;
    const full = await api<Plan>(`/api/plans/${plan.id}`);
    change(full);
    await api(`/api/plans/${plan.id}`, { method: 'PUT', body: JSON.stringify({ ...full, expectedVersion: full.version }) }).catch(() =>
      app.notify(app.t('common.error')),
    );
  }

  const move = (i: number, d: number) =>
    editPlan((p) => {
      const j = i + d;
      if (j < 0 || j >= p.items.length) return;
      [p.items[i], p.items[j]] = [p.items[j]!, p.items[i]!];
    });
  const remove = (i: number) => editPlan((p) => void p.items.splice(i, 1));

  function activate(id: string) {
    if (editable) onselect?.(id);
    else app.send({ type: 'item.go', itemId: id });
    // Arrow keys and clickers should move slides, not focus.
    (document.activeElement as HTMLElement | null)?.blur();
  }
</script>

<div class="service">
  <div class="head">
    <span class="eyebrow">{app.t('live.service')}</span>
    <span class="head-btns">
      {#if editable}<button class="mini" onclick={() => (creating = !creating)} use:hint={app.t('plan.newHint')}>+ {app.t('plan.new')}</button>{/if}
      <button class="mini" onclick={() => openPlanner(plan?.id)} use:hint={app.t('planner.openHint')}><Icon name="edit" size={14} />{app.t('planner.open')}</button>
    </span>
  </div>
  <select class="plan-select" value={plan?.id ?? ''} onchange={(e) => choose((e.target as HTMLSelectElement).value)} aria-label={app.t('live.choosePlan')}>
    {#if !plan}<option value="">{app.t('live.choosePlan')}</option>{/if}
    {#each plans as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
  </select>
  {#if creating}
    <form class="row new" onsubmit={(e) => { e.preventDefault(); createPlan(); }}>
      <input class="grow" bind:value={newName} placeholder={app.t('plan.namePlaceholder')} />
      <button class="primary" type="submit">{app.t('common.add')}</button>
    </form>
  {/if}

  {#if plan && plan.items.length === 0}<p class="empty small">{app.t('plan.empty')}</p>{/if}
  {#if plan}
    <button class="add" onclick={() => (app.panel = 'songs')} use:hint={app.t('plan.addHint')}><Icon name="plus" size={16} />{app.t('plan.addSomething')}</button>
  {/if}
  <ol class="items">
    {#each plan?.items ?? [] as item, i (item.id)}
      {#if item.type === 'header'}
        <li class="header">
          <span class="grow">{item.title}</span>
          {#if editable}<span class="edit"><button onclick={() => move(i, -1)} use:hint={app.t('plan.moveUp')}><Icon name="up" size={16} /></button><button onclick={() => move(i, 1)} use:hint={app.t('plan.moveDown')}><Icon name="down" size={16} /></button><button onclick={() => remove(i)} use:hint={app.t('plan.removeHint')}><Icon name="close" size={16} /></button></span>{/if}
        </li>
      {:else}
        <li class="item" class:is-live={live?.itemId === item.id} class:is-selected={editable && selectedId === item.id} class:done={!editable && liveIndex > i}>
          <button class="item-btn" onclick={() => activate(item.id)} use:hint={editable ? app.t('plan.selectHint') : app.t('plan.showHint')}>
            {#if !editable && schedule?.rows[i]?.clock}<span class="clock">{schedule.rows[i]!.clock}</span>{/if}
            <span class="ticon"><Icon name={!editable && liveIndex > i ? 'check' : item.mediaType === 'video' ? 'video' : item.mediaType === 'audio' ? 'music' : item.loopSec ? 'loop' : (ITEM_ICONS[item.type] ?? 'text')} size={16} /></span>
            <span class="grow title">{item.title || app.t(`item.${item.type}`)}</span>
            {#if live?.itemId === item.id}<span class="live-tag">LIVE</span>{/if}
          </button>
          {#if editable}<span class="edit"><button onclick={() => move(i, -1)} use:hint={app.t('plan.moveUp')}><Icon name="up" size={16} /></button><button onclick={() => move(i, 1)} use:hint={app.t('plan.moveDown')}><Icon name="down" size={16} /></button><button onclick={() => remove(i)} use:hint={app.t('plan.removeHint')}><Icon name="close" size={16} /></button></span>{/if}
        </li>
      {/if}
    {/each}
  </ol>
</div>

<style>
  .service { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
  .head { display: flex; align-items: center; justify-content: space-between; padding: 0 4px; }
  .mini { min-height: 32px; padding: 0 10px; font-size: 13px; }
  .plan-select { min-height: 42px; font-size: 15px; font-weight: 600; padding: 6px 12px; }
  .new input { min-height: 42px; font-size: 15px; }
  .small { padding: 16px 8px; font-size: 14px; }
  .items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
  .header { display: flex; align-items: center; color: var(--accent); font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; padding: 12px 8px 2px; }
  :global([data-theme='light']) .header { color: var(--chord); }
  .item { display: flex; gap: 4px; }
  .item-btn {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding: 0 10px;
    text-align: left;
    background: transparent;
    border: 1px solid transparent;
    border-radius: 9px;
    font-size: 15px;
  }
  .item-btn:hover { background: var(--panel-2); }
  .is-selected .item-btn { background: var(--panel-2); border-color: #6b8cff; }
  .is-live .item-btn { background: var(--live-soft); border-color: var(--live); }
  .ticon { width: 18px; text-align: center; color: var(--muted); }
  .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .live-tag { font-size: 10px; font-weight: 800; color: #fff; background: var(--live); border-radius: 4px; padding: 1px 6px; }
  .edit { display: inline-flex; gap: 2px; }
  .edit button { min-height: 44px; width: 34px; padding: 0; background: transparent; border-color: transparent; color: var(--muted); }
  .edit button:hover { color: var(--text); background: var(--panel-2); }
  .grow { flex: 1; min-width: 0; }
  .head-btns { display: inline-flex; gap: 4px; }
  .mini :global(.icon) { color: var(--muted); }
  .clock { flex: none; font-size: 11.5px; font-variant-numeric: tabular-nums; color: var(--muted); width: 38px; }
  .done .item-btn { opacity: 0.55; }
  .done .ticon { color: var(--ok); }
  .add { order: 10; margin-top: 6px; min-height: 38px; border-style: dashed; background: transparent; color: var(--muted); font-size: 13px; }
  .add:hover { color: var(--text); border-color: var(--accent); }
</style>
