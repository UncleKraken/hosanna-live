<script lang="ts">
  /**
   * Play, pause, seek and volume for the video on screen and the music
   * playing under the slides. The same bar sits on the operator screen and on
   * remotes, so whoever is nearest can stop a video or turn the music down.
   */
  import { onMount } from 'svelte';
  import { playbackPosition, type MediaTarget, type Playback } from '@hosanna/core';
  import { app } from '../store.svelte';
  import Icon from './Icon.svelte';
  import { hint } from './hint';
  import { formatDuration } from './mediaUpload';

  let { compact = false }: { compact?: boolean } = $props();

  let now = $state(Date.now());
  onMount(() => {
    const t = setInterval(() => (now = Date.now()), 250);
    return () => clearInterval(t);
  });

  const rows = $derived.by(() => {
    const l = app.live?.layers;
    const out: Array<{ target: MediaTarget; p: Playback }> = [];
    if (l?.video) out.push({ target: 'video', p: l.video });
    if (l?.audio) out.push({ target: 'audio', p: l.audio });
    return out;
  });
  const hostNow = $derived(now + (app.conn?.clockOffset ?? 0));

  /** While a finger or the mouse holds the slider, show where it is, not the host. */
  let dragging = $state<{ target: MediaTarget; value: number } | null>(null);

  const send = (cmd: Parameters<typeof app.send>[0]) => app.send(cmd);

  function seekEnd(target: MediaTarget, value: number) {
    dragging = null;
    send({ type: 'media.seek', target, position: value });
  }
</script>

{#if rows.length}
  <div class="media-controls" class:compact>
    {#each rows as { target, p } (target)}
      {@const pos = dragging?.target === target ? dragging.value : playbackPosition(p, hostNow)}
      {@const fading = !!p.stopAt}
      <div class="row" class:fading>
        <div class="top">
          <span class="kind"><Icon name={target === 'video' ? 'video' : 'music'} size={15} /></span>
          <span class="name">{p.name || app.t(target === 'video' ? 'media.video' : 'media.music')}</span>
          <span class="time">{formatDuration(pos)}{p.duration ? ` / ${formatDuration(p.duration)}` : ''}</span>
        </div>
        <input
          class="seek"
          type="range"
          min="0"
          max={p.duration ?? Math.max(1, pos)}
          step="0.1"
          value={pos}
          disabled={!p.duration}
          aria-label={app.t('media.seek')}
          style="--pct: {p.duration ? (pos / p.duration) * 100 : 0}%"
          oninput={(e) => (dragging = { target, value: Number((e.target as HTMLInputElement).value) })}
          onchange={(e) => seekEnd(target, Number((e.target as HTMLInputElement).value))} />
        <div class="buttons">
          <button class="play" onclick={() => send({ type: 'media.toggle', target })} aria-label={app.t(p.playing && !fading ? 'media.pause' : 'media.play')}
            use:hint={{ text: app.t(p.playing && !fading ? 'media.pauseHint' : 'media.playHint'), key: target === 'video' ? 'P' : undefined }}>
            <Icon name={p.playing && !fading ? 'pause' : 'play'} size={18} />
          </button>
          <button onclick={() => send({ type: 'media.seek', target, position: 0 })} aria-label={app.t('media.restart')} use:hint={app.t('media.restartHint')}>
            <Icon name="restart" size={17} />
          </button>
          <button class:on={p.loop} aria-pressed={p.loop} onclick={() => send({ type: 'media.loop', target, on: !p.loop })} aria-label={app.t('media.loop')} use:hint={app.t('media.loopHint')}>
            <Icon name="loop" size={17} />
          </button>
          {#if !compact}
            <span class="vol" use:hint={app.t('media.volumeHint')}>
              <button class="ghost" onclick={() => send({ type: 'media.volume', target, volume: p.volume > 0 ? 0 : 1 })} aria-label={app.t(p.volume > 0 ? 'media.mute' : 'media.unmute')}>
                <Icon name={p.volume > 0 ? 'volume' : 'mute'} size={17} />
              </button>
              <input type="range" min="0" max="1" step="0.05" value={p.volume} aria-label={app.t('media.volume')}
                onchange={(e) => send({ type: 'media.volume', target, volume: Number((e.target as HTMLInputElement).value) })} />
            </span>
          {:else}
            <button onclick={() => send({ type: 'media.volume', target, volume: p.volume > 0 ? 0 : 1 })} aria-label={app.t(p.volume > 0 ? 'media.mute' : 'media.unmute')} use:hint={app.t('media.muteHint')}>
              <Icon name={p.volume > 0 ? 'volume' : 'mute'} size={17} />
            </button>
          {/if}
          {#if compact}<span class="grow"></span>{/if}
          <button class="stop" onclick={() => send({ type: 'media.stop', target })} use:hint={app.t(target === 'video' ? 'media.stopVideoHint' : 'media.fadeOutHint')}>
            <Icon name="stop" size={15} />{fading ? app.t('media.fading') : app.t(target === 'video' ? 'media.stop' : 'media.fadeOut')}
          </button>
        </div>
      </div>
    {/each}
  </div>
{/if}

<style>
  .media-controls { display: flex; flex-direction: column; gap: 8px; }
  .row { border: 1px solid var(--line-2); border-radius: var(--radius); background: var(--panel); padding: 8px 10px 8px; display: flex; flex-direction: column; gap: 6px; }
  .row.fading { opacity: 0.7; }
  .top { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .kind { color: var(--accent); display: flex; }
  .name { flex: 1; min-width: 0; font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .time { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .seek { width: 100%; margin: 0; accent-color: var(--accent); min-height: 22px; }
  .buttons { display: flex; align-items: center; gap: 6px; }
  .buttons button { min-height: 34px; min-width: 38px; padding: 0 8px; background: transparent; }
  .buttons button.play { background: var(--accent); border-color: var(--accent); color: var(--accent-text, #fff); min-width: 46px; }
  .buttons button.on { background: var(--panel-2); border-color: var(--accent); color: var(--accent); }
  .buttons .stop { gap: 6px; font-size: 12.5px; white-space: nowrap; flex: none; }
  .vol { display: flex; align-items: center; gap: 2px; flex: 1; min-width: 0; }
  .vol button { border: 0; min-width: 30px; padding: 0 4px; }
  .vol input { width: 100%; min-width: 40px; max-width: 110px; accent-color: var(--accent); }
  .grow { flex: 1; }
  .compact .row { padding: 10px 12px; }
  .compact .buttons button { min-height: 44px; min-width: 48px; }
</style>
