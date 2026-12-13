<script lang="ts">
  /**
   * Settings › Livestream: words over the camera picture in OBS, vMix or any
   * streaming app that takes a web page. The preview uses the same Renderer
   * as the stream page itself, over a sample camera picture.
   */
  import { onMount } from 'svelte';
  import { defaultStreamLook, LOOK_FONTS, type LiveState, type StreamLook } from '@hosanna/core';
  import { Renderer } from '../../lib/renderer';
  import { app } from '../store.svelte';
  import { hint } from '../shared/hint';
  import Icon from '../shared/Icon.svelte';
  import { streamUrl } from './stream';

  let { base }: { base: string } = $props();

  const st = $derived<StreamLook>(app.live?.stream ?? defaultStreamLook());
  const set = (patch: Partial<StreamLook>) => app.send({ type: 'stream.set', stream: patch });

  const styles = ['bar', 'clean', 'full'] as const;
  const backgrounds = ['transparent', 'green', 'blue', 'black', 'live'] as const;
  const swatch: Record<string, string> = { green: '#00b140', blue: '#0047bb', black: '#000' };

  const link = $derived(streamUrl(base));
  const fixedLink = $derived(streamUrl(base, st));
  let copied = $state('');
  async function copy(text: string, which: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older browsers and plain-http pages: select-and-copy fallback.
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    copied = which;
    setTimeout(() => (copied = ''), 1800);
  }

  // ---- preview ----
  let box: HTMLDivElement;
  let renderer: Renderer | null = null;
  const sample = $derived(app.t('stream.sampleLines').split('\n'));
  function previewState(): LiveState | null {
    const s = app.live;
    if (!s) return null;
    if (s.live.content && s.layers.contentVisible && !s.layers.black) return s;
    // Nothing live: show sample words so the look can be set up before the service.
    return {
      ...s,
      layers: { ...s.layers, contentVisible: true, black: false, logo: false },
      live: { ...s.live, content: { lines: { sample }, languages: ['sample'], footer: app.t('stream.sampleFooter') } },
    };
  }
  onMount(() => {
    renderer = new Renderer(box, { profile: 'stream', fade: 150 });
    const s = previewState();
    if (s) renderer.update(s);
    return () => renderer?.destroy();
  });
  $effect(() => {
    const s = previewState();
    if (s && renderer) renderer.update(s);
  });
  const usingSample = $derived(!app.live?.live.content || !app.live.layers.contentVisible || app.live.layers.black);
</script>

