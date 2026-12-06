<script lang="ts">
  import Icon from '../shared/Icon.svelte';
  import { app } from '../store.svelte';
  import SlideView from '../shared/SlideView.svelte';
  import Arrow from '../shared/Arrow.svelte';
  import SlideThumb from './SlideThumb.svelte';
  import ServiceList from './ServiceList.svelte';
  import { colorFor, groupSlides } from '../shared/sections';

  let messageOpen = $state(false);
  let message = $state('');

  const live = $derived(app.live?.live);
  const layers = $derived(app.live?.layers);
  const groups = $derived(live ? groupSlides(live.slides, (k, n) => app.label(k, n), live.itemType) : []);
  const nextIndex = $derived(live && live.slideIndex + 1 < live.slides.length ? live.slideIndex + 1 : -1);

  async function showMessage() {
    if (!message.trim()) return;
    await app.send({ type: 'message.show', text: message });
    messageOpen = false;
  }

  function toggleClear() {
    if (layers && !layers.contentVisible) app.goToSlide(live?.slideIndex ?? 0);
    else app.send({ type: 'layer.clear', layer: 'content' });
  }
</script>

<div class="live-mode">
  <nav class="col service-col" aria-label={app.t('live.service')}>
    <ServiceList />
  </nav>

  <main class="col slides-col">
    {#if live?.itemId}
      <div class="slides-head">
        <h1>{live.itemTitle}</h1>
        <span class="muted">{app.t('plan.slideCount', { count: live.slides.length })}</span>
      </div>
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
            imageOnly={s.imageOnly}
            onclick={() => app.goToSlide(i)} />
        {/each}
      </div>
    {:else}
      <div class="nothing">
        <div class="big-icon"><Icon name="play" size={26} /></div>
        <p>{app.live?.plan ? app.t('live.pickItem') : app.t('live.noPlanHelp')}</p>
      </div>
    {/if}
  </main>

  <aside class="col side-col">
    <div class="cap"><span class="dot"></span>{app.t('live.onScreen')}
      {#if layers?.black}<span class="flag">{app.t('live.black')}</span>{/if}
      {#if layers?.logo}<span class="flag neutral">{app.t('live.logo')}</span>{/if}
      {#if layers && !layers.contentVisible}<span class="flag neutral">{app.t('live.textHidden')}</span>{/if}
    </div>
    <SlideView layers kind="live" label={app.t('live.onScreen')} />
    <div class="cap">{app.t('live.nextUp')}</div>
    {#if live?.next}
      <SlideView content={live.next} kind="next" label={app.t('live.nextUp')} />
    {:else}
      <div class="end">{app.t('live.endOfPlan')}</div>
    {/if}

    <div class="nav">
      <button onclick={() => app.prev()} aria-label={app.t('live.prev')}><Arrow dir="left" /> {app.t('live.prev')}</button>
      <button class="primary" onclick={() => app.next()} aria-label={app.t('live.next')}>{app.t('live.next')} <Arrow /></button>
    </div>
    <div class="quick">
      <button class:on={layers && !layers.contentVisible} aria-pressed={!!layers && !layers.contentVisible} onclick={toggleClear}>{app.t('live.clear')}</button>
      <button class:on={layers?.logo} aria-pressed={!!layers?.logo} onclick={() => app.send({ type: 'output.logo' })}>{app.t('live.logo')}</button>
      <button class="danger" class:on={layers?.black} aria-pressed={!!layers?.black} onclick={() => app.send({ type: 'output.black' })}>{app.t('live.black')}</button>
    </div>
    <div class="more">
      <button class="ghost" class:on-msg={!!layers?.message} onclick={() => (layers?.message ? app.send({ type: 'message.clear' }) : (messageOpen = !messageOpen))}>
        <Icon name="message" size={15} />{layers?.message ? app.t('live.clearMessage') : app.t('live.message')}
      </button>
      <button class="ghost" onclick={() => app.send({ type: 'history.undo' })}><Icon name="undo" size={15} />{app.t('live.undo')}</button>
    </div>
    {#if messageOpen}
      <form class="row" onsubmit={(e) => { e.preventDefault(); showMessage(); }}>
        <input class="grow" bind:value={message} placeholder={app.t('live.messagePlaceholder')} maxlength="300" />
        <button class="primary" type="submit">{app.t('live.send')}</button>
      </form>
    {/if}
    <p class="keys muted">{app.t('live.keys')}</p>
  </aside>

  {#if groups.length > 1}
    <footer class="jump">
      <span class="muted">{app.t('live.jumpTo')}</span>
      {#each groups as g, gi (g.first)}
        <button style="--c: {g.color}" class:current={live && live.slides[live.slideIndex]?.groupIndex === g.groupIndex} onclick={() => app.goToSlide(g.first)}>
          {#if gi < 9}<kbd>{gi + 1}</kbd>{/if}{g.label}
        </button>
      {/each}
    </footer>
  {/if}
</div>

<style>
  .live-mode {
    height: 100%;
    display: grid;
    grid-template-columns: 260px minmax(0, 1fr) minmax(340px, 30%);
    grid-template-rows: minmax(0, 1fr) auto;
    grid-template-areas: 'service slides side' 'jump jump jump';
  }
  .col { min-height: 0; overflow-y: auto; }
  .service-col { grid-area: service; background: var(--bg-2); border-right: 1px solid var(--line); padding: 14px 10px; }
  .slides-col { grid-area: slides; padding: 16px 20px 20px; }
  .side-col { grid-area: side; background: var(--bg-2); border-left: 1px solid var(--line); padding: 16px 18px; display: flex; flex-direction: column; gap: 10px; }
  .slides-head { display: flex; align-items: baseline; gap: 12px; margin-bottom: 14px; }
  h1 { margin: 0; font-size: 22px; font-weight: 650; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; align-content: start; }
  .nothing { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--muted); text-align: center; gap: 8px; }
  .big-icon { width: 72px; height: 72px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 28px; background: var(--panel); border: 1px solid var(--line); }
  .cap { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); font-weight: 600; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--live); }
  .flag { background: var(--live); color: #fff; border-radius: 6px; padding: 1px 7px; font-size: 11px; font-weight: 700; }
  .flag.neutral { background: var(--panel-2); color: var(--text); border: 1px solid var(--line); }
  .end { aspect-ratio: 16 / 9; border: 2px dashed var(--line); border-radius: 12px; display: flex; align-items: center; justify-content: center; color: var(--muted); }
  .nav { display: grid; grid-template-columns: 1fr 1.6fr; gap: 10px; margin-top: 4px; }
  .nav button { min-height: 58px; font-size: 18px; }
  .quick { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .quick button { min-height: 50px; font-size: 14px; font-weight: 600; }
  .quick button.on { background: #3b4252; border-color: #566074; color: #fff; }
  .quick button.danger { background: var(--live-soft); border-color: var(--live); }
  .quick button.danger.on { background: var(--live); color: #fff; }
  .more { display: flex; gap: 6px; }
  .more button { flex: 1; min-height: 40px; font-size: 14px; color: var(--muted); }
  .more .on-msg { color: var(--live); border-color: var(--live); }
  .keys { font-size: 12px; line-height: 1.6; margin: 2px 0 0; }
  .jump { grid-area: jump; display: flex; align-items: center; gap: 8px; padding: 10px 16px; border-top: 1px solid var(--line); background: var(--bg-2); overflow-x: auto; font-size: 13px; }
  .jump button { flex: none; min-height: 40px; padding: 0 14px; border: 2px solid var(--c); background: transparent; color: var(--text); font-weight: 600; font-size: 14px; display: flex; align-items: center; gap: 8px; }
  .jump button.current { background: var(--c); color: #fff; }
  kbd { font: inherit; font-size: 11px; opacity: 0.7; }

  /* Small laptops and tablets in landscape. */
  @media (max-width: 1180px) {
    .live-mode { grid-template-columns: 220px minmax(0, 1fr) 320px; }
    .grid { grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); }
  }
  /* Phones and upright tablets: what is on screen first, then the slides. */
  @media (max-width: 860px) {
    .live-mode {
      display: flex;
      flex-direction: column;
      overflow-y: auto;
    }
    .col { overflow: visible; }
    .side-col { order: 1; border: 0; }
    .jump { order: 2; border: 0; }
    .slides-col { order: 3; padding: 12px 16px; }
    .service-col { order: 4; border: 0; }
    .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  }
</style>
