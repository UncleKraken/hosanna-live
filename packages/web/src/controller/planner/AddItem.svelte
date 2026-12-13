<script lang="ts">
  /**
   * "Add to the service": one row of big labelled kinds, then a short form
   * for the kind picked. Everything added lands at the chosen place in the plan.
   */
  import { bookName, type MediaInfo, type MediaRef } from '@hosanna/core';
  import { app, api, ApiError } from '../store.svelte';
  import Icon, { type IconName } from '../shared/Icon.svelte';
  import { hint } from '../shared/hint';
  import { MEDIA_ACCEPT, uploadMedia } from '../shared/mediaUpload';
  import type { Step } from './plans';

  let { onadd, onclose }: { onadd: (step: Step) => void; onclose: () => void } = $props();

  type Kind = 'song' | 'scripture' | 'presentation' | 'announcement' | 'media' | 'countdown' | 'header';
  const kinds: Array<{ id: Kind; icon: IconName }> = [
    { id: 'song', icon: 'song' },
    { id: 'scripture', icon: 'bible' },
    { id: 'presentation', icon: 'podium' },
    { id: 'announcement', icon: 'info' },
    { id: 'media', icon: 'video' },
    { id: 'countdown', icon: 'timer' },
    { id: 'header', icon: 'header' },
  ];
  let kind = $state<Kind>('song');

  // ---- songs and sermon slides: search the library ----
  type SongHit = { id: string; title: string; firstLine?: string; songbooks: Array<{ book: string; number: string }> };
  type PresHit = { id: string; title: string; slideCount: number };
  let q = $state('');
  let songs = $state<SongHit[]>([]);
  let presentations = $state<PresHit[]>([]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const query = encodeURIComponent(q);
    const k = kind;
    void app.libraryVersion.songs;
    void app.libraryVersion.presentations;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (k === 'song') songs = await api<SongHit[]>(`/api/songs?q=${query}&limit=40`).catch(() => []);
      if (k === 'presentation') presentations = await api<PresHit[]>(`/api/presentations?q=${query}`).catch(() => []);
    }, 150);
  });

  // ---- Bible reading ----
  let ref = $state('');
  let passage = $state<{ reference: string; display: string } | null>(null);
  let refError = $state<string | null>(null);
  let refTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const r = ref.trim();
    clearTimeout(refTimer);
    passage = null;
    refError = null;
    if (!r) return;
    refTimer = setTimeout(async () => {
      try {
        passage = await api(`/api/bible/lookup?ref=${encodeURIComponent(r)}&lang=${app.locale}`);
      } catch (e) {
        const candidates = (e instanceof ApiError ? (e.data as { candidates?: string[] })?.candidates : undefined) ?? [];
        refError = candidates.length > 1
          ? app.t('bible.ambiguous', { books: candidates.slice(0, 6).map((c) => bookName(c, app.locale)).join(', ') })
          : app.t('bible.badReference');
      }
    }, 250);
  });

  // ---- announcement ----
  let annTitle = $state('');
  let annText = $state('');

  // ---- media ----
  // One media model for the planner and the Media library: the item carries the library's MediaRef.
  type Media = MediaInfo;
  let media = $state<Media[]>([]);
  let uploading = $state(false);
  let picker = $state<HTMLInputElement | null>(null);
  $effect(() => {
    if (kind === 'media') api<Media[]>('/api/media').then((m) => (media = m)).catch(() => {});
  });
  async function upload(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    uploading = true;
    try {
      const m = await uploadMedia(file);
      onadd({ type: 'media', title: m.name, media: toRef(m) });
    } catch {
      app.notify(app.t('planner.uploadFailed'));
    } finally {
      uploading = false;
    }
  }

  function toRef(m: Media): MediaRef {
    return { url: m.url, mediaType: m.mediaType, name: m.name, ...(m.duration ? { duration: m.duration } : {}) };
  }

  // ---- countdown / section ----
  let cdMinutes = $state(5);
  let cdTitle = $state('');
  let headerTitle = $state('');

  function addPassage() {
    if (passage) onadd({ type: 'scripture', title: passage.display, reference: passage.reference });
    ref = '';
  }
</script>

