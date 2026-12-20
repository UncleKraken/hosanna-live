<script lang="ts">
  /**
   * One moving background in a library grid. Shows a still until the mouse
   * is over it, then plays, all through one shared WebGL context.
   */
  import { onDestroy, onMount } from 'svelte';
  import { CLASSIC_MOTION, isLoop } from '@hosanna/core';
  import { drawLoopFrame } from '../../lib/loops/player';
  import { buildMotion } from '../../lib/design-render';

  let { preset, colors = undefined, speed = 1, playing = false }: { preset: string; colors?: [string, string, string]; speed?: number; playing?: boolean } = $props();

  let canvas = $state<HTMLCanvasElement | null>(null);
  let box = $state<HTMLDivElement | null>(null);
  let hover = $state(false);
  let raf = 0;
  let last = 0;
  const start = performance.now() - 12000;

  const classic = $derived((CLASSIC_MOTION as readonly string[]).includes(preset));

  function paint(time = 12) {
    if (canvas && isLoop(preset)) drawLoopFrame(canvas, preset, colors, time);
  }

  function tick(now: number) {
    raf = requestAnimationFrame(tick);
    if (now - last < 50) return;
    last = now;
    paint(((now - start) / 1000) * speed);
  }

  $effect(() => {
    void colors;
    void preset;
    const run = hover || playing;
    cancelAnimationFrame(raf);
    if (run && !classic) raf = requestAnimationFrame(tick);
    else paint();
  });

  onMount(() => {
    if (classic && box) {
      // The classic CSS backgrounds, drawn at full size and shrunk to the tile.
      const m = buildMotion(preset);
      m.style.cssText += ';width:1920px;height:1080px;inset:auto;transform-origin:0 0';
      const fit = () => (m.style.transform = `scale(${(box?.clientWidth ?? 192) / 1920})`);
      fit();
      box.prepend(m);
      new ResizeObserver(fit).observe(box);
    }
  });
  onDestroy(() => cancelAnimationFrame(raf));
</script>

<div class="tile" bind:this={box} role="presentation" onpointerenter={() => (hover = true)} onpointerleave={() => (hover = false)}>
  {#if !classic}<canvas bind:this={canvas} width="256" height="144"></canvas>{/if}
</div>

<style>
  .tile { position: absolute; inset: 0; overflow: hidden; background: #000; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
</style>
