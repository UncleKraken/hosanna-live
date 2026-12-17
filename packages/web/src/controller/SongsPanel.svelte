<script lang="ts">
  import Icon from './shared/Icon.svelte';
  import { app, api } from './store.svelte';
  import { hint } from './shared/hint';
  import { addToPlan } from './planActions';
  import OnlineResults from './OnlineResults.svelte';

  let {
    onShown = () => {},
    onedit,
    ondesign = undefined,
  }: { onShown?: () => void; onedit?: (id: string) => void; ondesign?: (presentationId: string) => void } = $props();

  type SongSummary = { id: string; title: string; firstLine?: string; artwork?: string; songbooks: Array<{ book: string; number: string }> };
  let q = $state('');
  let results = $state<SongSummary[]>([]);
  type PresSummary = { id: string; title: string; slideCount: number; thumb?: string };
  let presentations = $state<PresSummary[]>([]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Song sites are searched too, for whoever can add songs. */
  const online = $derived(app.role === 'admin' || app.role === 'operator' || app.role === 'editor');

  async function search() {
    const query = encodeURIComponent(q);
    [results, presentations] = await Promise.all([
      api<SongSummary[]>(`/api/songs?q=${query}`).catch(() => []),
      api<PresSummary[]>(`/api/presentations?q=${query}`).catch(() => []),
    ]);
  }

  $effect(() => {
    void q;
    void app.libraryVersion.songs;
    void app.libraryVersion.presentations;
    clearTimeout(timer);
    timer = setTimeout(search, 150);
  });

  async function showPresentation(id: string) {
    const r = await app.send({ type: 'presentation.show', presentationId: id });
    if (r.ok) onShown();
  }

  async function show(id: string) {
    const r = await app.send({ type: 'song.show', songId: id });
    if (r.ok) onShown();
  }
</script>

<div class="stack">
  <input type="search" bind:value={q} placeholder={app.t('songs.search')} aria-label={app.t('songs.search')} autocomplete="off" enterkeyhint="search" />
  <p class="muted count">{app.t('songs.count', { count: results.length })}</p>
  {#if !q.trim() && results.length < 300 && (app.role === 'admin' || app.role === 'editor')}
    <button class="more" onclick={() => app.openSettings('online')} use:hint={app.t('songs.moreSongsHint')}><Icon name="plus" size={16} />{app.t('songs.moreSongs')}</button>
  {/if}
  {#if results.length === 0 && presentations.length === 0 && !(online && q.trim().length >= 2)}
    <p class="empty">{app.t('songs.empty')}</p>
  {/if}
  <ul class="list">
    {#each results as s (s.id)}
      <li class="card song">
        {#if s.artwork}<img class="pthumb" src={s.artwork} alt="" loading="lazy" />{/if}
        <div class="grow">
          <div class="title">
            {#if s.songbooks[0]}<span class="num">#{s.songbooks[0].number}</span>{/if}
            {s.title}
          </div>
          {#if s.firstLine}<div class="muted first">{s.firstLine}</div>{/if}
        </div>
        <div class="actions">
          {#if onedit}<button class="ghost" onclick={() => onedit(s.id)} aria-label={app.t('prepare.editSong')} title={app.t('prepare.editSong')}><Icon name="edit" size={17} /></button>{/if}
          <button onclick={() => addToPlan({ type: 'song', title: s.title, refId: s.id })} aria-label={app.t('plan.addToPlan')} title={app.t('plan.addToPlan')}><Icon name="plus" size={18} /></button>
          <button class="primary" onclick={() => show(s.id)}>{app.t('songs.showNow')}</button>
        </div>
      </li>
    {/each}
  </ul>
  {#if presentations.length}
    <p class="muted count">{app.t('songs.presentations', { count: presentations.length })}</p>
    <ul class="list">
      {#each presentations as p (p.id)}
        <li class="card song pres">
          {#if p.thumb}<img class="pthumb" src={p.thumb} alt="" loading="lazy" />{:else}<span class="pthumb icon" aria-hidden="true">▤</span>{/if}
          <div class="grow">
            <div class="title">{p.title}</div>
            <div class="muted first">{app.t('plan.slideCount', { count: p.slideCount })}</div>
          </div>
          <div class="actions">
            {#if ondesign}<button class="ghost" onclick={() => ondesign(p.id)} aria-label={app.t('editor.designSlides')} use:hint={app.t('editor.tip.designSlides')}><Icon name="edit" size={18} /></button>{/if}
            <button onclick={() => addToPlan({ type: 'presentation', title: p.title, refId: p.id })} aria-label={app.t('plan.addToPlan')} title={app.t('plan.addToPlan')}><Icon name="plus" size={18} /></button>
            <button class="primary" onclick={() => showPresentation(p.id)}>{app.t('songs.showNow')}</button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
  {#if online}<OnlineResults {q} {onShown} />{/if}
</div>

<style>
  .count { margin: 0; font-size: 13px; }
  .more { min-height: 36px; font-size: 13.5px; gap: 6px; background: transparent; border-style: dashed; color: var(--muted); }
  .list { list-style: none; padding: 0; margin: 0; }
  .song { display: flex; gap: 10px; align-items: center; margin-bottom: 8px; padding: 10px 12px; }
  .title { font-weight: 600; }
  .num { color: var(--chord); margin-right: 6px; }
  .actions button { padding: 0 12px; }
  .first { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .actions { display: flex; gap: 6px; flex: none; }
  .grow { min-width: 0; }
  .pthumb { width: 72px; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 6px; background: #000; flex: none; }
  .pthumb.icon { display: flex; align-items: center; justify-content: center; color: var(--muted); background: var(--bg); }
</style>
