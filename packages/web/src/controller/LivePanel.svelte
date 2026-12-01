<script lang="ts">
  import type { Plan } from '@hosanna/core';
  import { app, api } from './store.svelte';

  type PlanSummary = Pick<Plan, 'id' | 'name' | 'date' | 'version'>;
  let plans = $state<PlanSummary[]>([]);
  let choosing = $state(false);
  let editing = $state(false);
  let newName = $state('');

  const live = $derived(app.live?.live);
  const plan = $derived(app.live?.plan);

  async function loadPlans() {
    plans = await api<PlanSummary[]>('/api/plans').catch(() => []);
  }

  $effect(() => {
    void app.libraryVersion.plans;
    if (app.token) loadPlans();
  });

  async function choose(id: string) {
    await app.send({ type: 'plan.load', planId: id });
    choosing = false;
  }

  async function createPlan() {
    const p = await api<Plan>('/api/plans', { method: 'POST', body: JSON.stringify({ name: newName }) });
    newName = '';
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

  const typeIcon: Record<string, string> = { song: '♪', scripture: '✝', announcement: 'ⓘ', custom: '▭', header: '', media: '▣', countdown: '⏱', presentation: '▤' };

  // Group slides by section occurrence so a song reads Verse 1 | Chorus | ...
  const groups = $derived.by(() => {
    const out: Array<{ label: string; slides: Array<{ index: number; preview: string }> }> = [];
    live?.slides.forEach((s, index) => {
      const last = out[out.length - 1];
      if (!last || (live.slides[index - 1]?.groupIndex ?? -1) !== s.groupIndex) {
        out.push({ label: app.label(s.labelKey, s.labelNumber), slides: [] });
      }
      out[out.length - 1]!.slides.push({ index, preview: s.preview });
    });
    return out;
  });
</script>

<div class="live">
  {#if !plan || choosing}
    <h2>{app.t('live.choosePlan')}</h2>
    <div class="stack">
      {#each plans as p (p.id)}
        <button class="plan" onclick={() => choose(p.id)}>{p.name}</button>
      {/each}
      <form class="row" onsubmit={(e) => { e.preventDefault(); createPlan(); }}>
        <input class="grow" bind:value={newName} placeholder={app.t('plan.namePlaceholder')} />
        <button type="submit">{app.t('plan.new')}</button>
      </form>
      {#if plan}<button class="ghost" onclick={() => (choosing = false)}>{app.t('common.cancel')}</button>{/if}
    </div>
  {:else}
    <div class="row head">
      <button class="ghost grow plan-title" onclick={() => (choosing = true)}>
        <strong>{plan.name}</strong> <span class="muted">· {app.t('plan.itemCount', { count: plan.items.filter((i) => i.type !== 'header').length })} ▾</span>
      </button>
      <button class="ghost" class:on={editing} onclick={() => (editing = !editing)} aria-pressed={editing}>✎</button>
    </div>

    {#if plan.items.length === 0}
      <p class="empty">{app.t('plan.empty')}</p>
    {/if}

    <ol class="items">
      {#each plan.items as item, i (item.id)}
        {#if item.type === 'header'}
          <li class="header">{item.title}
            {#if editing}<span class="edit"><button onclick={() => move(i, -1)} aria-label={app.t('plan.moveUp')}>↑</button><button onclick={() => move(i, 1)} aria-label={app.t('plan.moveDown')}>↓</button><button onclick={() => remove(i)} aria-label={app.t('plan.remove')}>✕</button></span>{/if}
          </li>
        {:else}
          <li class="item" class:is-live={live?.itemId === item.id} class:is-next={app.live?.preview.itemId === item.id}>
            <button class="item-btn" onclick={() => app.send({ type: 'item.go', itemId: item.id })}>
              <span class="ticon" aria-hidden="true">{typeIcon[item.type]}</span>
              <span class="grow title">{item.title}</span>
              <span class="sr-only">{app.t(`item.${item.type}`)}</span>
            </button>
            {#if editing}<span class="edit"><button onclick={() => move(i, -1)} aria-label={app.t('plan.moveUp')}>↑</button><button onclick={() => move(i, 1)} aria-label={app.t('plan.moveDown')}>↓</button><button onclick={() => remove(i)} aria-label={app.t('plan.remove')}>✕</button></span>{/if}
          </li>
        {/if}
      {/each}
    </ol>
  {/if}

  {#if live?.itemId}
    <h3 class="now">{live.itemTitle}</h3>
    <div class="slides">
      {#each groups as g, gi (gi)}
        {#if g.label}<div class="glabel">{g.label}</div>{/if}
        {#each g.slides as s (s.index)}
          <button class="slide" class:current={s.index === live.slideIndex} onclick={() => app.send({ type: 'slide.go', index: s.index })}>
            <span class="num">{s.index + 1}</span>{s.preview}
          </button>
        {/each}
      {/each}
    </div>
  {:else if plan}
    <p class="muted center">{app.t('live.nothingLive')}</p>
  {/if}
</div>

<style>
  h2, h3 { margin: 4px 0 12px; font-size: 18px; }
  .plan { width: 100%; text-align: left; }
  .head { margin-bottom: 6px; }
  .plan-title { text-align: left; padding-left: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .items { list-style: none; margin: 0 0 12px; padding: 0; }
  .header { color: var(--accent); font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; padding: 12px 4px 4px; display: flex; justify-content: space-between; align-items: center; }
  .item { display: flex; gap: 6px; margin-bottom: 6px; }
  .item-btn { flex: 1; display: flex; gap: 10px; align-items: center; text-align: left; min-width: 0; }
  .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ticon { width: 20px; text-align: center; color: var(--muted); }
  .is-live .item-btn { border-color: var(--live); box-shadow: inset 4px 0 0 var(--live); }
  .is-next .item-btn { border-style: dashed; }
  .edit { display: inline-flex; gap: 4px; }
  .edit button { padding: 0 12px; }
  .on { color: var(--accent); border-color: var(--accent); }
  .now { border-top: 1px solid var(--line); padding-top: 12px; }
  .slides { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
  .glabel { grid-column: 1 / -1; font-size: 13px; color: var(--accent); margin-top: 6px; }
  .slide { min-height: 76px; text-align: left; padding: 8px 10px; font-size: 14px; line-height: 1.3; display: block; overflow: hidden; }
  .slide .num { display: block; font-size: 11px; color: var(--muted); }
  .slide.current { border: 2px solid var(--live); background: #3a1c1f; }
  .center { text-align: center; }
</style>
