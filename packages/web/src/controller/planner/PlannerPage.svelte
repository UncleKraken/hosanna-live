<script lang="ts">
  /**
   * The service planner. Left: saved services and templates. Middle: the
   * running order with times, dragged into place. Right: the part picked.
   * Every change saves by itself; nothing here touches the screen.
   */
  import { newId, planSchedule, type Plan, type PlanItem } from '@hosanna/core';
  import { app, api, ApiError } from '../store.svelte';
  import Icon from '../shared/Icon.svelte';
  import { hint } from '../shared/hint';
  import { ITEM_ICONS } from '../shared/sections';
  import AddItem from './AddItem.svelte';
  import ItemInspector from './ItemInspector.svelte';
  import {
    BUILTIN_TEMPLATES,
    createPlan,
    formatDuration,
    isoDate,
    longDate,
    nextSunday,
    planAsText,
    runPlan,
    savePlan,
    type PlanSummary,
    type Step,
  } from './plans';

  let plans = $state<PlanSummary[]>([]);
  let plan = $state<Plan | null>(null);
  let selectedId = $state<string | null>(null);
  let adding = $state(false);
  /** Where "Add" puts things: after this item, or at the end. */
  let addAfter = $state<string | null>(null);
  let saveState = $state<'saved' | 'saving' | 'error'>('saved');
  let menuOpen = $state(false);
  let confirmDelete = $state(false);
  /** Items the host already has, so their slides can be asked for. */
  let savedIds = $state<Set<string>>(new Set());

  // ---- the list of services ---------------------------------------------
  $effect(() => {
    void app.libraryVersion.plans;
    api<PlanSummary[]>('/api/plans').then((p) => (plans = p)).catch(() => {});
  });

  const today = isoDate(new Date());
  const services = $derived(plans.filter((p) => !p.isTemplate));
  const upcoming = $derived(services.filter((p) => !p.date || p.date >= today).sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999')));
  const past = $derived(services.filter((p) => p.date && p.date < today).sort((a, b) => b.date!.localeCompare(a.date!)));
  const savedTemplates = $derived(plans.filter((p) => p.isTemplate));
  let showPast = $state(false);

  // Open the service asked for, else the one loaded live, else the next one.
  $effect(() => {
    const want = app.plannerPlanId ?? app.live?.plan?.id ?? upcoming[0]?.id ?? null;
    if (want && want !== plan?.id) open(want);
  });

  async function open(id: string) {
    await flush();
    try {
      const p = await api<Plan>(`/api/plans/${id}`);
      plan = p;
      savedIds = new Set(p.items.map((i) => i.id));
      app.plannerPlanId = id;
      selectedId = p.items[0]?.id ?? null;
      adding = p.items.length === 0;
      confirmDelete = false;
    } catch {
      if (app.plannerPlanId === id) app.plannerPlanId = null;
    }
  }

  // Someone else (another computer, the Live screen) changed this service: take their version.
  $effect(() => {
    void app.libraryVersion.plans;
    const id = plan?.id;
    if (!id || dirty || saving) return;
    api<Plan>(`/api/plans/${id}`)
      .then((p) => {
        if (plan?.id === p.id && p.version > plan.version && !dirty && !saving) {
          plan = p;
          savedIds = new Set(p.items.map((i) => i.id));
        }
      })
      .catch(() => {});
  });

  // ---- saving -----------------------------------------------------------
  let dirty = false;
  let saving = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  function change(fn: (p: Plan) => void) {
    if (!plan) return;
    fn(plan);
    dirty = true;
    saveState = 'saving';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 600);
  }

  async function flush() {
    clearTimeout(saveTimer);
    if (!plan || !dirty || saving) return;
    saving = true;
    dirty = false;
    const snapshot = $state.snapshot(plan) as Plan;
    try {
      const saved = await savePlan(snapshot);
      if (plan?.id === saved.id) {
        plan.version = saved.version;
        savedIds = new Set(saved.items.map((i) => i.id));
      }
      saveState = dirty ? 'saving' : 'saved';
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && plan?.id === snapshot.id) {
        // Changed elsewhere at the same time: keep theirs, tell the operator.
        plan = await api<Plan>(`/api/plans/${snapshot.id}`);
        savedIds = new Set(plan.items.map((i) => i.id));
        app.notify(app.t('planner.conflict'));
        saveState = 'saved';
      } else {
        dirty = true;
        saveState = 'error';
      }
    } finally {
      saving = false;
    }
    if (dirty) saveTimer = setTimeout(flush, 600);
  }

  $effect(() => () => void flush());

  // ---- items ------------------------------------------------------------
  const schedule = $derived(plan ? planSchedule(plan.items, plan.startTime) : { rows: [], total: 0 });
  const selected = $derived(plan?.items.find((i) => i.id === selectedId) ?? null);
  const isLoaded = $derived(!!plan && app.live?.plan?.id === plan.id);
  const liveItemId = $derived(isLoaded ? app.live?.live.itemId : null);

  function addStep(step: Step) {
    const item = { ...step, id: newId() } as PlanItem;
    change((p) => {
      const at = addAfter ? p.items.findIndex((i) => i.id === addAfter) : -1;
      if (at >= 0) p.items.splice(at + 1, 0, item);
      else p.items.push(item);
    });
    addAfter = item.id;
    selectedId = item.id;
    app.notify(app.t('plan.added', { title: item.title || app.t(`item.${item.type}`) }));
  }

  function removeItem(id: string) {
    if (!plan) return;
    const idx = plan.items.findIndex((i) => i.id === id);
    change((p) => void p.items.splice(idx, 1));
    selectedId = plan.items[Math.min(idx, plan.items.length - 1)]?.id ?? null;
    if (addAfter === id) addAfter = null;
  }

  function duplicateItem(id: string) {
    if (!plan) return;
    const idx = plan.items.findIndex((i) => i.id === id);
    const copy = { ...$state.snapshot(plan.items[idx]!), id: newId() } as PlanItem;
    change((p) => void p.items.splice(idx + 1, 0, copy));
    selectedId = copy.id;
  }

  function moveItem(from: number, to: number) {
    if (!plan || from === to || to < 0 || to >= plan.items.length) return;
    change((p) => {
      const [it] = p.items.splice(from, 1);
      p.items.splice(to, 0, it!);
    });
  }

  function updateItem(id: string, fn: (i: PlanItem) => void) {
    change((p) => {
      const it = p.items.find((i) => i.id === id);
      if (it) fn(it);
    });
  }

  // ---- drag to reorder (mouse, pen and touch alike) ---------------------
  let rowEls = $state<HTMLElement[]>([]);
  let dragFrom = $state<number | null>(null);
  let dropAt = $state<number | null>(null);

  function startDrag(e: PointerEvent, i: number) {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragFrom = i;
    dropAt = i;
  }
  function moveDrag(e: PointerEvent) {
    if (dragFrom === null) return;
    const n = plan?.items.length ?? 0;
    let at = n;
    for (let i = 0; i < n; i++) {
      const r = rowEls[i]?.getBoundingClientRect();
      if (r && e.clientY < r.top + r.height / 2) {
        at = i;
        break;
      }
    }
    dropAt = at;
  }
  function endDrag() {
    if (dragFrom !== null && dropAt !== null) moveItem(dragFrom, dropAt > dragFrom ? dropAt - 1 : dropAt);
    dragFrom = null;
    dropAt = null;
  }

  function onKey(e: KeyboardEvent) {
    if (!plan || !selected) return;
    if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
    const idx = plan.items.findIndex((i) => i.id === selected.id);
    if (e.key === 'Escape' && adding) adding = false;
    else if (e.altKey && e.key === 'ArrowUp') moveItem(idx, idx - 1);
    else if (e.altKey && e.key === 'ArrowDown') moveItem(idx, idx + 1);
    else if (e.key === 'ArrowUp' && idx > 0) selectedId = plan.items[idx - 1]!.id;
    else if (e.key === 'ArrowDown' && idx < plan.items.length - 1) selectedId = plan.items[idx + 1]!.id;
    else if (e.key === 'Delete') removeItem(selected.id);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  // ---- whole services ---------------------------------------------------
  async function newService() {
    await flush();
    const date = nextSunday();
    const p = await createPlan({ name: app.t('planner.serviceName', { date: longDate(date) }), date, startTime: '10:00' }).catch(() => null);
    if (p) await open(p.id);
  }

  async function fromBuiltin(t: (typeof BUILTIN_TEMPLATES)[number]) {
    await flush();
    const date = nextSunday();
    const p = await createPlan({ name: `${app.t(`templates.${t.id}`)} · ${longDate(date)}`, date, startTime: t.startTime, items: t.items() }).catch(() => null);
    if (p) await open(p.id);
  }

  async function fromSaved(id: string, name: string) {
    await flush();
    const date = nextSunday();
    const p = await createPlan({ name: `${name} · ${longDate(date)}`, date, fromTemplate: id }).catch(() => null);
    if (p) await open(p.id);
  }

  async function copyService() {
    if (!plan) return;
    await flush();
    menuOpen = false;
    const p = await createPlan({ name: app.t('planner.copyName', { name: plan.name }), date: plan.date, fromTemplate: plan.id }).catch(() => null);
    if (p) await open(p.id);
  }

  async function saveAsTemplate() {
    if (!plan) return;
    await flush();
    menuOpen = false;
    const p = await createPlan({ name: plan.name.replace(/ · .*$/, ''), fromTemplate: plan.id, isTemplate: true }).catch(() => null);
    if (p) app.notify(app.t('planner.templateSaved', { name: p.name }));
  }

  async function deleteService() {
    if (!plan) return;
    const id = plan.id;
    clearTimeout(saveTimer);
    dirty = false;
    await api(`/api/plans/${id}`, { method: 'DELETE' }).catch(() => {});
    if (app.live?.plan?.id === id) await app.send({ type: 'plan.unload' });
    plan = null;
    app.plannerPlanId = null;
    confirmDelete = false;
    menuOpen = false;
  }

  async function copyText() {
    if (!plan) return;
    menuOpen = false;
    try {
      await navigator.clipboard.writeText(planAsText(plan));
      app.notify(app.t('planner.copied'));
    } catch {
      app.notify(app.t('common.error'));
    }
  }

  async function run() {
    if (!plan) return;
    await flush();
    await runPlan(plan.id);
  }

  const typeLabel = (i: PlanItem) => app.t(`item.${i.type}`);
  const sub = (i: PlanItem) => (i.type === 'presentation' ? app.t('planner.sermonSlides') : typeLabel(i));
</script>

<svelte:window onkeydown={onKey} onbeforeunload={() => void flush()} />

<div class="planner">
  <!-- Saved services and templates -->
  <aside class="list">
    <button class="primary new" onclick={newService} use:hint={app.t('planner.newHint')}><Icon name="plus" size={16} />{app.t('plan.new')}</button>

    <div class="group">
      <span class="eyebrow">{app.t('planner.upcoming')}</span>
      {#each upcoming as p (p.id)}
        <button class="svc" class:on={plan?.id === p.id} onclick={() => open(p.id)}>
          <strong>{p.name}</strong>
          <small>{p.date ? longDate(p.date) : app.t('planner.noDate')}{#if app.live?.plan?.id === p.id}<span class="loaded">· {app.t('planner.loaded')}</span>{/if}</small>
        </button>
      {:else}
        <p class="muted small">{app.t('planner.noServices')}</p>
      {/each}
    </div>

    {#if past.length}
      <div class="group">
        <button class="eyebrow toggle" onclick={() => (showPast = !showPast)} aria-expanded={showPast}>
          <Icon name={showPast ? 'down' : 'right'} size={14} />{app.t('planner.past', { count: past.length })}
        </button>
        {#if showPast}
          {#each past as p (p.id)}
            <button class="svc" class:on={plan?.id === p.id} onclick={() => open(p.id)}><strong>{p.name}</strong><small>{longDate(p.date)}</small></button>
          {/each}
        {/if}
      </div>
    {/if}

    <div class="group">
      <span class="eyebrow">{app.t('planner.templates')}</span>
      {#each savedTemplates as tpl (tpl.id)}
        <div class="tpl-row">
          <button class="svc tpl" onclick={() => fromSaved(tpl.id, tpl.name)} use:hint={app.t('planner.useTemplateHint')}><Icon name="plus" size={14} /><strong>{tpl.name}</strong></button>
          <button class="tpl-edit" class:on={plan?.id === tpl.id} onclick={() => open(tpl.id)} use:hint={app.t('planner.editTemplateHint')}><Icon name="edit" size={14} /></button>
        </div>
      {/each}
      {#each BUILTIN_TEMPLATES as tpl (tpl.id)}
        <button class="svc tpl" onclick={() => fromBuiltin(tpl)} use:hint={app.t('planner.useTemplateHint')}><Icon name="plus" size={14} /><strong>{app.t(`templates.${tpl.id}`)}</strong></button>
      {/each}
    </div>
  </aside>

  <!-- The running order -->
  <main class="order">
    {#if plan}
      <header class="plan-head">
        <div class="names">
          {#if plan.isTemplate}<span class="tpl-badge">{app.t('planner.templateBadge')}</span>{/if}
          <input class="plan-name" value={plan.name} aria-label={app.t('plan.namePlaceholder')}
            oninput={(e) => change((p) => void (p.name = (e.target as HTMLInputElement).value))} />
          <div class="when">
            {#if !plan.isTemplate}
              <label use:hint={app.t('planner.dateHint')}><Icon name="calendar" size={14} /><input type="date" value={plan.date ?? ''}
                onchange={(e) => change((p) => { const v = (e.target as HTMLInputElement).value; if (v) p.date = v; else delete p.date; })} /></label>
            {/if}
            <label use:hint={app.t('planner.startHint')}><Icon name="timer" size={14} /><input type="time" value={plan.startTime ?? ''}
              onchange={(e) => change((p) => { const v = (e.target as HTMLInputElement).value; if (v) p.startTime = v; else delete p.startTime; })} /></label>
            <span class="total" use:hint={app.t('planner.totalHint')}>{app.t('planner.totalLength', { time: formatDuration(schedule.total) })}</span>
            <span class="save {saveState}">{app.t(`planner.${saveState}`)}</span>
          </div>
        </div>
        <div class="head-actions">
          <div class="menu-wrap">
            <button class="icon-btn" onclick={() => (menuOpen = !menuOpen)} aria-expanded={menuOpen} use:hint={app.t('planner.moreHint')}><Icon name="menu" /></button>
            {#if menuOpen}
              <div class="menu" role="menu">
                <button role="menuitem" onclick={copyText}>{app.t('planner.copyText')}</button>
                <button role="menuitem" onclick={copyService}>{app.t('planner.copyService')}</button>
                {#if !plan.isTemplate}<button role="menuitem" onclick={saveAsTemplate}>{app.t('planner.saveTemplate')}</button>{/if}
                {#if confirmDelete}
                  <button role="menuitem" class="danger-text" onclick={deleteService}>{app.t('planner.confirmDelete')}</button>
                {:else}
                  <button role="menuitem" class="danger-text" onclick={() => (confirmDelete = true)}>{app.t(plan.isTemplate ? 'planner.deleteTemplate' : 'planner.deleteService')}</button>
                {/if}
              </div>
            {/if}
          </div>
          {#if !plan.isTemplate}
            <button class="primary run" onclick={run} disabled={!plan.items.some((i) => i.type !== 'header')}
              use:hint={{ title: app.t('planner.run'), text: app.t('planner.runHint') }}><Icon name="play" size={15} />{isLoaded ? app.t('planner.goLive') : app.t('planner.run')}</button>
          {/if}
        </div>
      </header>

      <textarea class="plan-notes" rows="1" value={plan.notes ?? ''} placeholder={app.t('planner.planNotes')}
        oninput={(e) => change((p) => { const v = (e.target as HTMLTextAreaElement).value; if (v) p.notes = v; else delete p.notes; })}></textarea>

      <ol class="rows" onpointermove={moveDrag} onpointerup={endDrag} onpointercancel={endDrag}>
        {#each plan.items as item, i (item.id)}
          {@const row = schedule.rows[i]}
          <li bind:this={rowEls[i]} class:header={item.type === 'header'} class:selected={selectedId === item.id} class:dragging={dragFrom === i}
            class:drop-before={dropAt === i && dragFrom !== null && dragFrom !== i && dragFrom !== i - 1}
            class:is-live={liveItemId === item.id}>
            <button class="handle" onpointerdown={(e) => startDrag(e, i)} use:hint={{ text: app.t('planner.dragHint'), key: 'Alt+↑/↓' }} aria-label={app.t('planner.dragHint')}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>
            </button>
            <button class="row-main" onclick={() => { selectedId = item.id; addAfter = item.id; }}>
              {#if item.type === 'header'}
                <span class="h-title">{item.title}</span>
                <span class="h-len">{row && row.minutes ? formatDuration(row.minutes) : ''}</span>
              {:else}
                <span class="time">{row?.clock ?? `+${Math.round(row?.offset ?? 0)}′`}</span>
                <span class="ticon"><Icon name={item.type === 'presentation' ? 'podium' : item.type === 'media' && item.media?.mediaType === 'video' ? 'video' : (ITEM_ICONS[item.type] ?? 'text')} size={18} /></span>
                <span class="what">
                  <strong>{item.title || typeLabel(item)}</strong>
                  <small>{sub(item)}{#if item.notes}<span class="note"> · {item.notes}</span>{/if}</small>
                </span>
                {#if liveItemId === item.id}<span class="live-tag">LIVE</span>{/if}
                <span class="len">{app.t('planner.minutesShort', { count: Math.round((row?.minutes ?? 0) * 10) / 10 })}</span>
              {/if}
            </button>
          </li>
        {/each}
        {#if dragFrom !== null && dropAt === plan.items.length}<li class="drop-end" aria-hidden="true"></li>{/if}
      </ol>

      {#if adding}
        <AddItem onadd={addStep} onclose={() => (adding = false)} />
      {:else}
        <button class="add" onclick={() => (adding = true)} use:hint={app.t('planner.addHint')}>
          <Icon name="plus" size={18} />{addAfter && plan.items.some((i) => i.id === addAfter) ? app.t('planner.addAfter', { title: plan.items.find((i) => i.id === addAfter)!.title }) : app.t('plan.addSomething')}
        </button>
      {/if}
    {:else}
      <div class="empty-state">
        <div class="big-icon"><Icon name="header" size={28} /></div>
        <h2>{app.t('planner.emptyTitle')}</h2>
        <p class="muted">{app.t('planner.emptyHelp')}</p>
        <button class="primary" onclick={newService}><Icon name="plus" size={16} />{app.t('plan.new')}</button>
      </div>
    {/if}
  </main>

  <!-- The selected part -->
  <aside class="detail">
    {#if plan && selected}
      <ItemInspector {plan} item={selected} saved={savedIds.has(selected.id)}
        onchange={(fn) => updateItem(selected.id, fn)}
        onremove={() => removeItem(selected.id)}
        onduplicate={() => duplicateItem(selected.id)} />
    {:else if plan}
      <p class="muted small pad">{app.t('planner.pickItem')}</p>
    {/if}
  </aside>
</div>

<style>
  .planner { height: 100%; display: grid; grid-template-columns: 250px minmax(0, 1fr) 330px; }
  .list, .detail { min-height: 0; overflow-y: auto; background: var(--bg-2); }
  .list { border-right: 1px solid var(--line); padding: 12px 10px; display: flex; flex-direction: column; gap: 16px; }
  .detail { border-left: 1px solid var(--line); padding: 16px; }
  .new { min-height: 44px; }
  .group { display: flex; flex-direction: column; gap: 2px; }
  .group > .eyebrow { padding: 0 6px 4px; }
  .toggle { min-height: 30px; justify-content: flex-start; gap: 4px; padding: 0 4px; border: 0; background: transparent; }
  .svc { min-height: 48px; flex-direction: column; align-items: flex-start; justify-content: center; gap: 1px; padding: 6px 10px; text-align: left; background: transparent; border-color: transparent; width: 100%; }
  .svc:hover { background: var(--panel-2); }
  .svc.on { background: var(--accent-soft); border-color: var(--accent); }
  .svc strong { font-size: 13.5px; font-weight: 600; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .svc small { font-size: 12px; color: var(--muted); }
  .loaded { color: var(--live); margin-left: 4px; font-weight: 600; }
  .tpl { flex-direction: row; justify-content: flex-start; align-items: center; gap: 8px; min-height: 40px; color: var(--muted); }
  .tpl strong { color: var(--text); font-weight: 500; }
  .tpl-row { display: flex; gap: 2px; }
  .tpl-row .tpl { flex: 1; min-width: 0; }
  .tpl-edit { min-height: 40px; width: 36px; padding: 0; background: transparent; border-color: transparent; color: var(--muted); }
  .tpl-edit.on { color: var(--accent); }
  .small { font-size: 13px; margin: 4px 6px; }
  .pad { padding: 8px 0; }

  .order { min-height: 0; overflow-y: auto; padding: 18px 26px 40px; display: flex; flex-direction: column; gap: 12px; }
  .plan-head { display: flex; align-items: flex-start; gap: 14px; }
  .names { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  .plan-name { font-size: 22px; font-weight: 600; border-color: transparent; background: transparent; padding: 4px 8px; margin-left: -8px; }
  .plan-name:hover, .plan-name:focus { border-color: var(--line-2); background: var(--bg); }
  .when { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 13px; color: var(--muted); }
  .when label { display: inline-flex; align-items: center; gap: 6px; }
  .when input { min-height: 34px; padding: 2px 8px; width: auto; }
  .total { font-weight: 600; color: var(--text); }
  .save { font-size: 12px; }
  .save.saving { color: var(--muted); }
  .save.saved { color: var(--ok); }
  .save.error { color: var(--live); font-weight: 600; }
  .tpl-badge { align-self: flex-start; font-size: 11px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: var(--chord); border: 1px solid currentColor; border-radius: 4px; padding: 1px 6px; }
  .head-actions { display: flex; align-items: center; gap: 8px; }
  .run { min-height: 44px; padding: 0 18px; }
  .icon-btn { min-height: 44px; width: 44px; padding: 0; background: transparent; }
  .menu-wrap { position: relative; }
  .menu { position: absolute; right: 0; top: calc(100% + 4px); z-index: 20; min-width: 230px; display: flex; flex-direction: column; padding: 4px; background: var(--panel); border: 1px solid var(--line-2); border-radius: 10px; box-shadow: var(--shadow); }
  .menu button { justify-content: flex-start; min-height: 40px; border: 0; background: transparent; font-size: 13.5px; }
  .menu button:hover { background: var(--panel-2); }
  .danger-text { color: var(--live); }
  .plan-notes { min-height: 38px; font-size: 13.5px; resize: vertical; }

  .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .rows li { display: flex; align-items: stretch; gap: 2px; border-radius: 10px; position: relative; }
  .rows li.drop-before::before, .drop-end { content: ''; position: absolute; left: 0; right: 0; top: -3px; height: 3px; border-radius: 2px; background: var(--accent); }
  .drop-end { position: relative; top: 0; }
  .rows li.dragging { opacity: 0.45; }
  .handle { flex: none; width: 30px; min-height: 52px; padding: 0; border: 0; background: transparent; color: var(--muted); cursor: grab; touch-action: none; opacity: 0.5; }
  .rows li:hover .handle, .rows li.selected .handle { opacity: 1; }
  .row-main { flex: 1; min-width: 0; min-height: 56px; justify-content: flex-start; gap: 12px; padding: 6px 14px; text-align: left; background: var(--panel); border-color: var(--line); border-radius: 10px; }
  .row-main:hover { border-color: var(--line-2); }
  .selected .row-main { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
  .is-live .row-main { border-color: var(--live); background: var(--live-soft); }
  .time { flex: none; width: 46px; font-variant-numeric: tabular-nums; font-size: 13.5px; font-weight: 600; color: var(--muted); }
  .ticon { flex: none; color: var(--accent); display: flex; }
  .what { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .what strong { font-size: 15px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .what small { font-size: 12.5px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .note { font-style: italic; }
  .len { flex: none; font-size: 12.5px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .live-tag { font-size: 10px; font-weight: 800; color: #fff; background: var(--live); border-radius: 4px; padding: 1px 6px; }
  .header .row-main { min-height: 40px; background: transparent; border-color: transparent; margin-top: 10px; padding-left: 4px; }
  .header.selected .row-main { border-color: var(--accent); }
  .h-title { flex: 1; font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--accent); }
  :global([data-theme='light']) .h-title { color: var(--chord); }
  .h-len { font-size: 12px; color: var(--muted); }
  .header .handle { min-height: 40px; margin-top: 10px; }
  .add { min-height: 52px; border-style: dashed; background: transparent; color: var(--muted); font-size: 14px; margin-left: 32px; }
  .add:hover { color: var(--text); border-color: var(--accent); }
  .empty-state { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 8px; }
  .empty-state h2 { margin: 8px 0 0; font-size: 18px; font-weight: 600; }
  .empty-state p { margin: 0 0 8px; max-width: 420px; }
  .big-icon { width: 64px; height: 64px; border-radius: 50%; display: grid; place-items: center; background: var(--panel); border: 1px solid var(--line); color: var(--accent); }

  @media (max-width: 1180px) {
    .planner { grid-template-columns: 220px minmax(0, 1fr) 290px; }
  }
  @media (max-width: 960px) {
    .planner { display: flex; flex-direction: column; overflow-y: auto; }
    .list, .order, .detail { overflow: visible; flex: none; }
    .order { order: 1; padding: 14px; }
    .detail { order: 2; border: 0; }
    .list { order: 3; border: 0; }
    .plan-head { flex-direction: column; }
    .head-actions { align-self: stretch; }
    .run { flex: 1; }
  }
</style>
