<script lang="ts">
  /**
   * Settings › Screens › Stage: what the band's screens show by default, and
   * ready-made links for tablets and TVs on the stage.
   */
  import { STAGE_LAYOUTS, type StageLayout } from '@hosanna/core';
  import { app } from '../store.svelte';
  import { hint } from '../shared/hint';

  let { base }: { base: string } = $props();
  const layout = $derived(app.live?.stage?.layout ?? 'lyrics');
  let copied = $state('');

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      copied = url;
      setTimeout(() => (copied = ''), 2000);
    } catch {
      /* the link is on screen to type in */
    }
  }
  const link = (l?: StageLayout) => `${base}/stage${l ? `?layout=${l}` : ''}`;
</script>

<section class="card">
  <h3>{app.t('stageSettings.title')}</h3>
  <p class="muted small">{app.t('stageSettings.help')}</p>
  <div class="layouts" role="radiogroup" aria-label={app.t('stageSettings.default')}>
    {#each STAGE_LAYOUTS as l (l)}
      <button role="radio" aria-checked={layout === l} class:on={layout === l} onclick={() => app.send({ type: 'stage.layout', layout: l })} use:hint={app.t(`stage.layout.${l}Help`)}>
        <span class="pic {l}" aria-hidden="true">
          <span class="topbar"></span>
          {#if l === 'clock'}<span class="big">10:42</span>{:else if l === 'slides'}<span class="s1"></span><span class="s2"></span>{:else}<span class="ln a"></span><span class="ln b"></span>{#if l === 'chords'}<span class="ch"></span>{/if}<span class="nx"></span>{/if}
        </span>
        <strong>{app.t(`stage.layout.${l}`)}</strong>
      </button>
    {/each}
  </div>
  <p class="muted small">{app.t('stageSettings.perScreen')}</p>
  <ul class="links">
    <li><span class="muted">{app.t('stage.layout.auto')}</span><code>{link()}</code><button onclick={() => copy(link())}>{copied === link() ? app.t('stage.copied') : app.t('stage.copyLink')}</button></li>
    {#each STAGE_LAYOUTS as l (l)}
      <li><span class="muted">{app.t(`stage.layout.${l}`)}</span><code>{link(l)}</code><button onclick={() => copy(link(l))}>{copied === link(l) ? app.t('stage.copied') : app.t('stage.copyLink')}</button></li>
    {/each}
  </ul>
</section>

<style>
  h3 { margin: 0 0 4px; font-size: 16px; }
  .small { font-size: 13px; margin: 0 0 10px; }
  .layouts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 12px; }
  .layouts button { flex-direction: column; align-items: stretch; gap: 6px; padding: 8px; min-height: 0; background: transparent; }
  .layouts button.on { border-color: var(--accent); background: var(--accent-soft); }
  .layouts strong { font-size: 13px; font-weight: 600; }
  .pic { position: relative; display: block; aspect-ratio: 16 / 9; border-radius: 5px; background: #000; overflow: hidden; border: 1px solid var(--line-2); }
  .topbar { position: absolute; left: 0; right: 0; top: 0; height: 14%; background: #111419; border-bottom: 1px solid #232831; }
  .topbar::before { content: ''; position: absolute; left: 6%; top: 28%; width: 18%; height: 44%; border-radius: 2px; background: #b5462d; }
  .topbar::after { content: ''; position: absolute; right: 6%; top: 28%; width: 16%; height: 44%; border-radius: 2px; background: #8b93a1; }
  .ln, .nx, .ch, .s1, .s2 { position: absolute; border-radius: 2px; }
  .ln { left: 14%; right: 14%; height: 9%; background: #e8eaee; }
  .ln.a { top: 30%; }
  .ln.b { top: 46%; left: 20%; right: 20%; }
  .chords .ln.a { top: 34%; }
  .chords .ln.b { top: 54%; }
  .ch { left: 14%; top: 24%; width: 46%; height: 6%; background: repeating-linear-gradient(90deg, #f5b83d 0 12%, transparent 12% 30%); }
  .nx { left: 24%; right: 24%; bottom: 9%; height: 7%; background: #5b6372; }
  .s1 { left: 5%; top: 24%; width: 56%; height: 66%; background: linear-gradient(160deg, #1c2b40, #0c121c); border: 1px solid #f0444b; }
  .s2 { right: 5%; top: 24%; width: 30%; height: 34%; background: linear-gradient(160deg, #1c2b40, #0c121c); border: 1px solid #3d8bff; }
  .big { position: absolute; inset: 14% 0 0; display: grid; place-items: center; color: #e8eaee; font-weight: 700; font-size: clamp(12px, 2.2vw, 26px); font-variant-numeric: tabular-nums; }
  .links { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .links li { display: grid; grid-template-columns: 110px minmax(0, 1fr) auto; gap: 10px; align-items: center; font-size: 13px; }
  .links code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: 4px 8px; }
  .links button { min-height: 30px; font-size: 12.5px; padding: 0 10px; }
  @media (max-width: 700px) {
    .layouts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .links li { grid-template-columns: minmax(0, 1fr) auto; }
    .links li span { grid-column: 1 / -1; }
  }
</style>