<div class="add-item" role="dialog" aria-label={app.t('plan.addSomething')}>
  <div class="kinds" role="tablist">
    {#each kinds as k (k.id)}
      <button role="tab" aria-selected={kind === k.id} onclick={() => (kind = k.id)} use:hint={app.t(`planner.add.${k.id}Hint`)}>
        <Icon name={k.icon} size={20} /><span>{app.t(`planner.add.${k.id}`)}</span>
      </button>
    {/each}
    <span class="grow"></span>
    <button class="close" onclick={onclose} use:hint={{ text: app.t('planner.closeAdd'), key: 'Esc' }}><Icon name="close" size={18} /></button>
  </div>

  <div class="form">
    {#if kind === 'song' || kind === 'presentation'}
      <label class="search">
        <Icon name="search" size={16} />
        <!-- svelte-ignore a11y_autofocus -->
        <input bind:value={q} autofocus placeholder={app.t(kind === 'song' ? 'planner.searchSongs' : 'planner.searchSlides')} />
      </label>
      <ul class="hits">
        {#if kind === 'song'}
          {#each songs as s (s.id)}
            <li>
              <button onclick={() => onadd({ type: 'song', title: s.title, refId: s.id })} use:hint={app.t('planner.addThisHint')}>
                <span class="grow"><strong>{s.title}</strong>{#if s.firstLine}<small>{s.firstLine}</small>{/if}</span>
                {#if s.songbooks[0]}<span class="tag">{s.songbooks[0].book} {s.songbooks[0].number}</span>{/if}
                <Icon name="plus" size={18} />
              </button>
            </li>
          {:else}
            <li class="none muted">{app.t('planner.noSongs')}</li>
          {/each}
        {:else}
          {#each presentations as p (p.id)}
            <li>
              <button onclick={() => onadd({ type: 'presentation', title: p.title, refId: p.id })} use:hint={app.t('planner.addThisHint')}>
                <span class="grow"><strong>{p.title}</strong><small>{app.t('plan.slideCount', { count: p.slideCount })}</small></span>
                <Icon name="plus" size={18} />
              </button>
            </li>
          {:else}
            <li class="none muted">{app.t('planner.noSlides')}</li>
          {/each}
        {/if}
      </ul>
    {:else if kind === 'scripture'}
      <form class="col" onsubmit={(e) => { e.preventDefault(); addPassage(); }}>
        <!-- svelte-ignore a11y_autofocus -->
        <input bind:value={ref} autofocus placeholder={app.t('planner.referencePlaceholder')} aria-label={app.t('planner.reference')} />
        <p class="status" class:err={!!refError}>{refError ?? (passage ? passage.display : app.t('planner.referenceHelp'))}</p>
        <button class="primary" type="submit" disabled={!passage}><Icon name="plus" size={16} />{app.t('plan.addToPlan')}</button>
      </form>
    {:else if kind === 'announcement'}
      <form class="col" onsubmit={(e) => { e.preventDefault(); if (annText.trim() || annTitle.trim()) { onadd({ type: 'announcement', title: annTitle.trim() || annText.trim().split('\n')[0]!.slice(0, 60), text: annText.trim() || annTitle.trim() }); annTitle = ''; annText = ''; } }}>
        <input bind:value={annTitle} placeholder={app.t('planner.announcementTitle')} />
        <textarea bind:value={annText} rows="5" placeholder={app.t('planner.announcementText')}></textarea>
        <button class="primary" type="submit" disabled={!annText.trim() && !annTitle.trim()}><Icon name="plus" size={16} />{app.t('plan.addToPlan')}</button>
      </form>
    {:else if kind === 'media'}
      <div class="media">
        <button class="upload" onclick={() => picker?.click()} disabled={uploading} use:hint={app.t('planner.uploadHint')}>
          <Icon name="upload" size={22} />{uploading ? app.t('planner.uploading') : app.t('planner.upload')}
        </button>
        <input bind:this={picker} type="file" accept={MEDIA_ACCEPT} hidden onchange={(e) => upload((e.target as HTMLInputElement).files)} />
        {#each media as m (m.url)}
          <button class="pic" onclick={() => onadd({ type: 'media', title: m.name || app.t(m.mediaType === 'video' ? 'planner.video' : 'planner.picture'), media: toRef(m) })} title={m.name} use:hint={app.t('planner.addThisHint')}>
            {#if m.mediaType === 'video'}{#if m.poster}<img src={m.poster} alt="" loading="lazy" />{:else}<video src="{m.url}#t=0.5" muted preload="metadata"></video>{/if}<span class="badge"><Icon name="video" size={14} /></span>{:else if m.mediaType === 'audio'}<span class="audio"><Icon name="music" size={26} /><span>{m.name}</span></span>{:else}<img src={m.url} alt="" loading="lazy" />{/if}
          </button>
        {/each}
      </div>
    {:else if kind === 'countdown'}
      <form class="row-form" onsubmit={(e) => { e.preventDefault(); const s = Math.round(cdMinutes * 60); if (s > 0) onadd({ type: 'countdown', title: cdTitle.trim() || app.t('templates.startsIn'), durationSec: s }); }}>
        <input class="grow" bind:value={cdTitle} placeholder={app.t('templates.startsIn')} />
        <label class="mins"><input type="number" min="1" max="120" bind:value={cdMinutes} />{app.t('planner.min')}</label>
        <button class="primary" type="submit"><Icon name="plus" size={16} />{app.t('plan.addToPlan')}</button>
      </form>
    {:else}
      <form class="row-form" onsubmit={(e) => { e.preventDefault(); if (headerTitle.trim()) { onadd({ type: 'header', title: headerTitle.trim() }); headerTitle = ''; } }}>
        <!-- svelte-ignore a11y_autofocus -->
        <input class="grow" bind:value={headerTitle} autofocus placeholder={app.t('planner.sectionPlaceholder')} />
        <button class="primary" type="submit" disabled={!headerTitle.trim()}><Icon name="plus" size={16} />{app.t('plan.addToPlan')}</button>
      </form>
    {/if}
  </div>
</div>

<style>
  .add-item { border: 1px solid var(--accent); border-radius: 12px; background: var(--panel); box-shadow: var(--shadow); overflow: hidden; }
  .kinds { display: flex; gap: 2px; padding: 6px; border-bottom: 1px solid var(--line); overflow-x: auto; background: var(--bg-2); }
  .kinds button { flex: none; min-height: 56px; min-width: 76px; padding: 4px 8px; flex-direction: column; gap: 3px; border: 0; background: transparent; color: var(--muted); }
  .kinds button span { font-size: 11.5px; font-weight: 500; white-space: nowrap; }
  .kinds button:hover { color: var(--text); background: var(--panel-2); }
  .kinds button[aria-selected='true'] { color: var(--text); background: var(--panel-2); box-shadow: inset 0 -2px 0 var(--accent); }
  .kinds button[aria-selected='true'] :global(.icon) { color: var(--accent); }
  .kinds .close { min-width: 44px; align-self: center; }
  .grow { flex: 1; min-width: 0; }
  .form { padding: 12px; }
  .search { display: flex; align-items: center; gap: 8px; padding-left: 10px; border: 1px solid var(--line-2); border-radius: var(--radius); background: var(--bg); color: var(--muted); }
  .search input { border: 0; background: transparent; }
  .search input:focus { outline: none; }
  .hits { list-style: none; margin: 8px 0 0; padding: 0; max-height: 280px; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; }
  .hits button { width: 100%; min-height: 48px; justify-content: flex-start; text-align: left; gap: 10px; background: transparent; border-color: transparent; }
  .hits button:hover { background: var(--panel-2); }
  .hits button :global(.icon) { color: var(--accent); }
  .hits strong { display: block; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hits small { display: block; color: var(--muted); font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tag { font-size: 11.5px; color: var(--muted); border: 1px solid var(--line-2); border-radius: 999px; padding: 1px 8px; white-space: nowrap; }
  .none { padding: 14px 8px; font-size: 13.5px; }
  .col { display: flex; flex-direction: column; gap: 8px; }
  .col textarea { min-height: 110px; }
  .col .primary, .row-form .primary { align-self: flex-start; }
  .status { margin: 0; font-size: 13px; color: var(--muted); }
  .status.err { color: var(--live); }
  .row-form { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .mins { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); font-size: 13px; }
  .mins input { width: 76px; }
  .media { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; max-height: 300px; overflow-y: auto; }
  .upload { aspect-ratio: 16 / 9; flex-direction: column; gap: 4px; border-style: dashed; font-size: 12.5px; color: var(--muted); }
  .pic { position: relative; aspect-ratio: 16 / 9; padding: 0; overflow: hidden; background: #000; }
  .pic img, .pic video { width: 100%; height: 100%; object-fit: cover; }
  .pic:hover { border-color: var(--accent); }
  .pic .audio { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; height: 100%; color: #fff; font-size: 12px; padding: 0 6px; text-align: center; }
  .pic .audio span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
  .badge { position: absolute; right: 6px; bottom: 6px; background: rgba(0, 0, 0, 0.7); color: #fff; border-radius: 4px; padding: 2px 4px; display: flex; }
</style>
