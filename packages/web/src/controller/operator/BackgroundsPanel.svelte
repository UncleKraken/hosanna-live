<script lang="ts">
  /**
   * "Backgrounds" in the rail: the moving-background library. Picking one
   * shows a live preview here; "Show behind the words" puts it on screen
   * behind songs, Bible verses and text slides.
   */
  import type { Background, Look } from '@hosanna/core';
  import { app } from '../store.svelte';
  import { usual } from '../shared/usualLook.svelte';
  import { hint } from '../shared/hint';
  import LoopLibrary from '../shared/LoopLibrary.svelte';
  import { buildBackground, injectDesignCss } from '../../lib/design-render';

  const liveBg = $derived(app.live?.layers.background);
  let chosen = $state<Background | null>(null);
  const shown = $derived<Background | null>(chosen ?? (liveBg && liveBg.kind !== 'none' ? liveBg : null));
  const onScreen = $derived(!!shown && JSON.stringify(shown) === JSON.stringify(liveBg));

  let stage = $state<HTMLDivElement | null>(null);
  $effect(() => {
    const b = shown;
    const el = stage;
    if (!el) return;
    injectDesignCss();
    el.replaceChildren();
    if (!b || b.kind === 'none') return;
    const node = buildBackground(b);
    // Draw at projector size and shrink, so it looks exactly like the screen.
    node.style.cssText += ';width:1920px;height:1080px;inset:auto;transform-origin:0 0';
    const fit = () => (node.style.transform = `scale(${el.clientWidth / 1920})`);
    fit();
    el.append(node);
  });

  async function showIt() {
    if (!shown || !app.live) return;
    const before = $state.snapshot({ look: app.live.look, background: app.live.layers.background }) as { look: Look; background: Background };
    const after = $state.snapshot(shown) as Background;
    const r = await app.send({ type: 'background.set', background: after });
    if (r.ok) {
      usual.changed(before, after);
      chosen = null;
    }
  }
</script>

<div class="bgp">
  <div class="preview">
    <div class="stage" bind:this={stage}></div>
    <div class="words">{app.t('loops.sampleWords')}</div>
    {#if onScreen}<span class="badge">● {app.t('loops.onScreen')}</span>{/if}
  </div>
  <button class="primary go" disabled={!shown || onScreen} onclick={showIt} use:hint={app.t('loops.tip.show')}>{app.t('loops.show')}</button>
  <p class="muted small">{app.t('loops.slidesTip')}</p>
  <LoopLibrary value={shown} columns={2} onpick={(b) => (chosen = b as Background)} />
</div>

<style>
  .bgp { display: flex; flex-direction: column; gap: 8px; overflow-y: auto; min-height: 0; padding-bottom: 8px; }
  .preview { position: relative; aspect-ratio: 16 / 9; border-radius: 10px; overflow: hidden; background: #000; box-shadow: 0 0 0 1px var(--line); flex: none; }
  .stage { position: absolute; inset: 0; overflow: hidden; }
  .stage :global(.hl-dbg) { position: absolute; }
  .words { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; text-align: center; padding: 0 12%; color: #fff; font-weight: 700; font-size: 15px; line-height: 1.3; text-shadow: 0 2px 6px rgba(0, 0, 0, 0.6); white-space: pre-line; }
  .badge { position: absolute; left: 6px; top: 6px; font-size: 11px; font-weight: 700; color: #fff; background: var(--live); border-radius: 5px; padding: 1px 6px; }
  .go { min-height: 44px; flex: none; }
  .small { font-size: 12.5px; margin: 0; }
</style>
