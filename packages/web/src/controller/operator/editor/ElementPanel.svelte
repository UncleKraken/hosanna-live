<script lang="ts" module>
  export type PanelTab = 'style' | 'anim' | 'bg';
</script>

<script lang="ts">
  /** Right-hand panel of the slide editor: Style, Animation and Background of the selection. */
  import {
    ANIM_IN,
    ANIM_LOOP,
    ANIM_OUT,
    FONT_KEYS,
    TEXT_ONLY_IN,
    type DesignBackground,
    type ElementAnimation,
    type SlideDesign,
    type SlideElement,
    type Transition,
    SHAPES,
    SHAPE_CLIP,
  } from '@hosanna/core';
  import { FONT_STACKS } from '../../../lib/design-render';
  import LoopLibrary from '../../shared/LoopLibrary.svelte';
  import { ANIM_STYLE_IDS, TEXT_EFFECTS, TEXT_EFFECT_IDS, currentEffect, effectSample, type AnimStyleId } from '../../../lib/effects';
  import { app } from '../../store.svelte';
  import { hint } from '../../shared/hint';

  const h = (key: string, keys?: string) => ({ text: app.t(`editor.tip.${key}`), keys });

  let {
    element,
    design,
    mode,
    tab = $bindable(),
    notes = '',
    onpatch,
    onanim,
    onlayer,
    onduplicate,
    ondelete,
    onreplace,
    onbackground,
    ontransition,
    onnotes,
    onpickbackground,
    onanimstyle,
  }: {
    element: SlideElement | null;
    design: SlideDesign;
    mode: 'presentation' | 'look';
    tab: PanelTab;
    notes?: string;
    onpatch: (patch: Partial<SlideElement>) => void;
    onanim: (patch: Partial<ElementAnimation>) => void;
    onlayer: (dir: 'up' | 'down' | 'top' | 'bottom') => void;
    onduplicate: () => void;
    ondelete: () => void;
    onreplace: () => void;
    onbackground: (bg: DesignBackground | undefined) => void;
    ontransition: (t: Transition | undefined) => void;
    onnotes: (notes: string) => void;
    onpickbackground: () => void;
    onanimstyle: (style: AnimStyleId, allSlides: boolean) => void;
  } = $props();

  /** The style picked last, for "use on all slides". */
  let lastStyle = $state<AnimStyleId | null>(null);
  function chooseStyle(id: AnimStyleId, all: boolean) {
    lastStyle = id;
    onanimstyle(id, all);
  }

  const textColors = ['#ffffff', '#fff4d6', '#f2c14e', '#bfe3ff', '#e5484d', '#3dd68c', '#111111'];
  const fills = ['#000000', '#ffffff', '#f2c14e', '#e5484d', '#1f6feb', '#3dd68c', '#7c3aed', '#0b1a2b'];
  const solids = ['#000000', '#0b1a2b', '#1a1030', '#10261c', '#2b1a0b', '#ffffff'];
  const gradients: Array<[string, string]> = [
    ['#0b1a2b', '#3a1c4a'],
    ['#141e30', '#243b55'],
    ['#200122', '#6f0000'],
    ['#0f2027', '#2c5364'],
    ['#1d4350', '#a43931'],
    ['#232526', '#414345'],
  ];

  const isText = $derived(element?.kind === 'text' || element?.kind === 'content');
  const inChoices = $derived(isText ? ANIM_IN : ANIM_IN.filter((a) => !TEXT_ONLY_IN.includes(a)));
  const bgKey = (b: DesignBackground | undefined) => JSON.stringify(b ?? null);
  const curBg = $derived(bgKey(design.background));

  const num = (e: Event) => Number((e.target as HTMLInputElement).value);
</script>

