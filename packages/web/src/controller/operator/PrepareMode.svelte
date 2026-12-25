<script lang="ts">
  import Icon from '../shared/Icon.svelte';
  /**
   * Prepare: build the service and the look. Selecting and editing here
   * never changes the screen; only "Show now" and "Use this look" do.
   */
  import type { Background, Look, Slide, SlideContent } from '@hosanna/core';
  import { app, api } from '../store.svelte';
  import SlideView from '../shared/SlideView.svelte';
  import SlideThumb from './SlideThumb.svelte';
  import SidePanel from './SidePanel.svelte';
  import LookPanel from './LookPanel.svelte';
  import SongEditor from './SongEditor.svelte';
  import SlideEditor from './editor/SlideEditor.svelte';
  import { hint } from '../shared/hint';
  import { newElement, newId, type Plan, type PlanItem, type Presentation, type PresentationSlide, type SlideDesign } from '@hosanna/core';
  import { colorFor } from '../shared/sections';
  import { defaultLook } from '@hosanna/core';

  /** Equal as JSON, whatever order the fields were set in. */
  function sameValue(a: unknown, b: unknown): boolean {
    const sorted = (_k: string, v: unknown) =>
      v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v;
    return JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
  }

  let selectedId = $state<string | null>(null);
  let slides = $state<Slide[]>([]);
  let slideIndex = $state(0);
  let editingSong = $state<string | null>(null);
  /** The slide editor, when open: a presentation's slides or the song look. */
  let designing = $state<null | { mode: 'presentation'; presentationId: string; itemId?: string } | { mode: 'look' }>(null);

  let look = $state<Look>(app.live?.look ? { ...app.live.look } : defaultLook());
  let background = $state<Background>(app.live?.layers.background ? { ...app.live.layers.background } : { kind: 'color', color: '#000000' });
  const liveLook = $derived(app.live?.look);
  const liveBg = $derived(app.live?.layers.background);
  const dirty = $derived(!sameValue(look, liveLook) || !sameValue(background, liveBg));

  const plan = $derived(app.live?.plan);
  const item = $derived(plan?.items.find((i) => i.id === selectedId));

  // Select the first real item once a plan is loaded.
  $effect(() => {
    if (plan && (!selectedId || !plan.items.some((i) => i.id === selectedId))) {
      selectedId = plan.items.find((i) => i.type !== 'header')?.id ?? null;
    }
  });

  $effect(() => {
    void app.libraryVersion.songs;
    void app.libraryVersion.plans;
    void app.live?.settings;
    const id = selectedId;
    const pid = plan?.id;
    if (!id || !pid) {
      slides = [];
      return;
    }
    api<Slide[]>(`/api/plans/${pid}/items/${id}/slides`)
      .then((s) => {
        if (selectedId !== id) return;
        slides = s;
        if (slideIndex >= s.length) slideIndex = 0;
      })
      .catch(() => (slides = []));
  });

  function select(id: string) {
    selectedId = id;
    slideIndex = 0;
    editingSong = null;
  }

  const content = $derived<SlideContent | null>(slides[slideIndex] ?? null);

  /** Turn a text item into designed slides (one text box per slide) and open the editor. */
  async function designText() {
    const it = item;
    const pid = plan?.id;
    if (!it || !pid) return;
    const presSlides: PresentationSlide[] = slides.map((s) => {
      const lines = primary(s);
      return { id: newId(), lines: [], design: { elements: [newElement('text', { text: lines.join('\n'), x: 160, y: 140, w: 1600, h: 800, size: 110 })] } };
    });
    try {
      const pres = await createPresentation(it.title || app.t('editor.untitled'), presSlides);
      const p = await api<Plan>(`/api/plans/${pid}`);
      const target = p.items.find((i) => i.id === it.id);
      if (!target) return;
      Object.assign(target, { type: 'presentation', refId: pres.id, text: undefined });
      await api(`/api/plans/${pid}`, { method: 'PUT', body: JSON.stringify({ ...p, expectedVersion: p.version }) });
      designing = { mode: 'presentation', presentationId: pres.id, itemId: it.id };
    } catch {
      app.notify(app.t('common.error'));
    }
  }

  async function createPresentation(title: string, presSlides?: PresentationSlide[]): Promise<Presentation> {
    const id = newId();
    const first: PresentationSlide = {
      id: newId(),
      lines: [],
      design: { background: { kind: 'motion', preset: 'aurora' }, elements: [newElement('text', { text: app.t('editor.newTitle'), size: 140 })] },
    };
    return api<Presentation>(`/api/presentations/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ id, title, slides: presSlides ?? [first], tags: [], source: 'hosanna' }),
    });
  }

  /** New, empty slides: saved to the library, added to the service, opened in the editor. */
  async function newSlides() {
    try {
      const title = app.t('editor.untitled');
      const pres = await createPresentation(title);
      const pid = plan?.id;
      let itemId: string | undefined;
      if (pid) {
        const p = await api<Plan>(`/api/plans/${pid}`);
        itemId = newId();
        p.items.push({ id: itemId, type: 'presentation', title, refId: pres.id });
        await api(`/api/plans/${pid}`, { method: 'PUT', body: JSON.stringify({ ...p, expectedVersion: p.version }) });
        selectedId = itemId;
      }
      designing = { mode: 'presentation', presentationId: pres.id, itemId };
    } catch {
      app.notify(app.t('common.error'));
    }
  }

  // Slides asked for from anywhere (the Slides rail panel, Live mode, the start screen).
  $effect(() => {
    const req = app.designRequest;
    if (!req) return;
    app.designRequest = null;
    if (req.kind === 'new') void newSlides();
    else {
      const it = plan?.items.find((i) => i.type === 'presentation' && i.refId === req.presentationId);
      designing = { mode: 'presentation', presentationId: req.presentationId, itemId: it?.id };
    }
  });

  /** Change one setting of the selected service item (loop timing, what a video does at its end). */
  async function setItem(change: Partial<Pick<PlanItem, 'loopSec' | 'videoEnd'>>) {
    const pid = plan?.id;
    const id = selectedId;
    if (!pid || !id) return;
    try {
      const p = await api<Plan>(`/api/plans/${pid}`);
      const target = p.items.find((i) => i.id === id);
      if (!target) return;
      Object.assign(target, change);
      if (change.loopSec === 0) delete target.loopSec;
      await api(`/api/plans/${pid}`, { method: 'PUT', body: JSON.stringify({ ...p, expectedVersion: p.version }) });
    } catch {
      app.notify(app.t('common.error'));
    }
  }
  const loopable = $derived(!!item && ['presentation', 'announcement', 'custom', 'scripture'].includes(item.type) && slides.length > 1);
  const playable = $derived(item?.type === 'media' && (item.mediaType === 'video' || item.mediaType === 'audio'));

  const sampleText = $derived(content ? (content.lines[content.languages[0] ?? ''] ?? []).join('\n') : '');
  const primary = (s: Slide) => s.lines[s.languages[0] ?? ''] ?? [];
</script>

{#if designing?.mode === 'presentation'}
  <div class="designing">
    <SlideEditor mode="presentation" presentationId={designing.presentationId} itemId={designing.itemId} {background} onclose={() => (designing = null)} />
  </div>
{:else if designing?.mode === 'look'}
  <div class="designing">
    <SlideEditor mode="look" bind:design={() => look.design, (d: SlideDesign | undefined) => (look = { ...look, design: d })} {background} {sampleText} onclose={() => (designing = null)} />
  </div>
{:else}
<div class="prepare">
  <aside class="col left">
    <div class="side-box"><SidePanel editable {selectedId} onselect={select} onedit={(id) => (editingSong = id)} onnewslides={newSlides} ondesign={(id) => app.openDesigner({ kind: 'edit', presentationId: id })} /></div>
  </aside>

  <main class="col center">
    {#if editingSong}
      <SongEditor songId={editingSong} onclose={() => (editingSong = null)} />
    {:else if item}
      <div class="toolbar">
        <div class="t-title">
          <h1>{item.title || app.t(`item.${item.type}`)}</h1>
          <span class="muted">{app.t(`item.${item.type}`)} · {app.t('plan.slideCount', { count: slides.length })}</span>
        </div>
        {#if item.type === 'song' && item.refId}
          <button onclick={() => (editingSong = item.refId ?? null)} use:hint={app.t('prepare.editSongHint')}><Icon name="edit" size={16} />{app.t('prepare.editSong')}</button>
        {/if}
        {#if item.type === 'presentation' && item.refId}
          <button onclick={() => (designing = { mode: 'presentation', presentationId: item.refId!, itemId: item.id })} use:hint={app.t('editor.tip.designSlides')}><Icon name="edit" size={16} />{app.t('editor.designSlides')}</button>
        {/if}
        {#if (item.type === 'custom' || item.type === 'announcement') && slides.length}
          <button onclick={designText} use:hint={app.t('editor.tip.designText')}><Icon name="edit" size={16} />{app.t('editor.designSlides')}</button>
        {/if}
        {#if loopable}
          <label class="opt" use:hint={app.t('media.autoHint')}>
            <Icon name="loop" size={15} />
            <select value={item.loopSec ?? 0} onchange={(e) => setItem({ loopSec: Number((e.target as HTMLSelectElement).value) })} aria-label={app.t('media.autoLabel')}>
              <option value={0}>{app.t('media.autoOff')}</option>
              {#each [5, 8, 10, 15, 20, 30, 60] as sec (sec)}<option value={sec}>{app.t('media.autoEvery', { count: sec })}</option>{/each}
            </select>
          </label>
        {/if}
        {#if playable}
          <label class="opt" use:hint={app.t('media.endHint')}>
            <span class="opt-l">{app.t('media.whenEnds')}</span>
            <select value={item.videoEnd ?? 'stop'} onchange={(e) => setItem({ videoEnd: (e.target as HTMLSelectElement).value as PlanItem['videoEnd'] })} aria-label={app.t('media.whenEnds')}>
              <option value="stop">{app.t('media.endStop')}</option>
              <option value="loop">{app.t('media.endLoop')}</option>
              <option value="next">{app.t('media.endNext')}</option>
            </select>
          </label>
        {/if}
        <button class="primary" onclick={() => app.send({ type: 'item.go', itemId: item.id, slide: slideIndex })} use:hint={app.t('prepare.showNowHint')}><Icon name="play" size={15} />{app.t('prepare.showNow')}</button>
      </div>

      <div class="stage">
        <SlideView {content} {look} {background} kind="plain" label={app.t('prepare.preview')} />
        <div class="stage-note">
          {#if dirty}<span class="draft">● {app.t('look.draft')}</span>{:else}<span class="muted">{app.t('prepare.previewHint')}</span>{/if}
        </div>
      </div>

      <div class="strip">
        {#each slides as s, i (s.id + i)}
          <SlideThumb
            text={primary(s)}
            label={app.label(s.labelKey, s.labelNumber) || item.title}
            color={colorFor(s.labelKey, item.type)}
            num={i + 1}
            selected={i === slideIndex}
            live={app.live?.live.itemId === item.id && app.live.live.slideIndex === i}
            countdownSec={s.countdown?.seconds}
            image={s.image?.url}
            video={s.video?.url}
            audio={!!s.audio}
            design={s.design}
            imageOnly={s.image ? !s.image.cover : false}
            {look}
            {background}
            onclick={() => (slideIndex = i)} />
        {/each}
      </div>
    {:else}
      <div class="nothing muted">
        <p>{plan ? app.t('prepare.selectItem') : app.t('live.noPlanHelp')}</p>
      </div>
    {/if}
  </main>

  <aside class="col right">
    <LookPanel bind:look bind:background {dirty} ondesign={() => (designing = { mode: 'look' })} />
  </aside>
</div>
{/if}

<style>
  .designing { height: 100%; min-height: 0; }
  .prepare { height: 100%; display: grid; grid-template-columns: 300px minmax(0, 1fr) 320px; }
  .col { min-height: 0; overflow-y: auto; }
  .left { background: var(--bg-2); border-right: 1px solid var(--line); display: flex; flex-direction: column; overflow: hidden; }
  .side-box { flex: 1; overflow-y: auto; padding: 12px 8px; }
  .center { padding: 16px 22px 22px; display: flex; flex-direction: column; gap: 14px; }
  .right { background: var(--bg-2); border-left: 1px solid var(--line); padding: 16px 16px 0; }
  .toolbar { display: flex; align-items: center; gap: 10px; }
  .t-title { flex: 1; min-width: 0; }
  .opt { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--muted); font-size: 12.5px; }
  .opt select { width: auto; min-height: 36px; padding: 4px 8px; font-size: 13px; }
  .opt-l { white-space: nowrap; }
  h1 { margin: 0; font-size: 22px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .t-title .muted { font-size: 13px; }
  .stage { max-width: 980px; width: 100%; margin: 0 auto; }
  .stage :global(.slide-view) { box-shadow: var(--shadow); border-width: 1px; }
  .stage-note { margin-top: 8px; font-size: 13px; text-align: center; }
  .draft { color: var(--chord); font-weight: 600; }
  .strip { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 12px; }
  .nothing { height: 100%; display: flex; align-items: center; justify-content: center; text-align: center; }
  @media (max-width: 1180px) {
    .prepare { grid-template-columns: 290px minmax(0, 1fr) 290px; }
  }
  @media (max-width: 960px) {
    .prepare { display: flex; flex-direction: column; overflow-y: auto; }
    .col, .left, .side-box { overflow: visible; max-height: none; }
    .center { order: 1; }
    .left { order: 2; }
    .right { order: 3; padding-bottom: 16px; }
  }
</style>
