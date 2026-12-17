<script lang="ts">
  /**
   * Live: run the service. Left, what's in the service; middle, the slides of
   * the item on screen; right, what the church sees now and what comes next.
   */
  import { app } from '../store.svelte';
  import SlideView from '../shared/SlideView.svelte';
  import Icon from '../shared/Icon.svelte';
  import { hint } from '../shared/hint';
  import SlideThumb from './SlideThumb.svelte';
  import SidePanel from './SidePanel.svelte';
  import FirstHint from './FirstHint.svelte';
  import StartScreen from './StartScreen.svelte';
  import MediaControls from '../shared/MediaControls.svelte';
  import AutoAdvance from '../shared/AutoAdvance.svelte';
  import TeamTools from './TeamTools.svelte';
  import { colorFor, groupSlides } from '../shared/sections';

  const live = $derived(app.live?.live);
  const layers = $derived(app.live?.layers);
  const plan = $derived(app.live?.plan);
  const groups = $derived(live ? groupSlides(live.slides, (k, n) => app.label(k, n), live.itemType) : []);
  const nextIndex = $derived(live && live.slideIndex + 1 < live.slides.length ? live.slideIndex + 1 : -1);
  const current = $derived(live ? groups.find((g) => g.groupIndex === live.slides[live.slideIndex]?.groupIndex) : undefined);
  const nextLabel = $derived(live && nextIndex >= 0 ? app.label(live.slides[nextIndex]?.labelKey, live.slides[nextIndex]?.labelNumber) : '');
  /** On the last slide of an item, Next moves into the next part of the service: say which. */
  const nextItem = $derived.by(() => {
    if (!live?.itemId || !plan || live.slideIndex < live.slides.length - 1) return null;
    const items = plan.items.filter((i) => i.type !== 'header');
    const idx = items.findIndex((i) => i.id === live.itemId);
    return idx >= 0 ? (items[idx + 1] ?? null) : null;
  });
  const empty = $derived(!plan || plan.items.filter((i) => i.type !== 'header').length === 0);
  /** Nothing on screen yet: the item the first Next (or clicker press) will start. */
  const firstUp = $derived.by(() => {
    if (live?.itemId || !plan) return null;
    const id = app.live?.preview.itemId;
    const items = plan.items.filter((i) => i.type !== 'header');
    return items.find((i) => i.id === id) ?? items[0] ?? null;
  });
  const firstTitle = $derived(firstUp ? firstUp.title || app.t(`item.${firstUp.type}`) : '');

  /** Which of the live song's languages are on screen: one of them, or both. */
  const songLangs = $derived((live?.itemLanguages ?? []).slice(0, 2));
  const shownLangs = $derived.by(() => {
    const chosen = (app.live?.settings.languages ?? []).filter((l) => songLangs.includes(l));
    return chosen.length ? chosen : songLangs.slice(0, 1);
  });
  function langName(code: string): string {
    const key = `common.language.${code}`;
    const known = app.t(key);
    if (known !== key) return known;
    try {
      return new Intl.DisplayNames([app.locale], { type: 'language' }).of(code) ?? code;
    } catch {
      return code;
    }
  }
  function showLangs(langs: string[]) {
    app.send({ type: 'settings.languages', languages: langs });
  }

  function toggleText() {
    if (layers && !layers.contentVisible) app.goToSlide(live?.slideIndex ?? 0);
    else app.send({ type: 'layer.clear', layer: 'content' });
  }
</script>

