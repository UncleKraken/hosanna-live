<script lang="ts">
  import type { Song, SectionKind } from '@hosanna/core';
  import { stripChords } from '@hosanna/core';
  import { app, api } from './store.svelte';

  let { onShown = () => {} }: { onShown?: () => void } = $props();

  type Result = { song: Song; confidence: number; needsReview: boolean; issues: Array<{ code: string; section?: number }>; orderSource: 'source' | 'generated'; saved: boolean };
  let text = $state('');
  let title = $state('');
  let language = $state(app.locale === 'sq' ? 'sq' : 'en');
  let result = $state<Result | null>(null);
  let busy = $state(false);

  const kinds: SectionKind[] = ['verse', 'prechorus', 'chorus', 'bridge', 'tag', 'intro', 'ending'];
  const colors: Record<string, string> = { verse: '#2f5aa8', chorus: '#a8452f', prechorus: '#8a6a1f', bridge: '#2f8a5a', tag: '#6a2f8a', intro: '#555', outro: '#555', ending: '#555', other: '#555' };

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

  /** One tap changes a block's kind (Verse → Chorus ...). */
  function cycleKind(i: number) {
    if (!result) return;
    const s = result.song.sections[i]!;
    s.kind = kinds[(kinds.indexOf(s.kind) + 1) % kinds.length]!;
    // renumber
    const counts: Record<string, number> = {};
    for (const sec of result.song.sections) counts[sec.kind] = (counts[sec.kind] ?? 0) + 1;
    const seen: Record<string, number> = {};
    for (const sec of result.song.sections) {
      seen[sec.kind] = (seen[sec.kind] ?? 0) + 1;
      sec.number = counts[sec.kind]! > 1 || sec.kind === 'verse' ? seen[sec.kind] : undefined;
    }
    result = { ...result };
  }

  async function save(showNow: boolean) {
    if (!result) return;
    busy = true;
    try {
      const song = { ...result.song, title: title.trim() || result.song.title };
      const saved = await api<Song>(`/api/songs/${song.id}`, { method: 'PUT', body: JSON.stringify(song) });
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

  const order = $derived.by(() => {
    if (!result) return '';
    const byId = new Map(result.song.sections.map((s) => [s.id, s]));
    const arr = result.song.arrangements[0]?.order ?? [];
    return arr.map((id) => { const s = byId.get(id); return s ? app.label(`section.${s.kind}`, s.number) : '?'; }).join(' · ');
  });
</script>

<div class="stack">
  <h2>{app.t('import.title')}</h2>
  <p class="muted">{app.t('import.help')}</p>

  {#if !result}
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
  {:else}
    <div class="card stack">
      <input bind:value={title} placeholder={result.song.title} aria-label={app.t('import.titleLabel')} />
      <p class:warn={result.needsReview}>{result.needsReview ? app.t('import.needsReview') : app.t('import.confident')}</p>
      {#if result.orderSource === 'generated'}<p class="muted small">{app.t('import.orderGenerated')}</p>{/if}
      {#each result.issues as issue, i (i)}
        <p class="muted small">• {app.t(`import.issue.${issue.code}`)}</p>
      {/each}
      <p class="small order">{order}</p>
      {#each result.song.sections as s, i (s.id)}
        <button class="block" style:border-left-color={colors[s.kind]} onclick={() => cycleKind(i)}>
          <span class="kind" style:background={colors[s.kind]}>{app.label(`section.${s.kind}`, s.number)}</span>
          {#each s.lines[result.song.languages[0] ?? 'und'] ?? [] as line, li (li)}
            <span class="line">{stripChords(line)}</span>
          {/each}
        </button>
      {/each}
    </div>
    <div class="row">
      <button onclick={() => (result = null)}>{app.t('common.cancel')}</button>
      <button class="grow" onclick={() => save(false)} disabled={busy}>{app.t('import.save')}</button>
      <button class="primary grow" onclick={() => save(true)} disabled={busy}>{app.t('import.saveAndShow')}</button>
    </div>
  {/if}
</div>

<style>
  h2 { margin: 4px 0 0; font-size: 18px; }
  .small { font-size: 14px; margin: 0; }
  .warn { color: #ffc46b; }
  .order { color: var(--chord); }
  .block { display: block; width: 100%; text-align: left; border-left: 6px solid; padding: 10px 12px; min-height: auto; }
  .kind { display: inline-block; font-size: 12px; padding: 2px 8px; border-radius: 6px; margin-bottom: 6px; color: #fff; }
  .line { display: block; font-size: 15px; }
</style>
