<script lang="ts">
  /** Right side of the planner: everything about the selected part of the service. */
  import { itemMinutes, type Plan, type PlanItem, type Slide, type Song } from '@hosanna/core';
  import { app, api } from '../store.svelte';
  import Icon from '../shared/Icon.svelte';
  import { hint } from '../shared/hint';
  import SlideThumb from '../operator/SlideThumb.svelte';
  import { colorFor } from '../shared/sections';

  let {
    plan,
    item,
    saved,
    onchange,
    onremove,
    onduplicate,
  }: {
    plan: Plan;
    item: PlanItem;
    /** The host has this item already (new ones wait for the first save). */
    saved: boolean;
    onchange: (change: (i: PlanItem) => void) => void;
    onremove: () => void;
    onduplicate: () => void;
  } = $props();

  // Slides as the host builds them (refreshed after every save).
  let slides = $state<Slide[]>([]);
  $effect(() => {
    void plan.version;
    void app.libraryVersion.songs;
    void app.libraryVersion.bibles;
    void app.live?.settings;
    const id = item.id;
    if (item.type === 'header' || !saved) {
      slides = [];
      return;
    }
    api<Slide[]>(`/api/plans/${plan.id}/items/${id}/slides`)
      .then((s) => item.id === id && (slides = s))
      .catch(() => (slides = []));
  });

  // Song arrangements and languages.
  let song = $state<Song | null>(null);
  $effect(() => {
    song = null;
    const ref = item.type === 'song' ? item.refId : undefined;
    if (ref) api<Song>(`/api/songs/${ref}`).then((s) => (song = s)).catch(() => {});
  });

  // Bible reference: check it, then keep reference and title in step.
  let refText = $state('');
  let refError = $state(false);
  $effect(() => {
    refText = item.reference ?? '';
    refError = false;
  });
  async function applyReference() {
    const r = refText.trim();
    if (!r || r === item.reference) return;
    try {
      const p = await api<{ reference: string; display: string }>(`/api/bible/lookup?ref=${encodeURIComponent(r)}&lang=${app.locale}`);
      refError = false;
      onchange((i) => {
        i.reference = p.reference;
        i.title = p.display;
      });
    } catch {
      refError = true;
    }
  }

  const isLoaded = $derived(app.live?.plan?.id === plan.id);
  const defaultMinutes = $derived(Math.round(itemMinutes({ ...item, minutes: undefined }) * 10) / 10);
  const primary = (s: Slide) => s.lines[s.languages[0] ?? ''] ?? [];

  function setMinutes(v: string) {
    const n = Number(v);
    onchange((i) => {
      if (v.trim() === '' || !Number.isFinite(n) || n < 0) delete i.minutes;
      else i.minutes = Math.min(600, n);
    });
  }

  function toggleLang(lang: string) {
    const all = song?.languages ?? [];
    const current = item.languages?.length ? item.languages : (app.live?.settings.languages ?? []).filter((l) => all.includes(l));
    const next = current.includes(lang) ? current.filter((l) => l !== lang) : [...current, lang];
    onchange((i) => {
      if (next.length) i.languages = all.filter((l) => next.includes(l));
      else delete i.languages;
    });
  }
</script>

