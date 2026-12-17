<script lang="ts">
  /**
   * "Slides" in the rail: start new designed slides, or open, show or add a
   * saved presentation (made here or imported from PowerPoint, PDF...).
   */
  import type { PresentationSlide } from '@hosanna/core';
  import { app, api } from '../store.svelte';
  import { addToPlan } from '../planActions';
  import { hint } from '../shared/hint';
  import Icon from '../shared/Icon.svelte';
  import DesignThumb from '../shared/DesignThumb.svelte';

  type PresSummary = { id: string; title: string; slideCount: number; source?: string; first?: PresentationSlide };
  let list = $state<PresSummary[]>([]);
  let q = $state('');
  let loaded = $state(false);

  $effect(() => {
    void app.libraryVersion.presentations;
    const query = encodeURIComponent(q.trim());
    api<PresSummary[]>(`/api/presentations?q=${query}`)
      .then((r) => {
        list = r;
        loaded = true;
      })
      .catch(() => (loaded = true));
  });

  const bg = $derived(app.live?.layers.background);

  async function show(id: string) {
    await app.send({ type: 'presentation.show', presentationId: id });
  }
</script>

<div class="slides">
  <button class="new" onclick={() => app.openDesigner({ kind: 'new' })} use:hint={app.t('editor.tip.newSlides')}>
    <span class="t">＋ {app.t('editor.newSlides')}</span>
    <span class="s">{app.t('editor.newSlidesHelp')}</span>
  </button>
  <button class="imp" onclick={() => (app.panel = 'import')} use:hint={app.t('slides.importHint')}>
    <Icon name="upload" size={16} />{app.t('slides.import')}
  </button>

  {#if list.length || q}
    <input type="search" bind:value={q} placeholder={app.t('slides.search')} aria-label={app.t('slides.search')} />
  {/if}

  <div class="list">
    {#each list as p (p.id)}
      <div class="card">
        <button class="thumb" onclick={() => app.openDesigner({ kind: 'edit', presentationId: p.id })} use:hint={app.t('editor.tip.designSlides')}>
          <DesignThumb design={p.first?.design} image={p.first?.image} imageCover={!!p.first?.textOnImage} background={bg && bg.kind !== 'none' ? bg : undefined} />
        </button>
        <div class="meta">
          <div class="title">{p.title}</div>
          <div class="muted small">{app.t('slides.count', { count: p.slideCount })}</div>
          <div class="actions">
            <button onclick={() => app.openDesigner({ kind: 'edit', presentationId: p.id })} use:hint={app.t('editor.tip.designSlides')}><Icon name="edit" size={15} />{app.t('slides.edit')}</button>
            <button onclick={() => addToPlan({ type: 'presentation', title: p.title, refId: p.id })} aria-label={app.t('plan.addToPlan')} use:hint={app.t('plan.addToPlan')}><Icon name="plus" size={16} /></button>
            <button class="primary" onclick={() => show(p.id)} aria-label={app.t('songs.showNow')} use:hint={app.t('songs.showNow')}>▶</button>
          </div>
        </div>
      </div>
    {/each}
    {#if loaded && !list.length && !q}
      <p class="muted small empty">{app.t('slides.empty')}</p>
    {/if}
  </div>
</div>

<style>
  .slides { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
  .new { min-height: 76px; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 2px; text-align: left; border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 12%, var(--panel)); }
  .new .t { font-weight: 700; font-size: 16px; }
  .new .s { font-size: 13px; color: var(--muted); }
  .imp { min-height: 40px; display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 13.5px; }
  input[type='search'] { min-height: 40px; font-size: 15px; }
  .list { display: flex; flex-direction: column; gap: 8px; overflow-y: auto; min-height: 0; }
  .card { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 10px; padding: 8px; border: 1px solid var(--line); border-radius: 10px; background: var(--panel); }
  .thumb { padding: 0; min-height: 0; border: 0; border-radius: 6px; overflow: hidden; aspect-ratio: 16 / 9; background: #000; align-self: start; }
  .meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .title { font-weight: 600; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .small { font-size: 12px; margin: 0; }
  .actions { display: flex; gap: 4px; margin-top: 4px; }
  .actions button { min-height: 32px; padding: 0 8px; font-size: 12.5px; display: flex; align-items: center; gap: 4px; }
  .empty { text-align: center; padding: 12px 4px; }
</style>
