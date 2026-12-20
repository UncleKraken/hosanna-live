<script lang="ts">
  /**
   * Songs found on song sites while the operator searches their own songs
   * (Adhurojmë së Bashku, Open Worship Songs, LRCLIB). Using one saves it into
   * the library first, so it is a normal song from then on.
   */
  import type { Song } from '@hosanna/core';
  import Icon from './shared/Icon.svelte';
  import ChordSheet from './shared/ChordSheet.svelte';
  import { hint } from './shared/hint';
  import { app, api } from './store.svelte';
  import { addToPlan } from './planActions';

  type Source = 'asb' | 'ows' | 'lrclib';
  type Hit = {
    source: Source;
    id: string;
    title: string;
    artist?: string;
    firstLine?: string;
    key?: string;
    hasChords: boolean;
    artwork?: string;
    inLibrary?: { id: string; title: string };
  };
  type Status = 'ok' | 'offline' | 'off' | 'loading';
  type Preview = { song: Song; needsReview: boolean; sourceName: string };

  let { q, onShown = () => {} }: { q: string; onShown?: () => void } = $props();

  let hits = $state<Hit[]>([]);
  let status = $state<Record<Source, Status> | null>(null);
  let canBrowse = $state(false);
  let searching = $state(false);
  let open = $state<string | null>(null);
  let preview = $state<Preview | null>(null);
  let busy = $state<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  const key = (h: Hit) => `${h.source}:${h.id}`;
  const offline = $derived(!!status && Object.values(status).some((s) => s === 'offline'));

  $effect(() => {
    const query = q.trim();
    clearTimeout(timer);
    if (query.length < 2) {
      hits = [];
      status = null;
      searching = false;
      return;
    }
    searching = true;
    // Wait for typing to pause: song sites are slower than the library.
    timer = setTimeout(() => search(query), 450);
  });

  async function search(query: string) {
    const mine = ++seq;
    try {
      const r = await api<{ hits: Hit[]; status: Record<Source, Status>; canBrowse: boolean }>(`/api/online/search?q=${encodeURIComponent(query)}`);
      if (mine !== seq) return;
      // Songs already in the library are listed above; don't show them twice.
      hits = r.hits.filter((h) => !h.inLibrary);
      status = r.status;
      canBrowse = r.canBrowse;
    } catch {
      if (mine === seq) hits = [];
    } finally {
      if (mine === seq) searching = false;
    }
  }

  async function togglePreview(h: Hit) {
    if (open === key(h)) {
      open = null;
      preview = null;
      return;
    }
    open = key(h);
    preview = null;
    try {
      preview = await api<Preview>(`/api/online/song?source=${h.source}&id=${encodeURIComponent(h.id)}`);
    } catch {
      open = null;
      app.notify(app.t('online.failed'));
    }
  }

  /** The library id for a hit, saving the song first when needed. */
  async function songId(h: Hit): Promise<string | null> {
    if (h.inLibrary) return h.inLibrary.id;
    busy = key(h);
    try {
      const r = await api<{ song: Song; existing: boolean }>('/api/online/save', {
        method: 'POST',
        body: JSON.stringify({ source: h.source, id: h.id }),
      });
      h.inLibrary = { id: r.song.id, title: r.song.title };
      if (!r.existing) app.notify(app.t('online.saved', { title: r.song.title }));
      return r.song.id;
    } catch {
      app.notify(app.t('online.failed'));
      return null;
    } finally {
      busy = null;
    }
  }

  async function show(h: Hit) {
    const id = await songId(h);
    if (!id) return;
    const r = await app.send({ type: 'song.show', songId: id });
    if (r.ok) onShown();
  }

  async function plan(h: Hit) {
    const id = await songId(h);
    if (id) await addToPlan({ type: 'song', title: h.title, refId: id });
  }

  function browse() {
    api('/api/online/browse', { method: 'POST', body: JSON.stringify({ site: 'worshiptogether' }) }).catch(() => app.notify(app.t('common.error')));
  }

  function previewLines(song: Song): Array<{ label: string; lines: string[] }> {
    const lang = song.languages[0] ?? 'und';
    const byId = new Map(song.sections.map((s) => [s.id, s]));
    const order = song.arrangements.find((a) => a.id === song.defaultArrangementId)?.order ?? song.sections.map((s) => s.id);
    const seen = new Set<string>();
    const out: Array<{ label: string; lines: string[] }> = [];
    for (const id of order) {
      const s = byId.get(id);
      if (!s || seen.has(id)) continue;
      seen.add(id);
      out.push({ label: s.label ?? `${app.t(`section.${s.kind}`)}${s.number ? ` ${s.number}` : ''}`, lines: s.lines[lang] ?? Object.values(s.lines)[0] ?? [] });
    }
    return out;
  }
