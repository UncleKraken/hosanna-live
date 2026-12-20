<script lang="ts">
  /**
   * The slide editor (Prepare mode). PowerPoint-easy: a strip of slides, one
   * big slide to work on, an insert bar and one panel for the selection.
   *
   * Two uses:
   *  - "presentation": designs the slides of a presentation; saves by itself.
   *    Changes never touch the screen: a slide that is showing keeps showing
   *    the old version until the operator moves on or presses Show now.
   *  - "look": designs the song look (where lyrics go, logo, animations).
   *    It edits the Prepare draft; "Use this look on screen" applies it.
   */
  import { onMount } from 'svelte';
  import {
    CANVAS_H,
    CANVAS_W,
    defaultLookDesign,
    newElement,
    newId,
    type Background,
    type DesignBackground,
    type ElementAnimation,
    type Presentation,
    type PresentationSlide,
    type SlideAudio,
    type SlideDesign,
    type SlideElement,
    type Transition,
    type TransitionKind,
    TRANSITIONS,
    AUDIO_UNTIL,
  } from '@hosanna/core';
  import { app, api } from '../../store.svelte';
  import DesignThumb from '../../shared/DesignThumb.svelte';
  import EditorCanvas from './EditorCanvas.svelte';
  import ElementPanel, { type PanelTab } from './ElementPanel.svelte';
  import MediaPicker from './MediaPicker.svelte';
  import { hint } from '../../shared/hint';
  import { applyAnimStyle, applyAnimStyleToAll } from '../../../lib/effects';

  const h = (key: string, keys?: string) => ({ text: app.t(`editor.tip.${key}`), keys });

  let {
    mode,
    presentationId = undefined,
    itemId = undefined,
    design = $bindable(),
    background = undefined,
    sampleText = '',
    onclose,
  }: {
    mode: 'presentation' | 'look';
    presentationId?: string;
    /** Plan item showing this presentation (for Show now and the title). */
    itemId?: string;
    /** Look mode: the song look design (bound). */
    design?: SlideDesign;
    /** The screen background, drawn behind slides that have none. */
    background?: Background;
    sampleText?: string;
    onclose: () => void;
  } = $props();

  let pres = $state<Presentation | null>(null);
  let slides = $state<PresentationSlide[]>([]);
  let index = $state(0);
  let selectedId = $state<string | null>(null);
  let tab = $state<PanelTab>('style');
  let status = $state<'saved' | 'saving' | 'unsaved' | 'error'>('saved');
  let picker = $state<null | { kind: 'image' | 'video' | 'audio' | 'any'; purpose: 'add' | 'replace' | 'background' | 'sound' }>(null);
  let canvasRef = $state<ReturnType<typeof EditorCanvas> | null>(null);
  let title = $state('');
  let dropping = $state(false);
  /** The transition bar shows the favourites; "More" opens the rest. */
  const MAIN_TR: readonly string[] = ['cut', 'fade', 'smart', 'push', 'zoom', 'flash'];
  let moreTr = $state(false);
  // A one-time welcome for people who have never used the editor.
  let welcome = $state(false);
  try {
    welcome = localStorage.getItem('hl.editor.welcomed') !== '1';
  } catch {
    /* private mode: just skip it */
  }
  function gotIt() {
    welcome = false;
    try {
      localStorage.setItem('hl.editor.welcomed', '1');
    } catch {
      /* ignore */
    }
  }

  const cur = $derived(slides[index]);
  const curDesign = $derived<SlideDesign>(cur?.design ?? { elements: [] });
  const selected = $derived(curDesign.elements.find((e) => e.id === selectedId) ?? null);
  const live = $derived.by(() => {
    const s = app.live;
    if (!s?.live.itemId || mode !== 'presentation') return false;
    const item = s.plan?.items.find((i) => i.id === s.live.itemId);
    return s.live.itemId === itemId || item?.refId === presentationId;
  });

  // ---- loading ------------------------------------------------------------

  onMount(() => {
    if (mode === 'look') {
      slides = [{ id: 'look', lines: [], design: structuredClone($state.snapshot(design) ?? defaultLookDesign()) as SlideDesign }];
      selectedId = slides[0]!.design!.elements.find((e) => e.kind === 'content')?.id ?? null;
      title = app.t('editor.songLook');
      return;
    }
    api<Presentation>(`/api/presentations/${presentationId}`)
      .then((p) => {
        pres = p;
        title = p.title;
        slides = p.slides.length ? p.slides : [blankSlide()];
        selectedId = null;
      })
      .catch(() => app.notify(app.t('common.error')));
  });

  function blankSlide(from?: PresentationSlide): PresentationSlide {
    const d = from?.design;
    return {
      id: newId(),
      lines: [],
      design: { elements: [], ...(d?.background ? { background: structuredClone($state.snapshot(d.background)) as DesignBackground } : {}), ...(d?.transition ? { transition: { ...d.transition } } : {}) },
    };
  }

  // ---- undo / redo ----------------------------------------------------------

  const undoStack: string[] = [];
  const redoStack: string[] = [];
  let gestureBefore: string | null = null;
  const snap = () => JSON.stringify({ slides: $state.snapshot(slides), index });

  function restore(json: string) {
    const s = JSON.parse(json) as { slides: PresentationSlide[]; index: number };
    slides = s.slides;
    index = Math.min(s.index, slides.length - 1);
    if (!curDesign.elements.some((e) => e.id === selectedId)) selectedId = null;
    changed();
  }

  function undo() {
    const prev = undoStack.pop();
    if (!prev) return;
    redoStack.push(snap());
    restore(prev);
  }

  function redo() {
    const next = redoStack.pop();
    if (!next) return;
    undoStack.push(snap());
    restore(next);
  }

  /** Change the slides; every call is one undo step. */
  function edit(fn: () => void) {
    undoStack.push(gestureBefore ?? snap());
    gestureBefore = null;
    if (undoStack.length > 150) undoStack.shift();
    redoStack.length = 0;
    fn();
    changed();
  }

  function setDesign(d: SlideDesign) {
    const s = slides[index];
    if (s) slides[index] = { ...s, design: d };
  }

  /** How this slide comes in; a new choice plays at once so it can be judged. */
  function setTransition(kind: TransitionKind, ms?: number) {
    edit(() => setDesign({ ...curDesign, transition: { kind, ms: ms ?? curDesign.transition?.ms ?? 700 } }));
    canvasRef?.play();
  }

  /** Give every slide this slide's way of coming in. */
  function transitionToAll() {
    const t = curDesign.transition;
    edit(() => {
      slides = slides.map((s) => ({ ...s, design: { ...(s.design ?? { elements: [] }), transition: t ? { ...t } : undefined } }));
    });
    app.notify(app.t('editor.trAllDone', { count: slides.length }));
  }

  function patchElement(id: string, patch: Partial<SlideElement>) {
    setDesign({ ...curDesign, elements: curDesign.elements.map((e) => (e.id === id ? ({ ...e, ...patch } as SlideElement) : e)) });
  }

  // ---- saving -----------------------------------------------------------------

  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  function changed() {
    if (mode === 'look') {
      design = structuredClone($state.snapshot(slides[0]?.design)) as SlideDesign;
      return;
    }
    status = 'unsaved';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 700);
  }

  let saving: Promise<void> | null = null;
  async function save(): Promise<void> {
    clearTimeout(saveTimer);
    if (mode !== 'presentation' || !pres) return;
    if (saving) await saving;
    if (status === 'saved') return;
    status = 'saving';
    saving = (async () => {
      try {
        const body = { ...$state.snapshot(pres), title: title.trim() || pres!.title, slides: $state.snapshot(slides), expectedVersion: pres!.version };
        const saved = await api<Presentation>(`/api/presentations/${pres!.id}`, { method: 'PUT', body: JSON.stringify(body) });
        pres = saved;
        if (status === 'saving') status = 'saved';
      } catch {
        status = 'error';
      } finally {
        saving = null;
      }
    })();
    await saving;
  }

  async function saveTitle() {
    if (mode !== 'presentation' || !pres || !title.trim() || title.trim() === pres.title) return;
    status = 'unsaved';
    await save();
    // Keep the service list in step with the new name.
    const planId = app.live?.plan?.id;
    if (!planId || !itemId) return;
    try {
      const plan = await api<{ version: number; items: Array<{ id: string; title: string }> }>(`/api/plans/${planId}`);
      const item = plan.items.find((i) => i.id === itemId);
      if (!item) return;
      item.title = title.trim();
      await api(`/api/plans/${planId}`, { method: 'PUT', body: JSON.stringify({ ...plan, expectedVersion: plan.version }) });
    } catch {
      /* the presentation is saved; the plan keeps its old label */
    }
  }

  async function done() {
    await save();
    onclose();
  }

  async function showNow() {
    await save();
    if (itemId && app.live?.plan?.items.some((i) => i.id === itemId)) await app.send({ type: 'item.go', itemId, slide: index });
    else if (presentationId) await app.send({ type: 'presentation.show', presentationId, slide: index });
  }

  // ---- slides -----------------------------------------------------------------

  function addSlide() {
    edit(() => {
      slides.splice(index + 1, 0, blankSlide(cur));
      index += 1;
      selectedId = null;
    });
  }

  function duplicateSlide() {
    if (!cur) return;
    edit(() => {
      const copy = structuredClone($state.snapshot(cur)) as PresentationSlide;
      copy.id = newId();
      // Each copied part remembers its original, so Smart move can glide it between the two slides.
      if (copy.design) copy.design.elements = copy.design.elements.map((e) => ({ ...e, id: newId(), link: e.link ?? e.id }));
      slides.splice(index + 1, 0, copy);
      index += 1;
    });
  }

  function deleteSlide() {
    if (slides.length <= 1) return;
    edit(() => {
      slides.splice(index, 1);
      index = Math.min(index, slides.length - 1);
      selectedId = null;
    });
  }

  function moveSlide(dir: -1 | 1) {
    const j = index + dir;
    if (j < 0 || j >= slides.length) return;
    edit(() => {
      const [s] = slides.splice(index, 1);
      slides.splice(j, 0, s!);
      index = j;
    });
  }

  function selectSlide(i: number) {
    index = i;
    selectedId = null;
  }

  // ---- elements ---------------------------------------------------------------

  function addElement(el: SlideElement, editText = false) {
    edit(() => setDesign({ ...curDesign, elements: [...curDesign.elements, el] }));
    selectedId = el.id;
    tab = 'style';
    if (editText) setTimeout(() => canvasRef?.startEdit(el.id), 60);
  }

  function addText() {
    const n = curDesign.elements.filter((e) => e.kind === 'text').length;
    void n;
    const el = newElement('text', { text: app.t('editor.newText') });
    addElement({ ...el, ...freeSpot(el.w, el.h) }, true);
  }

  function addShape() {
    const el = newElement('shape', { w: 420, h: 240 });
    addElement({ ...el, ...freeSpot(el.w, el.h) });
  }

  /** Where a new element covers the least of what is already on the slide (centre first). */
  function freeSpot(w: number, h: number): { x: number; y: number } {
    const xs = [CANVAS_W / 2, CANVAS_W * 0.25, CANVAS_W * 0.75];
    const ys = [CANVAS_H / 2, CANVAS_H * 0.22, CANVAS_H * 0.78];
    let best = { x: Math.round(xs[0]! - w / 2), y: Math.round(ys[0]! - h / 2) };
    let bestCover = Infinity;
    for (const cy of ys) {
      for (const cx of xs) {
        const x = Math.round(Math.min(Math.max(cx - w / 2, 40), CANVAS_W - w - 40));
        const y = Math.round(Math.min(Math.max(cy - h / 2, 30), CANVAS_H - h - 30));
        let cover = 0;
        for (const e of curDesign.elements) {
          if (e.kind === 'content') continue;
          const ox = Math.max(0, Math.min(x + w, e.x + e.w) - Math.max(x, e.x));
          const oy = Math.max(0, Math.min(y + h, e.y + e.h) - Math.max(y, e.y));
          cover += ox * oy;
        }
        if (cover < bestCover - 1) {
          bestCover = cover;
          best = { x, y };
        }
        if (cover === 0) return best;
      }
    }
    return best;
  }

  async function mediaSize(url: string, kind: 'image' | 'video'): Promise<{ w: number; h: number }> {
    return new Promise((resolve) => {
      const done = (w: number, h: number) => resolve(w && h ? { w, h } : { w: 16, h: 9 });
      if (kind === 'image') {
        const img = new Image();
        img.onload = () => done(img.naturalWidth, img.naturalHeight);
        img.onerror = () => done(16, 9);
        img.src = url;
      } else {
        const v = document.createElement('video');
        v.preload = 'metadata';
        v.onloadedmetadata = () => done(v.videoWidth, v.videoHeight);
        v.onerror = () => done(16, 9);
        v.src = url;
      }
      setTimeout(() => done(16, 9), 4000);
    });
  }

  async function addMedia(m: { url: string; mediaType: 'image' | 'video' }, at?: { x: number; y: number }) {
    const { w, h } = await mediaSize(m.url, m.mediaType);
    const maxW = m.mediaType === 'video' ? 1100 : 800;
    const maxH = 700;
    const k = Math.min(maxW / w, maxH / h, m.mediaType === 'image' ? 1 : 10);
    const ew = Math.round(w * k);
    const eh = Math.round(h * k);
    const spot = at ? { x: Math.round(at.x - ew / 2), y: Math.round(at.y - eh / 2) } : freeSpot(ew, eh);
    const { x, y } = spot;
    addElement(m.mediaType === 'image' ? newElement('image', { url: m.url, x, y, w: ew, h: eh }) : newElement('video', { url: m.url, x, y, w: ew, h: eh }));
  }

  function setAudio(a: SlideAudio | undefined) {
    edit(() => setDesign({ ...curDesign, audio: a }));
  }

  function patchAudio(p: Partial<SlideAudio>) {
    if (curDesign.audio) setAudio({ ...curDesign.audio, ...p });
  }

  /** Short "3:25" length for a track. */
  function clock(sec?: number): string {
    if (!sec || !Number.isFinite(sec)) return '';
    const s = Math.round(sec);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  async function onPicked(m: { url: string; mediaType: 'image' | 'video' | 'audio'; name?: string; duration?: number }) {
    const p = picker;
    picker = null;
    if (!p) return;
    if (m.mediaType === 'audio') {
      const old = curDesign.audio;
      return setAudio({ url: m.url, name: m.name, duration: m.duration, volume: old?.volume ?? 0.8, loop: old?.loop ?? false, until: old?.until ?? 'item' });
    }
    if (p.purpose === 'sound') return;
    const media = { url: m.url, mediaType: m.mediaType };
    if (p.purpose === 'add') return addMedia(media);
    if (p.purpose === 'background') return edit(() => setDesign({ ...curDesign, background: { kind: 'media', ...media } }));
    if (p.purpose === 'replace' && selected && (selected.kind === 'image' || selected.kind === 'video')) {
      if (m.mediaType !== selected.kind) return;
      const { w, h } = await mediaSize(m.url, m.mediaType);
      // Keep the width and centre, follow the new picture's shape.
      const nh = Math.round((selected.w * h) / w);
      edit(() => patchElement(selected.id, { url: m.url, h: nh, y: Math.round(selected.y + (selected.h - nh) / 2) }));
    }
  }

  function deleteSelected() {
    if (!selected || selected.kind === 'content') return;
    const id = selected.id;
    edit(() => setDesign({ ...curDesign, elements: curDesign.elements.filter((e) => e.id !== id) }));
    selectedId = null;
  }

  function duplicateSelected(source = selected) {
    if (!source || source.kind === 'content') return;
    const copy = { ...structuredClone($state.snapshot(source)), id: newId(), x: source.x + 40, y: source.y + 40 } as SlideElement;
    addElement(copy);
  }

  function layer(dir: 'up' | 'down' | 'top' | 'bottom') {
    if (!selected) return;
    const els = [...curDesign.elements];
    const i = els.findIndex((e) => e.id === selected.id);
    const j = dir === 'up' ? i + 1 : dir === 'down' ? i - 1 : dir === 'top' ? els.length - 1 : 0;
    if (j < 0 || j >= els.length || i === j) return;
    const [el] = els.splice(i, 1);
    els.splice(j, 0, el!);
    edit(() => setDesign({ ...curDesign, elements: els }));
  }

  // ---- keyboard, paste, drop --------------------------------------------------

  let clipboard: SlideElement | null = null;

  function typing(t: EventTarget | null) {
    const el = t as HTMLElement | null;
    return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
  }

  function onKey(e: KeyboardEvent) {
    if (picker || typing(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && k === 'y') {
      e.preventDefault();
      redo();
      return;
    }
    if (mod && k === 'd') {
      e.preventDefault();
      duplicateSelected();
      return;
    }
    if (mod && k === 'c' && selected && selected.kind !== 'content') {
      clipboard = structuredClone($state.snapshot(selected)) as SlideElement;
      return;
    }
    if (mod && k === 'v' && clipboard) {
      e.preventDefault();
      duplicateSelected(clipboard);
      return;
    }
    if (mod && k === 's') {
      e.preventDefault();
      void save();
      return;
    }
    if (!selected) {
      if (e.key === 'PageDown' || (e.key === 'ArrowDown' && !mod)) {
        e.preventDefault();
        e.stopPropagation();
        if (index < slides.length - 1) selectSlide(index + 1);
      } else if (e.key === 'PageUp' || (e.key === 'ArrowUp' && !mod)) {
        e.preventDefault();
        e.stopPropagation();
        if (index > 0) selectSlide(index - 1);
      }
      return;
    }
    // Keys below act on the selection; keep them away from the slide controls.
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      deleteSelected();
    } else if (e.key === 'Escape') {
      selectedId = null;
    } else if (e.key === 'Enter' && selected.kind === 'text') {
      e.preventDefault();
      canvasRef?.startEdit(selected.id);
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      e.stopPropagation();
      const step = e.shiftKey ? 20 : 2;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      const id = selected.id;
      const before = undoStack.length;
      edit(() => patchElement(id, { x: selected!.x + dx, y: selected!.y + dy }));
      // Merge a run of nudges into one undo step.
      if (nudging && undoStack.length > before) undoStack.pop();
      nudging = true;
      clearTimeout(nudgeTimer);
      nudgeTimer = setTimeout(() => (nudging = false), 800);
    }
  }
  let nudging = false;
  let nudgeTimer: ReturnType<typeof setTimeout> | undefined;

  async function uploadAndAdd(files: FileList | File[], at?: { x: number; y: number }) {
    for (const f of Array.from(files).slice(0, 10)) {
      if (!/^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm|quicktime))$/.test(f.type) && !/\.mov$/i.test(f.name)) continue;
      const m = await pickerUpload(f);
      if (m) await addMedia(m, at);
    }
  }

  async function pickerUpload(f: File) {
    const type = f.type || (/\.mov$/i.test(f.name) ? 'video/quicktime' : '');
    try {
      const res = await fetch('/api/media', { method: 'POST', body: f, headers: { 'content-type': type, authorization: `Bearer ${app.token}` } });
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()) as { url: string; mediaType: 'image' | 'video' };
    } catch {
      app.notify(app.t('look.uploadFailed'));
      return null;
    }
  }

  function onPaste(e: ClipboardEvent) {
    if (typing(e.target) || mode !== 'presentation') return;
    const files = e.clipboardData?.files;
    if (files?.length) {
      e.preventDefault();
      void uploadAndAdd(files);
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dropping = false;
    if (!e.dataTransfer?.files.length) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const at = { x: ((e.clientX - r.left) / r.width) * CANVAS_W, y: ((e.clientY - r.top) / r.height) * CANVAS_H };
    void uploadAndAdd(e.dataTransfer.files, at);
  }

  function onDragOver(e: DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dropping = true;
  }

  // Leave nothing unsaved when the editor goes away.
  $effect(() => () => {
    if (status === 'unsaved') void save();
  });

  const statusText = $derived(
    mode === 'look'
      ? app.t('editor.lookDraft')
      : status === 'saving'
        ? app.t('editor.saving')
        : status === 'unsaved'
          ? app.t('editor.unsaved')
          : status === 'error'
            ? app.t('editor.saveFailed')
            : app.t('editor.saved'),
  );
</script>

<svelte:window onkeydown={onKey} onpaste={onPaste} />

<div class="editor">
  <header class="bar">
    <button class="back" onclick={done} use:hint={h('done')}>← {app.t('editor.done')}</button>
    {#if mode === 'presentation'}
      <input class="title" use:hint={h('title')} bind:value={title} onblur={saveTitle} onkeydown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} aria-label={app.t('import.titleLabel')} />
    {:else}
      <h1 class="title">{title}</h1>
    {/if}
    <span class="status" class:err={status === 'error'}>{statusText}</span>
    <button onclick={undo} aria-label={app.t('editor.undo')} use:hint={h('undo', 'Ctrl+Z')}>↶ {app.t('editor.undo')}</button>
    <button onclick={redo} aria-label={app.t('editor.redo')} use:hint={h('redo', 'Ctrl+Y')}>↷</button>
    {#if mode === 'presentation'}
      <button class="primary" onclick={showNow} use:hint={h('showNow')}>▶ {app.t('prepare.showNow')}</button>
    {/if}
  </header>

  {#if live}
    <div class="live-note">● {app.t('editor.liveNote')}</div>
  {/if}

  <div class="body" class:look={mode === 'look'}>
    {#if mode === 'presentation'}
      <nav class="strip" aria-label={app.t('editor.slides')}>
        {#each slides as s, i (s.id)}
          <div class="slot" class:sel={i === index}>
            <button class="thumb" onclick={() => selectSlide(i)} aria-label="{app.t('editor.slide')} {i + 1}" aria-current={i === index ? 'true' : undefined}>
              <DesignThumb design={s.design} image={s.image} imageCover={!!s.textOnImage} {background} />
              <span class="num">{i + 1}</span>
              {#if s.design?.audio}<span class="snd" aria-label={app.t('editor.music')}>♪</span>{/if}
            </button>
            {#if i === index}
              <div class="slide-tools">
                <button onclick={() => moveSlide(-1)} disabled={i === 0} aria-label={app.t('editor.moveUp')} use:hint={h('moveUp')}>↑</button>
                <button onclick={() => moveSlide(1)} disabled={i === slides.length - 1} aria-label={app.t('editor.moveDown')} use:hint={h('moveDown')}>↓</button>
                <button onclick={duplicateSlide} aria-label={app.t('editor.duplicate')} use:hint={h('duplicateSlide')}>⧉</button>
                <button onclick={deleteSlide} disabled={slides.length <= 1} aria-label={app.t('editor.deleteSlide')} use:hint={h('deleteSlide')}>✕</button>
              </div>
            {/if}
          </div>
        {/each}
        <button class="add-slide" onclick={addSlide} use:hint={h('newSlide')}>＋ {app.t('editor.newSlide')}</button>
      </nav>
    {/if}

    <main class="center">
      <div class="insert" role="toolbar" aria-label={app.t('editor.insert')}>
        <button onclick={addText} use:hint={h('text')}><span class="ic">T</span>{app.t('editor.text')}</button>
        <button onclick={() => (picker = { kind: 'image', purpose: 'add' })} use:hint={h('picture')}><span class="ic">▣</span>{app.t('editor.picture')}</button>
        <button onclick={() => (picker = { kind: 'video', purpose: 'add' })} use:hint={h('video')}><span class="ic">▶</span>{app.t('editor.video')}</button>
        <button onclick={addShape} use:hint={h('shape')}><span class="ic">◆</span>{app.t('editor.shape')}</button>
        {#if mode === 'presentation'}
          <button onclick={() => (picker = { kind: 'audio', purpose: 'sound' })} use:hint={h('music')}><span class="ic">♪</span>{app.t('editor.music')}</button>
          <button onclick={() => { selectedId = null; tab = 'bg'; }} use:hint={h('background')}><span class="ic">▤</span>{app.t('editor.background')}</button>
        {/if}
      </div>
      {#if mode === 'presentation'}
        <div class="trbar" role="group" aria-label={app.t('editor.transition')}>
          <span class="trlabel">{app.t('editor.transition')}</span>
          <button class="tr" aria-pressed={!curDesign.transition} onclick={() => edit(() => setDesign({ ...curDesign, transition: undefined }))} use:hint={h('asLook')}>{app.t('editor.asLook')}</button>
          {#each TRANSITIONS.filter((t) => moreTr || MAIN_TR.includes(t) || curDesign.transition?.kind === t) as t (t)}
            <button class="tr" aria-pressed={curDesign.transition?.kind === t} onclick={() => setTransition(t)} use:hint={app.t(`editor.tip.tr.${t}`)}>{app.t(`editor.tr.${t}`)}</button>
          {/each}
          <button class="tr more" onclick={() => (moreTr = !moreTr)} aria-expanded={moreTr}>{moreTr ? app.t('editor.trFewer') : app.t('editor.trMore')}</button>
          {#if curDesign.transition && curDesign.transition.kind !== 'cut'}
            <label class="trspeed" use:hint={app.t('look.speed')}>
              <input type="range" min="200" max="3000" step="100" value={curDesign.transition.ms} onchange={(e) => setTransition(curDesign.transition!.kind, Number((e.target as HTMLInputElement).value))} />
              <span>{(curDesign.transition.ms / 1000).toFixed(1)} s</span>
            </label>
          {/if}
          <button class="tr all" onclick={transitionToAll} use:hint={h('trAll')}>{app.t('editor.trAll')}</button>
        </div>
      {/if}
      {#if mode === 'presentation' && curDesign.audio}
        {@const a = curDesign.audio}
        <div class="sound" role="group" aria-label={app.t('editor.music')}>
          <span class="snote" aria-hidden="true">♪</span>
          <span class="sname" title={a.name ?? a.url}>{a.name ?? app.t('editor.music')}{#if a.duration}<small> · {clock(a.duration)}</small>{/if}</span>
          <label class="suntil" use:hint={h('musicUntil')}>
            <span>{app.t('editor.musicPlays')}</span>
            <select value={a.until} onchange={(e) => patchAudio({ until: (e.target as HTMLSelectElement).value as SlideAudio['until'] })}>
              {#each AUDIO_UNTIL as u (u)}<option value={u}>{app.t(`editor.musicUntil.${u}`)}</option>{/each}
            </select>
          </label>
          <label class="svol" use:hint={h('musicVolume')}>
            <span aria-hidden="true">🔊</span>
            <input type="range" min="0.05" max="1" step="0.05" value={a.volume} aria-label={app.t('editor.musicVolume')} onchange={(e) => patchAudio({ volume: Number((e.target as HTMLInputElement).value) })} />
          </label>
          <label class="sloop" use:hint={h('musicLoop')}>
            <input type="checkbox" checked={a.loop} onchange={(e) => patchAudio({ loop: (e.target as HTMLInputElement).checked })} />
            {app.t('editor.musicLoop')}
          </label>
          <button onclick={() => (picker = { kind: 'audio', purpose: 'sound' })} use:hint={h('musicChange')}>{app.t('editor.musicChange')}</button>
          <button class="sdel" onclick={() => setAudio(undefined)} aria-label={app.t('editor.musicRemove')} use:hint={h('musicRemove')}>✕</button>
        </div>
      {/if}
      {#if welcome}
        <div class="welcome" role="note">
          <ol>
            <li>{app.t('editor.welcome1')}</li>
            <li>{app.t('editor.welcome2')}</li>
            <li>{app.t('editor.welcome3')}</li>
          </ol>
          <button class="primary" onclick={gotIt}>{app.t('editor.gotIt')}</button>
        </div>
      {/if}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="stage" class:dropping ondragover={onDragOver} ondragleave={() => (dropping = false)} ondrop={onDrop}>
        {#if cur}
          <EditorCanvas
            bind:this={canvasRef}
            design={curDesign}
            {selectedId}
            {background}
            image={cur.image}
            imageCover={!!cur.textOnImage}
            sampleText={sampleText || app.t('editor.sampleLyrics')}
            onselect={(id) => (selectedId = id)}
            onchange={(el, final) => {
              if (!final) {
                gestureBefore ??= snap();
                patchElement(el.id, el);
              } else edit(() => patchElement(el.id, el));
            }}
            onedittext={(id, text) => edit(() => patchElement(id, { text }))} />
        {/if}
      </div>
      <p class="hint">{app.t('editor.hint')}</p>
    </main>

    <aside class="side">
      <div class="side-scroll">
      <ElementPanel
        element={selected}
        design={curDesign}
        {mode}
        bind:tab
        notes={cur?.notes ?? ''}
        onpatch={(p) => selected && edit(() => patchElement(selected.id, p))}
        onanim={(p: Partial<ElementAnimation>) => selected && edit(() => patchElement(selected.id, { anim: { ...selected.anim, ...p } }))}
        onlayer={layer}
        onduplicate={() => duplicateSelected()}
        ondelete={deleteSelected}
        onreplace={() => selected && (picker = { kind: selected.kind === 'video' ? 'video' : 'image', purpose: 'replace' })}
        onbackground={(bg: DesignBackground | undefined) => edit(() => setDesign({ ...curDesign, background: bg }))}
        ontransition={(t: Transition | undefined) => edit(() => setDesign({ ...curDesign, transition: t }))}
        onnotes={(n) => { const s = slides[index]; if (s) { slides[index] = { ...s, notes: n || undefined }; changed(); } }}
        onpickbackground={() => (picker = { kind: 'any', purpose: 'background' })}
        onanimstyle={(id, all) => {
          edit(() => {
            if (all) slides = applyAnimStyleToAll(slides, id);
            else setDesign(applyAnimStyle(curDesign, id));
          });
          if (all) app.notify(app.t('editor.animAllDone', { count: slides.length }));
          setTimeout(() => canvasRef?.play(), 30);
        }} />
      </div>
      <div class="foot">
        <button class="play" onclick={() => canvasRef?.play()} use:hint={h('play')}>▶ {app.t('editor.play')}</button>
      </div>
    </aside>
  </div>
</div>

{#if picker}
  <MediaPicker kind={picker.kind} onpick={onPicked} onclose={() => (picker = null)} />
{/if}

<style>
  .editor { height: 100%; display: flex; flex-direction: column; min-height: 0; }
  .bar { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--line); background: var(--bg-2); }
  .bar button { padding: 0 14px; }
  .back { font-weight: 600; }
  .title { flex: 1; min-width: 0; font-size: 18px; font-weight: 700; margin: 0; background: transparent; border: 1px solid transparent; border-radius: 10px; padding: 0 10px; min-height: 44px; color: var(--text); }
  input.title:hover, input.title:focus { border-color: var(--line); background: var(--panel); }
  h1.title { display: flex; align-items: center; }
  .status { font-size: 13px; color: var(--muted); white-space: nowrap; }
  .status.err { color: var(--live); }
  .live-note { background: var(--live-soft); color: var(--live); font-size: 14px; font-weight: 600; padding: 8px 16px; border-bottom: 1px solid var(--line); }
  .body { flex: 1; min-height: 0; display: grid; grid-template-columns: 190px minmax(0, 1fr) 330px; }
  .body.look { grid-template-columns: minmax(0, 1fr) 330px; }
  .strip { background: var(--bg-2); border-right: 1px solid var(--line); overflow-y: auto; padding: 12px 10px; display: flex; flex-direction: column; gap: 10px; }
  .slot { display: flex; flex-direction: column; gap: 4px; }
  .thumb { position: relative; padding: 0; border: 2px solid var(--line); border-radius: 10px; overflow: hidden; min-height: 0; display: block; width: 100%; background: #000; }
  .slot.sel .thumb { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
  .num { position: absolute; left: 6px; top: 3px; font-size: 12px; font-weight: 700; color: #fff; text-shadow: 0 1px 3px #000; }
  .slide-tools { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
  .slide-tools button { min-height: 34px; padding: 0; font-size: 14px; }
  .add-slide { border-style: dashed; min-height: 56px; }
  .center { min-width: 0; overflow-y: auto; padding: 14px 20px; display: flex; flex-direction: column; gap: 12px; }
  .insert { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
  .insert button { min-width: 92px; min-height: 64px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; font-size: 13px; padding: 4px 10px; }
  .ic { font-size: 20px; line-height: 1; font-weight: 700; }
  .sound { max-width: 1180px; width: 100%; margin: 0 auto; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 6px 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--panel-2); font-size: 13px; }
  .snote { color: var(--accent); font-size: 18px; }
  .sname { flex: 1 1 160px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .sname small { font-weight: 400; color: var(--muted); }
  .suntil, .svol, .sloop { display: flex; align-items: center; gap: 6px; }
  .svol input { width: 100px; }
  .sound button { min-height: 32px; padding: 2px 10px; }
  .snd { position: absolute; right: 4px; top: 4px; background: rgba(0, 0, 0, 0.65); color: #fff; border-radius: 6px; font-size: 11px; padding: 1px 5px; }
  .trbar { max-width: 1180px; width: 100%; margin: 0 auto; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
  .trlabel { font-size: 12.5px; color: var(--muted); margin-right: 4px; }
  .tr { min-height: 34px; padding: 0 10px; font-size: 13px; }
  .tr[aria-pressed='true'] { background: color-mix(in srgb, var(--accent) 22%, var(--panel)); border-color: var(--accent); color: var(--text); font-weight: 600; }
  .tr.all { margin-left: auto; }
  .tr.more { border-style: dashed; color: var(--muted); }
  .trspeed { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--muted); margin: 0 0 0 6px; }
  .trspeed input { width: 110px; min-height: 28px; padding: 0; border: 0; background: transparent; accent-color: var(--accent); }
  .stage { width: 100%; max-width: 1180px; margin: 0 auto; border-radius: 12px; }
  .stage.dropping { outline: 3px dashed var(--accent); outline-offset: 4px; }
  .welcome { max-width: 1180px; width: 100%; margin: 0 auto; display: flex; gap: 16px; align-items: center; background: color-mix(in srgb, var(--accent) 10%, var(--panel)); border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent); border-radius: 12px; padding: 10px 14px; }
  .welcome ol { margin: 0; padding-left: 20px; flex: 1; font-size: 14px; line-height: 1.5; }
  .hint { margin: 0; text-align: center; font-size: 13px; color: var(--muted); }
  .side { background: var(--bg-2); border-left: 1px solid var(--line); overflow: hidden; display: flex; flex-direction: column; min-height: 0; }
  .side-scroll { flex: 1; min-height: 0; overflow-y: auto; }
  .foot { flex: none; padding: 12px 16px; border-top: 1px solid var(--line); background: var(--bg-2); }
  .play { width: 100%; min-height: 50px; font-weight: 600; }
  @media (max-width: 1100px) {
    .body { grid-template-columns: 150px minmax(0, 1fr) 290px; }
    .body.look { grid-template-columns: minmax(0, 1fr) 290px; }
  }
  @media (max-width: 820px) {
    .body, .body.look { display: flex; flex-direction: column; overflow-y: auto; }
    .strip { flex-direction: row; overflow-x: auto; border-right: 0; border-bottom: 1px solid var(--line); }
    .slot { flex: none; width: 150px; }
    .add-slide { flex: none; width: 110px; }
    .center, .side, .side-scroll { overflow: visible; }
    .side { border-left: 0; }
  }
</style>
