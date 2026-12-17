<script lang="ts">
  /**
   * Stage screen for the band, singers and the preacher. Never shown to the
   * church. Four layouts:
   *  - lyrics: what is on screen now, huge, and the next part underneath;
   *  - chords: the same with chords over the words;
   *  - slides: the real slide now and next, with speaker notes;
   *  - clock:  a big clock with the timers, for the preacher.
   * The top bar always has the part of the song, the shared timer and the
   * clock; operator messages slide in at the bottom and blink for a moment.
   */
  import { onMount } from 'svelte';
  import { timerValue, type LiveState, type SlideContent, type StageLayout } from '@hosanna/core';
  import { createTranslator, negotiateLocale, LOCALES } from '@hosanna/i18n';
  import { Connection, type ConnStatus } from '../lib/connection';
  import { Renderer } from '../lib/renderer';
  import { readToken } from '../lib/token';
  import { stateFor } from '../controller/shared/fake';
  import { chordSegments, transposeLines } from '../controller/shared/chords';
  import { colorFor, groupSlides } from '../controller/shared/sections';
  import { keepAwake } from '../controller/shared/gestures';
  import { fit } from './fit';
  import { load, save, SIZES, formatClock, urlFor, type LayoutChoice, type StagePrefs } from './prefs';

  let s = $state.raw<LiveState | null>(null);
  let status = $state<ConnStatus>('connecting');
  let now = $state(Date.now());
  let offset = $state(0);
  const initial = load();
  let prefs = $state<StagePrefs>(initial.prefs);
  let menuOpen = $state(false);
  let showTools = $state(false);
  let copied = $state(false);

  // Language: this screen's choice, else the operator's choice on this computer, else the browser.
  const sharedLocale = () => {
    try {
      return localStorage.getItem('hosanna.locale') ?? '';
    } catch {
      return '';
    }
  };
  let operatorLocale = $state(sharedLocale());
  const locale = $derived(prefs.lang && LOCALES[prefs.lang] ? prefs.lang : operatorLocale && LOCALES[operatorLocale] ? operatorLocale : negotiateLocale(navigator.languages ?? [navigator.language]));
  const t = $derived(createTranslator(locale));
  const label = (key?: string, n?: number) => (key ? `${t(key)}${n ? ` ${n}` : ''}` : '');
  $effect(() => {
    document.documentElement.lang = locale;
    document.title = `Hosanna Live – ${t('top.stage')}`;
  });
  $effect(() => save(prefs));

  // ---- what is live ---------------------------------------------------------------
  const live = $derived(s?.live);
  const layers = $derived(s?.layers);
  const stage = $derived(s?.stage);
  const layout = $derived<StageLayout>(prefs.layout === 'auto' ? (stage?.layout ?? 'lyrics') : prefs.layout);
  const content = $derived<SlideContent | null>(live?.content ?? null);
  const next = $derived<SlideContent | null>(live?.next ?? null);
  const groups = $derived(live ? groupSlides(live.slides, label, live.itemType) : []);
  const group = $derived(live ? groups.find((g) => g.groupIndex === live.slides[live.slideIndex]?.groupIndex) : undefined);
  const partText = $derived.by(() => {
    if (!live?.itemId || !content) return '';
    if (!content.labelKey) return '';
    const pos = group && group.count > 1 ? ` · ${live.slideIndex - group.first + 1}/${group.count}` : '';
    return `${label(content.labelKey, content.labelNumber)}${pos}`;
  });
  const partColor = $derived(colorFor(content?.labelKey, live?.itemType));
  const nextIsNewItem = $derived(!!live && live.slideIndex + 1 >= live.slides.length);
  const nextLabel = $derived(next ? label(next.labelKey, next.labelNumber) : '');
  const upcoming = $derived.by(() => {
    const items = s?.plan?.items.filter((i) => i.type !== 'header') ?? [];
    const idx = items.findIndex((i) => i.id === live?.itemId);
    return idx >= 0 ? items[idx + 1] : live?.itemId ? undefined : items[0];
  });

  const primary = (c: SlideContent | null) => (c ? (c.lines[c.languages[0] ?? ''] ?? []) : []);
  /** Screen-language lines under chords written over another language (or the second language when both show). */
  const underLines = (c: SlideContent | null): string[] =>
    !c?.chords ? [] : c.chordsLanguage ? primary(c) : c.languages[1] ? (c.lines[c.languages[1]] ?? []) : [];
  const chordLines = (c: SlideContent | null) => (c?.chords ? transposeLines(c.chords, prefs.transpose) : primary(c));
  const isCountdown = $derived(!!content?.countdown);

  // ---- clocks -----------------------------------------------------------------------
  const hostNow = $derived(now + offset);
  const clock = $derived(new Date(hostNow).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }));
  const timer = $derived(stage?.timer);
  const timerUsed = $derived(!!timer && (!!timer.startedAt || timer.elapsedMs > 0 || timer.durationSec > 0));
  const timerMs = $derived(timer ? timerValue(timer, hostNow) : 0);
  const timerDown = $derived(!!timer && timer.durationSec > 0);
  const timerOver = $derived(timerDown && timerMs < 0);
  const timerWarn = $derived(timerDown && !timerOver && timerMs <= Math.min(120_000, (timer?.durationSec ?? 0) * 200));
  const timerText = $derived(formatClock(timerDown && timerMs > 0 ? Math.ceil(timerMs / 1000) * 1000 : timerMs));
  const countdownMs = $derived(content?.countdown?.to ? content.countdown.to - hostNow : null);
  const endsMs = $derived(stage?.endsAt ? stage.endsAt - hostNow : null);
  const msg = $derived(stage?.message ?? null);
  const msgFresh = $derived(!!msg && hostNow - msg.at < 8000);

  // ---- slides layout: the real renderer ---------------------------------------------
  let nowBox = $state<HTMLDivElement>();
  let nextBox = $state<HTMLDivElement>();
  let rNow: Renderer | null = null;
  let rNext: Renderer | null = null;
  $effect(() => {
    if (layout !== 'slides' || !nowBox || !nextBox) return;
    rNow = new Renderer(nowBox, { profile: 'preview', fade: 120, clockOffset: () => offset });
    rNext = new Renderer(nextBox, { profile: 'preview', fade: 0, clockOffset: () => offset });
    return () => {
      rNow?.destroy();
      rNext?.destroy();
      rNow = rNext = null;
    };
  });
  $effect(() => {
    if (layout !== 'slides' || !s) return;
    const st = s;
    rNow?.update(stateFor(st, st.live.content, { layers: true }));
    rNext?.update(stateFor(st, st.live.next));
  });

  // ---- options -------------------------------------------------------------------------
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  function poke() {
    showTools = true;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => (showTools = false), 3500);
  }
  const LAYOUT_CHOICES: LayoutChoice[] = ['auto', 'lyrics', 'chords', 'slides', 'clock'];
  function cycleLayout() {
    const i = LAYOUT_CHOICES.indexOf(prefs.layout);
    prefs = { ...prefs, layout: LAYOUT_CHOICES[(i + 1) % LAYOUT_CHOICES.length]! };
  }
  function bump(dir: 1 | -1) {
    const i = SIZES.findIndex((x) => x >= prefs.size - 0.001);
    prefs = { ...prefs, size: SIZES[Math.max(0, Math.min(SIZES.length - 1, (i < 0 ? 2 : i) + dir))]! };
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(urlFor(prefs));
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      /* clipboard needs https on some browsers: the address is shown anyway */
    }
  }
  function onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === 'l' || e.key === 'L') cycleLayout();
    else if (e.key === '+' || e.key === '=') bump(1);
    else if (e.key === '-') bump(-1);
    else if (e.key === 'Escape') menuOpen = false;
    else if (e.key === 'o' || e.key === 'O') menuOpen = !menuOpen;
    else return;
    poke();
  }

  onMount(() => {
    const conn = new Connection({
      client: 'stage',
      token: readToken(),
      onState: (st) => {
        offset = conn.clockOffset;
        s = st;
      },
      onStatus: (st) => (status = st),
    });
    const tick = setInterval(() => (now = Date.now()), 250);
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'hosanna.locale') operatorLocale = e.newValue ?? '';
    };
    window.addEventListener('storage', onStorage);
    const release = keepAwake();
    return () => {
      conn.close();
      clearInterval(tick);
      window.removeEventListener('storage', onStorage);
      release();
    };
  });

  const fitKey = (c: SlideContent | null, extra = '') => `${JSON.stringify(c?.lines ?? null)}|${prefs.size}|${prefs.transpose}|${layout}|${extra}`;
