<script lang="ts">
  import type { Background, Look, SlideDesign } from '@hosanna/core';
  import { formatCountdown } from '../../lib/renderer';
  import { thumbLook, videoPoster } from '../shared/thumbLook';
  import { app } from '../store.svelte';
  import DesignThumb from '../shared/DesignThumb.svelte';
  import Icon from '../shared/Icon.svelte';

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
    look = undefined,
    background = undefined,
    design = undefined,
    video = undefined,
    audio = false,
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
    /** Defaults to what is on screen now, so thumbnails match the projector. */
    look?: Look;
    background?: Background;
    /** Designed slide: drawn as it looks on screen. */
    design?: SlideDesign;
    /** Full-screen video slide: its first frame is the picture. */
    video?: string;
    /** Music item: drawn as a music card. */
    audio?: boolean;
    onclick: () => void;
  } = $props();

  const bg = $derived(background ?? app.live?.layers.background);
  let poster = $state('');
  $effect(() => {
    const b = bg;
    poster = '';
    if (b?.kind === 'media' && b.mediaType === 'video') videoPoster(b.url).then((p) => (poster = p));
  });
  const tl = $derived(thumbLook(look ?? app.live?.look, bg, poster));
  let videoFrame = $state('');
  $effect(() => {
    const u = video;
    videoFrame = '';
    if (u) videoPoster(u).then((p) => (videoFrame = p));
  });
</script>

<button class="thumb" class:live class:next class:selected {onclick} aria-current={live ? 'true' : undefined} aria-label="{label} {num}: {text[0] ?? ''}">
  <div class="screen" class:pic={!!image || !!design || !!video} class:audio class:bottom={tl.bottom && !countdownSec && !design} style={image || design ? '' : tl.screen}>
    {#if video}
      {#if videoFrame}<img src={videoFrame} alt="" class="contain" />{/if}
      <span class="media-badge"><Icon name="video" size={14} /></span>
    {:else if audio}
      <span class="music"><Icon name="music" size={28} /></span>
    {:else if design}
      <div class="design"><DesignThumb {design} {image} imageCover={!imageOnly} /></div>
    {:else if image}<img src={image} alt="" loading="lazy" class:contain={imageOnly} />{/if}
    {#if !imageOnly && !design && !video && !audio}<div class="txt" class:cd-title={!!countdownSec} style={tl.text}>{#each text as line, i (i)}<span>{line}</span>{/each}</div>{/if}
    {#if countdownSec}
      <div class="cd" style={tl.text}>{formatCountdown(countdownSec * 1000)}</div>
    {/if}
  </div>
  <div class="meta">
    <span class="chip" style="background: {color}">{label}</span>
    <span class="grow"></span>
    {#if live}<span class="state live-state">{app.t('thumb.live')}</span>{:else if next}<span class="state next-state">{app.t('thumb.next')}</span>{/if}
    <span class="n">{num}</span>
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
    border: 2px solid var(--line);
    border-radius: 8px;
    overflow: hidden;
    transition: border-color 120ms ease;
  }
  .thumb:hover { border-color: var(--line-2); }
  .thumb.selected { border-color: var(--accent); }
  .thumb.next { border-color: var(--accent); }
  .thumb.live { border-color: var(--live); }
  .screen {
    position: relative;
    aspect-ratio: 16 / 9;
    background: #000;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 6% 7%;
    container-type: inline-size;
    color: #fff;
  }
  .screen.bottom { justify-content: flex-end; }
  .txt { position: relative; display: flex; flex-direction: column; align-items: center; text-align: center; font-weight: 600; line-height: 1.3; font-size: clamp(9px, 5.4cqw, 18px); overflow: hidden; }
  .txt span { display: block; }
  .txt.cd-title { font-weight: 500; font-size: clamp(8px, 4.4cqw, 15px); margin-bottom: 2%; }
  .screen.pic { background: #000; }
  .screen img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .screen img.contain { object-fit: contain; }
  .screen.pic .txt { text-shadow: 0 1px 4px rgba(0, 0, 0, 0.9); }
  .cd { position: relative; font-size: clamp(18px, 16cqw, 54px); font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1; }
  .meta { display: flex; align-items: center; gap: 6px; padding: 5px 8px; font-size: 11px; background: var(--panel); }
  .chip { color: #fff; font-weight: 600; letter-spacing: 0.02em; border-radius: 4px; padding: 1px 6px; max-width: 70%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .grow { flex: 1; }
  .state { font-weight: 700; letter-spacing: 0.04em; }
  .live-state { color: var(--live); }
  .next-state { color: var(--accent); }
  .n { color: var(--muted); font-variant-numeric: tabular-nums; }
  .design { position: absolute; inset: 0; }
  .media-badge { position: absolute; right: 6px; bottom: 6px; display: flex; padding: 3px; border-radius: 4px; background: rgba(0, 0, 0, 0.7); color: #fff; }
  .screen.audio { background: linear-gradient(160deg, #2a1d3d, #121019) !important; }
  .music { position: relative; color: #d9cdf5; }
</style>
