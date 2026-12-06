<script lang="ts">
  import Icon from '../shared/Icon.svelte';
  /**
   * The worship team's screen on a tablet or phone. Big current and next
   * slides, big song part buttons, swipe or arrow keys to move. What it shows
   * depends on the chosen view: singers see lyrics, musicians chords,
   * the preacher slides, notes and the clock.
   */
  import { onMount } from 'svelte';
  import { app } from '../store.svelte';
  import SlideView from '../shared/SlideView.svelte';
  import Arrow from '../shared/Arrow.svelte';
  import ChordSheet from '../shared/ChordSheet.svelte';
  import { groupSlides } from '../shared/sections';
  import { swipe, keepAwake, buzz } from '../shared/gestures';

  const live = $derived(app.live?.live);
  const layers = $derived(app.live?.layers);
  const view = $derived(app.view);
  let showChords = $state(true);
  /** Singers follow the screen; only musicians, the preacher and operators move it. */
  const canControl = $derived(view !== 'singer');
  let now = $state(Date.now());

  const groups = $derived(live ? groupSlides(live.slides, (k, n) => app.label(k, n), live.itemType) : []);
  const currentGroup = $derived(live ? (live.slides[live.slideIndex]?.groupIndex ?? -1) : -1);
  const partLabel = $derived.by(() => {
    if (!live?.itemId) return '';
    const g = groups.find((x) => x.groupIndex === currentGroup);
    if (!g) return '';
    const pos = live.slideIndex - g.first + 1;
    return g.count > 1 ? `${g.label} · ${pos}/${g.count}` : g.label;
  });
  const item = $derived(app.live?.plan?.items.find((i) => i.id === live?.itemId));
  const upcoming = $derived.by(() => {
    const items = app.live?.plan?.items.filter((i) => i.type !== 'header') ?? [];
    const idx = items.findIndex((i) => i.id === live?.itemId);
    return items.slice(idx + 1, idx + 4);
  });
  const clock = $derived(
    new Date(now + (app.conn?.clockOffset ?? 0)).toLocaleTimeString(app.locale, { hour: '2-digit', minute: '2-digit' }),
  );

  onMount(() => {
    const release = app.stayAwake ? keepAwake() : () => {};
    const t = setInterval(() => (now = Date.now()), 1000);
    return () => {
      release();
      clearInterval(t);
    };
  });

  function go(index: number) {
    buzz();
    app.goToSlide(index);
  }
</script>

