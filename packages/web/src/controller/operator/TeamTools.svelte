<script lang="ts">
  /**
   * Bottom of the Live column: the clock, the shared timer (the same one the
   * stage screens and the preacher's tablet show) and messages, either to the
   * band on the stage screens or to the church on the main screen.
   */
  import { onMount } from 'svelte';
  import { timerValue } from '@hosanna/core';
  import { app } from '../store.svelte';
  import { hint } from '../shared/hint';
  import Icon from '../shared/Icon.svelte';

  type Target = 'stage' | 'audience';
  const TARGET_KEY = 'hosanna.messageTarget';
  const readTarget = (): Target => {
    try {
      return localStorage.getItem(TARGET_KEY) === 'audience' ? 'audience' : 'stage';
    } catch {
      return 'stage';
    }
  };

  let now = $state(Date.now());
  let text = $state('');
  let target = $state<Target>(readTarget());
  let moreOpen = $state(false);
  $effect(() => {
    try {
      localStorage.setItem(TARGET_KEY, target);
    } catch {
      /* ignore */
    }
  });

  onMount(() => {
    const t = setInterval(() => (now = Date.now()), 500);
    return () => clearInterval(t);
  });

  const hostNow = $derived(now + (app.conn?.clockOffset ?? 0));
  const stage = $derived(app.live?.stage);
  const timer = $derived(stage?.timer);
  const layers = $derived(app.live?.layers);
  const clock = $derived(new Date(hostNow).toLocaleTimeString(app.locale, { hour: '2-digit', minute: '2-digit' }));
  const value = $derived(timer ? timerValue(timer, hostNow) : 0);
  const down = $derived(!!timer && timer.durationSec > 0);
  const over = $derived(down && value < 0);
  const running = $derived(!!timer?.startedAt);
  const fmt = (ms: number) => {
    const neg = ms < 0;
    const s = Math.floor(Math.abs(ms) / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return `${neg ? '−' : ''}${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
  };
  const timerText = $derived(fmt(down && value > 0 ? Math.ceil(value / 1000) * 1000 : value));

  const LENGTHS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 60, 90];
  const QUICK = ['repeatChorus', 'oneMore', 'lastChorus', 'wrapUp', 'slower', 'faster', 'watchMe', 'nextSong'] as const;

  async function setLength(min: number) {
    await app.send({ type: 'stage.timer', action: 'set', seconds: min * 60 });
    // A new length on a stopped timer starts it fresh; a running one keeps going.
    if (!running) app.send({ type: 'stage.timer', action: 'reset' });
  }

  async function send(msg = text) {
    const clean = msg.trim();
    if (!clean) return;
    const r = await app.send(target === 'stage' ? { type: 'stage.message', text: clean } : { type: 'message.show', text: clean });
    if (r.ok && msg === text) text = '';
  }

  // Service end time as HH:MM on this computer's clock, today (or tomorrow if already past).
  const endsValue = $derived.by(() => {
    if (!stage?.endsAt) return '';
    const d = new Date(stage.endsAt - (app.conn?.clockOffset ?? 0));
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  function setEnds(v: string) {
    if (!v) return app.send({ type: 'stage.endsAt', at: null });
    const [h, m] = v.split(':').map(Number);
    const d = new Date();
    d.setHours(h ?? 0, m ?? 0, 0, 0);
    if (d.getTime() < Date.now() - 3600_000) d.setDate(d.getDate() + 1);
    return app.send({ type: 'stage.endsAt', at: d.getTime() + (app.conn?.clockOffset ?? 0) });
  }
</script>

<div class="team">
  <div class="clocks">
    <div class="clk"><span class="v">{clock}</span><span class="l">{app.t('clock.now')}</span></div>
    <button class="clk timer" class:running class:over onclick={() => app.send({ type: 'stage.timer', action: 'toggle' })}
      ondblclick={() => app.send({ type: 'stage.timer', action: 'reset' })}
      use:hint={{ title: app.t('team.timer'), text: app.t('team.timerHint') }}>
      <span class="v">{timerText}</span>
      <span class="l">{timer?.label || (down ? app.t('team.countdownMin', { min: Math.round((timer?.durationSec ?? 0) / 60) }) : app.t('clock.timer'))} · {running ? app.t('clock.running') : app.t('team.paused')}</span>
    </button>
    <button class="more" class:on={moreOpen} aria-expanded={moreOpen} onclick={() => (moreOpen = !moreOpen)} use:hint={app.t('team.moreHint')}><Icon name="settings" size={16} /></button>
  </div>

  {#if moreOpen}
    <div class="opts">
      <label class="opt">
        <span>{app.t('team.length')}</span>
        <select value={Math.round((timer?.durationSec ?? 0) / 60)} onchange={(e) => setLength(Number((e.target as HTMLSelectElement).value))}>
          {#each LENGTHS as m (m)}<option value={m}>{m === 0 ? app.t('team.countUp') : app.t('team.minutes', { min: m })}</option>{/each}
        </select>
      </label>
      <label class="opt">
        <span>{app.t('team.timerName')}</span>
        <input value={timer?.label ?? ''} placeholder={app.t('team.timerNamePlaceholder')} maxlength="40"
          onchange={(e) => app.send({ type: 'stage.timer', action: 'set', label: (e.target as HTMLInputElement).value })} />
      </label>
      <label class="opt">
        <span>{app.t('team.endsAt')}</span>
        <span class="ends">
          <input type="time" value={endsValue} onchange={(e) => setEnds((e.target as HTMLInputElement).value)} />
          {#if endsValue}<button onclick={() => setEnds('')} use:hint={app.t('team.endsClear')}><Icon name="close" size={14} /></button>{/if}
        </span>
      </label>
      <div class="opt-actions">
        <button onclick={() => app.send({ type: 'stage.timer', action: running ? 'pause' : 'start' })}>{running ? app.t('remote.pause') : app.t('remote.start')}</button>
        <button onclick={() => app.send({ type: 'stage.timer', action: 'reset' })}>{app.t('team.reset')}</button>
      </div>
    </div>
  {/if}

  {#if stage?.message}
    <div class="msg-on stage-on">
      <span class="grow"><span class="eyebrow">{app.t('team.onStage')}</span><span class="msg-text">{stage.message.text}</span></span>
      <button onclick={() => app.send({ type: 'stage.message.clear' })} use:hint={app.t('team.clearStageHint')}>{app.t('live.clearMessage')}</button>
    </div>
  {/if}
  {#if layers?.message}
    <div class="msg-on">
      <span class="grow"><span class="eyebrow">{app.t('live.messageOn')}</span><span class="msg-text">{layers.message}</span></span>
      <button onclick={() => app.send({ type: 'message.clear' })} use:hint={app.t('live.clearMessageHint')}>{app.t('live.clearMessage')}</button>
    </div>
  {/if}

  <div class="seg-ctl full" role="tablist" aria-label={app.t('team.sendTo')}>
    <button role="tab" aria-selected={target === 'stage'} onclick={() => (target = 'stage')} use:hint={app.t('team.toStageHint')}><Icon name="guitar" size={15} />{app.t('team.toStage')}</button>
    <button role="tab" aria-selected={target === 'audience'} onclick={() => (target = 'audience')} use:hint={app.t('live.messageHint')}><Icon name="monitor" size={15} />{app.t('team.toChurch')}</button>
  </div>
  <form class="msg" onsubmit={(e) => { e.preventDefault(); send(); }}>
    <Icon name="message" size={16} />
    <input bind:value={text} placeholder={target === 'stage' ? app.t('team.stagePlaceholder') : app.t('live.messagePlaceholder')} maxlength={target === 'stage' ? 200 : 300} aria-label={app.t('live.message')} />
    <button type="submit" disabled={!text.trim()} use:hint={target === 'stage' ? app.t('team.toStageHint') : app.t('live.messageHint')}>{app.t('live.send')}</button>
  </form>
  {#if target === 'stage'}
    <div class="quick" aria-label={app.t('team.quick')}>
      {#each QUICK as q (q)}
        <button onclick={() => send(app.t(`team.q.${q}`))} use:hint={app.t('team.quickHint')}>{app.t(`team.q.${q}`)}</button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .team { display: flex; flex-direction: column; gap: 8px; padding-top: 9px; border-top: 1px solid var(--line); }
  .clocks { display: grid; grid-template-columns: 1fr 1.4fr auto; gap: 8px; align-items: center; }
  .clk { display: flex; flex-direction: column; align-items: center; gap: 0; min-width: 0; }
  .timer { min-height: 0; padding: 4px; background: transparent; border-color: transparent; }
  .timer:hover { border-color: var(--line-2); }
  .v { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.2; }
  .l { font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
  .timer.running .v { color: var(--ok); }
  .timer.over .v { color: var(--live); }
  .more { min-height: 34px; width: 34px; padding: 0; background: transparent; color: var(--muted); }
  .more.on { color: var(--text); background: var(--panel-2); }
  .opts { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--bg); }
  .opt { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12.5px; }
  .opt select, .opt input { max-width: 58%; min-height: 34px; font-size: 13px; }
  .ends { display: inline-flex; gap: 4px; max-width: 58%; }
  .ends input { max-width: none; }
  .ends button { min-height: 34px; width: 34px; padding: 0; }
  .opt-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
  .opt-actions button { min-height: 34px; font-size: 12.5px; }
  .seg-ctl.full { display: grid; grid-template-columns: 1fr 1fr; }
  .seg-ctl button { font-size: 12.5px; padding: 0 8px; }
  .msg { display: flex; align-items: center; gap: 8px; padding: 0 4px 0 10px; border: 1px solid var(--line-2); border-radius: var(--radius); background: var(--bg); color: var(--muted); }
  .msg input { border: 0; background: transparent; min-height: 38px; padding: 0; flex: 1; min-width: 0; }
  .msg input:focus { outline: none; }
  .msg button { min-height: 30px; padding: 0 12px; font-size: 12.5px; white-space: nowrap; flex: none; }
  .quick { display: flex; flex-wrap: wrap; gap: 5px; }
  .quick button { min-height: 28px; padding: 0 9px; font-size: 12px; border-radius: 999px; background: transparent; color: var(--text); }
  .quick button:hover { border-color: var(--chord); }
  .msg-on { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: var(--radius); border: 1px solid var(--live); background: var(--live-soft); }
  .msg-on .eyebrow { display: block; color: var(--live); }
  .msg-on.stage-on { border-color: var(--chord); background: color-mix(in srgb, var(--chord) 12%, transparent); }
  .msg-on.stage-on .eyebrow { color: var(--chord); }
  .grow { flex: 1; min-width: 0; }
  .msg-text { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .msg-on button { min-height: 32px; font-size: 12.5px; }
  @media (pointer: coarse) {
    .quick button { min-height: 40px; }
    .opt select, .opt input, .more, .ends button { min-height: 44px; }
    .more { width: 44px; }
  }
</style>
