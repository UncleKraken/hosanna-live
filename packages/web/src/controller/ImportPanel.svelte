<script lang="ts">
  /**
   * Add songs and slides: drop files from other presenter apps (or choose
   * them), or paste lyrics. Clear items are saved straight away; only unclear
   * ones ask for a look.
   */
  import { newId, type Presentation, type Song } from '@hosanna/core';
  import { app, api } from './store.svelte';
  import SongReview from './SongReview.svelte';
  import { ACCEPT, filesFromDrop, finishPresentation, saveSong, uploadFiles, type ImportItem, type ImportResult, type ItemView } from './importFiles';

  let { onShown = () => {} }: { onShown?: () => void } = $props();

  // ---- files ---------------------------------------------------------------
  let run = $state<ImportResult | null>(null);
  let uploading = $state<string | null>(null);
  let dragging = $state(false);
  let selected = $state<ImportItem | null>(null);
  let useAlt = $state(false);
  let reviewTitle = $state('');
  let picker = $state<HTMLInputElement>();
  let busy = $state(false);

  const APPS = 'FreeShow · ProPresenter · PowerPoint · PDF · OpenLP · OpenSong · SongSelect · EasyWorship · ChordPro · Keynote';

  async function start(files: File[]) {
    if (!files.length || uploading) return;
    selected = null;
    uploading = app.t('importFiles.reading', { done: 0, total: files.length });
    try {
      run = await uploadFiles(files, (done, total) => (uploading = app.t('importFiles.reading', { done, total })));
    } catch {
      app.notify(app.t('common.error'));
      run = null;
      uploading = null;
      return;
    }
    uploading = null;
    // Slides that must be drawn (PDF, PowerPoint/Keynote via LibreOffice) are finished here.
    for (const item of run.items) {
      if (item.kind === 'presentation' && !item.saved && !item.needsReview) await finish(item, item);
    }
  }

  async function finish(item: ImportItem, view: ItemView): Promise<boolean> {
    item.status = 'drawing';
    item.progress = '';
    refresh();
    try {
      const saved = await finishPresentation(view, (p) => {
        item.progress = p;
        refresh();
      });
      if (!saved) {
        item.status = 'failed';
        refresh();
        return false;
      }
      Object.assign(item, { kind: 'presentation', presentation: saved, saved: true, status: undefined });
      refresh();
      return true;
    } catch {
      item.status = 'failed';
      refresh();
      return false;
    }
  }

  const refresh = () => {
    if (run) run = { ...run, items: [...run.items] };
  };

  $effect(() => {
    const dropped = app.droppedFiles;
    if (dropped?.length) {
      app.droppedFiles = null;
      void start(dropped);
    }
  });

  async function onDrop(e: DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dragging = false;
    if (e.dataTransfer) await start(await filesFromDrop(e.dataTransfer));
  }

  const toCheck = $derived(run?.items.filter((i) => !i.saved && i.status !== 'skipped' && i.status !== 'drawing') ?? []);
  const drawing = $derived(run?.items.filter((i) => i.status === 'drawing') ?? []);
  const done = $derived(run?.items.filter((i) => i.saved) ?? []);
  const songsDone = $derived(done.filter((i) => i.kind === 'song').length);
  const presDone = $derived(done.filter((i) => i.kind === 'presentation').length);

  /** "12 slides · 38 text boxes · 9 pictures · 1 video · 1 music track" for an editable deck. */
  /** The first few names of a long list. */
  function someOf(names: string[]): string {
    return names.slice(0, 4).join(', ') + (names.length > 4 ? ` … (${names.length})` : '');
  }

  function contents(p: Presentation | undefined): string {
    if (!p) return '';
    const els = p.slides.flatMap((s) => s.design?.elements ?? []);
    const count = (k: string) => els.filter((e) => e.kind === k).length;
    const music = p.slides.filter((s) => s.design?.audio).length;
    return app.t('importFiles.contents', { slides: p.slides.length, texts: count('text'), pictures: count('image'), videos: count('video'), music });
  }

  const editable = (i: ImportItem) => i.kind === 'presentation' && !!i.presentation?.slides.some((s) => s.design);

  /** Draw each slide as a picture that looks exactly like the file, as a second copy. */
  async function exactCopy(i: ImportItem) {
    if (!i.render || !i.presentation) return;
    const copy: ImportItem = {
      ...i,
      key: `${i.key}-exact`,
      saved: false,
      presentation: { ...i.presentation, id: newId(), title: app.t('importFiles.exactTitle', { title: i.presentation.title }) },
    };
    run!.items.push(copy);
    // The list holds its own (reactive) copy of the item: update that one.
    const item = run!.items[run!.items.length - 1]!;
    refresh();
    if (await finish(item, item)) app.notify(app.t('import.saved', { title: item.presentation!.title }));
    else app.notify(app.t('importFiles.failed'));
  }

  function titleOf(v: ItemView): string {
    return (v.kind === 'song' ? v.song?.title : v.presentation?.title) ?? '';
  }

  function reason(i: ImportItem): string {
    if (i.status === 'failed') return app.t('importFiles.failed');
    if (i.duplicateOf) return app.t('importFiles.duplicate', { title: i.duplicateOf.title });
    if (i.alternative) return app.t('importFiles.songOrSlides');
    return app.t('importFiles.unclear');
  }

  function open(i: ImportItem) {
    selected = i;
    useAlt = false;
    reviewTitle = '';
  }

  const view = $derived<ItemView | null>(selected ? (useAlt && selected.alternative ? selected.alternative : selected) : null);

  function skip() {
    if (!selected) return;
    selected.status = 'skipped';
    selected = null;
    refresh();
  }

  async function saveSelected(showNow: boolean) {
    const item = selected;
    const v = view;
    if (!item || !v) return;
    busy = true;
    try {
      if (v.kind === 'song') {
        const song = await saveSong({ ...v.song!, title: reviewTitle.trim() || v.song!.title });
        Object.assign(item, { kind: 'song', song, saved: true, status: undefined });
        if (showNow && (await app.send({ type: 'song.show', songId: song.id })).ok) onShown();
      } else {
        if (reviewTitle.trim()) v.presentation!.title = reviewTitle.trim();
        if (!(await finish(item, v))) {
          app.notify(app.t('importFiles.failed'));
          return;
        }
        if (showNow && (await app.send({ type: 'presentation.show', presentationId: (item.presentation as Presentation).id })).ok) onShown();
      }
      app.notify(app.t('import.saved', { title: titleOf(item) }));
      selected = null;
      refresh();
    } catch {
      app.notify(app.t('common.error'));
    } finally {
      busy = false;
    }
  }

  async function showItem(i: ImportItem) {
    const r = i.kind === 'song'
      ? await app.send({ type: 'song.show', songId: i.song!.id })
      : await app.send({ type: 'presentation.show', presentationId: i.presentation!.id });
    if (r.ok) onShown();
  }

  // ---- pasted lyrics (as before) -----------------------------------------------
  type Result = { song: Song; confidence: number; needsReview: boolean; issues: Array<{ code: string; section?: number }>; orderSource: 'source' | 'generated'; saved: boolean };
  let text = $state('');
  let title = $state('');
  let language = $state(app.locale === 'sq' ? 'sq' : 'en');
  let result = $state<Result | null>(null);

  async function analyze() {
    if (!text.trim()) return;
    busy = true;
    try {
      result = await api<Result>('/api/import/lyrics', { method: 'POST', body: JSON.stringify({ text, title: title || undefined, language, save: false }) });
    } catch {
      app.notify(app.t('common.error'));
    } finally {
      busy = false;
    }
  }

  async function save(showNow: boolean) {
    if (!result) return;
    busy = true;
    try {
      const saved = await saveSong({ ...result.song, title: title.trim() || result.song.title });
      app.notify(app.t('import.saved', { title: saved.title }));
      text = '';
      title = '';
      result = null;
      if (showNow && (await app.send({ type: 'song.show', songId: saved.id })).ok) onShown();
    } catch {
      app.notify(app.t('common.error'));
    } finally {
      busy = false;
    }
  }