<div class="live-mode">
  <nav class="col service-col" aria-label={app.t('live.service')}>
    <SidePanel />
  </nav>

  <main class="col slides-col">
    {#if live?.itemId}
      <div class="slides-head">
        <h1>{live.itemTitle}</h1>
        <span class="muted">{app.t('plan.slideCount', { count: live.slides.length })}</span>
      </div>
      {#if app.showHint('live.clickSlide')}
        <FirstHint id="live.clickSlide" step={2} title={app.t('hints.clickSlideTitle')} text={app.t('hints.clickSlide')} />
      {/if}
      <div class="grid">
        {#each live.slides as s, i (s.id + i)}
          <SlideThumb
            text={s.text ?? [s.preview]}
            label={app.label(s.labelKey, s.labelNumber) || live.itemTitle || ''}
            color={colorFor(s.labelKey, live.itemType)}
            num={i + 1}
            live={i === live.slideIndex}
            next={i === nextIndex}
            countdownSec={s.countdownSec}
            image={s.image}
            video={s.video}
            audio={!!s.audio}
            design={s.design}
            imageOnly={s.imageOnly}
            onclick={() => app.goToSlide(i)} />
        {/each}
      </div>
    {:else if empty}
      <StartScreen />
    {:else}
      <div class="nothing">
        <div class="big-icon"><Icon name="play" size={26} /></div>
        {#if firstUp}
          <h2>{app.t('live.readyTitle')}</h2>
          <button class="primary start" onclick={() => app.next()} use:hint={{ text: app.t('live.startHint'), key: '→ / Space' }}>
            <Icon name="play" />{app.t('live.startWith', { title: firstTitle })}
          </button>
          <p>{app.t('live.startHint')}</p>
        {:else}
          <h2>{app.t('live.pickItemTitle')}</h2>
          <p>{app.t('live.pickItem')}</p>
        {/if}
      </div>
    {/if}
    {#if groups.length > 1}
      <footer class="jump">
        <span class="eyebrow">{app.t('live.jumpTo')}</span>
        {#each groups as g, gi (g.first)}
          <button style="--c: {g.color}" class:current={current?.first === g.first} onclick={() => app.goToSlide(g.first)} use:hint={gi < 9 ? { text: app.t('live.jumpHint', { part: g.label }), key: String(gi + 1) } : app.t('live.jumpHint', { part: g.label })}>
            {#if gi < 9}<kbd>{gi + 1}</kbd>{/if}{g.label}
          </button>
        {/each}
      </footer>
    {/if}
  </main>

  <aside class="col side-col">
    <div class="cap">
      <span class="live-badge">{app.t('live.liveBadge')}</span>
      <span class="eyebrow">{app.t('live.programTitle')}</span>
      <span class="grow"></span>
      {#if app.live?.practice}<span class="flag practice" use:hint={app.t('practice.banner')}>{app.t('practice.toggle')}</span>{/if}
      {#if layers?.black}<span class="flag">{app.t('live.black')}</span>{/if}
      {#if layers?.logo}<span class="flag neutral">{app.t('live.logo')}</span>{/if}
      {#if layers && !layers.contentVisible}<span class="flag neutral">{app.t('live.textHidden')}</span>{/if}
      {#if app.live && !app.live.stream.visible}<button class="flag neutral link" onclick={() => app.send({ type: 'stream.set', stream: { visible: true } })} use:hint={{ text: app.t('stream.flagHint'), key: 'S' }}>{app.t('stream.hiddenFlag')}</button>{/if}
      {#if live?.itemId && current}<span class="pos muted">{current.label} · {live.slideIndex + 1}/{live.slides.length}</span>{/if}
    </div>
    <SlideView layers kind="live" label={app.t('live.onScreen')} />
    {#if songLangs.length > 1}
      <div class="langs seg-ctl" role="group" aria-label={app.t('live.lyricsLanguage')}
        use:hint={{ title: app.t('live.lyricsLanguage'), text: app.t('live.lyricsLanguageHint') }}>
        {#each songLangs as l (l)}
          <button aria-pressed={shownLangs.length === 1 && shownLangs[0] === l} onclick={() => showLangs([l])}>{langName(l)}</button>
        {/each}
        <button aria-pressed={shownLangs.length === 2} onclick={() => showLangs(shownLangs.length === 1 && shownLangs[0] === songLangs[1] ? [songLangs[1]!, songLangs[0]!] : songLangs)}>{app.t('live.bothLanguages')}</button>
      </div>
    {/if}
    <AutoAdvance />
    <MediaControls />

    <div class="cap"><span class="eyebrow">{app.t('live.nextUp')}{nextLabel ? ` · ${nextLabel}` : ''}</span></div>
    {#if live?.next}
      <div class="next-wrap"><SlideView content={live.next} kind="next" label={app.t('live.nextUp')} /></div>
    {:else if firstUp}
      <button class="end first" onclick={() => app.next()} use:hint={{ text: app.t('live.startHint'), key: '→' }}><small>{app.t('live.startsWith')}</small>{firstTitle}</button>
    {:else}
      <div class="end">{app.t('live.endOfPlan')}</div>
    {/if}

    <div class="nav">
      <button onclick={() => app.prev()} use:hint={{ text: app.t('live.prevHint'), key: '←' }}><Icon name="left" />{app.t('live.prev')}</button>
      <button class="primary" onclick={() => app.next()} use:hint={{ text: nextItem ? app.t('live.nextItemHint', { title: nextItem.title || app.t(`item.${nextItem.type}`) }) : app.t('live.nextHint'), key: '→ / Space' }}>
        {#if firstUp}{app.t('live.startService')}{:else if nextItem}<span class="next-item"><small>{app.t('live.nextItem')}</small>{nextItem.title || app.t(`item.${nextItem.type}`)}</span>{:else}{app.t('live.nextSlide')}{/if}<Icon name="right" /></button>
    </div>
    <div class="layers">
      <button class:on={layers && !layers.contentVisible} aria-pressed={!!layers && !layers.contentVisible} onclick={toggleText}
        use:hint={{ title: app.t('live.hideText'), text: app.t('live.hideTextHint'), key: 'C' }}>
        <strong>{app.t('live.hideText')}</strong><small>{layers && !layers.contentVisible ? app.t('live.stateOn') : app.t('live.stateOff')}</small>
      </button>
      <button class:on={layers?.logo} aria-pressed={!!layers?.logo} onclick={() => app.send({ type: 'output.logo' })}
        use:hint={{ title: app.t('live.logo'), text: app.t('live.logoHint'), key: 'L' }}>
        <strong>{app.t('live.logo')}</strong><small>{layers?.logo ? app.t('live.stateOn') : app.t('live.stateOff')}</small>
      </button>
      <button class="danger" class:on={layers?.black} aria-pressed={!!layers?.black} onclick={() => app.send({ type: 'output.black' })}
        use:hint={{ title: app.t('live.black'), text: app.t('live.blackHint'), key: 'B' }}>
        <strong>{app.t('live.black')}</strong><small>{layers?.black ? app.t('live.stateOn') : app.t('live.stateOff')}</small>
      </button>
    </div>
    <button class="clear-all" onclick={() => app.send({ type: 'layer.clear', layer: 'all' })} use:hint={{ text: app.t('live.clearAllHint'), key: 'Esc' }}>{app.t('live.clearAll')} <kbd>Esc</kbd></button>

    <TeamTools />
  </aside>
</div>

<style>
  .live-mode {
    height: 100%;
    display: grid;
    grid-template-columns: 260px minmax(0, 1fr) minmax(330px, 27%);
  }
  .col { min-height: 0; overflow-y: auto; }
  .service-col { background: var(--bg-2); border-right: 1px solid var(--line); padding: 12px 8px; }
  .slides-col { display: flex; flex-direction: column; overflow: hidden; }
  .side-col { background: var(--bg-2); border-left: 1px solid var(--line); padding: 12px 14px; display: flex; flex-direction: column; gap: 9px; }
  .slides-head { display: flex; align-items: baseline; gap: 12px; padding: 14px 18px 0; }
  h1 { margin: 0; font-size: 17px; font-weight: 600; }
  .slides-col :global(.first-hint) { margin: 10px 18px 0; }
  .grid { flex: 1; min-height: 0; overflow-y: auto; padding: 12px 18px 18px; display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 12px; align-content: start; }
  .nothing { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--muted); text-align: center; gap: 6px; padding: 20px; }
  .nothing h2 { margin: 8px 0 0; font-size: 17px; color: var(--text); font-weight: 600; }
  .nothing p { margin: 0; max-width: 380px; }
  .big-icon { width: 64px; height: 64px; border-radius: 50%; display: grid; place-items: center; background: var(--panel); border: 1px solid var(--line); color: var(--accent); }
  .cap { display: flex; align-items: center; gap: 8px; min-height: 20px; }
  .live-badge { background: var(--live); color: #fff; border-radius: 4px; padding: 1px 6px; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; }
  .pos { font-size: 12px; }
  .grow { flex: 1; min-width: 0; }
  .flag { background: var(--live); color: #fff; border-radius: 4px; padding: 1px 6px; font-size: 11px; font-weight: 700; }
  .flag.practice { background: #f5b83d; color: #1b1400; }
  .flag.neutral { background: var(--panel-2); color: var(--text); border: 1px solid var(--line); }
  .flag.link { min-height: 0; height: auto; cursor: pointer; font: inherit; font-size: 11px; font-weight: 700; white-space: nowrap; padding: 1px 6px; border-radius: 4px; }
  .side-col :global(.slide-view) { border-radius: 6px; border-width: 2px; }
  .next-wrap { width: 62%; }
  .end { aspect-ratio: 16 / 9; width: 62%; border: 1px dashed var(--line-2); border-radius: 6px; display: flex; align-items: center; justify-content: center; color: var(--muted); font-size: 13px; }
  .end.first { width: 100%; aspect-ratio: auto; min-height: 64px; flex-direction: column; gap: 2px; background: transparent; font-size: 14px; font-weight: 600; color: var(--text); min-height: 0; padding: 8px; text-align: center; white-space: normal; }
  .end.first small { color: var(--muted); font-weight: 500; font-size: 12px; }
  .start { margin: 10px 0 4px; min-height: 52px; padding: 0 22px; font-size: 16px; font-weight: 600; gap: 8px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nav { display: grid; grid-template-columns: 1fr 1.8fr; gap: 8px; margin-top: 2px; }
  .nav button { min-height: 52px; font-size: 14px; font-weight: 600; }
  .nav .primary { font-size: 15px; min-width: 0; }
  .next-item { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; line-height: 1.2; }
  .next-item small { font-size: 11px; font-weight: 500; opacity: 0.85; }
  .next-item { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
  .langs { display: flex; width: 100%; }
  .langs button { flex: 1; padding: 0 8px; font-size: 13px; }
  .layers { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .layers button { min-height: 50px; flex-direction: column; gap: 0; background: transparent; }
  .layers strong { font-size: 12.5px; font-weight: 600; white-space: nowrap; }
  .layers small { font-size: 11px; color: var(--muted); }
  .layers button.on { background: var(--panel-2); border-color: var(--line-2); }
  .layers button.on small { color: var(--text); }
  .layers button.danger.on { background: var(--live); border-color: var(--live); color: #fff; }
  .layers button.danger.on small { color: #fff; }
  .clear-all { min-height: 34px; font-size: 12.5px; background: transparent; color: var(--muted); }
  kbd { font: inherit; font-size: 11px; color: var(--muted); }
  .jump { flex: none; display: flex; align-items: center; gap: 6px; padding: 8px 18px; border-top: 1px solid var(--line); background: var(--bg-2); overflow-x: auto; }
  .jump .eyebrow { margin-right: 4px; white-space: nowrap; }
  .jump button { flex: none; min-height: 32px; padding: 0 10px; border: 1px solid var(--line-2); background: transparent; color: var(--text); font-weight: 600; font-size: 12.5px; gap: 7px; box-shadow: inset 3px 0 0 var(--c); }
  .jump button.current { background: var(--c); border-color: var(--c); color: #fff; box-shadow: none; }
  .jump kbd { opacity: 0.8; color: inherit; }

  @media (max-width: 1180px) {
    .live-mode { grid-template-columns: 220px minmax(0, 1fr) 300px; }
    .grid { grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); }
  }
  /* Phones and upright tablets: what is on screen first, then the slides. */
  @media (max-width: 860px) {
    .live-mode { display: flex; flex-direction: column; overflow-y: auto; }
    .col, .slides-col { overflow: visible; }
    .side-col { order: 1; border: 0; }
    .slides-col { order: 2; }
    .service-col { order: 3; border: 0; }
    .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .next-wrap, .end { width: 100%; }
  }
</style>
