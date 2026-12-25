<script lang="ts">
  import Icon from '../shared/Icon.svelte';
  /**
   * Text and background look. Changes are a draft shown in the Prepare
   * preview; nothing reaches the screen until "Use this look on screen".
   */
  import type { Background, Look } from '@hosanna/core';
  import { FONT_STACKS } from '../../lib/renderer';
  import { CHRISTMAS_LOOKS, LOOK_FONTS, SCREEN_SHAPES, isChristmasSeason, withSeasonalLook, type SeasonalLook } from '@hosanna/core';
  import LoopTile from '../shared/LoopTile.svelte';
  import { usual } from '../shared/usualLook.svelte';
  import LoopLibrary from '../shared/LoopLibrary.svelte';
  import { app, api } from '../store.svelte';
  import { hint } from '../shared/hint';

  let {
    look = $bindable(),
    background = $bindable(),
    dirty,
    ondesign = undefined,
  }: { look: Look; background: Background; dirty: boolean; ondesign?: () => void } = $props();

  const fonts: Look['font'][] = [...LOOK_FONTS];
  const colors = ['#ffffff', '#fff4d6', '#f2c14e', '#bfe3ff', '#111111'];
  const solids = ['#000000', '#0b1a2b', '#1a1030', '#10261c', '#2b1a0b'];
  const gradients: Array<[string, string]> = [
    ['#0b1a2b', '#3a1c4a'],
    ['#141e30', '#243b55'],
    ['#200122', '#6f0000'],
    ['#0f2027', '#2c5364'],
    ['#1d4350', '#a43931'],
    ['#232526', '#414345'],
  ];

  const set = (patch: Partial<Look>) => (look = { ...look, ...patch });
  const isBg = (b: Background) => JSON.stringify(b) === JSON.stringify(background);

  // Christmas looks show in season; the way back shows for as long as one is on screen.
  const christmas = isChristmasSeason();
  const isSeasonal = (s: SeasonalLook) => isBg(s.background) && look.font === s.font && look.color === s.color && !look.design;

  function pickSeasonal(s: SeasonalLook) {
    look = withSeasonalLook(look, s);
    background = { ...s.background };
  }
  function backToUsual() {
    const u = $state.snapshot(usual.saved) as { look: Look; background: Background } | null;
    if (!u) return;
    look = { ...u.look, logo: look.logo, screen: look.screen };
    background = u.background;
  }

  async function apply() {
    if (!app.live) return;
    const before = $state.snapshot({ look: app.live.look, background: app.live.layers.background }) as { look: Look; background: Background };
    const after = $state.snapshot(background) as Background;
    // JSON drops undefined, so "no design" has to be said out loud or the old one stays.
    const a = await app.send({ type: 'look.set', look: { ...look, design: look.design ?? null } as unknown as Look });
    const b = await app.send({ type: 'background.set', background: after });
    if (a.ok && b.ok) {
      usual.changed(before, after);
      app.notify(app.t('look.applied'));
    }
  }

  function reset() {
    if (!app.live) return;
    look = { ...app.live.look };
    background = { ...app.live.layers.background };
  }
</script>