</script>

<div class="stack">
  {#if selected && view}
    <!-- ---- check one item ---- -->
    <div class="row head">
      <button class="ghost" onclick={() => (selected = null)} aria-label={app.t('common.back')}>‹ {app.t('common.back')}</button>
      <span class="muted file" title={selected.file}>{selected.file}</span>
    </div>
    {#if selected.duplicateOf}<p class="warn small">{app.t('importFiles.duplicate', { title: selected.duplicateOf.title })}</p>{/if}
    {#if selected.alternative}
      <div class="seg" role="tablist" aria-label={app.t('importFiles.songOrSlides')}>
        <button role="tab" aria-selected={(view.kind) === 'song'} onclick={() => (useAlt = selected!.kind !== 'song')}>♪ {app.t('importFiles.asSong')}</button>
        <button role="tab" aria-selected={(view.kind) === 'presentation'} onclick={() => (useAlt = selected!.kind !== 'presentation')}>▤ {app.t('importFiles.asSlides')}</button>
      </div>
    {/if}
    {#if view.kind === 'song' && view.song}
      <SongReview bind:song={view.song} bind:title={reviewTitle} needsReview={view.needsReview} issues={view.issues ?? []} orderSource={view.orderSource ?? 'source'} />
    {:else if view.presentation}
      <input bind:value={reviewTitle} placeholder={view.presentation.title} aria-label={app.t('import.titleLabel')} />
      {#if view.render}<p class="muted small">{app.t('importFiles.willDraw')}</p>{/if}
      {#if view.missing?.length}<p class="warn small">{app.t('importFiles.missing', { list: someOf(view.missing) })}</p>{/if}
      <div class="slides">
        {#each view.presentation.slides.slice(0, 60) as s, i (s.id)}
          <div class="slide" title={s.lines.join('\n')}>
            {#if s.image}<img src={s.image} alt="" loading="lazy" class:contain={!s.textOnImage} />{/if}
            {#if !s.image || s.textOnImage}<div class="stext">{#each s.lines.slice(0, 4) as l, li (li)}<span>{l}</span>{/each}</div>{/if}
            <span class="snum">{i + 1}</span>
          </div>
        {/each}
      </div>
    {/if}
    <div class="row">
      <button onclick={skip} disabled={busy}>{app.t('importFiles.skip')}</button>
      <button class="grow" onclick={() => saveSelected(false)} disabled={busy}>{selected.duplicateOf ? app.t('importFiles.keepBoth') : app.t('common.save')}</button>
      <button class="primary grow" onclick={() => saveSelected(true)} disabled={busy}>{app.t('import.saveAndShow')}</button>
    </div>
  {:else if result}
    <!-- ---- check pasted lyrics ---- -->
    <SongReview bind:song={result.song} bind:title needsReview={result.needsReview} issues={result.issues} orderSource={result.orderSource} />
    <div class="row">
      <button onclick={() => (result = null)}>{app.t('common.cancel')}</button>
      <button class="grow" onclick={() => save(false)} disabled={busy}>{app.t('import.save')}</button>
      <button class="primary grow" onclick={() => save(true)} disabled={busy}>{app.t('import.saveAndShow')}</button>
    </div>
  {:else}
    <!-- ---- drop zone ---- -->
    <div
      class="drop"
      class:dragging
      role="button"
      tabindex="0"
      aria-label={app.t('importFiles.choose')}
      ondragover={(e) => { e.preventDefault(); e.stopPropagation(); dragging = true; }}
      ondragleave={() => (dragging = false)}
      ondrop={onDrop}
      onclick={() => picker?.click()}
      onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && picker?.click()}>
      <div class="drop-icon" aria-hidden="true">⇩</div>
      <div class="drop-title">{uploading ?? app.t('importFiles.drop')}</div>
      <div class="muted small">{app.t('importFiles.from')}</div>
      <div class="apps">{APPS}</div>
      <span class="pick">{app.t('importFiles.choose')}</span>
      <p class="muted small tip">{app.t('importFiles.otherApps')}</p>
      <input bind:this={picker} type="file" multiple accept={ACCEPT} hidden onchange={(e) => { const f = Array.from((e.currentTarget as HTMLInputElement).files ?? []); (e.currentTarget as HTMLInputElement).value = ''; void start(f); }} />
    </div>

    {#if run}
      <div class="card stack results">
        <p class="sum">{songsDone === 0 && presDone > 0 ? app.t('importFiles.summarySlides', { slides: presDone }) : app.t('importFiles.summary', { songs: songsDone, slides: presDone })}</p>
        {#each drawing as d (d.key)}
          <p class="muted small">◌ {app.t('importFiles.drawing', { title: titleOf(d) })} {d.progress ?? ''}</p>
        {/each}
        {#if toCheck.length}
          <div class="eyebrow">{app.t('importFiles.checkThese', { count: toCheck.length })}</div>
          <ul class="list">
            {#each toCheck as i (i.key)}
              <li>
                <button class="item" onclick={() => open(i)}>
                  <span class="ic" aria-hidden="true">{i.kind === 'song' ? '♪' : '▤'}</span>
                  <span class="grow"><span class="t">{titleOf(i)}</span><span class="muted small r">{reason(i)}</span></span>
                  <span aria-hidden="true">›</span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}
        {#if run.problems.length}
          <div class="eyebrow">{app.t('importFiles.notImported', { count: run.problems.length })}</div>
          <ul class="list problems">
            {#each run.problems as p, k (k)}
              <li>
                <span class="t">{p.file}</span>
                <span class="muted small">{app.t(p.hint ?? `importFiles.problem.${p.code}`)}</span>
              </li>
            {/each}
          </ul>
        {/if}
        {#if done.length}
          <details open={done.length <= 5}>
            <summary class="eyebrow">{app.t('importFiles.added', { count: done.length })}</summary>
            <ul class="list">
              {#each done.slice(0, 200) as i (i.key)}
                {#if editable(i)}
                  <li class="deck">
                    <div class="row done">
                      <span class="ic" aria-hidden="true">▤</span>
                      <span class="grow t">{titleOf(i)}</span>
                    </div>
                    <span class="muted small">{contents(i.presentation)}</span>
                    {#if i.missing?.length}<p class="warn small">{app.t('importFiles.missing', { list: someOf(i.missing) })}</p>{/if}
                    <div class="row acts">
                      <button class="small-btn" onclick={() => app.openDesigner({ kind: 'edit', presentationId: i.presentation!.id })}>{app.t('slides.edit')}</button>
                      <button class="small-btn" onclick={() => showItem(i)}>{app.t('songs.showNow')}</button>
                    </div>
                    {#if i.format === 'pptx'}
                      <p class="muted small exact">
                        {i.render ? app.t('importFiles.exactOffer') : app.t('importFiles.exactTip')}
                      </p>
                      {#if i.render}<button class="small-btn" onclick={() => exactCopy(i)}>{app.t('importFiles.exactMake')}</button>{/if}
                    {/if}
                  </li>
                {:else}
                  <li class="row done">
                    <span class="ic" aria-hidden="true">{i.kind === 'song' ? '♪' : '▤'}</span>
                    <span class="grow t">{titleOf(i)}</span>
                    <button class="small-btn" onclick={() => showItem(i)}>{app.t('songs.showNow')}</button>
                  </li>
                {/if}
              {/each}
            </ul>
          </details>
        {/if}
      </div>
    {/if}

    <!-- ---- paste lyrics ---- -->
    <details class="paste" open={!run}>
      <summary>{app.t('import.title')}</summary>
      <div class="stack">
        <p class="muted small">{app.t('import.help')}</p>
        <label for="lyrics" class="sr-only">{app.t('import.textPlaceholder')}</label>
        <textarea id="lyrics" bind:value={text} placeholder={app.t('import.textPlaceholder')} spellcheck="false"></textarea>
        <div class="row">
          <div class="grow">
            <label for="ititle">{app.t('import.titleLabel')}</label>
            <input id="ititle" bind:value={title} />
          </div>
          <div>
            <label for="ilang">{app.t('import.language')}</label>
            <select id="ilang" bind:value={language}>
              <option value="sq">{app.t('common.language.sq')}</option>
              <option value="en">{app.t('common.language.en')}</option>
              <option value="und">{app.t('common.language.und')}</option>
            </select>
          </div>
        </div>
        <button class="primary" onclick={analyze} disabled={busy || !text.trim()}>{app.t('import.analyze')}</button>
      </div>
    </details>
  {/if}
</div>

<style>
  .small { font-size: 13px; margin: 0; }
  .warn { color: #ffc46b; }
  .drop {
    border: 2px dashed var(--line-2);
    border-radius: 14px;
    padding: 18px 14px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    background: var(--panel);
    transition: border-color 120ms ease, background 120ms ease;
  }
  .drop:hover, .drop:focus-visible { border-color: var(--accent); }
  .drop.dragging { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, var(--panel)); }
  .drop-icon { font-size: 30px; line-height: 1; color: var(--accent); }
  .drop-title { font-weight: 700; font-size: 16px; }
  .apps { font-size: 12px; color: var(--muted); line-height: 1.5; }
  .pick { margin-top: 4px; font-weight: 600; color: var(--accent); font-size: 14px; }
  .results { gap: 8px; }
  .sum { margin: 0; font-weight: 600; }
  .eyebrow { margin-top: 6px; }
  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .item { width: 100%; display: flex; align-items: center; gap: 10px; text-align: left; padding: 8px 10px; min-height: 48px; }
  .item .t, .problems .t, .done .t { display: block; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .r { display: block; }
  .ic { color: var(--muted); width: 16px; text-align: center; flex: none; }
  .problems li { display: flex; flex-direction: column; gap: 2px; padding: 6px 2px; border-bottom: 1px solid var(--line); }
  .done { align-items: center; gap: 8px; }
  .done .grow { min-width: 0; }
  .deck { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 8px 0; border-bottom: 1px solid var(--line); }
  .deck .done { width: 100%; }
  .acts { gap: 6px; }
  .exact { margin: 0; }
  .tip { max-width: 420px; margin-top: 4px; }
  .small-btn { min-height: 34px; padding: 0 10px; font-size: 13px; }
  details summary { cursor: pointer; }
  .paste > summary { font-weight: 700; font-size: 15px; padding: 6px 2px; }
  .head { align-items: center; }
  .file { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1; }
  .seg { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; padding: 3px; }
  .seg button { min-height: 40px; border: 0; background: transparent; color: var(--muted); }
  .seg button[aria-selected='true'] { background: var(--panel-2); color: var(--text); box-shadow: var(--shadow); font-weight: 600; }
  .slides { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 8px; }
  .slide { position: relative; aspect-ratio: 16 / 9; background: #0b1424; border-radius: 8px; overflow: hidden; color: #fff; display: flex; align-items: center; justify-content: center; }
  .slide img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .slide img.contain { object-fit: contain; background: #000; }
  .stext { position: relative; display: flex; flex-direction: column; align-items: center; text-align: center; font-size: 10px; line-height: 1.25; padding: 6px; text-shadow: 0 1px 3px #000; }
  .snum { position: absolute; right: 5px; bottom: 3px; font-size: 10px; opacity: 0.8; }
</style>
