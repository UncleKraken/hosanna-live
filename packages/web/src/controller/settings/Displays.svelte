<script lang="ts">
  /** Settings › Screens: which physical screen shows the audience and the stage. */
  import { onMount } from 'svelte';
  import { app } from '../store.svelte';
  import { hint } from '../shared/hint';
  import Icon from '../shared/Icon.svelte';
  import { displaysApi, type DisplaysInfo } from './displays';

  let info = $state<DisplaysInfo | null>(null);
  const refresh = async () => (info = await displaysApi.get());
  onMount(() => {
    refresh();
    const t = setInterval(refresh, 4000); // screens get plugged in during setup
    return () => clearInterval(t);
  });

  async function assign(role: 'audience' | 'stage', value: string) {
    info = await displaysApi.assign(role, value);
  }

  const roles = ['audience', 'stage'] as const;
  const live = (role: string) => info?.outputs.find((o) => o.role === role);
</script>

<section class="card">
  <div class="head">
    <h3>{app.t('settings.screens')}</h3>
    {#if info?.canIdentify}<button onclick={() => displaysApi.identify()} use:hint={app.t('settings.identifyHint')}><Icon name="monitor" size={16} />{app.t('settings.identify')}</button>{/if}
  </div>
  {#if !info}
    <p class="muted small">{app.t('common.loading')}</p>
  {:else if !info.available}
    <p class="muted small">{app.t('settings.screensBrowserOnly')}</p>
  {:else}
    <div class="map">
      {#each info.displays as d, i (d.id)}
        {@const isAud = info.assignments.audience === d.id || (info.assignments.audience === 'auto' && !d.primary && info.displays.filter((x) => !x.primary)[0]?.id === d.id)}
        {@const isStage = info.assignments.stage === d.id}
        <div class="disp" class:aud={isAud} class:stage={isStage}>
          <span class="pic">{i + 1}</span>
          <strong>{d.name}</strong>
          <small>{d.width}×{d.height} · {d.primary ? app.t('settings.controlScreen') : isAud ? app.t('top.audience') : isStage ? app.t('top.stage') : app.t('welcome.notUsed')}</small>
        </div>
      {/each}
    </div>
    {#each roles as role (role)}
      <div class="field">
        <span class="lbl"><strong>{app.t(`settings.role.${role}`)}</strong><small class="muted">{live(role) ? app.t('settings.showingAt', { w: live(role)!.width, h: live(role)!.height }) : app.t('settings.notShowing')}</small></span>
        <select value={info.assignments[role]} onchange={(e) => assign(role, (e.target as HTMLSelectElement).value)} aria-label={app.t(`settings.role.${role}`)}>
          <option value="auto">{app.t('settings.assign.auto')}</option>
          {#each info.displays as d, i (d.id)}
            <option value={d.id}>{app.t('settings.displayN', { n: i + 1 })} · {d.name}{d.primary ? ` (${app.t('settings.controlScreen')})` : ''}</option>
          {/each}
          <option value="window">{app.t('settings.assign.window')}</option>
          <option value="off">{app.t('settings.assign.off')}</option>
        </select>
      </div>
    {/each}
    <div class="field">
      <span class="lbl"><strong>{app.t('settings.singleScreen')}</strong><small class="muted">{app.t('settings.singleScreenHelp')}</small></span>
      <button onclick={() => displaysApi.singleScreen()} use:hint={{ text: app.t('settings.singleScreenHelp'), key: 'F5' }}>{app.t('settings.singleScreenBtn')}</button>
    </div>
  {/if}
</section>

<style>
  .head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; }
  h3 { margin: 0; font-size: 16px; }
  .head button { min-height: 32px; font-size: 13px; }
  .small { font-size: 13px; margin: 0; }
  .map { display: flex; gap: 14px; flex-wrap: wrap; padding: 16px; border-radius: 10px; background: var(--bg); border: 1px solid var(--line); margin-bottom: 8px; justify-content: center; }
  .disp { display: flex; flex-direction: column; align-items: center; gap: 2px; text-align: center; min-width: 140px; }
  .pic { width: 150px; aspect-ratio: 16 / 9; border-radius: 6px; border: 2px solid var(--line-2); background: var(--panel-2); display: grid; place-items: center; font-size: 26px; font-weight: 700; color: var(--muted); margin-bottom: 6px; }
  .disp.aud .pic { border-color: var(--accent); background: linear-gradient(160deg, #1c2b40, #0c121c); color: #fff; }
  .disp.stage .pic { border-color: var(--chord); background: #000; color: var(--chord); }
  .disp small { color: var(--muted); font-size: 12px; }
  .field { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 12px 0; border-top: 1px solid var(--line); }
  .lbl { display: flex; flex-direction: column; gap: 1px; }
  .lbl small { font-size: 12.5px; }
  select { max-width: 52%; }
</style>
