<script lang="ts">
  import Icon from '../shared/Icon.svelte';
  /**
   * Text and background look. Changes are a draft shown in the Prepare
   * preview; nothing reaches the screen until "Use this look on screen".
   */
  import type { Background, Look } from '@hosanna/core';
  import { FONT_STACKS } from '../../lib/renderer';
  import { app, api } from '../store.svelte';

  let { look = $bindable(), background = $bindable(), dirty }: { look: Look; background: Background; dirty: boolean } = $props();

  type Media = { url: string; mediaType: 'image' | 'video' };
  let media = $state<Media[]>([]);
  let uploading = $state(false);
  let fileInput: HTMLInputElement;

  const fonts: Look['font'][] = ['sans', 'serif', 'rounded', 'condensed'];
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

  $effect(() => {
    if (app.token) api<Media[]>('/api/media').then((m) => (media = m)).catch(() => {});
  });

  const set = (patch: Partial<Look>) => (look = { ...look, ...patch });
  const isBg = (b: Background) => JSON.stringify(b) === JSON.stringify(background);

  async function upload(file: File) {
    uploading = true;
    try {
      const res = await fetch('/api/media', {
        method: 'POST',
        body: file,
        headers: { 'content-type': file.type, authorization: `Bearer ${app.token}` },
      });
      if (!res.ok) throw new Error(String(res.status));
      const m = (await res.json()) as Media;
      if (!media.some((x) => x.url === m.url)) media = [m, ...media];
      background = { kind: 'media', url: m.url, mediaType: m.mediaType };
    } catch {
      app.notify(app.t('look.uploadFailed'));
    } finally {
      uploading = false;
    }
  }

  async function apply() {
    const a = await app.send({ type: 'look.set', look });
    const b = await app.send({ type: 'background.set', background });
    if (a.ok && b.ok) app.notify(app.t('look.applied'));
  }

  function reset() {
    if (!app.live) return;
    look = { ...app.live.look };
    background = { ...app.live.layers.background };
  }
</script>

<div class="look">
  <h2 class="eyebrow">{app.t('look.title')}</h2>

  <section>
    <h3>{app.t('look.text')}</h3>
    <div class="fonts">
      {#each fonts as f (f)}
        <button class="font" aria-pressed={look.font === f} style="font-family: {FONT_STACKS[f]}" onclick={() => set({ font: f })}>
          <span class="aa">Aa</span><span class="fname">{app.t(`look.font.${f}`)}</span>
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
      {#each media as m (m.url)}
        <button class="bg media" aria-pressed={isBg({ kind: 'media', url: m.url, mediaType: m.mediaType })} onclick={() => (background = { kind: 'media', url: m.url, mediaType: m.mediaType })} aria-label={m.mediaType}>
          {#if m.mediaType === 'image'}<img src={m.url} alt="" loading="lazy" />{:else}<video src={m.url} muted playsinline preload="metadata"></video><span class="vid"><Icon name="play" size={14} /></span>{/if}
        </button>
      {/each}
    </div>
    <input bind:this={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" hidden onchange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) upload(f); (e.target as HTMLInputElement).value = ''; }} />
    <button class="add" onclick={() => fileInput.click()} disabled={uploading}>{#if !uploading}<Icon name="plus" size={16} />{/if}{uploading ? app.t('look.uploading') : app.t('look.addMedia')}</button>
  </section>

  <section>
    <h3>{app.t('look.animation')}</h3>
    <div class="seg-ctl wide">
      {#each ['fade', 'rise', 'cut'] as const as tr (tr)}
        <button aria-pressed={look.transition === tr} onclick={() => set({ transition: tr })}>{app.t(`look.${tr}`)}</button>
      {/each}
    </div>
    {#if look.transition !== 'cut'}
      <label for="lspeed">{app.t('look.speed')} <span class="val">{(look.transitionMs / 1000).toFixed(1)} s</span></label>
      <input id="lspeed" type="range" min="100" max="1500" step="50" value={look.transitionMs} oninput={(e) => set({ transitionMs: Number((e.target as HTMLInputElement).value) })} />
    {/if}
  </section>

  <div class="actions">
    <button class="primary" onclick={apply} disabled={!dirty}>{app.t('look.apply')}</button>
    {#if dirty}<button class="ghost" onclick={reset}>{app.t('look.reset')}</button>{/if}
  </div>
</div>

<style>
  .look { display: flex; flex-direction: column; gap: 6px; }
  h2 { margin: 0 0 4px; }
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
  .bg img, .bg video { width: 100%; height: 100%; object-fit: cover; display: block; }
  .vid { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #fff; font-size: 14px; text-shadow: 0 1px 4px #000; }
  .add { width: 100%; margin-top: 10px; min-height: 42px; font-size: 14px; border-style: dashed; }
  .actions { position: sticky; bottom: 0; display: flex; flex-direction: column; gap: 6px; padding: 12px 0 2px; background: var(--bg-2); }
  .actions .primary { min-height: 50px; }
</style>
