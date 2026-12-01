<script lang="ts">
  import { app } from './store.svelte';

  let messageOpen = $state(false);
  let message = $state('');

  const layers = $derived(app.live?.layers);

  async function showMessage() {
    if (!message.trim()) return;
    await app.send({ type: 'message.show', text: message });
    messageOpen = false;
  }
</script>

<div class="controls">
  <div class="nav">
    <button class="prev" onclick={() => app.send({ type: 'slide.prev' })} aria-label={app.t('live.prev')}>◀ {app.t('live.prev')}</button>
    <button class="primary next" onclick={() => app.send({ type: 'slide.next' })} aria-label={app.t('live.next')}>{app.t('live.next')} ▶</button>
  </div>
  <div class="quick">
    <button class="danger" class:on={layers?.black} onclick={() => app.send({ type: 'output.black' })} aria-pressed={!!layers?.black}>{app.t('live.black')}</button>
    <button class="toggle" class:on={layers && !layers.contentVisible} onclick={() => app.send(layers && !layers.contentVisible ? { type: 'slide.go', index: app.live?.live.slideIndex ?? 0 } : { type: 'layer.clear', layer: 'content' })}>{app.t('live.clear')}</button>
    <button class="toggle" class:on={layers?.logo} onclick={() => app.send({ type: 'output.logo' })} aria-pressed={!!layers?.logo}>{app.t('live.logo')}</button>
    <button class="toggle" class:on={!!layers?.message} onclick={() => (layers?.message ? app.send({ type: 'message.clear' }) : (messageOpen = !messageOpen))}>{app.t('live.message')}</button>
    <button onclick={() => app.send({ type: 'history.undo' })} aria-label={app.t('live.undo')}>↶</button>
  </div>
  {#if messageOpen}
    <form class="message row" onsubmit={(e) => { e.preventDefault(); showMessage(); }}>
      <input class="grow" bind:value={message} placeholder={app.t('live.messagePlaceholder')} maxlength="300" />
      <button class="primary" type="submit">{app.t('live.send')}</button>
    </form>
  {/if}
</div>

<style>
  .nav { display: grid; grid-template-columns: 1fr 2fr; gap: 8px; }
  .nav button { min-height: 64px; font-size: 19px; }
  .quick { display: grid; grid-template-columns: repeat(4, 1fr) auto; gap: 6px; margin-top: 8px; }
  .quick button { padding: 0 6px; font-size: 14px; min-height: 44px; }
  .message { margin-top: 8px; }
  @media (min-width: 900px) {
    .nav button { min-height: 88px; font-size: 22px; }
  }
</style>
