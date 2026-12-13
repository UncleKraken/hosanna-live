<script lang="ts">
  /**
   * Check an imported song: its parts (tap a part to change Verse → Chorus …),
   * the play order found, and anything unclear. Used for pasted lyrics and
   * for songs from files.
   */
  import type { Song, SectionKind } from '@hosanna/core';
  import { stripChords } from '@hosanna/core';
  import { app } from './store.svelte';

  let {
    song = $bindable(),
    title = $bindable(''),
    needsReview = false,
    issues = [],
    orderSource = 'source',
  }: {
    song: Song;
    title?: string;
    needsReview?: boolean;
    issues?: Array<{ code: string; section?: number }>;
    orderSource?: 'source' | 'generated';
  } = $props();

  const kinds: SectionKind[] = ['verse', 'prechorus', 'chorus', 'bridge', 'tag', 'intro', 'ending'];
  const colors: Record<string, string> = { verse: '#2f5aa8', chorus: '#a8452f', prechorus: '#8a6a1f', bridge: '#2f8a5a', tag: '#6a2f8a', intro: '#555', outro: '#555', ending: '#555', other: '#555' };

  /** One tap changes a block's kind (Verse → Chorus ...). */
  function cycleKind(i: number) {
    const s = song.sections[i]!;
    s.kind = kinds[(kinds.indexOf(s.kind) + 1) % kinds.length]!;
    delete s.label;
    const counts: Record<string, number> = {};
    for (const sec of song.sections) counts[sec.kind] = (counts[sec.kind] ?? 0) + 1;
    const seen: Record<string, number> = {};
    for (const sec of song.sections) {
      seen[sec.kind] = (seen[sec.kind] ?? 0) + 1;
      sec.number = counts[sec.kind]! > 1 || sec.kind === 'verse' ? seen[sec.kind] : undefined;
    }
    song = { ...song };
  }

  const name = (s: Song['sections'][number]) => s.label ?? app.label(`section.${s.kind}`, s.number);
  const order = $derived.by(() => {
    const byId = new Map(song.sections.map((s) => [s.id, s]));
    const arr = song.arrangements.find((a) => a.id === song.defaultArrangementId)?.order ?? song.arrangements[0]?.order ?? [];
    return arr.map((id) => { const s = byId.get(id); return s ? name(s) : '?'; }).join(' · ');
  });
  const lang = $derived(song.languages[0] ?? 'und');
</script>

<div class="card stack review">
  <input bind:value={title} placeholder={song.title} aria-label={app.t('import.titleLabel')} />
  <p class:warn={needsReview}>{needsReview ? app.t('import.needsReview') : app.t('import.confident')}</p>
  {#if orderSource === 'generated'}<p class="muted small">{app.t('import.orderGenerated')}</p>{/if}
  {#each issues as issue, i (i)}
    <p class="muted small">• {app.t(`import.issue.${issue.code}`)}</p>
  {/each}
  <p class="small order">{order}</p>
  {#if song.languages.length > 1}<p class="muted small">{app.t('importFiles.languages', { list: song.languages.map((l) => app.t(`common.language.${l}`) === `common.language.${l}` ? l : app.t(`common.language.${l}`)).join(' + ') })}</p>{/if}
  {#each song.sections as s, i (s.id)}
    <button class="block" style:border-left-color={colors[s.kind]} onclick={() => cycleKind(i)}>
      <span class="kind" style:background={colors[s.kind]}>{name(s)}</span>
      {#each s.lines[lang] ?? [] as line, li (li)}
        <span class="line">{stripChords(line)}</span>
      {/each}
    </button>
  {/each}
</div>

<style>
  .small { font-size: 14px; margin: 0; }
  .warn { color: #ffc46b; }
  .order { color: var(--chord); }
  .block { display: block; width: 100%; text-align: left; border-left: 6px solid; padding: 10px 12px; min-height: auto; }
  .kind { display: inline-block; font-size: 12px; padding: 2px 8px; border-radius: 6px; margin-bottom: 6px; color: #fff; }
  .line { display: block; font-size: 15px; }
</style>
