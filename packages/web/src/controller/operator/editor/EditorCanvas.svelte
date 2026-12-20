<script lang="ts">
  /**
   * The big slide in the editor. Elements are drawn by the projector's own
   * code; on top sits a selection frame to move, resize and rotate. Pointer
   * events work with a mouse, a pen and a finger.
   */
  import { onMount } from 'svelte';
  import type { Background, DesignBackground, SlideDesign, SlideElement } from '@hosanna/core';
  import { CANVAS_H, CANVAS_W } from '@hosanna/core';
  import { animateDesignIn, animateIn, buildBackground, buildElement, fitElements, fitFont, injectDesignCss } from '../../../lib/design-render';

  let {
    design,
    selectedId = null,
    background = undefined,
    image = undefined,
    imageCover = false,
    sampleText = '',
    onselect,
    onchange,
    onedittext,
  }: {
    design: SlideDesign;
    selectedId: string | null;
    /** Screen background, shown when the slide has none of its own. */
    background?: Background | DesignBackground;
    image?: string;
    imageCover?: boolean;
    /** Lyrics shown in the song look's text box. */
    sampleText?: string;
    onselect: (id: string | null) => void;
    /** An element moved or changed; `final` = the gesture ended (worth an undo step). */
    onchange: (el: SlideElement, final: boolean) => void;
    onedittext: (id: string, text: string) => void;
  } = $props();

  let box: HTMLDivElement;
  let canvas: HTMLDivElement;
  let layer: HTMLDivElement;
  let scale = $state(0.4);
  let editingId = $state<string | null>(null);
  let guides = $state<{ v: boolean; h: boolean }>({ v: false, h: false });

  const selected = $derived(design.elements.find((e) => e.id === selectedId) ?? null);
  // Live geometry while dragging (committed on release).
  let drag = $state<{ el: SlideElement } | null>(null);
  const frame = $derived(drag?.el ?? selected);

  onMount(() => {
    injectDesignCss();
    const ro = new ResizeObserver(() => (scale = box.clientWidth / CANVAS_W || 0.4));
    ro.observe(box);
    return () => ro.disconnect();
  });

  function drawBackground(): HTMLElement | null {
    const b = design.background ?? background;
    return b ? buildBackground(b as DesignBackground) : null;
  }

  let lastBg = '';
  let bgNode: HTMLElement | null = null;
  function draw() {
    if (!layer) return;
    const bgKey = JSON.stringify([design.background ?? background, image, imageCover]);
    if (bgKey !== lastBg) {
      lastBg = bgKey;
      bgNode?.remove();
      const wrap = document.createElement('div');
      wrap.className = 'bgwrap';
      const b = drawBackground();
      if (b) wrap.append(b);
      if (image) {
        const img = document.createElement('img');
        img.src = image;
        img.alt = '';
        img.className = `pic${imageCover ? ' cover' : ''}`;
        wrap.append(img);
      }
      bgNode = wrap;
      canvas.prepend(wrap);
    }
    layer.replaceChildren();
    for (const el of design.elements) {
      const node = buildElement(el, { play: true });
      if (el.kind === 'content') {
        node.classList.add('content-ph');
        const t = node.querySelector<HTMLElement>('.hl-text')!;
        t.textContent = sampleText;
      }
      layer.append(node);
    }
    fitElements(layer, design);
    for (const el of design.elements) {
      if (el.kind !== 'content') continue;
      const t = layer.querySelector<HTMLElement>(`[data-id="${CSS.escape(el.id)}"] .hl-text`);
      if (t) fitFont(t, el.size, 24);
    }
  }

  $effect(() => {
    void JSON.stringify([design, background, image, imageCover, sampleText]);
    if (editingId) return; // don't redraw under the cursor while typing
    draw();
  });

  /** Play the slide's entrances in the editor. */
  export function play() {
    draw();
    animateDesignIn(layer, design);
    const content = design.elements.find((e) => e.kind === 'content');
    if (content) {
      const node = layer.querySelector<HTMLElement>(`[data-id="${CSS.escape(content.id)}"]`);
      const t = node?.querySelector<HTMLElement>('.hl-text');
      if (t && (content.anim.in === 'typewriter' || content.anim.in === 'words' || content.anim.in === 'lines')) animateIn(t, content.anim);
      else if (node) animateIn(node, content.anim);
    }
  }

  // ---- pointer gestures ---------------------------------------------------

  type Mode = { kind: 'move' } | { kind: 'resize'; sx: number; sy: number } | { kind: 'rotate' };
  let gesture: { mode: Mode; start: SlideElement; px: number; py: number; moved: boolean } | null = null;

  function toCanvas(ev: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / r.width) * CANVAS_W, y: ((ev.clientY - r.top) / r.height) * CANVAS_H };
  }

  function hit(ev: PointerEvent): string | null {
    const target = ev.target as HTMLElement;
    const node = target.closest<HTMLElement>('.hl-el');
    return node?.dataset.id ?? null;
  }

  function capture(ev: PointerEvent) {
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {
      /* the pointer is already gone */
    }
  }

  function begin(ev: PointerEvent, mode: Mode, el: SlideElement) {
    const p = toCanvas(ev);
    gesture = { mode, start: structuredClone($state.snapshot(el)) as SlideElement, px: p.x, py: p.y, moved: false };
    drag = { el: structuredClone($state.snapshot(el)) as SlideElement };
    try {
      capture(ev);
    } catch {
      /* pointer already gone */
    }
  }

  // Two fingers on a tablet: pinch to resize, twist to turn the selected item.
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch: { start: SlideElement; dist: number; angle: number; mid: { x: number; y: number } } | null = null;
  let lastTap = { id: '', at: 0 };

  function pinchGeometry() {
    const [a, b] = [...pointers.values()];
    return { dist: Math.hypot(b!.x - a!.x, b!.y - a!.y), angle: (Math.atan2(b!.y - a!.y, b!.x - a!.x) * 180) / Math.PI, mid: { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 } };
  }

  function onDown(ev: PointerEvent) {
    pointers.set(ev.pointerId, toCanvas(ev));
    if (pointers.size === 2 && selected) {
      ev.preventDefault();
      const g = pinchGeometry();
      const start = structuredClone($state.snapshot(drag?.el ?? selected)) as SlideElement;
      pinch = { start, ...g };
      gesture = null;
      drag = { el: structuredClone(start) };
      try {
      capture(ev);
    } catch {
      /* pointer already gone */
    }
      return;
    }
    if (pointers.size > 1) return;
    if (ev.button > 0) return;
    if (editingId) {
      if ((ev.target as HTMLElement).closest('[contenteditable]')) return;
      finishEdit();
    }
    const handle = (ev.target as HTMLElement).dataset.h;
    if (handle && selected) {
      ev.preventDefault();
      if (handle === 'rot') begin(ev, { kind: 'rotate' }, selected);
      else begin(ev, { kind: 'resize', sx: handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0, sy: handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0 }, selected);
      return;
    }
    if ((ev.target as HTMLElement).closest('.frame-body') && selected) {
      ev.preventDefault();
      begin(ev, { kind: 'move' }, selected);
      return;
    }
    const id = hit(ev);
    onselect(id);
    const el = design.elements.find((e) => e.id === id);
    if (el) {
      ev.preventDefault();
      begin(ev, { kind: 'move' }, el);
    }
  }

  const SNAP = 14;
  function onMove(ev: PointerEvent) {
    if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, toCanvas(ev));
    if (pinch && pointers.size >= 2 && drag) {
      const g = pinchGeometry();
      const s = pinch.start;
      const k = Math.max(0.1, g.dist / Math.max(pinch.dist, 1));
      const w = Math.max(20, s.w * k);
      const h = Math.max(12, s.h * k);
      const cx = s.x + s.w / 2 + (g.mid.x - pinch.mid.x);
      const cy = s.y + s.h / 2 + (g.mid.y - pinch.mid.y);
      let rot = s.rotation + (g.angle - pinch.angle);
      while (rot > 180) rot -= 360;
      while (rot < -180) rot += 360;
      const near = Math.round(rot / 45) * 45;
      if (Math.abs(rot - near) < 5) rot = near;
      const el = { ...drag.el, w: Math.round(w), h: Math.round(h), x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), rotation: Math.round(rot) } as SlideElement;
      drag = { el };
      const node = layer.querySelector<HTMLElement>(`[data-id="${CSS.escape(el.id)}"]`);
      if (node) Object.assign(node.style, { left: `${el.x}px`, top: `${el.y}px`, width: `${el.w}px`, height: `${el.h}px`, transform: el.rotation ? `rotate(${el.rotation}deg)` : '' });
      onchange(el, false);
      return;
    }
    if (!gesture || !drag) return;
    const p = toCanvas(ev);
    const dx = p.x - gesture.px;
    const dy = p.y - gesture.py;
    if (!gesture.moved && Math.hypot(dx, dy) < 3) return;
    gesture.moved = true;
    const s = gesture.start;
    const el = { ...drag.el };
    if (gesture.mode.kind === 'move') {
      let x = s.x + dx;
      let y = s.y + dy;
      let v = false;
      let h = false;
      if (!ev.altKey) {
        if (Math.abs(x + s.w / 2 - CANVAS_W / 2) < SNAP) (x = CANVAS_W / 2 - s.w / 2), (v = true);
        if (Math.abs(y + s.h / 2 - CANVAS_H / 2) < SNAP) (y = CANVAS_H / 2 - s.h / 2), (h = true);
        if (Math.abs(x) < SNAP) x = 0;
        if (Math.abs(y) < SNAP) y = 0;
        if (Math.abs(x + s.w - CANVAS_W) < SNAP) x = CANVAS_W - s.w;
        if (Math.abs(y + s.h - CANVAS_H) < SNAP) y = CANVAS_H - s.h;
      }
      guides = { v, h };
      el.x = Math.round(x);
      el.y = Math.round(y);
    } else if (gesture.mode.kind === 'resize') {
      const { sx, sy } = gesture.mode;
      const a = (s.rotation * Math.PI) / 180;
      const lx = dx * Math.cos(a) + dy * Math.sin(a);
      const ly = -dx * Math.sin(a) + dy * Math.cos(a);
      let w = Math.max(20, s.w + sx * lx);
      let hh = Math.max(12, s.h + sy * ly);
      const keepRatio = (s.kind === 'image' || s.kind === 'video') !== ev.shiftKey && sx !== 0 && sy !== 0;
      if (keepRatio) {
        const k = Math.max(w / s.w, hh / s.h);
        w = s.w * k;
        hh = s.h * k;
      }
      const ox = (sx * (w - s.w)) / 2;
      const oy = (sy * (hh - s.h)) / 2;
      const cx = s.x + s.w / 2 + ox * Math.cos(a) - oy * Math.sin(a);
      const cy = s.y + s.h / 2 + ox * Math.sin(a) + oy * Math.cos(a);
      el.w = Math.round(w);
      el.h = Math.round(hh);
      el.x = Math.round(cx - w / 2);
      el.y = Math.round(cy - hh / 2);
    } else {
      const cx = s.x + s.w / 2;
      const cy = s.y + s.h / 2;
      let deg = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90;
      if (deg > 180) deg -= 360;
      const step = ev.shiftKey ? 15 : 45;
      const near = Math.round(deg / step) * step;
      if (ev.shiftKey || Math.abs(deg - near) < 4) deg = near;
      el.rotation = Math.round(deg);
    }
    drag = { el: el as SlideElement };
    const node = layer.querySelector<HTMLElement>(`[data-id="${CSS.escape(el.id)}"]`);
    if (node) {
      Object.assign(node.style, { left: `${el.x}px`, top: `${el.y}px`, width: `${el.w}px`, height: `${el.h}px`, transform: el.rotation ? `rotate(${el.rotation}deg)` : '' });
    }
    onchange(el as SlideElement, false);
  }

  function onUp(ev: PointerEvent) {
    pointers.delete(ev.pointerId);
    if (pinch) {
      if (pointers.size < 2) {
        if (drag) onchange(drag.el, true);
        pinch = null;
        drag = null;
      }
      return;
    }
    // Double-tap a text box to type (touch screens have no double-click).
    if (ev.pointerType === 'touch' && gesture && !gesture.moved) {
      const id = gesture.start.id;
      const now = Date.now();
      if (lastTap.id === id && now - lastTap.at < 400 && gesture.start.kind === 'text') {
        lastTap = { id: '', at: 0 };
        gesture = null;
        drag = null;
        setTimeout(() => startEdit(id), 0);
        return;
      }
      lastTap = { id, at: now };
    }
    if (gesture?.moved && drag) onchange(drag.el, true);
    gesture = null;
    drag = null;
    guides = { v: false, h: false };
  }

  // ---- typing straight into a text box --------------------------------------

  function onDblClick(ev: MouseEvent) {
    const node = (ev.target as HTMLElement).closest<HTMLElement>('.hl-el');
    const id = node?.dataset.id ?? selectedId;
    const el = design.elements.find((e) => e.id === id);
    if (!el || el.kind !== 'text') return;
    startEdit(el.id);
  }

  export function startEdit(id: string) {
    const node = layer.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"] .hl-text`);
    if (!node) return;
    editingId = id;
    node.contentEditable = 'plaintext-only';
    if (node.contentEditable !== 'plaintext-only') node.contentEditable = 'true';
    node.spellcheck = false;
    node.style.fontSize = `${(design.elements.find((e) => e.id === id) as { size: number }).size}px`;
    node.style.overflow = 'visible';
    node.focus();
    const range = document.createRange();
    range.selectNodeContents(node);
    const sel = getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    node.addEventListener('blur', finishEdit, { once: true });
    node.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        node.blur();
      }
      e.stopPropagation();
    });
  }

  function finishEdit() {
    const id = editingId;
    if (!id) return;
    const node = layer.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"] .hl-text`);
    editingId = null;
    if (node) onedittext(id, node.innerText.replace(/\n$/, ''));
  }
