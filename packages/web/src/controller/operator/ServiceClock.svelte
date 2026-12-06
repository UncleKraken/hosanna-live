<script lang="ts">
  /** Wall clock and a simple timer the operator can start for the sermon. */
  import { onMount } from 'svelte';
  import { app } from '../store.svelte';
  import { hint } from '../shared/hint';

  let now = $state(Date.now());
  let startedAt = $state<number | null>(null);
  let elapsedBefore = $state(0);

  onMount(() => {
    const t = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(t);
  });

  const clock = $derived(new Date(now + (app.conn?.clockOffset ?? 0)).toLocaleTimeString(app.locale, { hour: '2-digit', minute: '2-digit' }));
  const elapsed = $derived(elapsedBefore + (startedAt ? now - startedAt : 0));
  const fmt = (ms: number) => {
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  };
  function toggle() {
    if (startedAt) {
      elapsedBefore += Date.now() - startedAt;
      startedAt = null;
    } else startedAt = Date.now();
  }
  function reset() {
    startedAt = null;
    elapsedBefore = 0;
  }
</script>

<div class="clocks">
  <div><span class="v">{clock}</span><span class="l">{app.t('clock.now')}</span></div>
  <button class="timer" class:running={!!startedAt} onclick={toggle} ondblclick={reset} use:hint={app.t('clock.timerHint')}>
    <span class="v">{fmt(elapsed)}</span><span class="l">{startedAt ? app.t('clock.running') : app.t('clock.timer')}</span>
  </button>
</div>

<style>
  .clocks { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding-top: 9px; border-top: 1px solid var(--line); }
  .clocks > div, .timer { display: flex; flex-direction: column; align-items: center; gap: 0; }
  .timer { min-height: 0; padding: 4px; background: transparent; border-color: transparent; }
  .v { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.2; }
  .l { font-size: 11px; color: var(--muted); }
  .timer.running .v { color: var(--ok); }
</style>
