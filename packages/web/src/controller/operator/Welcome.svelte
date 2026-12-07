<script lang="ts">
  /** First launch on the church computer: language, screens, first service. */
  import type { Plan } from '@hosanna/core';
  import { LOCALES } from '@hosanna/i18n';
  import { app, api } from '../store.svelte';
  import Icon from '../shared/Icon.svelte';
  import { hint } from '../shared/hint';
  import { displaysApi, type DisplaysInfo } from '../settings/displays';

  let step = $state(1);
  let info = $state<DisplaysInfo | null>(null);
  let plans = $state<Array<Pick<Plan, 'id' | 'name'>>>([]);
  /** The seeded demo is the oldest plan. */
  const sample = $derived(plans.find((p) => p.name === 'Demo service') ?? plans[plans.length - 1]);

  $effect(() => {
    if (step === 2 && !info) displaysApi.get().then((d) => (info = d));
    if (step === 3) api<Array<Pick<Plan, 'id' | 'name'>>>('/api/plans').then((p) => (plans = p)).catch(() => {});
  });

  const audienceId = $derived.by(() => {
    if (!info) return '';
    const a = info.assignments.audience;
    if (a === 'auto') return info.displays.find((d) => !d.primary)?.id ?? '';
    return a;
  });

  async function chooseAudience(id: string) {
    info = await displaysApi.assign('audience', id);
  }

  async function finish(then?: () => void | Promise<unknown>) {
    await then?.();
    await app.saveSetup({ done: true, hints: true });
  }

  const steps = ['language', 'screens', 'first'] as const;
</script>

