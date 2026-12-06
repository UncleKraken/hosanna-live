<script lang="ts">
  import type { SlideDesign } from '@hosanna/core';
  import { formatCountdown } from '../../lib/renderer';
  import DesignThumb from '../shared/DesignThumb.svelte';

  let {
    text,
    label,
    color,
    num,
    live = false,
    next = false,
    selected = false,
    countdownSec = undefined,
    image = undefined,
    imageOnly = false,
    design = undefined,
    onclick,
  }: {
    text: string[];
    label: string;
    color: string;
    num: number;
    live?: boolean;
    next?: boolean;
    selected?: boolean;
    countdownSec?: number;
    /** Picture of an imported presentation slide. */
    image?: string;
    /** The picture is the whole slide: do not draw the text over it. */
    imageOnly?: boolean;
    /** Designed slide: drawn as it looks on screen. */
    design?: SlideDesign;
    onclick: () => void;
  } = $props();
</script>

<button class="thumb" class:live class:next class:selected {onclick} aria-current={live ? 'true' : undefined} aria-label="{label} {num}: {text[0] ?? ''}">
  <div class="screen" class:pic={!!image || !!design}>
    {#if design}
      <div class="design"><DesignThumb {design} {image} imageCover={!imageOnly} /></div>
    {:else if image}<img src={image} alt="" loading="lazy" class:contain={imageOnly} />{/if}
    {#if countdownSec}
      <div class="cd">{formatCountdown(countdownSec * 1000)}</div>
    {/if}
    {#if !imageOnly && !design}<div class="txt">{#each text as line, i (i)}<span>{line}</span>{/each}</div>{/if}
    {#if live}<span class="tag live-tag">LIVE</span>{:else if next}<span class="tag next-tag">NEXT</span>{/if}
  </div>
  <div class="strip" style="background: {color}">
    <span>{label}</span><span class="n">{num}</span>
  </div>
</button>

<style>
  .thumb {
    display: block;
    width: 100%;
    padding: 0;
    min-height: 0;
    text-align: left;
    background: var(--panel);
    border: 3px solid transparent;
    border-radius: 12px;
    overflow: hidden;
    box-shadow: var(--shadow);
    transition: border-color 120ms ease, transform 80ms ease;
  }
  .thumb:hover { border-color: var(--line-2); }
  .thumb.selected { border-color: #6b8cff; }
  .thumb.next { border-color: var(--accent); }
  .thumb.live { border-color: var(--live); }
  .screen {
    position: relative;
    aspect-ratio: 16 / 9;
    background: radial-gradient(120% 120% at 50% 0%, #13243a, #0a1220);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 8% 7%;
    container-type: inline-size;
    color: #fff;
  }
  .txt { display: flex; flex-direction: column; align-items: center; text-align: center; font-weight: 600; line-height: 1.3; font-size: clamp(10px, 5.6cqw, 19px); overflow: hidden; }
  .txt span { display: block; }
  .screen.pic { background: #000; }
  .screen img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .screen img.contain { object-fit: contain; }
  .screen.pic .txt { position: relative; text-shadow: 0 1px 4px rgba(0, 0, 0, 0.9); }
  .design { position: absolute; inset: 0; }
  .cd { font-size: clamp(18px, 16cqw, 54px); font-weight: 700; font-variant-numeric: tabular-nums; }
  .tag { position: absolute; top: 7px; left: 7px; font-size: 11px; font-weight: 800; letter-spacing: 0.04em; border-radius: 5px; padding: 2px 7px; }
  .live-tag { background: var(--live); color: #fff; }
  .next-tag { background: var(--accent); color: var(--accent-text); }
  .strip { display: flex; justify-content: space-between; padding: 6px 10px; font-size: 13px; font-weight: 600; color: #fff; }
  .n { opacity: 0.8; font-variant-numeric: tabular-nums; }
</style>