<div class="remote {view}">
  <header>
    <div class="titles">
      <div class="title">{live?.itemTitle || app.live?.plan?.name || 'Hosanna Live'}</div>
      <div class="sub muted">
        {#if partLabel}<span class="dot"></span>{app.t('live.onScreen')} · {partLabel}{:else}{app.t('remote.waiting')}{/if}
      </div>
    </div>
    {#if view === 'musician'}
      <button class="pill" class:on-neutral={showChords} aria-pressed={showChords} onclick={() => (showChords = !showChords)}>{app.t('remote.chords')}</button>
    {/if}
    {#if canControl}<button class="pill black" class:on={layers?.black} aria-pressed={!!layers?.black} onclick={() => app.send({ type: 'output.black' })}>{app.t('live.black')}</button>{/if}
    <button class="pill ghost menu" onclick={() => app.setView(null)} aria-label={app.t('view.change')} title={app.t('view.change')}><Icon name="menu" /></button>
  </header>

  {#if app.status !== 'online'}
    <div class="banner">{app.t(app.status === 'connecting' ? 'conn.connecting' : 'conn.offline')}</div>
  {/if}

  {#if groups.length > 1}
    <nav class="parts" aria-label={app.t('live.jumpTo')}>
      {#each groups as g (g.first)}
        <button
          class="part"
          class:current={g.groupIndex === currentGroup}
          style="--c: {g.color}"
          aria-current={g.groupIndex === currentGroup ? 'true' : undefined}
          disabled={!canControl}
          onclick={() => go(g.first)}>{g.label}</button>
      {/each}
    </nav>
  {/if}

  <main use:swipe={{ onLeft: () => canControl && app.next(), onRight: () => canControl && app.prev() }}>
    {#if view === 'musician'}
      <section class="pane-main sheet-box" aria-label={app.t('live.onScreen')}>
        {#if layers?.black}<div class="flag">{app.t('remote.blackOn')}</div>{/if}
        {#if live?.content?.chords}
          <ChordSheet lines={live.content.chords} chords={showChords} />
        {:else if live?.content}
          <ChordSheet lines={live.content.lines[live.content.languages[0]!] ?? []} chords={false} />
          {#if live.itemType === 'song'}<p class="muted small-note">{app.t('remote.noChords')}</p>{/if}
        {:else}
          <p class="muted empty">{app.t('remote.waiting')}</p>
        {/if}
      </section>
      <aside class="pane-side">
        <div class="on-screen-mini">
          <div class="cap">{app.t('live.onScreen')}</div>
          <SlideView layers kind="live" label={app.t('live.onScreen')} />
        </div>
        <div class="cap">{app.t('live.nextUp')}</div>
        <div class="next-sheet">
          {#if live?.next?.chords}
            <ChordSheet lines={live.next.chords} chords={showChords} size="small" />
          {:else if live?.next}
            <ChordSheet lines={live.next.lines[live.next.languages[0]!] ?? []} chords={false} size="small" />
          {:else}
            <p class="muted">{app.t('live.endOfPlan')}</p>
          {/if}
        </div>
      </aside>
    {:else}
      <section class="pane-main" aria-label={app.t('live.onScreen')}>
        <div class="cap"><span class="dot"></span>{app.t('live.onScreen')}</div>
        <SlideView layers kind="live" label={app.t('live.onScreen')} />
      </section>
      <aside class="pane-side">
        <div class="cap">{app.t('live.nextUp')}</div>
        {#if live?.next}
          <SlideView content={live.next} kind="next" label={app.t('live.nextUp')} />
        {:else}
          <div class="end muted">{app.t('live.endOfPlan')}</div>
        {/if}
        {#if view === 'preacher'}
          <div class="clock" aria-label={app.t('remote.clock')}>{clock}</div>
          {#if live?.content?.notes}
            <div class="cap">{app.t('remote.slideNotes')}</div>
            <p class="notes">{live.content.notes}</p>
          {/if}
          {#if item?.notes}
            <div class="cap">{app.t('remote.notes')}</div>
            <p class="notes">{item.notes}</p>
          {/if}
          {#if upcoming.length}
            <div class="cap">{app.t('remote.upNext')}</div>
            <ol class="upcoming">
              {#each upcoming as u (u.id)}<li>{u.title}</li>{/each}
            </ol>
          {/if}
        {/if}
      </aside>
    {/if}
  </main>

  {#if canControl}
  <p class="hint muted">← {app.t('remote.swipe')} →</p>
  <div class="nav">
    <button onclick={() => (buzz(), app.prev())} aria-label={app.t('live.prev')}><Arrow dir="left" /> {app.t('live.prev')}</button>
    <button class="primary" onclick={() => (buzz(), app.next())} aria-label={app.t('live.next')}>{app.t('live.next')} <Arrow /></button>
  </div>
  {:else}
  <p class="hint muted">{app.t('remote.followOnly')}</p>
  {/if}
</div>

<style>
  .remote {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: calc(12px + env(safe-area-inset-top)) 16px calc(14px + env(safe-area-inset-bottom));
  }
  header { display: flex; align-items: center; gap: 10px; }
  .titles { flex: 1; min-width: 0; }
  .title { font-size: clamp(19px, 2.6vw, 26px); font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub { font-size: 14px; display: flex; align-items: center; gap: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; background: var(--live); flex: none; }
  .pill { font-weight: 600; padding: 0 16px; }
  .pill.on, .pill.black.on { background: var(--live); border-color: var(--live); color: #fff; }
  .pill.on-neutral { background: #3b4252; border-color: #566074; }
  .menu { font-size: 22px; padding: 0 12px; }
  .banner { background: #5a1d1d; padding: 8px 12px; border-radius: 10px; font-size: 14px; }

  .parts { display: flex; gap: 10px; overflow-x: auto; -webkit-overflow-scrolling: touch; padding-bottom: 2px; scrollbar-width: none; }
  .part {
    flex: 1 0 auto;
    min-width: 110px;
    min-height: 56px;
    font-size: 17px;
    font-weight: 600;
    color: #fff;
    background: var(--panel);
    border: 3px solid var(--c);
  }
  .part.current { background: var(--c); border-color: #fff; }
  .part:disabled { opacity: 1; cursor: default; }
  /* A soft fade on the right says "there is more, scroll". */
  .parts { mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent); -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent); padding-right: 24px; }
  .on-screen-mini { display: flex; flex-direction: column; gap: 8px; }

  main {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(260px, 34%);
    gap: 18px;
    user-select: none;
    -webkit-user-select: none;
  }
  .pane-main { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
  .pane-side { min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
  .cap { font-size: 14px; color: var(--muted); display: flex; align-items: center; gap: 6px; }
  .sheet-box { justify-content: flex-start; overflow-y: auto; background: var(--panel); border: 3px solid var(--live); border-radius: 14px; padding: 18px 22px; position: relative; }
  .next-sheet { background: var(--panel); border: 2px solid var(--accent); border-radius: 12px; padding: 12px 14px; }
  .flag { position: absolute; top: 10px; right: 12px; background: var(--live); color: #fff; font-weight: 700; padding: 2px 10px; border-radius: 8px; font-size: 14px; }
  .small-note { font-size: 14px; margin: 8px 0 0; }
  .end { aspect-ratio: 16 / 9; display: flex; align-items: center; justify-content: center; border: 2px dashed var(--line); border-radius: 12px; }
  .clock { font-size: 56px; font-weight: 700; font-variant-numeric: tabular-nums; text-align: center; padding: 8px 0; }
  .notes { margin: 0; white-space: pre-wrap; font-size: 18px; line-height: 1.45; background: var(--panel); border-radius: 10px; padding: 10px 12px; }
  .upcoming { margin: 0; padding-left: 22px; font-size: 17px; line-height: 1.7; }
  .empty { text-align: center; padding: 40px 0; }

  .hint { margin: 0; text-align: center; font-size: 13px; }
  .nav { display: grid; grid-template-columns: 1fr 2fr; gap: 12px; }
  .nav button { min-height: 72px; font-size: 22px; border-radius: 14px; }

  /* Phones and tablets held upright: stack current over next. */
  @media (max-width: 760px), (orientation: portrait) and (max-width: 1000px) {
    main { grid-template-columns: 1fr; grid-template-rows: auto auto; align-content: start; overflow-y: auto; }
    .pane-main { justify-content: flex-start; }
    .musician main { grid-template-rows: minmax(0, 1fr) auto; overflow: hidden; }
    .musician .sheet-box { min-height: 0; }
    .musician .pane-side { max-height: 28vh; overflow: hidden; }
    .musician .next-sheet { overflow: hidden; }
    /* The chord sheet already is what's on screen: don't stack a clipped copy under it. */
    .musician .on-screen-mini { display: none; }
    .part { min-width: 0; flex: none; padding: 0 16px; }
    .nav button { min-height: 64px; font-size: 19px; white-space: nowrap; padding: 0 10px; }
    header { gap: 6px; }
    .pill { padding: 0 12px; font-size: 15px; min-height: 44px; }
    .menu { padding: 0 10px; }
    .sub { font-size: 13px; }
    .title { font-size: 19px; }
  }
</style>