<div class="panel">
  <div class="tabs" role="tablist">
    <button role="tab" aria-selected={tab === 'style'} onclick={() => (tab = 'style')} use:hint={h('tabStyle')}>{app.t('editor.style')}</button>
    <button role="tab" aria-selected={tab === 'anim'} onclick={() => (tab = 'anim')} use:hint={h('tabAnim')}>{app.t('editor.animation')}</button>
    {#if mode === 'presentation'}<button role="tab" aria-selected={tab === 'bg'} onclick={() => (tab = 'bg')} use:hint={h('tabBg')}>{app.t('editor.background')}</button>{/if}
  </div>

  <div class="pane">
    {#if tab === 'bg' && mode === 'presentation'}
      <h3>{app.t('editor.slideBackground')}</h3>
      <button class="wide" aria-pressed={!design.background} onclick={() => onbackground(undefined)} use:hint={h('screenBg')}>{app.t('editor.useScreenBackground')}</button>
      <LoopLibrary value={design.background ?? null} columns={2} onpick={(b) => onbackground(b as DesignBackground)} />
      <div class="row-label">{app.t('editor.colors')}</div>
      <div class="bgs">
        {#each solids as c (c)}
          <button class="bg" style="background:{c}" aria-label={c} aria-pressed={curBg === bgKey({ kind: 'color', color: c })} onclick={() => onbackground({ kind: 'color', color: c })}></button>
        {/each}
        {#each gradients as [from, to] (from + to)}
          <button class="bg" style="background:linear-gradient(160deg,{from},{to})" aria-label="{from} {to}" aria-pressed={curBg === bgKey({ kind: 'gradient', from, to })} onclick={() => onbackground({ kind: 'gradient', from, to })}></button>
        {/each}
      </div>
      {#if design.background?.kind === 'media'}<p class="muted small">✓ {app.t(design.background.mediaType === 'video' ? 'editor.videoLoops' : 'editor.pictureChosen')}</p>{/if}

    {:else if !element && tab === 'anim'}
      <h3>{app.t('editor.animStyles')}</h3>
      <div class="grid3">
        {#each ANIM_STYLE_IDS as a (a)}
          <button class="card" onclick={() => chooseStyle(a, false)} use:hint={app.t(`editor.animStyle.${a}Tip`)}><span class="demo in-{a === 'cinematic' ? 'blur' : a === 'bold' ? 'pop' : a === 'gentle' ? 'fade' : a === 'none' ? 'none' : a}"></span>{app.t(`editor.animStyle.${a}`)}</button>
        {/each}
      </div>
      <button class="link-btn" onclick={() => lastStyle && chooseStyle(lastStyle, true)} disabled={!lastStyle} use:hint={app.t('editor.tip.animAll')}>{app.t('editor.animAll')}</button>
      <p class="muted small">{app.t('editor.animStylesHelp')}</p>
    {:else if !element}
      <p class="what">{app.t('editor.nothingSelected')}</p>
      <p class="muted small">{app.t(mode === 'look' ? 'editor.lookHelp' : 'editor.nothingHelp')}</p>
      {#if mode === 'presentation'}
        <label class="notes">{app.t('editor.notes')}
          <textarea rows="5" value={notes} placeholder={app.t('editor.notesHint')} oninput={(e) => onnotes((e.target as HTMLTextAreaElement).value)}></textarea>
        </label>
      {/if}
    {:else if tab === 'anim'}
      <h3>{app.t('editor.animStyles')}</h3>
      <div class="grid3">
        {#each ANIM_STYLE_IDS as a (a)}
          <button class="card" onclick={() => chooseStyle(a, false)} use:hint={app.t(`editor.animStyle.${a}Tip`)}><span class="demo in-{a === 'cinematic' ? 'blur' : a === 'bold' ? 'pop' : a === 'gentle' ? 'fade' : a === 'none' ? 'none' : a}"></span>{app.t(`editor.animStyle.${a}`)}</button>
        {/each}
      </div>
      <button class="link-btn" onclick={() => lastStyle && chooseStyle(lastStyle, true)} disabled={!lastStyle} use:hint={app.t('editor.tip.animAll')}>{app.t('editor.animAll')}</button>
      <p class="what">{app.t(`editor.kind.${element.kind}`)}</p>
      <h3>{app.t('editor.comesIn')}</h3>
      <div class="grid3">
        {#each inChoices as a (a)}
          <button class="card" aria-pressed={element.anim.in === a} onclick={() => onanim({ in: a })} use:hint={h('inCard')}><span class="demo in-{a}"></span>{app.t(`editor.in.${a}`)}</button>
        {/each}
      </div>
      {#if element.anim.in !== 'none'}
        <label class="slider" use:hint={h('startAfter')}>{app.t('editor.startAfter')} <span>{(element.anim.delayMs / 1000).toFixed(1)} s</span>
          <input type="range" min="0" max="5000" step="100" value={element.anim.delayMs} oninput={(e) => onanim({ delayMs: num(e) })} />
        </label>
        <label class="slider" use:hint={h('length')}>{app.t('editor.length')} <span>{(element.anim.durationMs / 1000).toFixed(1)} s</span>
          <input type="range" min="100" max="4000" step="100" value={element.anim.durationMs} oninput={(e) => onanim({ durationMs: num(e) })} />
        </label>
      {/if}
      <h3>{app.t('editor.goesOut')}</h3>
      <div class="grid3">
        {#each ANIM_OUT as a (a)}
          <button class="card small-card" aria-pressed={element.anim.out === a} onclick={() => onanim({ out: a })} use:hint={h('outCard')}>{app.t(`editor.out.${a}`)}</button>
        {/each}
      </div>
      {#if element.kind !== 'content'}
        <h3>{app.t('editor.whileOn')}</h3>
        <div class="grid3">
          {#each ANIM_LOOP as a (a)}
            <button class="card small-card" aria-pressed={element.anim.loop === a} onclick={() => onanim({ loop: a })} use:hint={h('loopCard')}>{app.t(`editor.loop.${a}`)}</button>
          {/each}
        </div>
      {/if}
    {:else}
      <p class="what">{app.t(`editor.kind.${element.kind}`)}</p>
      {#if element.kind === 'content'}<p class="callout">{app.t('editor.contentHelp')}</p>{/if}
      {#if element.kind === 'text'}
        <textarea class="txt" rows="3" value={element.text} placeholder={app.t('editor.typeHere')} oninput={(e) => onpatch({ text: (e.target as HTMLTextAreaElement).value })}></textarea>
      {/if}
      {#if element.kind === 'text' || element.kind === 'content'}
        <select aria-label={app.t('look.text')} value={element.font} onchange={(e) => onpatch({ font: (e.target as HTMLSelectElement).value as never })} style="font-family:{FONT_STACKS[element.font]}">
          {#each FONT_KEYS as f (f)}<option value={f} style="font-family:{FONT_STACKS[f]}">{app.t(`editor.font.${f}`)}</option>{/each}
        </select>
        <div class="row-label">{app.t('editor.effect')}</div>
        <div class="fx">
          {#each TEXT_EFFECT_IDS as fx (fx)}
            <button class="fx-btn" aria-pressed={currentEffect(element) === fx} onclick={() => onpatch({ ...TEXT_EFFECTS[fx], radius: TEXT_EFFECTS[fx].radius ?? element.radius })} use:hint={app.t(`editor.fx.${fx}Tip`)}>
              <span class="fx-a" style={effectSample(fx)}>Aa</span><span class="fx-n">{app.t(`editor.fx.${fx}`)}</span>
            </button>
          {/each}
        </div>
        {#if element.glow}
          <label class="inline">{app.t('editor.glowColor')} <input type="color" value={element.glow} oninput={(e) => onpatch({ glow: (e.target as HTMLInputElement).value })} /></label>
        {/if}
        {#if element.gradientTo}
          <label class="inline">{app.t('editor.gradientTo')} <input type="color" value={element.gradientTo} oninput={(e) => onpatch({ gradientTo: (e.target as HTMLInputElement).value })} /></label>
        {/if}
        {#if element.fill}
          <label class="slider">{app.t('editor.boxSolid')} <span>{Math.round((element.fillOpacity ?? 1) * 100)}%</span>
            <input type="range" min="0.1" max="1" step="0.05" value={element.fillOpacity ?? 1} oninput={(e) => onpatch({ fillOpacity: num(e) })} />
          </label>
        {/if}
        <label class="slider">{app.t(element.autoFit || element.kind === 'content' ? 'editor.maxSize' : 'look.size')} <span>{element.size}</span>
          <input type="range" min="20" max="300" step="2" value={element.size} oninput={(e) => onpatch({ size: num(e) })} />
        </label>
        <div class="grid4">
          <button aria-pressed={element.bold} onclick={() => onpatch({ bold: !element.bold })} use:hint={h('bold')} aria-label={app.t('editor.bold')}><b>B</b></button>
          <button aria-pressed={element.italic} onclick={() => onpatch({ italic: !element.italic })} use:hint={h('italic')} aria-label={app.t('editor.italic')}><i>I</i></button>
          <button aria-pressed={element.uppercase} onclick={() => onpatch({ uppercase: !element.uppercase })} use:hint={h('uppercase')} aria-label={app.t('look.uppercase')}>AA</button>
          <button aria-pressed={element.shadow} onclick={() => onpatch({ shadow: !element.shadow })} aria-label={app.t('look.shadow')} use:hint={h('shadow')}><span class="shadow-a">A</span></button>
        </div>
        <div class="grid3">
          {#each ['left', 'center', 'right'] as const as a (a)}
            <button aria-pressed={element.align === a} onclick={() => onpatch({ align: a })} use:hint={h('align')}>{app.t(`editor.align.${a}`)}</button>
          {/each}
          {#each ['top', 'middle', 'bottom'] as const as a (a)}
            <button aria-pressed={element.valign === a} onclick={() => onpatch({ valign: a })} use:hint={h('valign')}>{app.t(`editor.valign.${a}`)}</button>
          {/each}
        </div>
        {#if element.kind === 'text'}
          <button class="chip" aria-pressed={element.autoFit} onclick={() => onpatch({ autoFit: !element.autoFit })} use:hint={h('autoFit')}>{app.t('editor.autoFit')}</button>
        {/if}
        <div class="row-label">{app.t('look.color')}</div>
        <div class="swatches">
          {#each textColors as c (c)}
            <button class="sw" style="background:{c}" aria-label={c} aria-pressed={element.color === c} onclick={() => onpatch({ color: c })}></button>
          {/each}
          <input class="picker" type="color" value={element.color} oninput={(e) => onpatch({ color: (e.target as HTMLInputElement).value })} aria-label={app.t('look.color')} />
        </div>
        <div class="row-label" use:hint={h('outline')}>{app.t('editor.outline')}</div>
        <div class="grid3">
          {#each [0, 2, 5] as w (w)}
            <button aria-pressed={element.outlineWidth === w} onclick={() => onpatch({ outlineWidth: w })}>{app.t(`editor.outline.${w}`)}</button>
          {/each}
        </div>
        <div class="row-label" use:hint={h('boxFill')}>{app.t('editor.boxFill')}</div>
        <div class="swatches">
          <button class="sw none" aria-label={app.t('editor.none')} aria-pressed={element.fill === null} onclick={() => onpatch({ fill: null })} use:hint={h('noFill')}>⦸</button>
          {#each fills as c (c)}
            <button class="sw" style="background:{c}" aria-label={c} aria-pressed={element.fill === c} onclick={() => onpatch({ fill: c, radius: element.radius || 24 })}></button>
          {/each}
        </div>
        <label class="slider">{app.t('editor.lineSpacing')} <span>{element.lineHeight.toFixed(2)}</span>
          <input type="range" min="0.8" max="2" step="0.05" value={element.lineHeight} oninput={(e) => onpatch({ lineHeight: num(e) })} />
        </label>
      {/if}
      {#if element.kind === 'image' || element.kind === 'video'}
        <button class="wide" onclick={onreplace} use:hint={h('replace')}>⟳ {app.t(element.kind === 'image' ? 'editor.replacePicture' : 'editor.replaceVideo')}</button>
        <div class="grid2">
          <button aria-pressed={element.fit === 'contain'} onclick={() => onpatch({ fit: 'contain' })} use:hint={h('contain')}>{app.t('editor.fit.contain')}</button>
          <button aria-pressed={element.fit === 'cover'} onclick={() => onpatch({ fit: 'cover' })} use:hint={h('cover')}>{app.t('editor.fit.cover')}</button>
        </div>
        <label class="slider">{app.t('editor.corners')} <span>{element.radius}</span>
          <input type="range" min="0" max="300" step="2" value={element.radius} oninput={(e) => onpatch({ radius: num(e) })} />
        </label>
      {/if}
      {#if element.kind === 'video'}
        <div class="grid2">
          <button aria-pressed={element.loop} onclick={() => onpatch({ loop: !element.loop })} use:hint={h('loopVideo')}>{app.t('editor.loopVideo')}</button>
          <button aria-pressed={element.sound} onclick={() => onpatch({ sound: !element.sound })} use:hint={h('sound')}>{app.t('editor.sound')}</button>
        </div>
      {/if}
      {#if element.kind === 'shape'}
        <div class="grid5">
          {#each SHAPES as sh (sh)}
            <button aria-pressed={element.shape === sh} onclick={() => onpatch(sh === 'line' && element.shape !== 'line' ? { shape: sh, h: 14, y: Math.round(element.y + element.h / 2 - 7) } : element.shape === 'line' && sh !== 'line' ? { shape: sh, h: Math.max(element.h, element.w / 2), y: Math.round(element.y - element.w / 4) } : { shape: sh })} aria-label={app.t(`editor.shape.${sh}`)} use:hint={app.t(`editor.shape.${sh}`)}>
              <span class="shp {sh}" style:clip-path={SHAPE_CLIP[sh]}></span>
            </button>
          {/each}
        </div>
        <div class="row-label">{app.t('look.color')}</div>
        <div class="swatches">
          {#each fills as c (c)}
            <button class="sw" style="background:{c}" aria-label={c} aria-pressed={element.fill === c} onclick={() => onpatch({ fill: c })}></button>
          {/each}
          <input class="picker" type="color" value={element.fill === 'transparent' ? '#ffffff' : element.fill} oninput={(e) => onpatch({ fill: (e.target as HTMLInputElement).value })} aria-label={app.t('look.color')} />
        </div>
        <button class="chip" aria-pressed={!!element.fillTo} onclick={() => onpatch({ fillTo: element.fillTo ? null : '#e5484d' })} use:hint={h('gradient')}>{app.t('editor.gradient')}</button>
        {#if element.fillTo}
          <input class="picker wide-picker" type="color" value={element.fillTo} oninput={(e) => onpatch({ fillTo: (e.target as HTMLInputElement).value })} aria-label={app.t('editor.gradient')} />
        {/if}
        {#if element.shape === 'rect'}
          <label class="slider">{app.t('editor.corners')} <span>{element.radius}</span>
            <input type="range" min="0" max="300" step="2" value={element.radius} oninput={(e) => onpatch({ radius: num(e) })} />
          </label>
        {/if}
        {#if !SHAPE_CLIP[element.shape]}
          <label class="slider">{app.t('editor.border')} <span>{element.strokeWidth}</span>
            <input type="range" min="0" max="40" step="1" value={element.strokeWidth} oninput={(e) => onpatch({ strokeWidth: num(e) })} />
          </label>
        {/if}
      {/if}

      <label class="slider" use:hint={h('seeThrough')}>{app.t('editor.seeThrough')} <span>{Math.round(element.opacity * 100)}%</span>
        <input type="range" min="0.05" max="1" step="0.05" value={element.opacity} oninput={(e) => onpatch({ opacity: num(e) })} />
      </label>
      {#if element.rotation}
        <button class="chip" onclick={() => onpatch({ rotation: 0 })} use:hint={h('straighten')}>↺ {app.t('editor.straighten')}</button>
      {/if}
      <div class="row-label">{app.t('editor.layer')}</div>
      <div class="grid2">
        <button onclick={() => onlayer('up')} use:hint={h('forward')}>⬆ {app.t('editor.forward')}</button>
        <button onclick={() => onlayer('down')} use:hint={h('backward')}>⬇ {app.t('editor.backward')}</button>
      </div>
      {#if element.kind !== 'content'}
        <div class="grid2">
          <button onclick={onduplicate} use:hint={h('duplicate', 'Ctrl+D')}>⧉ {app.t('editor.duplicate')}</button>
          <button class="danger" onclick={ondelete} use:hint={h('delete', 'Delete')}>✕ {app.t('editor.delete')}</button>
        </div>
      {/if}
    {/if}
  </div>
</div>

<style>
  .panel { display: flex; flex-direction: column; min-height: 0; }
  .tabs { display: flex; border-bottom: 1px solid var(--line); position: sticky; top: 0; background: var(--bg-2); z-index: 2; }
  .tabs button { flex: 1; border: 0; border-radius: 0; background: none; min-height: 52px; font-weight: 600; border-bottom: 3px solid transparent; color: var(--muted); padding: 0 6px; }
  .tabs button[aria-selected='true'] { color: var(--accent); border-bottom-color: var(--accent); }
  .pane { padding: 14px 16px 18px; display: flex; flex-direction: column; gap: 10px; }
  h3 { margin: 8px 0 0; font-size: 13px; color: var(--muted); font-weight: 600; }
  .what { margin: 0; font-size: 17px; font-weight: 700; }
  .small { font-size: 13px; margin: 0; }
  .row-label { font-size: 13px; color: var(--muted); margin-top: 4px; }
  .callout { margin: 0; font-size: 13px; background: color-mix(in srgb, var(--accent) 12%, transparent); border: 1px solid color-mix(in srgb, var(--accent) 40%, transparent); border-radius: 10px; padding: 8px 10px; }
  .grid2, .grid3, .grid4, .grid5 { display: grid; gap: 6px; }
  .grid2 { grid-template-columns: 1fr 1fr; } .grid3 { grid-template-columns: repeat(3, 1fr); } .grid4 { grid-template-columns: repeat(4, 1fr); } .grid5 { grid-template-columns: repeat(5, 1fr); }
  .grid2 button, .grid3 button, .grid4 button, .grid5 button { padding: 0 6px; font-size: 14px; }
  button[aria-pressed='true'] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
  .wide { width: 100%; }
  .dashed { border-style: dashed; }
  .danger { color: var(--live); }
  .chip { min-height: 40px; font-size: 14px; }
  .txt, select { width: 100%; font-size: 16px; }
  select { min-height: 46px; }
  .notes { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: var(--muted); }
  .notes textarea { font-size: 16px; color: var(--text); }
  .slider { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 2px 8px; font-size: 13px; color: var(--muted); }
  .slider span { color: var(--text); font-variant-numeric: tabular-nums; }
  .slider input { grid-column: 1 / -1; min-height: 28px; padding: 0; border: 0; background: transparent; accent-color: var(--accent); width: 100%; }
  .swatches { display: flex; flex-wrap: wrap; gap: 7px; align-items: center; }
  .sw { width: 34px; height: 34px; min-height: 0; padding: 0; border-radius: 50%; border: 2px solid var(--line-2); }
  .sw[aria-pressed='true'] { outline: 3px solid var(--accent); outline-offset: 2px; box-shadow: none; }
  .sw.none { font-size: 18px; line-height: 1; color: var(--muted); background: transparent; }
  .picker { width: 40px; height: 36px; min-height: 0; padding: 2px; border-radius: 8px; }
  .wide-picker { width: 100%; }
  .card { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; min-height: 72px; font-size: 12px; padding: 6px 2px; line-height: 1.15; text-align: center; }
  .small-card { min-height: 46px; }
  .demo { width: 42px; height: 24px; border-radius: 5px; background: linear-gradient(135deg, #f2c14e, #e58a4e); }
  .card:hover .demo, .card:focus-visible .demo { animation: 1s infinite; }
  .card:hover .in-fade { animation-name: d-fade; } .card:hover .in-rise { animation-name: d-rise; } .card:hover .in-drop { animation-name: d-drop; }
  .card:hover .in-zoom { animation-name: d-zoom; } .card:hover .in-pop { animation-name: d-pop; } .card:hover .in-slide-left { animation-name: d-sl; }
  .card:hover .in-slide-right { animation-name: d-sr; } .card:hover .in-blur { animation-name: d-blur; } .card:hover .in-typewriter, .card:hover .in-words, .card:hover .in-lines { animation-name: d-type; }
  .in-none { background: transparent; border: 2px dashed var(--line-2); }
  .in-typewriter, .in-words, .in-lines { background: repeating-linear-gradient(90deg, #f2c14e 0 8px, transparent 8px 11px); }
  @keyframes d-fade { from { opacity: 0; } } @keyframes d-rise { from { opacity: 0; transform: translateY(12px); } } @keyframes d-drop { from { opacity: 0; transform: translateY(-12px); } }
  @keyframes d-zoom { from { opacity: 0; transform: scale(0.4); } } @keyframes d-pop { 0% { opacity: 0; transform: scale(0.3); } 70% { transform: scale(1.15); } }
  @keyframes d-sl { from { opacity: 0; transform: translateX(-20px); } } @keyframes d-sr { from { opacity: 0; transform: translateX(20px); } }
  @keyframes d-blur { from { opacity: 0; filter: blur(6px); } } @keyframes d-type { from { clip-path: inset(0 100% 0 0); } }
  .bgs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .bg { aspect-ratio: 16 / 9; min-height: 0; padding: 0; position: relative; overflow: hidden; border-radius: 8px; }
  .mp { position: absolute; inset: 0; overflow: hidden; }
  .fx { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
  .fx-btn { min-height: 58px; padding: 4px 2px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; background: #3a3f4a; }
  .fx-a { font-weight: 800; font-size: 19px; line-height: 1.1; }
  .fx-n { font-size: 11px; color: #d7dbe2; }
  .inline { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; margin: 0; }
  .inline input { width: 48px; height: 32px; padding: 0; border: 1px solid var(--line); border-radius: 6px; background: none; }
  .link-btn { width: 100%; min-height: 36px; font-size: 13px; margin-top: 6px; }
  .shadow-a { font-weight: 800; text-shadow: 2px 2px 3px rgba(0, 0, 0, 0.9), 0 0 1px currentColor; }
  .shp { display: inline-block; width: 22px; height: 16px; background: currentColor; }
  .shp.rect { border-radius: 3px; } .shp.ellipse { border-radius: 50%; } .shp.line { height: 4px; border-radius: 2px; }
</style>
