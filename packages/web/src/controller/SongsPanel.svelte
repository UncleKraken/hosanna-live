<script lang="ts">
  import { app, api } from './store.svelte';
  import { addToPlan } from './planActions';

  let { onShown = () => {}, onedit }: { onShown?: () => void; onedit?: (id: string) => void } = $props();

  type SongSummary = { id: string; title: string; firstLine?: string; songbooks: Array<{ book: string; number: string }> };
  let q = $state('');
  let results = $state<SongSummary[]>([]);
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function search() {
    results = await api<SongSummary[]>(`/api/songs?q=${encodeURIComponent(q)}`).catch(() => []);
  }

  $effect(() => {
    void q;
    void app.libraryVersion.songs;
    clearTimeout(timer);
    timer = setTimeout(search, 150);
  });

  async function show(id: string) {
    const r = await app.send({ type: 'song.show', songId: id });
    if (r.ok) onShown();
  }
</script>

<div class="stack">
  <input type="search" bind:value={q} placeholder={app.t('songs.search')} aria-label={app.t('songs.search')} autocomplete="off" enterkeyhint="search" />
  <p class="muted count">{app.t('songs.count', { count: results.length })}</p>
  {#if results.length === 0}
    <p class="empty">{app.t('songs.empty')}</p>
  {/if}
  <ul class="list">
    {#each results as s (s.id)}
      <li class="card song">
        <div class="grow">
          <div class="title">
            {#if s.songbooks[0]}<span class="num">#{s.songbooks[0].number}</span>{/if}
            {s.title}
          </div>
          {#if s.firstLine}<div class="muted first">{s.firstLine}</div>{/if}
        </div>
        <div class="actions">
          {#if onedit}<button class="ghost" onclick={() => onedit(s.id)} aria-label={app.t('prepare.editSong')} title={app.t('prepare.editSong')}>✎</button>{/if}
          <button onclick={() => addToPlan({ type: 'song', title: s.title, refId: s.id })} aria-label={app.t('plan.addToPlan')} title={app.t('plan.addToPlan')}>＋</button>
          <button class="primary" onclick={() => show(s.id)}>{app.t('songs.showNow')}</button>
        </div>
      </li>
    {/each}
  </ul>
</div>

<style>
  .count { margin: 0; font-size: 13px; }
  .list { list-style: none; padding: 0; margin: 0; }
  .song { display: flex; gap: 10px; align-items: center; margin-bottom: 8px; padding: 10px 12px; }
  .title { font-weight: 600; }
  .num { color: var(--chord); margin-right: 6px; }
  .actions button { padding: 0 12px; }
  .first { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .actions { display: flex; gap: 6px; flex: none; }
</style>
