<script lang="ts">
  /**
   * A still picture of a designed slide, drawn with the same code as the
   * projector (no animations, videos paused on their first frame).
   */
  import { onMount } from 'svelte';
  import type { Background, DesignBackground, SlideDesign } from '@hosanna/core';
  import { buildBackground, buildDesign, injectDesignCss } from '../../lib/design-render';

  let {
    design = undefined,
    image = undefined,
    imageCover = false,
    background = undefined,
  }: {
    design?: SlideDesign;
    /** Imported slide picture under the design. */
    image?: string;
    imageCover?: boolean;
    /** Shown when the slide has no background of its own. */
    background?: Background | DesignBackground;
  } = $props();

  let box: HTMLDivElement;
  let canvas: HTMLDivElement;
  let scale = $state(0.1);

  function draw() {
    if (!canvas) return;
    canvas.replaceChildren();
    if (background && !design?.background) canvas.append(buildBackground(background as DesignBackground, { play: false }));
    if (image) {
      const img = document.createElement('img');
      img.src = image;
      img.alt = '';
      img.className = `pic${imageCover ? ' cover' : ''}`;
      canvas.append(img);
    }
    if (design) buildDesign(canvas, design, { play: false });
  }

  onMount(() => {
    injectDesignCss();
    const ro = new ResizeObserver(() => (scale = box.clientWidth / 1920 || 0.1));
    ro.observe(box);
    return () => ro.disconnect();
  });

  $effect(() => {
    void JSON.stringify([design, image, imageCover, background]);
    draw();
  });
</script>

<div class="thumb-canvas" bind:this={box} aria-hidden="true">
  <div class="c" bind:this={canvas} style="transform: scale({scale})"></div>
</div>

<style>
  .thumb-canvas { position: relative; width: 100%; aspect-ratio: 16 / 9; overflow: hidden; background: #000; }
  .c { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; transform-origin: 0 0; overflow: hidden; color: #fff; }
  .c :global(*) { animation-play-state: paused !important; }
  .c :global(.pic) { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  .c :global(.pic.cover) { object-fit: cover; }
</style>