<section class="card hero">
  <div class="prev-head">
    <h3>{app.t('stream.preview')}</h3>
    {#if usingSample}<span class="muted small">{app.t('stream.sampleNote')}</span>{/if}
  </div>
  <div class="camera" class:keyed={st.background !== 'transparent'}>
    <div class="screen" bind:this={box} role="img" aria-label={app.t('stream.preview')}></div>
  </div>
  <label class="toggle big">
    <span><strong>{app.t('stream.visible')}</strong><small class="muted">{app.t('stream.visibleHelp')}</small></span>
    <input type="checkbox" checked={st.visible} onchange={(e) => set({ visible: (e.target as HTMLInputElement).checked })} />
  </label>
</section>

<section class="card">
  <h3>{app.t('stream.addTitle')}</h3>
  <p class="muted small">{app.t('stream.addHelp')}</p>
  <div class="url-row">
    <code>{link}</code>
    <button class="primary" onclick={() => copy(link, 'main')} use:hint={app.t('stream.copyHint')}>
      <Icon name={copied === 'main' ? 'check' : 'copy'} size={16} />{copied === 'main' ? app.t('stream.copied') : app.t('stream.copy')}
    </button>
  </div>
  <ol class="steps">
    <li>{app.t('stream.obs1')}</li>
    <li>{app.t('stream.obs2')}</li>
    <li>{app.t('stream.obs3')}</li>
    <li>{app.t('stream.obs4')}</li>
  </ol>
  <details>
    <summary>{app.t('stream.moreApps')}</summary>
    <p class="small">{app.t('stream.vmix')}</p>
    <p class="small">{app.t('stream.ndi')}</p>
    <p class="small">{app.t('stream.hardware')}</p>
    <p class="small">{app.t('stream.second')}</p>
    <div class="url-row">
      <code>{fixedLink}</code>
      <button onclick={() => copy(fixedLink, 'fixed')} use:hint={app.t('stream.copyFixedHint')}>
        <Icon name={copied === 'fixed' ? 'check' : 'copy'} size={16} />{copied === 'fixed' ? app.t('stream.copied') : app.t('stream.copy')}
      </button>
    </div>
  </details>
</section>

<section class="card">
  <h3>{app.t('stream.lookTitle')}</h3>
  <div class="styles">
    {#each styles as s (s)}
      <button class="style" aria-pressed={st.style === s} onclick={() => set({ style: s })} use:hint={app.t(`stream.style.${s}Hint`)}>
        <span class="mini {s}" class:top={st.position === 'top'}><i></i></span>
        <strong>{app.t(`stream.style.${s}`)}</strong>
      </button>
    {/each}
  </div>

  {#if st.style !== 'full'}
    <div class="field">
      <span class="lbl">{app.t('stream.position')}</span>
      <div class="seg-ctl">
        <button aria-pressed={st.position === 'bottom'} onclick={() => set({ position: 'bottom' })}>{app.t('stream.bottom')}</button>
        <button aria-pressed={st.position === 'top'} onclick={() => set({ position: 'top' })}>{app.t('stream.top')}</button>
      </div>
    </div>
  {/if}
  <div class="field">
    <span class="lbl">{app.t('stream.align')}</span>
    <div class="seg-ctl">
      <button aria-pressed={st.align === 'center'} onclick={() => set({ align: 'center' })}>{app.t('stream.center')}</button>
      <button aria-pressed={st.align === 'left'} onclick={() => set({ align: 'left' })}>{app.t('stream.left')}</button>
    </div>
  </div>
  <div class="field">
    <label class="lbl" for="st-font">{app.t('look.text')}</label>
    <select id="st-font" value={st.font} onchange={(e) => set({ font: (e.target as HTMLSelectElement).value as StreamLook['font'] })}>
      {#each LOOK_FONTS as f (f)}<option value={f}>{app.t(`look.font.${f}`)}</option>{/each}
    </select>
  </div>
  <div class="field">
    <label class="lbl" for="st-size">{app.t('look.size')}</label>
    <input id="st-size" type="range" min="0.6" max="1.4" step="0.05" value={st.scale} onchange={(e) => set({ scale: Number((e.target as HTMLInputElement).value) })} />
  </div>
  <div class="field">
    <label class="lbl" for="st-color">{app.t('look.color')}</label>
    <input id="st-color" type="color" value={st.color} onchange={(e) => set({ color: (e.target as HTMLInputElement).value })} />
  </div>
  {#if st.style === 'bar'}
    <div class="field">
      <label class="lbl" for="st-box">{app.t('stream.boxColor')}</label>
      <input id="st-box" type="color" value={st.boxColor} onchange={(e) => set({ boxColor: (e.target as HTMLInputElement).value })} />
    </div>
    <div class="field">
      <label class="lbl" for="st-op">{app.t('stream.boxOpacity')}</label>
      <input id="st-op" type="range" min="0" max="1" step="0.05" value={st.boxOpacity} onchange={(e) => set({ boxOpacity: Number((e.target as HTMLInputElement).value) })} />
    </div>
  {/if}
  <label class="toggle">
    <span><strong>{app.t('stream.outline')}</strong><small class="muted">{app.t('stream.outlineHelp')}</small></span>
    <input type="checkbox" checked={st.outline} onchange={(e) => set({ outline: (e.target as HTMLInputElement).checked })} />
  </label>
  <label class="toggle">
    <span><strong>{app.t('look.uppercase')}</strong></span>
    <input type="checkbox" checked={st.uppercase} onchange={(e) => set({ uppercase: (e.target as HTMLInputElement).checked })} />
  </label>
</section>

<section class="card">
  <h3>{app.t('stream.behind')}</h3>
  <div class="bgs">
    {#each backgrounds as b (b)}
      <button class="bg" aria-pressed={st.background === b} onclick={() => set({ background: b })} use:hint={app.t(`stream.bg.${b}Hint`)}>
        <span class="chip {b}" style:background={swatch[b]}></span>{app.t(`stream.bg.${b}`)}
      </button>
    {/each}
  </div>
</section>

<section class="card">
  <h3>{app.t('stream.showTitle')}</h3>
  {#each [['twoLanguages', 'stream.twoLanguages'], ['footer', 'stream.footer'], ['countdowns', 'stream.countdowns'], ['pictures', 'stream.pictures'], ['messages', 'stream.messages'], ['logo', 'stream.logo']] as const as [k, label] (k)}
    <label class="toggle">
      <span><strong>{app.t(label)}</strong><small class="muted">{app.t(`${label}Help`)}</small></span>
      <input type="checkbox" checked={st[k]} onchange={(e) => set({ [k]: (e.target as HTMLInputElement).checked })} />
    </label>
  {/each}
  <button class="wide" onclick={() => set(defaultStreamLook())}>{app.t('stream.reset')}</button>
</section>

<style>
  h3 { margin: 0 0 12px; font-size: 16px; }
  .small { font-size: 13px; margin: 0 0 8px; }
  .prev-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
  .camera {
    position: relative; aspect-ratio: 16 / 9; border-radius: 12px; overflow: hidden; border: 1px solid var(--line-2);
    /* A stand-in camera picture: stage lights over a dim room. */
    background:
      radial-gradient(ellipse at 30% 18%, rgba(255, 214, 150, 0.55), transparent 45%),
      radial-gradient(ellipse at 72% 22%, rgba(120, 170, 255, 0.45), transparent 42%),
      linear-gradient(180deg, #2a2f3a 0%, #3b3428 58%, #1b1a18 100%);
  }
  .screen { position: absolute; inset: 0; }
  .toggle { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0; padding: 10px 0; border-top: 1px solid var(--line); color: var(--text); font-size: 15px; }
  .toggle.big { margin-top: 12px; }
  .toggle span { display: flex; flex-direction: column; }
  .toggle small { font-size: 13px; }
  .toggle input { width: 46px; min-height: 26px; height: 26px; flex: none; accent-color: var(--accent); }
  .url-row { display: flex; gap: 8px; align-items: center; margin: 4px 0 12px; }
  .url-row code { flex: 1; min-width: 0; padding: 8px 10px; border: 1px solid var(--line-2); border-radius: var(--radius); background: var(--bg); font-size: 13px; word-break: break-all; }
  .steps { margin: 0 0 8px; padding-left: 20px; font-size: 14px; line-height: 1.6; }
  details summary { cursor: pointer; font-size: 14px; color: var(--accent); margin: 6px 0 8px; }
  .field { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
  .field select, .field input[type='range'] { width: 55%; }
  .lbl { margin: 0; font-size: 14px; color: var(--muted); }
  input[type='color'] { width: 56px; height: 32px; padding: 2px; border: 1px solid var(--line-2); border-radius: 8px; background: var(--bg); }
  .styles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 14px; }
  .style { flex-direction: column; gap: 8px; padding: 10px; min-height: 0; height: auto; }
  .style[aria-pressed='true'], .bg[aria-pressed='true'] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
  .mini { position: relative; display: block; width: 100%; aspect-ratio: 16 / 9; border-radius: 6px; background: linear-gradient(180deg, #3a4150, #4a3f2e); overflow: hidden; }
  .mini i { position: absolute; left: 12%; right: 12%; bottom: 10%; height: 22%; border-radius: 3px; }
  .mini.top i { top: 10%; bottom: auto; }
  .mini.bar i { background: rgba(10, 12, 20, 0.85); box-shadow: inset 0 0 0 3px rgba(10, 12, 20, 0.85), inset 0 -9px 0 -4px #fff, inset 0 9px 0 -4px #fff; }
  .mini.clean i { background: repeating-linear-gradient(180deg, #fff 0 3px, transparent 3px 8px); filter: drop-shadow(0 0 1px #000); }
  .mini.full { background: #111; }
  .mini.full i { inset: 30% 18%; height: auto; background: repeating-linear-gradient(180deg, #fff 0 4px, transparent 4px 11px); }
  .bgs { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 8px; }
  .bg { justify-content: flex-start; gap: 10px; text-align: left; }
  .chip { width: 22px; height: 22px; border-radius: 6px; border: 1px solid var(--line-2); flex: none; }
  .chip.transparent { background: repeating-conic-gradient(#bbb 0 25%, #fff 0 50%) 0 0 / 10px 10px; }
  .chip.live { background: linear-gradient(135deg, #3d8bff, #f0444b); }
  .wide { width: 100%; margin-top: 10px; }
</style>