</script>

<svelte:window onkeydown={onKey} onpointermove={poke} onpointerdown={poke} />

<div class="stage l-{layout}" class:tools={showTools || menuOpen} style="--ts: {prefs.size}">
  <header class="bar">
    <div class="where">
      {#if partText}
        <span class="part" style="--c: {partColor}">{partText}</span>
      {/if}
      <span class="item">{live?.itemTitle || s?.plan?.name || t('stage.nothing')}</span>
    </div>
    <div class="flags">
      {#if s?.practice}<span class="flag amber">{t('practice.flag')}</span>{/if}
      {#if layers?.black}<span class="flag red">{t('stage.black')}</span>{/if}
      {#if layers && !layers.contentVisible && !layers.black}<span class="flag">{t('stage.textHidden')}</span>{/if}
      {#if layers?.logo && !layers.black}<span class="flag">{t('stage.logo')}</span>{/if}
    </div>
    <div class="clocks">
      {#if countdownMs !== null && layout !== 'clock'}
        <div class="clk"><span class="v">{formatClock(Math.max(0, Math.ceil(countdownMs / 1000) * 1000))}</span><span class="k">{t('stage.countdown')}</span></div>
      {/if}
      {#if endsMs !== null && layout !== 'clock'}
        <div class="clk" class:over={endsMs < 0}><span class="v">{formatClock(endsMs)}</span><span class="k">{t('stage.endsIn')}</span></div>
      {/if}
      {#if timerUsed && layout !== 'clock'}
        <div class="clk timer" class:warn={timerWarn} class:over={timerOver} class:paused={!timer?.startedAt}>
          <span class="v">{timerText}</span><span class="k">{timer?.label || t('stage.timer')}{timer?.startedAt ? '' : ` · ${t('stage.paused')}`}</span>
        </div>
      {/if}
      {#if layout !== 'clock'}<div class="clk now"><span class="v">{clock}</span><span class="k">{t('stage.clock')}</span></div>{/if}
    </div>
  </header>

  <main class="body">
    {#if layout === 'clock'}
      <div class="bigclock">
        <div class="time">{clock}</div>
        <div class="row">
          {#if timerUsed}
            <div class="tile" class:warn={timerWarn} class:over={timerOver}>
              <span class="k">{timer?.label || t('stage.timer')}{timer?.startedAt ? '' : ` · ${t('stage.paused')}`}</span>
              <span class="v">{timerText}</span>
              {#if timerDown && timer}
                <span class="meter"><span style="width: {Math.min(100, Math.max(0, 100 - (timerMs / (timer.durationSec * 1000)) * 100))}%"></span></span>
              {/if}
            </div>
          {/if}
          {#if countdownMs !== null}
            <div class="tile"><span class="k">{t('stage.countdown')}</span><span class="v">{formatClock(Math.max(0, Math.ceil(countdownMs / 1000) * 1000))}</span></div>
          {/if}
          {#if endsMs !== null}
            <div class="tile ends" class:over={endsMs < 0}><span class="k">{t('stage.endsIn')}</span><span class="v">{formatClock(endsMs)}</span></div>
          {/if}
        </div>
        <div class="row small">
          <div class="info"><span class="k">{t('stage.nowShowing')}</span><span class="v">{live?.itemTitle || '—'}{partText ? ` · ${partText}` : ''}</span></div>
          <div class="info"><span class="k">{t('stage.upNext')}</span><span class="v">{upcoming?.title || t('stage.endOfService')}</span></div>
        </div>
      </div>
    {:else if layout === 'slides'}
      <div class="slides">
        <div class="now-slide"><div class="frame live" bind:this={nowBox}></div></div>
        <div class="side">
          <div class="cap">{t('stage.next')}{nextLabel ? ` · ${nextLabel}` : nextIsNewItem && upcoming ? ` · ${upcoming.title}` : ''}</div>
          <div class="frame" bind:this={nextBox}></div>
          {#if !next}<div class="end">{t('stage.endOfService')}</div>{/if}
          {#if content?.notes}
            <div class="cap">{t('stage.notes')}</div>
            <div class="notes">{content.notes}</div>
          {/if}
        </div>
      </div>
    {:else}
      {@const chords = layout === 'chords'}
      <section class="current" class:with-next={prefs.next}>
        {#if !content}
          <div class="waiting">{t('stage.nothing')}</div>
        {:else if isCountdown}
          <div class="waiting cd">
            <span>{primary(content).join(' ') || t('stage.countdown')}</span>
            <strong>{formatClock(Math.max(0, Math.ceil((countdownMs ?? 0) / 1000) * 1000))}</strong>
          </div>
        {:else if content.image && !content.image.cover && !primary(content).length}
          <div class="pic"><img src={content.image.url} alt="" /></div>
        {:else}
          <div class="fitbox" class:chordbox={chords} use:fit={{ key: fitKey(content, String(chords)), max: (chords ? 0.13 : 0.2) * prefs.size, min: 14 }}>
            {#if chords && content.chords}
              {#each chordLines(content) as line, i (i)}
                <div class="ln cl">
                  {#each chordSegments(line) as seg, j (j)}<span class="seg"><span class="ch">{seg.chord || ' '}</span><span class="ly">{seg.text || ' '}</span></span>{/each}
                </div>
                {#if underLines(content)[i]}<div class="ln under">{underLines(content)[i]}</div>{/if}
              {/each}
            {:else}
              {#each primary(content) as line, i (i)}<span class="ln">{line}</span>{/each}
            {/if}
          </div>
          {#if chords && !content.chords}<div class="nochords">{t('stage.noChords')}</div>{/if}
        {/if}
      </section>
      {#if prefs.next}
        <section class="next">
          <div class="cap">
            <span>{t('stage.next')}</span>
            {#if nextLabel}<span class="part small" style="--c: {colorFor(next?.labelKey, live?.itemType)}">{nextLabel}</span>{/if}
            {#if nextIsNewItem && upcoming}<span class="newitem">{upcoming.title}</span>{/if}
          </div>
          {#if next}
            <div class="fitbox nextbox" class:chordnext={chords && !!next.chords} use:fit={{ key: fitKey(next, 'n'), max: 0.32 * prefs.size, min: 12 }}>
              {#if chords && next.chords}
                {#each chordLines(next) as line, i (i)}
                  <div class="ln cl">
                    {#each chordSegments(line) as seg, j (j)}<span class="seg"><span class="ch">{seg.chord || ' '}</span><span class="ly">{seg.text || ' '}</span></span>{/each}
                  </div>
                {/each}
              {:else}
                {#each primary(next) as line, i (i)}<span class="ln">{line}</span>{/each}
              {/if}
            </div>
          {:else}
            <div class="end">{t('stage.endOfService')}</div>
          {/if}
        </section>
      {/if}
    {/if}
  </main>

  {#if msg}
    <div class="message" class:fresh={msgFresh} role="status" aria-live="assertive">
      <span class="from">{t('stage.message')}</span>
      <span class="text">{msg.text}</span>
    </div>
  {/if}

  {#if status !== 'online'}
    <div class="offline">{status === 'unauthorized' ? t('stage.unauthorized') : t('stage.offline')}</div>
  {/if}

  <button class="gear" onclick={() => (menuOpen = !menuOpen)} aria-label={t('stage.options')} title={`${t('stage.options')} (O)`}>
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></svg>
  </button>

  {#if menuOpen}
    <div class="menu" role="dialog" aria-label={t('stage.options')}>
      <div class="menu-head">
        <strong>{t('stage.options')}</strong>
        <button class="x" onclick={() => (menuOpen = false)} aria-label={t('stage.close')}>✕</button>
      </div>
      <p class="help">{t('stage.optionsHelp')}</p>
      <div class="lbl">{t('stage.layoutTitle')}</div>
      <div class="choices">
        {#each LAYOUT_CHOICES as c (c)}
          <button class:on={prefs.layout === c} aria-pressed={prefs.layout === c} onclick={() => (prefs = { ...prefs, layout: c })}>
            <strong>{t(`stage.layout.${c}`)}</strong>
            <small>{c === 'auto' ? t('stage.layout.autoNow', { layout: t(`stage.layout.${stage?.layout ?? 'lyrics'}`) }) : t(`stage.layout.${c}Help`)}</small>
          </button>
        {/each}
      </div>
      <div class="rowline">
        <span class="lbl">{t('stage.textSize')}</span>
        <span class="stepper">
          <button onclick={() => bump(-1)} aria-label={t('stage.smaller')}>A−</button>
          <span class="val">{Math.round(prefs.size * 100)}%</span>
          <button onclick={() => bump(1)} aria-label={t('stage.bigger')}>A+</button>
        </span>
      </div>
      <label class="rowline">
        <span class="lbl">{t('stage.showNext')}</span>
        <input type="checkbox" checked={prefs.next} onchange={(e) => (prefs = { ...prefs, next: (e.target as HTMLInputElement).checked })} />
      </label>
      <div class="rowline">
        <span class="lbl">{t('stage.transpose')}</span>
        <span class="stepper">
          <button onclick={() => (prefs = { ...prefs, transpose: Math.max(-11, prefs.transpose - 1) })} aria-label={t('remote.transposeDown')}>−</button>
          <span class="val">{prefs.transpose > 0 ? `+${prefs.transpose}` : prefs.transpose}</span>
          <button onclick={() => (prefs = { ...prefs, transpose: Math.min(11, prefs.transpose + 1) })} aria-label={t('remote.transposeUp')}>+</button>
        </span>
      </div>
      <label class="rowline">
        <span class="lbl">{t('stage.language')}</span>
        <select value={prefs.lang} onchange={(e) => (prefs = { ...prefs, lang: (e.target as HTMLSelectElement).value })}>
          <option value="">{t('stage.langAuto')}</option>
          {#each Object.entries(LOCALES) as [code, l] (code)}<option value={code}>{l.name}</option>{/each}
        </select>
      </label>
      <div class="link">
        <span class="lbl">{t('stage.linkTitle')}</span>
        <code>{urlFor(prefs)}</code>
        <button onclick={copyLink}>{copied ? t('stage.copied') : t('stage.copyLink')}</button>
      </div>
      <p class="keys">{t('stage.keys')}</p>
    </div>
  {/if}
</div>

<style>
  :global(html), :global(body) { margin: 0; height: 100%; background: #000; overflow: hidden; }
  :global(body) { font-family: 'Inter Variable', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Noto Sans', Arial, sans-serif; color: #f2f4f7; -webkit-text-size-adjust: 100%; }
  .stage {
    --chord: #f5b83d; --muted: #8b93a1; --line: #232831; --panel: #111419; --live: #f0444b; --accent: #3d8bff; --ok: #2fbf71;
    position: fixed; inset: 0; display: flex; flex-direction: column; background: #000; cursor: none; user-select: none;
  }
  .stage.tools { cursor: default; }

  /* top bar */
  .bar { flex: none; display: flex; align-items: center; gap: 2vmin; padding: 1.4vmin 2.4vmin; border-bottom: 1px solid var(--line); background: #07080a; min-height: 9vmin; }
  .where { flex: 1; min-width: 0; display: flex; align-items: center; gap: 1.6vmin; }
  .part { flex: none; background: var(--c); color: #fff; font-weight: 700; font-size: 3.6vmin; padding: 0.5vmin 1.6vmin; border-radius: 1vmin; white-space: nowrap; }
  .part.small { font-size: 2.4vmin; padding: 0.3vmin 1.1vmin; }
  .item { font-size: 3.2vmin; color: #c9ced6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .flags { display: flex; gap: 1vmin; }
  .flag { font-size: 2.3vmin; font-weight: 700; padding: 0.4vmin 1.2vmin; border-radius: 0.8vmin; border: 1px solid #3a414d; color: #dfe3ea; white-space: nowrap; }
  .flag.amber { background: var(--chord); border-color: var(--chord); color: #1b1400; }
  .flag.red { background: var(--live); border-color: var(--live); color: #fff; }
  .clocks { display: flex; align-items: stretch; gap: 2.6vmin; }
  .clk { display: flex; flex-direction: column; align-items: flex-end; line-height: 1; }
  .clk .v { font-size: 5vmin; font-weight: 650; font-variant-numeric: tabular-nums; }
  .clk .k { font-size: 1.7vmin; color: var(--muted); margin-top: 0.5vmin; text-transform: uppercase; letter-spacing: 0.06em; white-space: nowrap; }
  .clk.timer .v { color: var(--ok); }
  .clk.paused .v { color: #c9ced6; }
  .clk.warn .v { color: var(--chord); }
  .clk.over .v { color: var(--live); animation: pulse 1s steps(2) infinite; }
  .clk.now { padding-left: 2.6vmin; border-left: 1px solid var(--line); }

  /* lyrics and chords */
  .body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .current { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 2vmin 3vmin; }
  .current.with-next { flex: 64; }
  .next { flex: 30; min-height: 0; display: flex; flex-direction: column; padding: 1.2vmin 3vmin 2vmin; border-top: 0.5vmin solid #1e232b; background: #050607; }
  .cap { display: flex; align-items: center; gap: 1.4vmin; font-size: 2.3vmin; color: var(--muted); text-transform: uppercase; letter-spacing: 0.08em; font-weight: 600; margin-bottom: 0.8vmin; }
  .newitem { text-transform: none; letter-spacing: 0; color: #c9ced6; font-weight: 500; }
  .fitbox { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center;
    font-size: var(--fs, 60px); line-height: 1.18; font-weight: 650; --fs: 60px; text-wrap: balance; }
  .ln { display: block; }
  .fitbox:global(.nowrap) .ln { white-space: nowrap; }
  .nextbox { color: #9aa3b0; font-weight: 500; }
  .chordbox { align-items: flex-start; text-align: left; line-height: 1.08; }
  .cl { display: flex !important; flex-wrap: wrap; margin-bottom: 0.35em; }
  .fitbox:global(.nowrap) .cl { flex-wrap: nowrap; }
  .nextbox .cl { justify-content: center; }
  .chordnext { align-items: flex-start; text-align: left; }
  .chordnext .cl { justify-content: flex-start; }
  .chordbox .cl { justify-content: flex-start; }
  .seg { display: inline-flex; flex-direction: column; white-space: pre; }
  .ch { color: var(--chord); font-weight: 750; font-size: 0.78em; padding-right: 0.3em; min-height: 1.05em; }
  .nextbox .ch { opacity: 0.8; }
  .under { font-size: 0.62em; font-style: italic; color: var(--muted); margin-top: -0.15em; }
  .nochords { text-align: center; color: var(--muted); font-size: 2.2vmin; }
  .waiting { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--muted); font-size: 5vmin; gap: 2vmin; }
  .waiting.cd span { font-size: 4.5vmin; color: #c9ced6; }
  .waiting.cd strong { font-size: 20vmin; color: #fff; font-variant-numeric: tabular-nums; font-weight: 650; }
  .pic { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; }
  .pic img { max-width: 100%; max-height: 100%; object-fit: contain; }
  .end { flex: 1; display: flex; align-items: center; justify-content: center; color: var(--muted); font-size: 3vmin; }

  /* slides */
  .slides { flex: 1; min-height: 0; display: grid; grid-template-columns: 63fr 37fr; gap: 2.4vmin; padding: 2.4vmin; }
  .now-slide { display: flex; align-items: center; min-width: 0; }
  .side { display: flex; flex-direction: column; gap: 0.6vmin; min-width: 0; min-height: 0; }
  .frame { position: relative; width: 100%; aspect-ratio: 16 / 9; background: #000; border: 0.4vmin solid #2b313b; border-radius: 1vmin; overflow: hidden; flex: none; }
  .frame.live { border-color: var(--live); }
  .side .end { flex: none; margin-top: -0.6vmin; font-size: 2vmin; }
  .notes { flex: 1; min-height: 0; overflow: auto; white-space: pre-wrap; font-size: calc(3vmin * var(--ts)); line-height: 1.35; color: #e8eaee; background: var(--panel); border-radius: 1vmin; padding: 1.4vmin 1.8vmin; }

  /* clock */
  .bigclock { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4vmin; padding: 3vmin; }
  .time { font-size: calc(26vmin * var(--ts)); font-weight: 650; font-variant-numeric: tabular-nums; line-height: 0.9; letter-spacing: -0.02em; }
  .row { display: flex; gap: 3vmin; flex-wrap: wrap; justify-content: center; width: 100%; }
  .tile { display: flex; flex-direction: column; align-items: center; min-width: 34vmin; padding: 2vmin 3vmin; border-radius: 1.6vmin; background: var(--panel); border: 1px solid var(--line); }
  .tile .k, .info .k { font-size: 2.2vmin; color: var(--muted); text-transform: uppercase; letter-spacing: 0.08em; font-weight: 600; }
  .tile .v { font-size: calc(11vmin * var(--ts)); font-weight: 650; font-variant-numeric: tabular-nums; line-height: 1.1; color: var(--ok); }
  .tile.warn .v { color: var(--chord); }
  .tile.ends .v { color: #f2f4f7; }
  .tile.over { border-color: var(--live); }
  .tile.over .v { color: var(--live); animation: pulse 1s steps(2) infinite; }
  .meter { width: 100%; height: 0.8vmin; border-radius: 1vmin; background: #232831; overflow: hidden; margin-top: 1vmin; }
  .meter span { display: block; height: 100%; background: currentColor; color: var(--ok); }
  .tile.warn .meter span { color: var(--chord); }
  .tile.over .meter span { color: var(--live); }
  .row.small { gap: 6vmin; }
  .info { display: flex; flex-direction: column; align-items: center; max-width: 44vw; }
  .info .v { font-size: 3.6vmin; color: #dfe3ea; text-align: center; }

  /* operator message */
  .message { flex: none; display: flex; align-items: center; gap: 2.4vmin; padding: 1.8vmin 3vmin; background: #3a2a05; border-top: 0.5vmin solid var(--chord); color: #fff; animation: rise 0.35s ease; }
  .message .from { flex: none; font-size: 2vmin; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 700; color: var(--chord); }
  .message .text { font-size: calc(5.2vmin * var(--ts)); font-weight: 700; line-height: 1.15; }
  .message.fresh { animation: rise 0.35s ease, flash 0.8s ease-in-out 0.35s 5; }

  .offline { position: fixed; left: 50%; top: 11vmin; transform: translateX(-50%); background: #3b1013; border: 1px solid var(--live); color: #fff; padding: 0.8vmin 2vmin; border-radius: 1vmin; font-size: 2.4vmin; }

  /* options */
  .gear { position: fixed; right: 1.6vmin; bottom: 1.6vmin; width: 52px; height: 52px; border-radius: 50%; border: 1px solid #2b313b; background: rgba(17, 20, 25, 0.92); color: #e8eaee;
    display: grid; place-items: center; cursor: pointer; opacity: 0; pointer-events: none; transition: opacity 0.2s; }
  .tools .gear { opacity: 1; pointer-events: auto; }
  .menu { position: fixed; right: 1.6vmin; bottom: calc(1.6vmin + 62px); width: min(440px, calc(100vw - 3.2vmin)); max-height: calc(100vh - 100px); overflow: auto;
    background: #111419; border: 1px solid #2b313b; border-radius: 12px; padding: 14px 16px; font-size: 14px; box-shadow: 0 10px 40px rgba(0, 0, 0, 0.6); cursor: default; user-select: text; }
  .menu-head { display: flex; align-items: center; justify-content: space-between; }
  .menu-head strong { font-size: 16px; }
  .menu button, .menu select { font: inherit; color: inherit; min-height: 44px; border-radius: 8px; border: 1px solid #2b313b; background: #1a1e25; cursor: pointer; padding: 0 12px; }
  .x { width: 44px; padding: 0 !important; }
  .help, .keys { color: var(--muted); font-size: 12.5px; margin: 4px 0 10px; }
  .keys { margin: 10px 0 0; }
  .lbl { font-weight: 600; font-size: 13px; }
  .choices { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin: 6px 0 8px; }
  .choices button { display: flex; flex-direction: column; align-items: flex-start; justify-content: center; text-align: left; padding: 8px 10px; gap: 1px; }
  .choices button:first-child { grid-column: 1 / -1; }
  .choices small { color: var(--muted); font-size: 11.5px; }
  .choices button.on { border-color: var(--accent); background: rgba(61, 139, 255, 0.16); }
  .rowline { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; border-top: 1px solid var(--line); }
  .rowline input[type='checkbox'] { width: 22px; height: 22px; accent-color: var(--accent); }
  .stepper { display: inline-flex; align-items: center; gap: 6px; }
  .stepper button { min-width: 48px; }
  .val { min-width: 48px; text-align: center; font-variant-numeric: tabular-nums; }
  .link { display: flex; flex-direction: column; gap: 6px; padding-top: 8px; border-top: 1px solid var(--line); }
  .link code { font-size: 12px; background: #0b0d10; border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; word-break: break-all; }
  .link button { align-self: flex-start; }

  @keyframes pulse { 50% { opacity: 0.35; } }
  @keyframes rise { from { transform: translateY(100%); } to { transform: none; } }
  @keyframes flash { 50% { background: #7a5608; } }

  /* Phones held upright: stack, smaller bar. */
  @media (orientation: portrait) {
    .bar { flex-wrap: wrap; }
    .where { flex-basis: 100%; }
    .clocks { margin-left: auto; }
    .slides { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
  }
  @media (prefers-reduced-motion: reduce) {
    .message, .message.fresh, .clk.over .v, .tile.over .v { animation: none; }
  }
</style>