<div class="look">
  <h2 class="eyebrow">{app.t('look.title')}</h2>
  {#if christmas || usual.saved}
    <div class="xmas">
      {#if christmas}
        <h3><Icon name="star" size={16} />{app.t('look.christmas')}</h3>
        <div class="x-grid">
          {#each CHRISTMAS_LOOKS as s (s.id)}
            <button class="x-tile" aria-pressed={isSeasonal(s)} aria-label={app.t(`editor.motion.${s.id}`)} onclick={() => pickSeasonal(s)} use:hint={app.t('look.christmasTip')}>
              <LoopTile preset={s.background.preset} />
              <span class="x-name" style="font-family: {FONT_STACKS[s.font]}; color: {s.color}">{app.t(`editor.motion.${s.id}`)}</span>
            </button>
          {/each}
        </div>
      {/if}
      {#if usual.saved}
        <button class="x-back" onclick={backToUsual} use:hint={app.t('look.usualTip')}><Icon name="undo" size={16} />{app.t('look.usual')}</button>
      {/if}
    </div>
  {/if}
  {#if ondesign}
    <button class="design" onclick={ondesign} use:hint={app.t('editor.tip.designLook')}>
      <span class="d-title">✎ {app.t('editor.designLook')}</span>
      <span class="d-sub">{app.t(look.design ? 'editor.lookDesigned' : 'editor.designLookHelp')}</span>
    </button>
    {#if look.design}<button class="ghost small-reset" onclick={() => set({ design: undefined })}>{app.t('editor.classicLayout')}</button>{/if}
  {/if}

  <section>
    <h3>{app.t('look.text')}</h3>
    <div class="fonts">
      {#each fonts as f (f)}
        <button class="font" aria-pressed={look.font === f} style="font-family: {FONT_STACKS[f]}" onclick={() => set({ font: f })}>
          <span class="aa">Aa</span><span class="fname">{app.t(`editor.font.${f}`)}</span>
        </button>
      {/each}
    </div>
    <label for="lsize">{app.t('look.size')} <span class="val">{Math.round(look.scale * 100)}%</span></label>
    <input id="lsize" type="range" min="0.6" max="1.4" step="0.05" value={look.scale} oninput={(e) => set({ scale: Number((e.target as HTMLInputElement).value) })} />
    <div class="row-label">{app.t('look.color')}</div>
    <div class="swatches">
      {#each colors as c (c)}
        <button class="sw" style="background: {c}" aria-pressed={look.color === c} aria-label={c} onclick={() => set({ color: c })}></button>
      {/each}
      <input class="picker" type="color" value={look.color} oninput={(e) => set({ color: (e.target as HTMLInputElement).value })} aria-label={app.t('look.color')} />
    </div>
    <div class="toggles">
      <button class="chip" aria-pressed={look.shadow} onclick={() => set({ shadow: !look.shadow })}>{app.t('look.shadow')}</button>
      <button class="chip" aria-pressed={look.uppercase} onclick={() => set({ uppercase: !look.uppercase })}>{app.t('look.uppercase')}</button>
    </div>
    <div class="row-label">{app.t('look.position')}</div>
    <div class="seg-ctl wide">
      <button aria-pressed={look.position === 'center'} onclick={() => set({ position: 'center' })}>{app.t('look.center')}</button>
      <button aria-pressed={look.position === 'bottom'} onclick={() => set({ position: 'bottom' })}>{app.t('look.bottom')}</button>
    </div>
  </section>

  <section>
    <h3>{app.t('look.background')}</h3>
    <div class="bgs">
      {#each solids as c (c)}
        <button class="bg" style="background: {c}" aria-pressed={isBg({ kind: 'color', color: c })} aria-label={c} onclick={() => (background = { kind: 'color', color: c })}></button>
      {/each}
      {#each gradients as [from, to] (from + to)}
        <button class="bg" style="background: linear-gradient(160deg, {from}, {to})" aria-pressed={isBg({ kind: 'gradient', from, to })} aria-label="{from} → {to}" onclick={() => (background = { kind: 'gradient', from, to })}></button>
      {/each}
    </div>
    <div class="loops"><LoopLibrary value={background} columns={2} onpick={(b) => (background = b as Background)} /></div>
  </section>

  <section>
    <h3>{app.t('look.animation')}</h3>
    <div class="seg-ctl wide">
      {#each ['fade', 'rise', 'cut'] as const as tr (tr)}
        <button aria-pressed={look.transition === tr} onclick={() => set({ transition: tr })}>{app.t(`look.${tr}`)}</button>
      {/each}
    </div>
    <div class="more-tr">
      {#each ['push', 'cover', 'zoom', 'blur', 'flash', 'wipe', 'iris', 'spin', 'dip'] as const as tr (tr)}
        <button class="chip" aria-pressed={look.transition === tr} onclick={() => set({ transition: tr })} use:hint={app.t(`editor.tip.tr.${tr}`)}>{app.t(`editor.tr.${tr}`)}</button>
      {/each}
    </div>
    {#if look.transition !== 'cut'}
      <label for="lspeed">{app.t('look.speed')} <span class="val">{(look.transitionMs / 1000).toFixed(1)} s</span></label>
      <input id="lspeed" type="range" min="100" max="1500" step="50" value={look.transitionMs} oninput={(e) => set({ transitionMs: Number((e.target as HTMLInputElement).value) })} />
    {/if}
  </section>

  <section>
    <h3>{app.t('look.screen')}</h3>
    <div class="shapes" role="group" aria-label={app.t('look.screen')}>
      {#each SCREEN_SHAPES as sh (sh)}
        {@const [w, h] = sh.split(':').map(Number)}
        <button class="shape" aria-pressed={(look.screen ?? '16:9') === sh} onclick={() => set({ screen: sh })} use:hint={app.t(`look.screenTip.${sh.replace(':', 'x')}`)}>
          <span class="frame" style:aspect-ratio="{w} / {h}"></span>
          <span>{sh}</span>
        </button>
      {/each}
    </div>
    <p class="muted note">{app.t('look.screenHelp')}</p>
  </section>

  <div class="actions">
    <button class="primary" onclick={apply} disabled={!dirty}>{app.t('look.apply')}</button>
    {#if dirty}<button class="ghost" onclick={reset}>{app.t('look.reset')}</button>{/if}
  </div>
</div>

<style>
  .look { display: flex; flex-direction: column; gap: 6px; }
  .shapes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .shape { display: flex; flex-direction: column; align-items: center; gap: 4px; min-height: 64px; font-size: 13px; padding: 6px; }
  .shape[aria-pressed='true'] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
  .frame { display: block; height: 24px; border: 2px solid currentColor; border-radius: 3px; }
  .note { font-size: 12px; margin: 8px 0 0; }
  h2 { margin: 0 0 4px; }
  .xmas { display: flex; flex-direction: column; gap: 8px; margin-bottom: 8px; }
  .xmas h3 { display: flex; align-items: center; gap: 6px; margin: 4px 0 0; }
  .xmas h3 :global(.icon) { color: var(--chord); }
  .x-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .x-tile { position: relative; aspect-ratio: 16 / 9; min-height: 0; padding: 0; border: 0; border-radius: 8px; overflow: hidden; box-shadow: 0 0 0 1px var(--line); background: #000; }
  .x-tile[aria-pressed='true'] { box-shadow: 0 0 0 2px var(--accent); }
  .x-name { position: relative; padding: 0 6px; font-size: 15px; font-weight: 700; line-height: 1.15; text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85); }
  .x-back { min-height: 40px; font-size: 13px; }
  section { border-top: 1px solid var(--line); padding: 12px 0 6px; }
  section:first-of-type { border-top: 0; padding-top: 4px; }
  h3 { margin: 0 0 10px; font-size: 15px; }
  label { display: flex; justify-content: space-between; margin: 12px 0 4px; font-size: 13px; }
  .val { color: var(--text); font-variant-numeric: tabular-nums; }
  .row-label { font-size: 13px; color: var(--muted); margin: 12px 0 6px; }
  input[type='range'] { min-height: 28px; padding: 0; border: 0; background: transparent; accent-color: var(--accent); }
  .fonts { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
  .font { min-height: 56px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0; padding: 4px; }
  .font[aria-pressed='true'], .chip[aria-pressed='true'] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
  .aa { font-size: 22px; line-height: 1.1; }
  .fname { font-size: 12px; color: var(--muted); font-family: 'Inter Variable', Inter, sans-serif; }
  .swatches { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .sw { width: 34px; height: 34px; min-height: 0; padding: 0; border-radius: 50%; border: 2px solid var(--line-2); }
  .sw[aria-pressed='true'] { outline: 3px solid var(--accent); outline-offset: 2px; }
  .picker { width: 40px; height: 36px; min-height: 0; padding: 2px; border-radius: 8px; }
  .toggles { display: flex; gap: 8px; margin-top: 12px; }
  .chip { flex: 1; min-height: 40px; font-size: 14px; }
  .wide { display: flex; width: 100%; }
  .wide button { flex: 1; }
  .bgs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 7px; }
  .bg { aspect-ratio: 16 / 9; min-height: 0; padding: 0; border-radius: 8px; border: 2px solid var(--line); overflow: hidden; position: relative; }
  .bg[aria-pressed='true'] { outline: 3px solid var(--accent); outline-offset: 1px; }
  .loops { margin-top: 10px; }
  .design { width: 100%; min-height: 64px; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 2px; text-align: left; border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 10%, var(--panel)); margin-bottom: 4px; }
  .d-title { font-weight: 700; }
  .d-sub { font-size: 12px; color: var(--muted); }
  .small-reset { min-height: 36px; font-size: 13px; }
  .more-tr { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 6px; }
  .more-tr .chip { min-height: 38px; padding: 0 4px; font-size: 13px; }
  .more-tr .chip[aria-pressed='true'] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
  .actions { position: sticky; bottom: 0; display: flex; flex-direction: column; gap: 6px; padding: 12px 0 2px; background: var(--bg-2); }
  .actions .primary { min-height: 50px; }
</style>
