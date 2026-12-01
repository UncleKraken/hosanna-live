<script lang="ts">
  import { onMount } from 'svelte';
  import { Renderer } from '../lib/renderer';
  import { app } from './store.svelte';

  let box: HTMLDivElement;
  let renderer: Renderer | null = null;

  onMount(() => {
    renderer = new Renderer(box, { profile: 'preview', fade: 150 });
    if (app.live) renderer.update(app.live);
    return () => renderer?.destroy();
  });

  $effect(() => {
    const s = app.live;
    if (s && renderer) renderer.update(s);
  });
</script>

<div class="preview-wrap">
  <div class="label">
    <span class="dot"></span>{app.t('live.onScreen')}
    {#if app.live?.layers.black}<strong class="flag">{app.t('live.black')}</strong>{/if}
    {#if app.live?.layers.message}<strong class="flag msg">{app.t('live.message')}</strong>{/if}
  </div>
  <div class="preview" bind:this={box}></div>
</div>

<style>
  .preview-wrap { margin-bottom: 10px; }
  .label { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--muted); margin-bottom: 6px; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--live); }
  .flag { background: var(--live); color: #fff; border-radius: 6px; padding: 0 6px; font-size: 12px; }
  .flag.msg { background: #8a5a00; }
  .preview { position: relative; width: 100%; aspect-ratio: 16 / 9; background: #000; border-radius: 8px; overflow: hidden; border: 1px solid var(--line); }
  /* Small phones: keep the preview compact so slides stay visible. */
  @media (max-width: 899px) and (max-height: 760px) {
    .preview { width: 46%; }
    .preview-wrap { display: flex; gap: 10px; align-items: flex-start; flex-direction: row-reverse; justify-content: flex-end; }
    .label { flex-direction: column; align-items: flex-start; }
  }
</style>
