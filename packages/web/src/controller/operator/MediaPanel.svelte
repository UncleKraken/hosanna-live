<script lang="ts">
  /**
   * The media library: pictures, videos and music added once and used in
   * every service. Pick one to show it now, add it to the service, or put it
   * behind the words. Tick several pictures to make an announcement loop.
   */
  import { newId, type MediaInfo, type MediaType, type Presentation } from '@hosanna/core';
  import { app, api } from '../store.svelte';
  import Icon from '../shared/Icon.svelte';
  import { hint } from '../shared/hint';
  import { addToPlan } from '../planActions';
  import { MEDIA_ACCEPT, formatDuration } from '../shared/mediaUpload';
  import { mediaQueue } from '../shared/mediaQueue.svelte';

  type Filter = 'all' | MediaType;
  let media = $state<MediaInfo[]>([]);
  let filter = $state<Filter>('all');
  let q = $state('');
  let selected = $state<string | null>(null);
  let ticked = $state<string[]>([]);
  let loopSec = $state(8);
  let renaming = $state(false);
  let newName = $state('');
  let confirmDelete = $state(false);
  let dragging = $state(false);
  let picker: HTMLInputElement;

  const canDelete = $derived(app.role === 'admin' || app.role === 'editor');

  async function load() {
    media = await api<MediaInfo[]>('/api/media').catch(() => []);
  }
  $effect(() => {
    void app.libraryVersion.media;
    void load();
  });
  $effect(() => {
    mediaQueue.onDone = (m) => {
      selected = m.url;
      void load();
    };
    return () => (mediaQueue.onDone = null);
  });

  const shown = $derived(
    media.filter((m) => (filter === 'all' || m.mediaType === filter) && (!q.trim() || m.name.toLowerCase().includes(q.trim().toLowerCase()))),
  );
  const sel = $derived(media.find((m) => m.url === selected) ?? null);
  const counts = $derived({
    all: media.length,
    video: media.filter((m) => m.mediaType === 'video').length,
    image: media.filter((m) => m.mediaType === 'image').length,
    audio: media.filter((m) => m.mediaType === 'audio').length,
  });
  const tickedPics = $derived(ticked.map((u) => media.find((m) => m.url === u)).filter((m): m is MediaInfo => !!m && m.mediaType === 'image'));
  const onScreenUrl = $derived(app.live?.layers.video?.url ?? app.live?.live.content?.image?.url);
  const playingAudio = $derived(app.live?.layers.audio?.url);
  const bgUrl = $derived(app.live?.layers.background.kind === 'media' ? app.live.layers.background.url : undefined);

  const ref = (m: MediaInfo) => ({ url: m.url, mediaType: m.mediaType, name: m.name, ...(m.duration ? { duration: m.duration } : {}) });

  function pick(m: MediaInfo) {
    selected = selected === m.url ? null : m.url;
    renaming = false;
    confirmDelete = false;
  }

  function tick(m: MediaInfo, e: Event) {
    e.stopPropagation();
    ticked = ticked.includes(m.url) ? ticked.filter((u) => u !== m.url) : [...ticked, m.url];
  }

  function showNow(m: MediaInfo, loop = false) {
    return app.send({ type: 'media.show', media: ref(m), loop });
  }

  function addToService(m: MediaInfo) {
    return addToPlan({ type: 'media', title: m.name, media: ref(m), videoEnd: 'stop' });
  }

  async function useAsBackground(m: MediaInfo) {
    if (m.mediaType === 'audio') return;
    const r = await app.send({ type: 'background.set', background: { kind: 'media', url: m.url, mediaType: m.mediaType } });
    if (r.ok) app.notify(app.t('media.backgroundSet'));
  }

  async function makeLoop(show: boolean) {
    const pics = tickedPics;
    if (pics.length < 1) return;
    const id = newId();
    const title = app.t('media.loopTitle');
    try {
      await api<Presentation>(`/api/presentations/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ id, title, tags: ['announcements'], source: 'hosanna', slides: pics.map((p) => ({ id: newId(), image: p.url, lines: [] })) }),
      });
      if (show) await app.send({ type: 'presentation.show', presentationId: id });
      else if (await addToPlan({ type: 'presentation', title, refId: id, loopSec })) ticked = [];
    } catch {
      app.notify(app.t('common.error'));
    }
  }

  async function rename() {
    if (!sel || !newName.trim()) return;
    await api(`/api/media/${sel.url.slice('/media/'.length)}`, { method: 'PATCH', body: JSON.stringify({ name: newName }) }).catch(() => app.notify(app.t('common.error')));
    renaming = false;
    void load();
  }

  async function remove() {
    if (!sel) return;
    const ok = await api(`/api/media/${sel.url.slice('/media/'.length)}`, { method: 'DELETE' }).then(() => true).catch(() => false);
    if (!ok) app.notify(app.t('common.error'));
    selected = null;
    confirmDelete = false;
    void load();
  }

  function onFiles(files: File[]) {
    const rest = mediaQueue.add(files);
    if (rest.length) app.notify(app.t('media.notMedia', { name: rest[0]!.name }));
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dragging = false;
    onFiles(Array.from(e.dataTransfer?.files ?? []));
  }

  const FILTERS: Array<{ id: Filter; key: string }> = [
    { id: 'all', key: 'media.all' },
    { id: 'video', key: 'media.videos' },
    { id: 'image', key: 'media.pictures' },
    { id: 'audio', key: 'media.musicTab' },
  ];
  const ICON: Record<MediaType, 'image' | 'video' | 'music'> = { image: 'image', video: 'video', audio: 'music' };
</script>

<div class="media-panel">
  <button
    class="drop"
    class:dragging
    onclick={() => picker.click()}
    ondragover={(e) => { e.preventDefault(); dragging = true; }}
    ondragleave={() => (dragging = false)}
    ondrop={onDrop}
    use:hint={app.t('media.addHint')}>
    <Icon name="upload" size={18} />
    <span class="d-text"><strong>{app.t('media.add')}</strong><small>{app.t('media.addSub')}</small></span>
  </button>
  <input bind:this={picker} type="file" multiple accept={MEDIA_ACCEPT} hidden onchange={(e) => { const f = Array.from((e.currentTarget as HTMLInputElement).files ?? []); (e.currentTarget as HTMLInputElement).value = ''; onFiles(f); }} />

  {#if mediaQueue.items.length}
    <ul class="queue">
      {#each mediaQueue.items as u (u.id)}
        <li class:failed={u.status === 'failed'}>
          <span class="q-name">{u.name}</span>
          {#if u.status === 'failed'}<span class="q-err">{u.error}</span>
          {:else if u.status === 'done'}<Icon name="check" size={15} />
          {:else}<span class="q-bar"><span style="width: {Math.round(u.progress * 100)}%"></span></span>{/if}
        </li>
      {/each}
      {#if !mediaQueue.busy}<button class="ghost tiny" onclick={() => mediaQueue.clearFinished()}>{app.t('media.clearList')}</button>{/if}
    </ul>
  {/if}

  <div class="filters" role="tablist" aria-label={app.t('media.filter')}>
    {#each FILTERS as f (f.id)}
      <button role="tab" aria-selected={filter === f.id} onclick={() => (filter = f.id)}>{app.t(f.key)}<span class="n">{counts[f.id]}</span></button>
    {/each}
  </div>
  {#if media.length > 8}
    <input class="search" type="search" bind:value={q} placeholder={app.t('media.search')} aria-label={app.t('media.search')} />
  {/if}

  {#if !media.length && !mediaQueue.items.length}
    <div class="empty-lib">
      <Icon name="media" size={28} />
      <p>{app.t('media.empty')}</p>
    </div>
  {:else if !shown.length}
    <p class="muted small">{app.t('media.noneHere')}</p>
  {/if}

  <div class="grid">
    {#each shown as m (m.url)}
      <div class="mcard" class:sel={selected === m.url} class:onair={onScreenUrl === m.url || playingAudio === m.url}>
        <button class="thumb" onclick={() => pick(m)} ondblclick={() => showNow(m)} aria-pressed={selected === m.url} use:hint={{ title: m.name, text: app.t('media.cardHint') }}>
          {#if m.mediaType === 'image'}
            <img src={m.url} alt="" loading="lazy" />
          {:else if m.poster}
            <img src={m.poster} alt="" loading="lazy" />
          {:else}
            <span class="ph {m.mediaType}"><Icon name={ICON[m.mediaType]} size={26} /></span>
          {/if}
          <span class="badge"><Icon name={ICON[m.mediaType]} size={12} />{m.duration ? formatDuration(m.duration) : ''}</span>
          {#if onScreenUrl === m.url || playingAudio === m.url}<span class="air">{app.t(m.mediaType === 'audio' ? 'media.playing' : 'thumb.live')}</span>{/if}
          {#if bgUrl === m.url}<span class="air bg">{app.t('media.background')}</span>{/if}
        </button>
        {#if m.mediaType === 'image'}
          <button class="tick" class:on={ticked.includes(m.url)} aria-pressed={ticked.includes(m.url)} onclick={(e) => tick(m, e)} aria-label={app.t('media.tick')} use:hint={app.t('media.tickHint')}>
            {#if ticked.includes(m.url)}<Icon name="check" size={13} />{/if}
          </button>
        {/if}
        <span class="name" title={m.name}>{m.name}</span>
      </div>
    {/each}
  </div>

  {#if tickedPics.length}
    <div class="loopbar">
      <div class="lb-title"><Icon name="loop" size={16} /><strong>{app.t('media.loopMake', { count: tickedPics.length })}</strong></div>
      <label class="lb-sec" for="loopsec">{app.t('media.loopEvery')}</label>
      <div class="row">
        <select id="loopsec" bind:value={loopSec}>
          {#each [5, 8, 10, 15, 20, 30] as s (s)}<option value={s}>{app.t('media.seconds', { count: s })}</option>{/each}
        </select>
      </div>
      <div class="row">
        <button class="grow" onclick={() => makeLoop(false)} use:hint={app.t('media.loopAddHint')}><Icon name="plus" size={16} />{app.t('plan.addToPlan')}</button>
        <button class="ghost" onclick={() => (ticked = [])}>{app.t('common.cancel')}</button>
      </div>
    </div>
  {/if}

  {#if sel}
    <div class="actions">
      <div class="a-head">
        <Icon name={ICON[sel.mediaType]} size={16} />
        {#if renaming}
          <form class="rename" onsubmit={(e) => { e.preventDefault(); void rename(); }}>
            <!-- svelte-ignore a11y_autofocus -->
            <input bind:value={newName} autofocus aria-label={app.t('media.rename')} />
            <button class="primary" type="submit">{app.t('common.save')}</button>
          </form>
        {:else}
          <strong class="grow a-name">{sel.name}</strong>
          <span class="muted small">{sel.duration ? formatDuration(sel.duration) : ''}</span>
        {/if}
      </div>
      {#if sel.mediaType === 'audio'}
        <button class="primary big" onclick={() => showNow(sel)} use:hint={app.t('media.playMusicHint')}><Icon name="play" size={16} />{app.t('media.playMusic')}</button>
        <button onclick={() => showNow(sel, true)} use:hint={app.t('media.playLoopHint')}><Icon name="loop" size={16} />{app.t('media.playLoop')}</button>
      {:else}
        <button class="primary big" onclick={() => showNow(sel)} use:hint={app.t(sel.mediaType === 'video' ? 'media.showVideoHint' : 'media.showPictureHint')}><Icon name="play" size={16} />{app.t('songs.showNow')}</button>
        {#if sel.mediaType === 'video'}
          <button onclick={() => showNow(sel, true)} use:hint={app.t('media.showLoopHint')}><Icon name="loop" size={16} />{app.t('media.showLoop')}</button>
        {/if}
        <button onclick={() => useAsBackground(sel)} use:hint={app.t('media.backgroundHint')}><Icon name="image" size={16} />{app.t('media.useBackground')}</button>
      {/if}
      <button onclick={() => addToService(sel)} use:hint={app.t('media.addServiceHint')}><Icon name="plus" size={16} />{app.t('plan.addToPlan')}</button>
      <div class="row small-row">
        <button class="ghost" onclick={() => { renaming = !renaming; newName = sel.name; }}><Icon name="edit" size={15} />{app.t('media.rename')}</button>
        {#if canDelete}
          {#if confirmDelete}
            <button class="danger on" onclick={remove}>{app.t('media.deleteSure')}</button>
          {:else}
            <button class="ghost" onclick={() => (confirmDelete = true)} use:hint={app.t('media.deleteHint')}><Icon name="trash" size={15} />{app.t('media.delete')}</button>
          {/if}
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .media-panel { display: flex; flex-direction: column; gap: 10px; }
  .drop { justify-content: flex-start; gap: 12px; padding: 12px 14px; min-height: 60px; border: 1.5px dashed var(--line-2); background: transparent; text-align: left; }
  .drop.dragging { border-color: var(--accent); background: var(--accent-soft); }
  .drop :global(.icon) { color: var(--accent); }
  .d-text { display: flex; flex-direction: column; }
  .d-text small { color: var(--muted); font-size: 12px; }
  .queue { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .queue li { display: flex; align-items: center; gap: 8px; font-size: 12.5px; }
  .queue li.failed { color: var(--live); }
  .q-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .q-bar { width: 80px; height: 6px; background: var(--line); border-radius: 3px; overflow: hidden; }
  .q-bar span { display: block; height: 100%; background: var(--accent); transition: width 200ms; }
  .q-err { font-size: 12px; }
  .tiny { min-height: 26px; font-size: 12px; align-self: flex-start; padding: 0 8px; }
  .filters { display: flex; gap: 4px; flex-wrap: wrap; }
  .filters button { min-height: 30px; padding: 0 10px; font-size: 12.5px; border-radius: 999px; background: transparent; color: var(--muted); gap: 6px; }
  .filters button[aria-selected='true'] { background: var(--panel-2); color: var(--text); border-color: var(--line-2); }
  .filters .n { font-size: 11px; opacity: 0.7; }
  .search { min-height: 36px; }
  .empty-lib { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 20px 10px; color: var(--muted); text-align: center; }
  .empty-lib p { margin: 0; font-size: 13px; }
  .small { font-size: 12.5px; margin: 0; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 10px; }
  .mcard { position: relative; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .thumb { position: relative; padding: 0; aspect-ratio: 16 / 9; width: 100%; border: 2px solid var(--line); border-radius: 8px; overflow: hidden; background: #000; min-height: 0 !important; }
  .mcard.sel .thumb { border-color: var(--accent); }
  .mcard.onair .thumb { border-color: var(--live); }
  .thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .ph { position: absolute; inset: 0; display: grid; place-items: center; color: #cfd6e2; background: linear-gradient(160deg, #1a2433, #0e131b); }
  .ph.audio { background: linear-gradient(160deg, #2a1d3d, #121019); }
  .badge { position: absolute; right: 5px; bottom: 5px; display: inline-flex; align-items: center; gap: 3px; background: rgba(0, 0, 0, 0.72); color: #fff; font-size: 11px; font-variant-numeric: tabular-nums; border-radius: 4px; padding: 1px 5px; }
  .air { position: absolute; left: 5px; top: 5px; background: var(--live); color: #fff; font-size: 10px; font-weight: 700; letter-spacing: 0.04em; border-radius: 4px; padding: 1px 5px; }
  .air.bg { background: var(--accent); left: auto; right: 5px; }
  .tick { position: absolute; top: 5px; right: 5px; width: 22px; height: 22px; min-height: 22px !important; min-width: 22px !important; padding: 0; border-radius: 50%; border: 2px solid #fff; background: rgba(0, 0, 0, 0.35); color: #fff; opacity: 0; }
  .mcard:hover .tick, .tick.on { opacity: 1; }
  .tick.on { background: var(--accent); border-color: var(--accent); }
  @media (pointer: coarse) { .tick { opacity: 1; } }
  .name { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .loopbar, .actions { position: sticky; bottom: 0; display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--line-2); border-radius: var(--radius); background: var(--panel); box-shadow: var(--shadow); }
  .lb-title, .a-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .lb-sec { margin: 0; font-size: 12.5px; }
  .a-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .actions button { justify-content: flex-start; }
  .actions .big { justify-content: center; min-height: 44px; }
  .small-row button { min-height: 32px; font-size: 12.5px; padding: 0 8px; }
  .rename { display: flex; gap: 6px; flex: 1; }
  .rename input { min-height: 34px; padding: 4px 8px; }
  .rename button { min-height: 34px; }
</style>
