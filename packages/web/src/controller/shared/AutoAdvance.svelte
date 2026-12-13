<script lang="ts">
  /** Announcement loop on screen: how long until the next slide, with pause and resume. */
  import { onMount } from 'svelte';
  import { app } from '../store.svelte';
  import Icon from './Icon.svelte';
  import { hint } from './hint';

  let now = $state(Date.now());
  onMount(() => {
    const t = setInterval(() => (now = Date.now()), 200);
    return () => clearInterval(t);
  });
  const aa = $derived(app.live?.live.autoAdvance);
  const left = $derived(aa ? Math.max(0, aa.at - (now + (app.conn?.clockOffset ?? 0))) : 0);
  const pct = $derived(aa ? 100 - (left / (aa.everySec * 1000)) * 100 : 0);
</script>

{#if aa}
  <div class="auto" class:paused={aa.paused}>
    <Icon name="loop" size={15} />
    <span class="grow">
      <span class="t">{aa.paused ? app.t('media.loopPaused') : app.t('media.loopNext', { count: Math.ceil(left / 1000) })}</span>
      <span class="bar"><span style="width: {aa.paused ? 0 : pct}%"></span></span>
    </span>
    <button onclick={() => app.send({ type: 'autoadvance.pause' })} use:hint={app.t(aa.paused ? 'media.loopResumeHint' : 'media.loopPauseHint')}>
      <Icon name={aa.paused ? 'play' : 'pause'} size={15} />{app.t(aa.paused ? 'media.resume' : 'media.pause')}
    </button>
  </div>
{/if}

<style>
  .auto { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--line-2); border-radius: var(--radius); background: var(--panel); color: var(--accent); }
  .auto.paused { color: var(--muted); }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
  .t { font-size: 12.5px; color: var(--text); }
  .bar { height: 4px; border-radius: 2px; background: var(--line); overflow: hidden; }
  .bar span { display: block; height: 100%; background: var(--accent); transition: width 200ms linear; }
  button { min-height: 32px; padding: 0 10px; font-size: 12.5px; }
</style>