</script>

{#if q.trim().length >= 2}
  <section class="online" aria-live="polite">
    <div class="head">
      <span class="eyebrow">{app.t('online.heading')}</span>
      {#if searching}<span class="muted small">{app.t('online.searching')}</span>{/if}
    </div>
    {#if !searching && hits.length === 0}
      <p class="muted small">{app.t('online.none')}</p>
    {/if}
    {#if offline}<p class="muted small warn">{app.t('online.offline')}</p>{/if}
    <ul class="list">
      {#each hits as h (key(h))}
        <li class="card song">
          {#if h.artwork}<img class="art" src={h.artwork} alt="" loading="lazy" />{/if}
          <div class="grow">
            <div class="title">{h.title}{#if h.key}<span class="muted key">{h.key}</span>{/if}</div>
            <div class="muted first">{h.artist ?? h.firstLine ?? ''}</div>
            <div class="badges">
              <span class="badge src {h.source}">{app.t(`online.source.${h.source}`)}</span>
              {#if h.hasChords}<span class="badge chords"><Icon name="guitar" size={12} />{app.t('online.chords')}</span>{/if}
              {#if h.inLibrary}<span class="badge mine"><Icon name="check" size={12} />{app.t('online.inLibrary')}</span>{/if}
            </div>
          </div>
          <div class="actions">
            <button class="ghost" aria-expanded={open === key(h)} onclick={() => togglePreview(h)} use:hint={open === key(h) ? app.t('online.hidePreview') : app.t('online.preview')} aria-label={app.t('online.preview')}><Icon name="search" size={17} /></button>
            <button onclick={() => plan(h)} disabled={busy === key(h)} use:hint={app.t('plan.addToPlan')} aria-label={app.t('plan.addToPlan')}><Icon name="plus" size={18} /></button>
            <button class="primary" onclick={() => show(h)} disabled={busy === key(h)}>{app.t('songs.showNow')}</button>
          </div>
          {#if open === key(h)}
            <div class="preview">
              {#if !preview}
                <p class="muted small">{app.t('online.searching')}</p>
              {:else}
                {#if preview.needsReview}<p class="small warn">{app.t('online.needsReview')}</p>{/if}
                {#each previewLines(preview.song) as part, i (i)}
                  <div class="part">
                    <div class="eyebrow">{part.label}</div>
                    <ChordSheet lines={part.lines} size="small" />
                  </div>
                {/each}
                <p class="muted tiny">{preview.sourceName}{preview.song.copyright ? ` · ${preview.song.copyright}` : ''}</p>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if canBrowse}
      <button class="browse" onclick={browse} use:hint={app.t('online.browseHelp')}><Icon name="guitar" size={16} />{app.t('online.browse')}</button>
    {/if}
    {#if hits.some((h) => h.source !== 'asb')}<p class="muted tiny">{app.t('online.licence')}</p>{/if}
  </section>
{/if}

<style>
  .online { margin-top: 10px; display: flex; flex-direction: column; gap: 6px; }
  .head { display: flex; align-items: baseline; gap: 10px; padding: 0 2px; }
  .list { list-style: none; padding: 0; margin: 0; }
  .song { display: flex; gap: 10px; align-items: center; margin-bottom: 8px; padding: 10px 12px; }
  .art { width: 72px; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 6px; background: #000; flex: none; }
  .title { font-weight: 600; }
  .key { font-weight: 500; font-size: 13px; margin-left: 8px; }
  .first { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .actions { display: flex; gap: 6px; flex: none; }
  .actions button { padding: 0 12px; }
  .badges { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 4px; }
  .badge { display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; font-weight: 600; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--line-2); color: var(--muted); }
  .badge.asb { color: var(--accent); border-color: var(--accent); }
  .badge.chords { color: var(--chord); border-color: var(--chord); }
  .badge.mine { color: var(--text); background: var(--panel-2); }
  .preview { flex-basis: 100%; border-top: 1px solid var(--line); padding-top: 8px; max-height: 340px; overflow-y: auto; }
  .part { margin-bottom: 8px; }
  .part .eyebrow { margin-bottom: 2px; }
  .preview :global(.sheet.small) { font-size: 14px; }
  .preview :global(.sheet .line) { margin-bottom: 0.35em; }
  .small { font-size: 13px; margin: 0; }
  .tiny { font-size: 12px; margin: 2px 0 0; }
  .warn { color: var(--chord); }
  .browse { align-self: flex-start; gap: 8px; min-height: 40px; }
</style>