<div class="inspector">
  <div class="kind"><Icon name={item.type === 'presentation' ? 'podium' : item.type === 'media' ? (item.media?.mediaType === 'video' ? 'video' : 'image') : item.type === 'scripture' ? 'bible' : item.type === 'song' ? 'song' : item.type === 'countdown' ? 'timer' : item.type === 'header' ? 'header' : 'info'} size={16} />{app.t(`item.${item.type}`)}</div>

  <label class="field">
    <span class="eyebrow">{app.t(item.type === 'header' ? 'planner.sectionName' : 'planner.title')}</span>
    <input value={item.title} oninput={(e) => onchange((i) => void (i.title = (e.target as HTMLInputElement).value))} />
  </label>

  {#if item.type !== 'header'}
    <label class="field">
      <span class="eyebrow">{app.t('planner.length')}</span>
      <span class="mins">
        <input type="number" min="0" max="600" step="0.5" value={item.minutes ?? ''} placeholder={String(defaultMinutes)}
          oninput={(e) => setMinutes((e.target as HTMLInputElement).value)} use:hint={app.t('planner.lengthHint')} />
        {app.t('planner.min')}
      </span>
    </label>
  {/if}

  {#if item.type === 'song' && song}
    {#if song.arrangements.length > 1}
      <label class="field">
        <span class="eyebrow">{app.t('planner.arrangement')}</span>
        <select value={item.arrangementId ?? song.defaultArrangementId}
          onchange={(e) => onchange((i) => void (i.arrangementId = (e.target as HTMLSelectElement).value))}>
          {#each song.arrangements as a (a.id)}<option value={a.id}>{a.name}</option>{/each}
        </select>
      </label>
    {/if}
    {#if song.languages.length > 1}
      <div class="field">
        <span class="eyebrow">{app.t('planner.languages')}</span>
        <div class="langs">
          {#each song.languages as l (l)}
            {@const on = (item.languages?.length ? item.languages : app.live?.settings.languages ?? []).includes(l)}
            <button class:on aria-pressed={on} onclick={() => toggleLang(l)} use:hint={app.t('planner.languageHint')}>{l.toUpperCase()}</button>
          {/each}
        </div>
      </div>
    {/if}
  {:else if item.type === 'scripture'}
    <label class="field">
      <span class="eyebrow">{app.t('planner.reference')}</span>
      <input bind:value={refText} onblur={applyReference} onkeydown={(e) => e.key === 'Enter' && applyReference()} class:bad={refError} />
      {#if refError}<small class="err">{app.t('bible.badReference')}</small>{/if}
    </label>
  {:else if item.type === 'announcement' || item.type === 'custom'}
    <label class="field">
      <span class="eyebrow">{app.t('planner.slideText')}</span>
      <textarea rows="6" value={item.text ?? ''} oninput={(e) => onchange((i) => void (i.text = (e.target as HTMLTextAreaElement).value))}></textarea>
      <small class="muted">{app.t('planner.slideTextHelp')}</small>
    </label>
  {:else if item.type === 'countdown'}
    <label class="field">
      <span class="eyebrow">{app.t('planner.countFrom')}</span>
      <span class="mins">
        <input type="number" min="1" max="180" value={Math.round((item.durationSec ?? 300) / 60)}
          oninput={(e) => { const n = Number((e.target as HTMLInputElement).value); if (n > 0) onchange((i) => void (i.durationSec = Math.round(n * 60))); }} />
        {app.t('planner.min')}
      </span>
    </label>
  {/if}

  <label class="field">
    <span class="eyebrow">{app.t('planner.notes')}</span>
    <textarea rows="3" value={item.notes ?? ''} placeholder={app.t('planner.notesPlaceholder')}
      oninput={(e) => onchange((i) => { const v = (e.target as HTMLTextAreaElement).value; if (v) i.notes = v; else delete i.notes; })}></textarea>
  </label>

  {#if item.type !== 'header'}
    <div class="field">
      <span class="eyebrow">{app.t('planner.slides')} · {app.t('plan.slideCount', { count: slides.length })}</span>
      {#if slides.length}
        <div class="strip">
          {#each slides.slice(0, 12) as s, i (s.id + i)}
            <SlideThumb
              text={primary(s)}
              label={app.label(s.labelKey, s.labelNumber) || item.title}
              color={colorFor(s.labelKey, item.type)}
              num={i + 1}
              live={isLoaded && app.live?.live.itemId === item.id && app.live.live.slideIndex === i}
              countdownSec={s.countdown?.seconds}
              image={s.image?.url}
              imageOnly={s.image ? !s.image.cover : false}
              video={s.video?.url}
              audio={!!s.audio}
              onclick={() => isLoaded && app.send({ type: 'preview.set', itemId: item.id, slide: i })} />
          {/each}
        </div>
        {#if slides.length > 12}<small class="muted">{app.t('planner.moreSlides', { count: slides.length - 12 })}</small>{/if}
      {:else}
        <p class="muted small">{app.t('planner.noSlidesYet')}</p>
      {/if}
    </div>
  {/if}

  <div class="actions">
    {#if isLoaded && item.type !== 'header'}
      <button onclick={() => app.send({ type: 'item.go', itemId: item.id })} use:hint={app.t('planner.showNowHint')}><Icon name="play" size={15} />{app.t('prepare.showNow')}</button>
    {/if}
    <button onclick={onduplicate} use:hint={app.t('planner.duplicateItemHint')}>{app.t('planner.duplicate')}</button>
    <button class="ghost danger-text" onclick={onremove} use:hint={{ text: app.t('plan.removeHint'), key: 'Delete' }}><Icon name="close" size={15} />{app.t('planner.remove')}</button>
  </div>
</div>

<style>
  .inspector { display: flex; flex-direction: column; gap: 14px; }
  .kind { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); font-weight: 600; }
  .kind :global(.icon) { color: var(--accent); }
  .field { display: flex; flex-direction: column; gap: 6px; }
  .mins { display: inline-flex; align-items: center; gap: 8px; color: var(--muted); font-size: 13px; }
  .mins input { width: 96px; }
  textarea { min-height: 0; }
  .langs { display: flex; gap: 6px; flex-wrap: wrap; }
  .langs button { min-height: 34px; padding: 0 12px; font-size: 12.5px; font-weight: 600; }
  .langs button.on { background: var(--accent-soft); border-color: var(--accent); color: var(--text); }
  .bad { border-color: var(--live); }
  .err { color: var(--live); font-size: 12.5px; }
  .strip { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .small { margin: 0; font-size: 13px; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 4px; border-top: 1px solid var(--line); padding-top: 14px; }
  .danger-text { color: var(--live); }
</style>
