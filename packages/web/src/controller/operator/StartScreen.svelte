<script lang="ts">
  /**
   * What a first-timer sees instead of an empty screen: big picture cards for
   * each kind of thing to show, ready-made services, and saved ones.
   */
  import { newId, type Plan, type PlanItem } from '@hosanna/core';
  import { app, api, type SidePanelId } from '../store.svelte';
  import Icon, { type IconName } from '../shared/Icon.svelte';
  import { hint } from '../shared/hint';

  type PlanSummary = Pick<Plan, 'id' | 'name' | 'date' | 'version'>;
  let saved = $state<PlanSummary[]>([]);
  let busy = $state(false);

  $effect(() => {
    void app.libraryVersion.plans;
    api<PlanSummary[]>('/api/plans').then((p) => (saved = p)).catch(() => {});
  });

  const cards: Array<{ id: string; panel: SidePanelId; icon: IconName; from: string; to: string }> = [
    { id: 'song', panel: 'songs', icon: 'song', from: '#2a58b8', to: '#14233f' },
    { id: 'bible', panel: 'bible', icon: 'bible', from: '#8a5a1e', to: '#2a1c0c' },
    { id: 'text', panel: 'text', icon: 'text', from: '#6a43b8', to: '#1d1336' },
    { id: 'countdown', panel: 'timers', icon: 'timer', from: '#b8434d', to: '#3a1216' },
    { id: 'import', panel: 'import', icon: 'upload', from: '#3a4250', to: '#15181e' },
  ];

  type Step = Omit<PlanItem, 'id'>;
  const h = (key: string): Step => ({ type: 'header', title: app.t(key) });
  const templates: Array<{ id: string; items: () => Step[] }> = [
    {
      id: 'sunday',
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
      items: () => [
        { type: 'countdown', title: app.t('templates.startsIn'), durationSec: 600 },
        h('templates.worship'),
        { type: 'announcement', title: app.t('templates.announcements'), text: app.t('templates.announcements') },
        h('templates.word'),
      ],
    },
    {
      id: 'prayer',
      items: () => [h('templates.worship'), h('templates.word'), h('templates.prayerTime')],
    },
  ];

  function todayName(): string {
    return app.t('templates.serviceOn', { date: new Date().toLocaleDateString(app.locale, { day: 'numeric', month: 'long' }) });
  }

  /** Make sure a service is open, creating today's if needed. */
  async function ensurePlan(name = todayName(), items: Step[] = []): Promise<boolean> {
    if (app.live?.plan && items.length === 0) return true;
    busy = true;
    try {
      const plan = await api<Plan>('/api/plans', { method: 'POST', body: JSON.stringify({ name }) });
      if (items.length) {
        plan.items = items.map((i) => ({ ...i, id: newId() }) as PlanItem);
        await api(`/api/plans/${plan.id}`, { method: 'PUT', body: JSON.stringify({ ...plan, expectedVersion: plan.version }) });
      }
      const r = await app.send({ type: 'plan.load', planId: plan.id });
      return r.ok;
    } catch {
      app.notify(app.t('common.error'));
      return false;
    } finally {
      busy = false;
    }
  }

  async function pick(panel: SidePanelId) {
    if (await ensurePlan()) app.panel = panel;
  }

  async function useTemplate(t: (typeof templates)[number]) {
    if (await ensurePlan(`${app.t(`templates.${t.id}`)} · ${new Date().toLocaleDateString(app.locale, { day: 'numeric', month: 'short' })}`, t.items())) {
      app.mode = 'prepare';
      app.panel = 'songs';
    }
  }
</script>

<div class="start" aria-busy={busy}>
  <header>
    <h1>{app.t('start.title')}</h1>
    <p class="muted">{app.t('start.help')}</p>
  </header>

  <div class="cards">
    {#each cards as c (c.id)}
      <button class="card-btn" onclick={() => pick(c.panel)} disabled={busy} use:hint={app.t(`start.${c.id}Hint`)}>
        <span class="art" style="background: linear-gradient(150deg, {c.from}, {c.to})"><Icon name={c.icon} size={38} /></span>
        <span class="txt"><strong>{app.t(`start.${c.id}`)}</strong><small>{app.t(`start.${c.id}Help`)}</small></span>
      </button>
    {/each}
  </div>

  <section>
    <h2>{app.t('start.templates')} <span class="muted">{app.t('start.templatesHelp')}</span></h2>
    <div class="templates">
      {#each templates as t (t.id)}
        <button onclick={() => useTemplate(t)} disabled={busy} use:hint={app.t('start.templateHint')}>
          <strong>{app.t(`templates.${t.id}`)}</strong>
          <small>{t.items().map((i) => i.title).join(' · ')}</small>
        </button>
      {/each}
    </div>
  </section>

  {#if saved.length && !app.live?.plan}
    <section>
      <h2>{app.t('start.saved')}</h2>
      <div class="saved">
        {#each saved.slice(0, 6) as p (p.id)}
          <button onclick={() => app.send({ type: 'plan.load', planId: p.id })}><Icon name="header" size={16} />{p.name}</button>
        {/each}
      </div>
    </section>
  {/if}
</div>

<style>
  .start { flex: 1; overflow-y: auto; padding: 28px 32px; display: flex; flex-direction: column; gap: 26px; }
  h1 { margin: 0; font-size: 24px; font-weight: 600; }
  header p { margin: 4px 0 0; max-width: 620px; }
  h2 { margin: 0 0 10px; font-size: 15px; font-weight: 600; }
  h2 .muted { font-weight: 400; font-size: 13px; margin-left: 8px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px; }
  .card-btn { padding: 0; min-height: 0; flex-direction: column; align-items: stretch; gap: 0; overflow: hidden; text-align: left; background: var(--panel); border-radius: 12px; }
  .card-btn:hover { border-color: var(--accent); }
  .art { height: 78px; display: grid; place-items: center; color: #fff; }
  .txt { padding: 12px 14px 14px; display: flex; flex-direction: column; gap: 2px; }
  .txt strong { font-size: 15px; font-weight: 600; }
  .txt small { color: var(--muted); font-size: 12.5px; line-height: 1.4; }
  .templates { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; }
  .templates button, .saved button { min-height: 64px; flex-direction: column; align-items: flex-start; justify-content: center; gap: 2px; text-align: left; background: var(--panel); padding: 10px 14px; }
  .templates small { color: var(--muted); font-size: 12px; }
  .saved { display: flex; flex-wrap: wrap; gap: 8px; }
  .saved button { min-height: 44px; flex-direction: row; align-items: center; gap: 8px; }
</style>
