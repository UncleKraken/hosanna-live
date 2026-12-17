<script lang="ts">
  /**
   * The worship team's screen on a tablet or phone. What it shows depends on
   * the chosen view:
   *  - singer: big lyrics now and next, follows the screen (no controls);
   *  - musician: chord chart with transpose and capo, song map, next part;
   *  - preacher: slides, speaker notes, a sermon timer and the outline.
   * Swipe or arrow keys move slides for musicians and the preacher.
   */
  import { onMount } from 'svelte';
  import { timerElapsed } from '@hosanna/core';
  import { app } from '../store.svelte';
  import SlideView from '../shared/SlideView.svelte';
  import ChordSheet from '../shared/ChordSheet.svelte';
  import Icon from '../shared/Icon.svelte';
  import { hint } from '../shared/hint';
  import { groupSlides } from '../shared/sections';
  import { transposeLines } from '../shared/chords';
  import { swipe, keepAwake, buzz } from '../shared/gestures';
  import MediaControls from '../shared/MediaControls.svelte';
  import AutoAdvance from '../shared/AutoAdvance.svelte';

  const live = $derived(app.live?.live);
  const layers = $derived(app.live?.layers);
  const view = $derived(app.view);
  /** Singers follow the screen; only musicians, the preacher and operators move it. */
  const canControl = $derived(view !== 'singer');
  let now = $state(Date.now());

  // ---- per-device preferences ------------------------------------------------
  const pref = (k: string, d: number) => {
    try {
      const v = Number(localStorage.getItem(`hosanna.remote.${k}`));
      return localStorage.getItem(`hosanna.remote.${k}`) !== null && Number.isFinite(v) ? v : d;
    } catch {
      return d;
    }
  };
  const save = (k: string, v: number) => {
    try {
      localStorage.setItem(`hosanna.remote.${k}`, String(v));
    } catch {
      /* ignore */
    }
  };
  let textScale = $state(pref('textScale', 1));
  let transpose = $state(pref('transpose', 0));
  let capo = $state(pref('capo', 0));
  let showChords = $state(pref('chords', 1) === 1);
  let localTarget = $state(pref('targetMin', 30));
  $effect(() => save('textScale', textScale));
  $effect(() => save('transpose', transpose));
  $effect(() => save('capo', capo));
  $effect(() => save('chords', showChords ? 1 : 0));
  $effect(() => save('targetMin', localTarget));

  // ---- what is on screen -------------------------------------------------------
  const groups = $derived(live ? groupSlides(live.slides, (k, n) => app.label(k, n), live.itemType) : []);
  const currentGroup = $derived(live ? (live.slides[live.slideIndex]?.groupIndex ?? -1) : -1);
  const partLabel = $derived.by(() => {
    if (!live?.itemId) return '';
    const g = groups.find((x) => x.groupIndex === currentGroup);
    if (!g) return '';
    const pos = live.slideIndex - g.first + 1;
    return g.count > 1 ? `${g.label} · ${pos}/${g.count}` : g.label;
  });
  const nextLabel = $derived(live?.next ? app.label(live.next.labelKey, live.next.labelNumber) : '');
  const item = $derived(app.live?.plan?.items.find((i) => i.id === live?.itemId));
  const upcoming = $derived.by(() => {
    const items = app.live?.plan?.items.filter((i) => i.type !== 'header') ?? [];
    const idx = items.findIndex((i) => i.id === live?.itemId);
    return items.slice(idx + 1, idx + 4);
  });
  const clock = $derived(new Date(now + (app.conn?.clockOffset ?? 0)).toLocaleTimeString(app.locale, { hour: '2-digit', minute: '2-digit' }));
  const shift = $derived(transpose - capo);
  const chordLines = (c: { chords?: string[]; lines: Record<string, string[]>; languages: string[] } | null | undefined) =>
    c?.chords ? transposeLines(c.chords, shift) : (c?.lines[c.languages[0] ?? ''] ?? []);
  /** Screen-language lines to show under chords written over another language (or the second language when both are on). */
  const underLines = (c: { chords?: string[]; chordsLanguage?: string; lines: Record<string, string[]>; languages: string[] } | null | undefined) =>
    !c?.chords ? [] : c.chordsLanguage ? (c.lines[c.languages[0] ?? ''] ?? []) : c.languages[1] ? (c.lines[c.languages[1]] ?? []) : [];
  const lyricLines = (c: { lines: Record<string, string[]>; languages: string[] } | null | undefined) =>
    c ? c.languages.flatMap((l, i) => (i === 0 ? (c.lines[l] ?? []) : [])) : [];
  const secondLines = (c: { lines: Record<string, string[]>; languages: string[] } | null | undefined) =>
    c && c.languages[1] ? (c.lines[c.languages[1]] ?? []) : [];

  // ---- sermon timer: the shared timer, so the stage screens and the operator see it too ----
  const timer = $derived(app.live?.stage?.timer);
  const hostNow = $derived(now + (app.conn?.clockOffset ?? 0));
  const targetMin = $derived(timer?.durationSec ? Math.round(timer.durationSec / 60) : localTarget);
  const timerRunning = $derived(!!timer?.startedAt);
  const elapsed = $derived(timer ? timerElapsed(timer, hostNow) : 0);
  const remaining = $derived(targetMin * 60000 - elapsed);
  const fmt = (ms: number) => {
    const neg = ms < 0;
    const s = Math.floor(Math.abs(ms) / 1000);
    return `${neg ? '−' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  async function toggleTimer() {
    if (!timer?.durationSec) await app.send({ type: 'stage.timer', action: 'set', seconds: targetMin * 60, label: app.t('remote.sermon') });
    app.send({ type: 'stage.timer', action: 'toggle' });
  }
  function resetTimer() {
    app.send({ type: 'stage.timer', action: 'reset' });
  }
  function setTarget(min: number) {
    localTarget = min;
    app.send({ type: 'stage.timer', action: 'set', seconds: min * 60 });
  }

  onMount(() => {
    const release = app.stayAwake ? keepAwake() : () => {};
    const t = setInterval(() => (now = Date.now()), 1000);
    return () => {
      release();
      clearInterval(t);
    };
  });

  function go(index: number) {
    if (!canControl) return;
    buzz();
    app.goToSlide(index);
  }
  const sizes = [0.85, 1, 1.2, 1.45];
  const nextSize = () => (textScale = sizes[(sizes.indexOf(textScale) + 1) % sizes.length] ?? 1);
</script>

<div class="remote {view}" style="--ts: {textScale}">
  <header>
    <div class="titles">
      <div class="title">{live?.itemTitle || app.live?.plan?.name || 'Hosanna Live'}</div>
      <div class="sub">
        {#if partLabel}<span class="dot"></span>{app.t('live.onScreen')} · {partLabel}{:else}{app.t('remote.waiting')}{/if}
      </div>
    </div>
    {#if view === 'musician'}
      <div class="box" aria-label={app.t('remote.key')}>
        <span class="lab">{app.t('remote.transpose')}</span>
        <button class="sq" onclick={() => (transpose = Math.max(-11, transpose - 1))} use:hint={app.t('remote.transposeDown')}>−</button>
        <span class="val">{transpose > 0 ? `+${transpose}` : transpose}</span>
        <button class="sq" onclick={() => (transpose = Math.min(11, transpose + 1))} use:hint={app.t('remote.transposeUp')}>+</button>
      </div>
      <label class="box capo" use:hint={app.t('remote.capoHint')}>
        <span class="lab">{app.t('remote.capo')}</span>
        <select bind:value={capo} aria-label={app.t('remote.capo')}>
          {#each [0, 1, 2, 3, 4, 5, 6, 7] as c (c)}<option value={c}>{c === 0 ? app.t('remote.noCapo') : c}</option>{/each}
        </select>
      </label>
      <button class="pill" class:on-neutral={showChords} aria-pressed={showChords} onclick={() => (showChords = !showChords)} use:hint={app.t('remote.chordsHint')}>{app.t('remote.chords')}</button>
    {/if}
    {#if view === 'preacher'}
      <div class="clocks">
        <div><span class="lab">{app.t('clock.now')}</span><span class="big">{clock}</span></div>
        <div><span class="lab">{app.t('remote.speaking')}</span><span class="big">{fmt(elapsed)}</span></div>
        <div><span class="lab">{app.t('remote.left', { min: targetMin })}</span><span class="big" class:warn={remaining < 5 * 60000} class:over={remaining < 0}>{fmt(remaining)}</span></div>
      </div>
      <button class="pill" onclick={toggleTimer} ondblclick={resetTimer} use:hint={app.t('remote.timerHint')}>{timerRunning ? app.t('remote.pause') : elapsed ? app.t('remote.resume') : app.t('remote.start')}</button>
    {/if}
    {#if canControl}<button class="pill black" class:on={layers?.black} aria-pressed={!!layers?.black} onclick={() => app.send({ type: 'output.black' })} use:hint={{ text: app.t('live.blackHint'), key: 'B' }}>{app.t('live.black')}</button>{/if}
    <button class="pill sq-pill" onclick={nextSize} use:hint={app.t('remote.textSize')}>Aa</button>
    <button class="pill sq-pill" onclick={() => app.setView(null)} use:hint={app.t('view.change')}><Icon name="menu" /></button>
  </header>
  {#if view === 'preacher'}
    <div class="progress" aria-hidden="true"><div style="width: {Math.min(100, (elapsed / (targetMin * 60000)) * 100)}%" class:over={remaining < 0}></div></div>
  {/if}

  {#if app.status !== 'online'}
    <div class="banner">{app.t(app.status === 'connecting' ? 'conn.connecting' : 'conn.offline')}</div>
  {/if}
  {#if layers?.message}
    <div class="op-msg"><span class="lab">{app.t('remote.fromOperator')}</span>{layers.message}</div>
  {/if}
  {#if app.live?.stage?.message && view !== 'operator'}
    <div class="op-msg stage-msg"><span class="lab">{app.t('stage.message')}</span>{app.live.stage.message.text}</div>
  {/if}

  {#if groups.length > 1 && view !== 'preacher'}
    <nav class="parts" aria-label={app.t('live.jumpTo')}>
      {#each groups as g (g.first)}
        <button class="part" class:current={g.groupIndex === currentGroup} style="--c: {g.color}" aria-current={g.groupIndex === currentGroup ? 'true' : undefined} disabled={!canControl} onclick={() => go(g.first)}>{g.label}</button>
      {/each}
    </nav>
  {/if}

  <main use:swipe={{ onLeft: () => canControl && app.next(), onRight: () => canControl && app.prev() }}>
    {#if view === 'singer'}
      <section class="lyrics now">
        {#if live?.content}
          <div class="lab part-lab">{partLabel}</div>
          <div class="ly">{#each lyricLines(live.content) as l, i (i)}<span>{l}</span>{/each}</div>
          {#if secondLines(live.content).length}<div class="ly second">{#each secondLines(live.content) as l, i (i)}<span>{l}</span>{/each}</div>{/if}
        {:else}
          <p class="muted empty">{app.t('remote.waiting')}</p>
        {/if}
      </section>
      {#if live?.next}
        <section class="lyrics next">
          <div class="lab">{app.t('remote.thenPart', { part: nextLabel || app.t('live.nextUp') })}</div>
          <div class="ly">{#each lyricLines(live.next).slice(0, 2) as l, i (i)}<span>{l}</span>{/each}</div>
        </section>
      {/if}
    {:else if view === 'musician'}
      <section class="sheet-box" aria-label={app.t('live.onScreen')}>
        {#if layers?.black}<div class="flag">{app.t('remote.blackOn')}</div>{/if}
        {#if live?.content}
          <div class="lab part-lab">{partLabel}</div>
          <ChordSheet lines={chordLines(live.content)} chords={showChords && !!live.content.chords} under={underLines(live.content)} />
          {#if !live.content.chords && live.itemType === 'song'}<p class="muted small-note">{app.t('remote.noChords')}</p>{/if}
        {:else}
          <p class="muted empty">{app.t('remote.waiting')}</p>
        {/if}
      </section>
      <aside class="pane-side">
        <div class="on-screen-mini">
          <div class="lab">{app.t('live.onScreen')}</div>
          <SlideView layers kind="live" label={app.t('live.onScreen')} />
        </div>
        <div class="lab">{app.t('live.nextUp')}{nextLabel ? ` · ${nextLabel}` : ''}</div>
        <div class="next-sheet">
          {#if live?.next}
            <ChordSheet lines={chordLines(live.next)} chords={showChords && !!live.next.chords} size="small" under={underLines(live.next)} />
          {:else}
            <p class="muted">{app.t('live.endOfPlan')}</p>
          {/if}
        </div>
        {#if upcoming.length}
          <div class="lab">{app.t('remote.upNext')}</div>
          <ol class="upcoming">{#each upcoming as u (u.id)}<li>{u.title}</li>{/each}</ol>
        {/if}
      </aside>
    {:else}
      <section class="pane-main">
        <div class="lab"><span class="dot"></span>{app.t('live.onScreen')}</div>
        <SlideView layers kind="live" label={app.t('live.onScreen')} />
        {#if live?.content?.notes || item?.notes}
          <div class="notes-box">
            <div class="lab">{app.t('remote.myNotes')}</div>
            {#if live?.content?.notes}<p class="notes">{live.content.notes}</p>{/if}
            {#if item?.notes}<p class="notes">{item.notes}</p>{/if}
          </div>
        {/if}
      </section>
      <aside class="pane-side">
        <div class="lab">{app.t('live.nextUp')}</div>
        {#if live?.next}
          <SlideView content={live.next} kind="next" label={app.t('live.nextUp')} />
        {:else}
          <div class="end muted">{app.t('live.endOfPlan')}</div>
        {/if}
        {#if view === 'preacher' && live && live.slides.length > 1}
          <div class="lab">{app.t('remote.outline')}</div>
          <ol class="outline">
            {#each live.slides as s, i (s.id + i)}
              <li><button class:cur={i === live.slideIndex} onclick={() => go(i)}><span class="n">{i + 1}</span><span class="t">{s.preview || app.label(s.labelKey, s.labelNumber)}</span></button></li>
            {/each}
          </ol>
        {/if}
        {#if view === 'preacher'}
          <label class="target">{app.t('remote.sermonLength')}
            <select value={targetMin} onchange={(e) => setTarget(Number((e.target as HTMLSelectElement).value))}>{#each [...new Set([15, 20, 25, 30, 35, 40, 45, 50, 60, targetMin])].sort((a, b) => a - b) as m (m)}<option value={m}>{m} min</option>{/each}</select>
          </label>
        {/if}
        {#if upcoming.length}
          <div class="lab">{app.t('remote.upNext')}</div>
          <ol class="upcoming">{#each upcoming as u (u.id)}<li>{u.title}</li>{/each}</ol>
        {/if}
      </aside>
    {/if}
  </main>

  {#if canControl}
    <AutoAdvance />
    <MediaControls compact />
    <div class="nav">
      <button onclick={() => (buzz(), app.prev())} use:hint={{ text: app.t('live.prevHint'), key: '←' }}><Icon name="left" size={22} />{app.t('live.prev')}</button>
      <button class="primary" onclick={() => (buzz(), app.next())} use:hint={{ text: app.t('live.nextHint'), key: '→' }}>{app.t('live.next')}<Icon name="right" size={22} /></button>
    </div>
  {:else}
    <footer class="follow"><span>{app.t('remote.followOnly')}</span><span class="clock">{clock}</span></footer>
  {/if}
</div>

<style>
  .remote { height: 100%; display: flex; flex-direction: column; gap: 10px; padding: calc(10px + env(safe-area-inset-top)) 16px calc(12px + env(safe-area-inset-bottom)); }
  header { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .titles { flex: 1; min-width: 160px; }
  .title { font-size: clamp(18px, 2.4vw, 22px); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub { font-size: 13px; color: var(--muted); display: flex; align-items: center; gap: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--live); flex: none; }
  .lab { font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); display: flex; align-items: center; gap: 6px; }
  .box { display: flex; align-items: center; gap: 4px; padding: 3px 3px 3px 8px; border: 1px solid var(--line-2); border-radius: 10px; margin: 0; }
  .box .lab { margin-right: 2px; }
  .sq { width: 42px; min-height: 42px; padding: 0; font-size: 20px; }
  .val { min-width: 34px; text-align: center; font-weight: 700; color: var(--chord); font-variant-numeric: tabular-nums; }
  .capo select { min-height: 42px; width: auto; padding: 0 8px; font-weight: 600; }
  .pill { font-weight: 600; padding: 0 14px; min-height: 46px; }
  .sq-pill { width: 46px; padding: 0; }
  .pill.on, .pill.black.on { background: var(--live); border-color: var(--live); color: #fff; }
  .pill.on-neutral { background: var(--panel-2); border-color: var(--accent); }
  .clocks { display: flex; gap: 18px; text-align: right; }
  .clocks > div { display: flex; flex-direction: column; align-items: flex-end; }
  .big { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .big.warn { color: var(--chord); }
  .big.over { color: var(--live); }
  .progress { height: 4px; background: var(--panel-2); border-radius: 2px; overflow: hidden; margin-top: -4px; }
  .progress div { height: 100%; background: var(--ok); }
  .progress div.over { background: var(--live); }
  .banner { background: #5a1d1d; padding: 8px 12px; border-radius: 10px; font-size: 14px; }
  .op-msg { padding: 10px 12px; border-radius: 10px; background: color-mix(in srgb, var(--chord) 12%, transparent); border: 1px solid color-mix(in srgb, var(--chord) 40%, transparent); font-size: 16px; }
  .op-msg .lab { color: var(--chord); }

  .parts { display: flex; gap: 8px; overflow-x: auto; -webkit-overflow-scrolling: touch; padding-bottom: 2px; scrollbar-width: none; mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent); -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent); padding-right: 24px; }
  .part { flex: 1 0 auto; min-width: 96px; min-height: 52px; font-size: 16px; font-weight: 600; background: var(--panel); border: 2px solid var(--c); }
  .part.current { background: var(--c); color: #fff; }
  .part:disabled { opacity: 1; cursor: default; }

  main { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(260px, 32%); gap: 16px; user-select: none; -webkit-user-select: none; }
  .singer main { grid-template-columns: 1fr; grid-template-rows: minmax(0, 1fr) auto; }
  .pane-main { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 8px; overflow-y: auto; }
  .pane-side { min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
  .part-lab { color: var(--accent); margin-bottom: 6px; }

  .lyrics.now { background: var(--panel); border: 2px solid var(--live); border-radius: 14px; padding: 20px 22px; overflow-y: auto; }
  .ly { display: flex; flex-direction: column; font-size: calc(clamp(24px, 4.2vw, 46px) * var(--ts)); font-weight: 600; line-height: 1.3; }
  .ly.second { margin-top: 14px; font-size: calc(clamp(18px, 3vw, 32px) * var(--ts)); font-weight: 500; color: var(--muted); }
  .lyrics.next { padding: 4px 6px; }
  .lyrics.next .ly { font-size: calc(clamp(17px, 2.4vw, 26px) * var(--ts)); font-weight: 500; color: var(--muted); }

  .sheet-box { min-width: 0; overflow-y: auto; background: var(--panel); border: 2px solid var(--live); border-radius: 14px; padding: 16px 20px; position: relative; font-size: calc(1em * var(--ts)); }
  .sheet-box :global(.sheet) { font-size: calc(clamp(20px, 3.2vw, 38px) * var(--ts)); }
  .next-sheet { background: var(--panel); border: 1px solid var(--accent); border-radius: 12px; padding: 12px 14px; }
  .flag { position: absolute; top: 10px; right: 12px; background: var(--live); color: #fff; font-weight: 700; padding: 2px 10px; border-radius: 6px; font-size: 13px; }
  .small-note { font-size: 14px; margin: 8px 0 0; }
  .end { aspect-ratio: 16 / 9; display: flex; align-items: center; justify-content: center; border: 1px dashed var(--line-2); border-radius: 12px; }
  .notes-box { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 12px 16px; }
  .notes { margin: 6px 0 0; white-space: pre-wrap; font-size: calc(20px * var(--ts)); line-height: 1.45; }
  .outline { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .outline button { width: 100%; min-height: 44px; justify-content: flex-start; gap: 10px; background: transparent; border-color: transparent; text-align: left; }
  .outline button.cur { background: var(--live-soft); color: var(--text); font-weight: 600; }
  .outline .n { width: 22px; color: var(--muted); font-variant-numeric: tabular-nums; flex: none; }
  .outline .t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .target { display: flex; align-items: center; justify-content: space-between; gap: 10px; color: var(--muted); font-size: 13px; margin: 6px 0; }
  .target select { width: auto; min-height: 40px; }
  .upcoming { margin: 0; padding-left: 22px; font-size: 16px; line-height: 1.7; }
  .empty { text-align: center; padding: 40px 0; }

  .nav { display: grid; grid-template-columns: 1fr 2fr; gap: 12px; }
  .nav button { min-height: 68px; font-size: 20px; border-radius: 14px; font-weight: 600; }
  .follow { display: flex; justify-content: space-between; align-items: center; color: var(--muted); font-size: 13px; padding: 4px 2px; }
  .follow .clock { font-size: 18px; font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums; }

  /* Phones and tablets held upright. */
  @media (max-width: 760px), (orientation: portrait) and (max-width: 1000px) {
    main { grid-template-columns: 1fr; grid-template-rows: minmax(0, 1fr) auto; overflow: hidden; }
    .musician .pane-side { max-height: 28vh; overflow: hidden; }
    .musician .on-screen-mini, .musician .upcoming, .musician .pane-side > .lab:last-of-type { display: none; }
    .preacher main { overflow-y: auto; grid-template-rows: auto auto; }
    .part { min-width: 0; flex: none; padding: 0 14px; }
    .nav button { min-height: 60px; font-size: 18px; }
    .clocks { gap: 10px; }
    .big { font-size: 17px; }
    .box .lab { font-size: 10px; letter-spacing: 0.02em; }
    .titles { min-width: 100%; order: -1; }
  }
</style>
