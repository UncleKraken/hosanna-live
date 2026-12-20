<script lang="ts">
  /** Draws a slide exactly as the audience screen does (same Renderer). */
  import { onMount } from 'svelte';
  import type { Background, LiveState, Look, SlideContent } from '@hosanna/core';
  import { Renderer } from '../../lib/renderer';
  import { stateFor } from './fake';
  import { app } from '../store.svelte';

  let {
    content = undefined,
    look = undefined,
    background = undefined,
    layers = false,
    kind = 'live',
    label = '',
  }: {
    /** Slide to draw; undefined = whatever is live. */
    content?: SlideContent | null;
    look?: Look;
    background?: Background;
    /** Show black/logo/message layers too (true for "on screen now"). */
    layers?: boolean;
    kind?: 'live' | 'next' | 'plain';
    label?: string;
  } = $props();

  let box: HTMLDivElement;
  let renderer: Renderer | null = null;

  function current(): LiveState | null {
    const s = app.live;
    if (!s) return null;
    if (content === undefined && !look && !background) return layers ? s : stateFor(s, s.live.content);
    return stateFor(s, content === undefined ? s.live.content : content, { look, background, layers });
  }

  onMount(() => {
    renderer = new Renderer(box, { profile: 'preview', fade: kind === 'live' ? undefined : 0, animations: kind === 'live', clockOffset: () => app.conn?.clockOffset ?? 0 });
    const s = current();
    if (s) renderer.update(s);
    return () => renderer?.destroy();
  });

  $effect(() => {
    const s = current();
    if (s && renderer) renderer.update(s);
  });
</script>

<div class="slide-view {kind}" bind:this={box} role="img" aria-label={label}></div>

<style>
  .slide-view {
    position: relative;
    flex: none;
    width: 100%;
    aspect-ratio: 16 / 9;
    background: #000;
    border-radius: 12px;
    overflow: hidden;
    border: 3px solid var(--line);
  }
  .slide-view.live { border-color: var(--live); }
  .slide-view.next { border-color: var(--accent); }
</style>