<div class="welcome">
  <aside class="rail">
    <div class="brand"><span class="logo"><Icon name="logo" size={28} /></span>Hosanna Live</div>
    <div>
      <h2>{app.t('welcome.title')}</h2>
      <p class="muted">{app.t('welcome.help')}</p>
    </div>
    <ol>
      {#each steps as s, i (s)}
        <li class:on={step === i + 1} class:done={step > i + 1}>
          <span class="n">{#if step > i + 1}<Icon name="check" size={14} />{:else}{i + 1}{/if}</span>
          <span><strong>{app.t(`welcome.step.${s}`)}</strong><small>{app.t(`welcome.step.${s}Help`)}</small></span>
        </li>
      {/each}
    </ol>
    <div class="ppt">
      <strong>{app.t('welcome.pptTitle')}</strong>
      <span>{app.t('welcome.ppt')}</span>
    </div>
  </aside>

  <main>
    <div class="eyebrow step-of">{app.t('welcome.stepOf', { n: step, total: 3 })}</div>

    {#if step === 1}
      <h1>{app.t('welcome.languageTitle')}</h1>
      <p class="muted lead">{app.t('welcome.languageHelp')}</p>
      <div class="choices langs">
        {#each Object.entries(LOCALES) as [code, l] (code)}
          <button class="choice" lang={code} aria-pressed={app.locale === code} onclick={() => app.setLocale(code)}>
            <strong>{l.name}</strong>
            {#if l.englishName !== l.name}<small class="muted">{l.englishName}</small>{/if}
          </button>
        {/each}
      </div>
    {:else if step === 2}
      <h1>{app.t('welcome.screensTitle')}</h1>
      {#if !info}
        <p class="muted lead">{app.t('common.loading')}</p>
      {:else if !info.available}
        <p class="muted lead">{app.t('welcome.screensBrowser')}</p>
        <code class="url">{location.origin}/output/main</code>
      {:else}
        <p class="muted lead">{info.displays.length > 1 ? app.t('welcome.screensHelp', { count: info.displays.length }) : app.t('welcome.oneScreenHelp')}</p>
        <div class="screens">
          {#each info.displays as d, i (d.id)}
            <button class="screen" aria-pressed={audienceId === d.id && !d.primary} onclick={() => chooseAudience(d.id)} disabled={d.primary && info.displays.length > 1}
              use:hint={d.primary ? app.t('welcome.controlScreenHint') : app.t('welcome.audienceScreenHint')}>
              <span class="pic" class:aud={audienceId === d.id && !d.primary}>{i + 1}</span>
              <strong>{app.t('settings.displayN', { n: i + 1 })} · {d.name}</strong>
              <small>{d.width}×{d.height}{d.primary ? ` · ${app.t('welcome.thisScreen')}` : ''}</small>
              <span class="tag" class:aud={audienceId === d.id && !d.primary}>{d.primary ? app.t('welcome.controlScreen') : audienceId === d.id ? app.t('welcome.audienceScreen') : app.t('welcome.notUsed')}</span>
            </button>
          {/each}
        </div>
        <div class="row actions">
          {#if info.canIdentify}<button onclick={() => displaysApi.identify()} use:hint={app.t('settings.identifyHint')}><Icon name="monitor" size={16} />{app.t('settings.identify')}</button>{/if}
        </div>
        <div class="note"><Icon name="info" size={18} /><span>{app.t('welcome.singleScreenNote')}</span></div>
      {/if}
    {:else}
      <h1>{app.t('welcome.firstTitle')}</h1>
      <p class="muted lead">{app.t('welcome.firstHelp')}</p>
      <div class="first">
        {#if sample}
          <button onclick={() => finish(() => app.send({ type: 'plan.load', planId: sample.id }))}>
            <strong>{app.t('welcome.openSample')}</strong><small>{app.t('welcome.openSampleHelp', { name: sample.name })}</small>
          </button>
        {/if}
        <button onclick={() => finish(() => { app.panel = 'import'; })}>
          <strong>{app.t('welcome.import')}</strong><small>{app.t('welcome.importHelp')}</small>
        </button>
        <button onclick={() => finish(async () => { await app.send({ type: 'plan.unload' }); })}>
          <strong>{app.t('welcome.empty')}</strong><small>{app.t('welcome.emptyHelp')}</small>
        </button>
      </div>
    {/if}

    <footer>
      {#if step > 1}<button class="ghost" onclick={() => step--}>{app.t('common.back')}</button>{/if}
      <span class="grow"></span>
      <button class="ghost" onclick={() => finish()}>{app.t('welcome.skip')}</button>
      {#if step < 3}<button class="primary" onclick={() => step++}>{app.t('common.continue')}</button>{/if}
    </footer>
  </main>
</div>

<style>
  .welcome { height: 100%; display: flex; background: var(--bg); }
  .rail { width: 320px; flex: none; background: var(--bg-2); border-right: 1px solid var(--line); padding: 32px 28px; display: flex; flex-direction: column; gap: 26px; overflow-y: auto; }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 600; font-size: 16px; }
  .logo { color: var(--accent); display: flex; }
  .rail h2 { margin: 0 0 6px; font-size: 21px; font-weight: 600; }
  .rail p { margin: 0; }
  ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  li { display: flex; gap: 12px; align-items: center; padding: 10px 12px; border-radius: 8px; }
  li.on { background: var(--panel-2); }
  li strong { display: block; font-weight: 500; }
  li.on strong { font-weight: 600; }
  li small { display: block; font-size: 12px; color: var(--muted); }
  .n { width: 26px; height: 26px; flex: none; border-radius: 50%; border: 1px solid var(--line-2); color: var(--muted); display: grid; place-items: center; font-size: 12px; font-weight: 700; }
  li.on .n { background: var(--accent); border-color: var(--accent); color: #fff; }
  li.done .n { background: var(--ok); border-color: var(--ok); color: #0b0d10; }
  .ppt { margin-top: auto; padding: 14px; border: 1px solid var(--line); border-radius: 10px; font-size: 13px; color: var(--muted); display: flex; flex-direction: column; gap: 4px; }
  .ppt strong { color: var(--text); }
  main { flex: 1; min-width: 0; padding: 44px 56px 28px; display: flex; flex-direction: column; gap: 18px; overflow-y: auto; }
  .step-of { color: var(--accent); }
  h1 { margin: -8px 0 0; font-size: 28px; font-weight: 600; }
  .lead { margin: -6px 0 6px; max-width: 640px; font-size: 15px; }
  .choices { display: flex; gap: 14px; flex-wrap: wrap; }
  .choice { min-width: 200px; min-height: 80px; font-size: 18px; background: var(--panel); }
  .langs { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); max-width: 760px; }
  .langs .choice { min-width: 0; min-height: 64px; flex-direction: column; gap: 2px; }
  .langs small { font-size: 12px; font-weight: 400; }
  .choice[aria-pressed='true'], .screen[aria-pressed='true'] { border: 2px solid var(--accent); background: var(--accent-soft); }
  .screens { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 16px; max-width: 900px; }
  .screen { flex-direction: column; align-items: flex-start; gap: 6px; padding: 16px; min-height: 0; text-align: left; background: var(--panel); border-radius: 12px; }
  .screen:disabled { opacity: 1; cursor: default; }
  .pic { width: 100%; aspect-ratio: 16 / 9; border-radius: 6px; border: 5px solid var(--line-2); background: var(--panel-2); display: grid; place-items: center; font-size: 34px; font-weight: 700; color: var(--muted); }
  .pic.aud { background: linear-gradient(160deg, #1c2b40, #0c121c); color: #fff; }
  .screen small { color: var(--muted); }
  .tag { font-size: 12px; padding: 2px 9px; border-radius: 5px; background: var(--panel-2); color: var(--muted); }
  .tag.aud { background: var(--accent); color: #fff; font-weight: 600; }
  .url { padding: 10px 14px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; align-self: flex-start; }
  .note { display: flex; gap: 12px; align-items: flex-start; padding: 14px 16px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg-2); max-width: 760px; font-size: 13px; color: var(--muted); }
  .note :global(.icon) { color: var(--accent); margin-top: 1px; }
  .first { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; max-width: 900px; }
  .first button { flex-direction: column; align-items: flex-start; gap: 4px; padding: 18px; min-height: 120px; text-align: left; background: var(--panel); border-radius: 12px; justify-content: flex-start; }
  .first button:hover { border-color: var(--accent); }
  .first strong { font-size: 16px; font-weight: 600; }
  .first small { color: var(--muted); font-size: 13px; line-height: 1.45; }
  footer { margin-top: auto; display: flex; align-items: center; gap: 10px; padding-top: 16px; }
  footer button { min-height: 44px; padding: 0 20px; }
  footer .ghost { border-color: transparent; color: var(--muted); }
  .grow { flex: 1; }
  @media (max-width: 860px) {
    .welcome { flex-direction: column; overflow-y: auto; }
    .rail { width: auto; border-right: 0; padding: 20px; }
    .rail ol, .ppt { display: none; }
    main { padding: 20px; overflow: visible; }
  }
</style>