</script>

<div class="wrap" bind:this={box}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="canvas" bind:this={canvas} style="transform: scale({scale})" onpointerdown={onDown} onpointermove={onMove} onpointerup={onUp} onpointercancel={onUp} ondblclick={onDblClick}>
    <div class="layer" bind:this={layer}></div>
    {#if guides.v}<div class="guide v"></div>{/if}
    {#if guides.h}<div class="guide h"></div>{/if}
    {#if frame && !editingId}
      <div class="frame" style="left:{frame.x}px; top:{frame.y}px; width:{frame.w}px; height:{frame.h}px; transform: rotate({frame.rotation}deg); --inv:{1 / scale}">
        <div class="frame-body"></div>
        {#each ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as h (h)}
          <div class="handle {h}" data-h={h}></div>
        {/each}
        <div class="rot-stem"></div>
        <div class="handle rot" data-h="rot" title="Rotate"></div>
      </div>
    {/if}
  </div>
</div>

<style>
  .wrap { position: relative; width: 100%; aspect-ratio: 16 / 9; overflow: hidden; border-radius: 12px; background: #000; box-shadow: var(--shadow); touch-action: none; user-select: none; -webkit-user-select: none; }
  .canvas { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; transform-origin: 0 0; overflow: hidden; color: #fff; }
  .canvas :global(.bgwrap) { position: absolute; inset: 0; }
  .canvas :global(.pic) { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  .canvas :global(.pic.cover) { object-fit: cover; }
  .layer { position: absolute; inset: 0; }
  .layer :global(.hl-el) { cursor: move; }
  .layer :global(.content-ph) { outline: 4px dashed rgba(255, 255, 255, 0.55); outline-offset: -2px; }
  .layer :global([contenteditable]) { cursor: text; outline: none; user-select: text; -webkit-user-select: text; caret-color: #f2c14e; }
  .frame { position: absolute; pointer-events: none; }
  .frame-body { position: absolute; inset: 0; outline: calc(3px * var(--inv)) solid var(--accent); pointer-events: auto; cursor: move; }
  .handle { position: absolute; width: calc(16px * var(--inv)); height: calc(16px * var(--inv)); margin: calc(-8px * var(--inv)); background: #fff; border: calc(3px * var(--inv)) solid var(--accent); border-radius: 50%; pointer-events: auto; touch-action: none; }
  /* bigger invisible touch area around each handle */
  .handle::after { content: ''; position: absolute; inset: calc(-14px * var(--inv)); }
  .nw { left: 0; top: 0; cursor: nwse-resize; } .n { left: 50%; top: 0; cursor: ns-resize; } .ne { left: 100%; top: 0; cursor: nesw-resize; }
  .e { left: 100%; top: 50%; cursor: ew-resize; } .se { left: 100%; top: 100%; cursor: nwse-resize; } .s { left: 50%; top: 100%; cursor: ns-resize; }
  .sw { left: 0; top: 100%; cursor: nesw-resize; } .w { left: 0; top: 50%; cursor: ew-resize; }
  .rot { left: 50%; top: calc(-44px * var(--inv)); cursor: grab; background: var(--accent); }
  .rot-stem { position: absolute; left: 50%; top: calc(-36px * var(--inv)); height: calc(36px * var(--inv)); width: calc(2px * var(--inv)); background: var(--accent); }
  .guide { position: absolute; background: #ff4fd8; pointer-events: none; }
  .guide.v { left: 959px; top: 0; bottom: 0; width: 2px; }
  .guide.h { top: 539px; left: 0; right: 0; height: 2px; }
</style>
