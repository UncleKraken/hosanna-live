<script lang="ts">
  /**
   * Bible for the operator: type anything and pick from what comes up.
   * A reference ("Gjoni 3:16", "jn 3 16", typos allowed), a book name to
   * complete, a topic ("dashuria", "hope"), or words from the verse
   * ("bariu im"). Chapter and verse grids for tapping, arrow keys and Enter
   * for the keyboard, recent verses one tap away.
   */
  import type { PassageTranslation, ScriptureRef } from '@hosanna/core';
  import { bookName, findBook, parseReference, refToString, formatReference } from '@hosanna/core';
  import Icon from './shared/Icon.svelte';
  import { app, api } from './store.svelte';
  import { addToPlan } from './planActions';

  let { onShown = () => {} }: { onShown?: () => void } = $props();

  type Bible = { id: string; name: string; abbreviation: string; language: string };
  type Item = { reference: string; display: string; text: string; translation?: string };
  type Suggest = {
    reference?: Item;
    books: Array<{ code: string; name: string }>;
    topics: Array<{ id: string; name: string }>;
    verses: Item[];
  };

  let bibles = $state<Bible[]>([]);
  let q = $state('');
  let input = $state<HTMLInputElement | null>(null);
  let sug = $state<Suggest>({ books: [], topics: [], verses: [] });
  let passage = $state<{ reference: string; display: string; passage: PassageTranslation[] } | null>(null);
  let structure = $state<Record<string, number[]>>({});
  let sel = $state(0);
  let shownRef = $state<string | null>(null);
  let recent = $state<string[]>(loadRecent());
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  const selected = $derived(app.live?.settings.translations ?? []);
  const lang = $derived(app.locale);

  $effect(() => {
    void app.libraryVersion.bibles;
    api<Bible[]>('/api/bibles').then((b) => (bibles = b)).catch(() => {});
  });

  $effect(() => {
    void app.libraryVersion.bibles;
    const t = selected[0] ?? '';
    api<Record<string, number[]>>(`/api/bible/structure?t=${encodeURIComponent(t)}`).then((s) => (structure = s)).catch(() => {});
  });

  // Ask the host what the typed text could mean.
  $effect(() => {
    const text = q;
    void selected;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const mine = ++seq;
      const t = selected.join(',');
      const s = await api<Suggest>(`/api/bible/suggest?q=${encodeURIComponent(text)}&lang=${lang}&t=${t}`).catch(() => null);
      if (mine !== seq || !s) return;
      sug = s;
      sel = 0;
      passage = s.reference
        ? await api<typeof passage>(`/api/bible/lookup?ref=${encodeURIComponent(s.reference.reference)}&lang=${lang}&t=${t}`).catch(() => null)
        : null;
    }, text ? 120 : 0);
  });

  /** What the chapter/verse grid is for: a whole book typed, or a chapter. */
  const parsed = $derived(parseReference(q).ref);
  const gridBook = $derived.by(() => {
    if (parsed) return parsed.book;
    if (/\d\s*$/.test(q) && !/^\s*[1-3]\s*$/.test(q)) return undefined;
    return q.trim().length >= 2 ? findBook(q).code : undefined;
  });
  const chapters = $derived(gridBook ? structure[gridBook] ?? [] : []);
  const verseCount = $derived(parsed && parsed.chapterEnd === undefined ? chapters[parsed.chapter - 1] ?? 0 : 0);

  /** Keyboard order follows the screen: reference, books, verses. */
  type Action = { kind: 'ref' | 'verse'; item: Item } | { kind: 'book'; code: string };
  const actions = $derived<Action[]>([
    ...(sug.reference ? [{ kind: 'ref' as const, item: sug.reference }] : []),
    ...sug.books.map((b) => ({ kind: 'book' as const, code: b.code })),
    ...sug.verses.map((item) => ({ kind: 'verse' as const, item })),
  ]);

  function loadRecent(): string[] {
    try {
      return JSON.parse(localStorage.getItem('hosanna.bible.recent') ?? '[]') as string[];
    } catch {
      return [];
    }
  }

  function remember(reference: string) {
    recent = [reference, ...recent.filter((r) => r !== reference)].slice(0, 8);
    try {
      localStorage.setItem('hosanna.bible.recent', JSON.stringify(recent));
    } catch {
      /* private mode */
    }
  }

  function display(reference: string) {
    const r = parseReference(reference).ref;
    return r ? formatReference(r, lang) : reference;
  }

  async function show(reference: string) {
    const r = await app.send({ type: 'bible.show', reference });
    if (!r.ok) return;
    shownRef = reference;
    remember(reference);
    onShown();
  }

  function setQuery(text: string) {
    q = text;
    input?.focus();
  }

  /** Replace the book part, keep any numbers typed: "joni 3:16" -> "Gjoni 3:16". */
  function pickBook(code: string) {
    const nums = q.match(/\s*(\d[\d\s:.,\-–]*)$/)?.[1]?.trim();
    setQuery(`${bookName(code, lang)} ${nums ?? ''}`);
  }

  function pickChapter(c: number) {
    if (gridBook) setQuery(`${bookName(gridBook, lang)} ${c}:`);
  }

  function pickVerse(v: number) {
    if (!parsed) return;
    const ref = `${parsed.book} ${parsed.chapter}:${v}`;
    setQuery(display(ref));
  }

  /** The verse before or after the one on screen, across chapters. */
  function step(delta: number) {
    const r = parseReference(shownRef ?? '').ref;
    if (!r || r.verseStart === undefined) return;
    const counts = structure[r.book] ?? [];
    let chapter = r.chapterEnd ?? r.chapter;
    let verse = (delta > 0 ? r.verseEnd ?? r.verseStart : r.verseStart) + delta;
    if (verse < 1) {
      chapter -= 1;
      verse = counts[chapter - 1] ?? 0;
    } else if (verse > (counts[chapter - 1] ?? Infinity)) {
      chapter += 1;
      verse = 1;
    }
    if (chapter < 1 || chapter > counts.length || verse < 1) return;
    const next: ScriptureRef = { book: r.book, chapter, verseStart: verse };
    q = formatReference(next, lang);
    show(refToString(next));
  }

  function run(a: Action | undefined) {
    if (!a) return;
    if (a.kind === 'book') pickBook(a.code);
    else show(a.item.reference);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      sel = Math.min(sel + 1, actions.length - 1);
      document.getElementById(`bible-opt-${sel}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      sel = Math.max(sel - 1, 0);
      document.getElementById(`bible-opt-${sel}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(actions[sel]);
      input?.select();
    } else if (e.key === 'Escape') {
      q = '';
    } else if ((e.key === 'PageDown' || e.key === 'PageUp') && shownRef) {
      e.preventDefault();
      step(e.key === 'PageDown' ? 1 : -1);
    }
  }

  function toggle(id: string) {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id].slice(-2);
    app.send({ type: 'settings.translations', translations: next.length ? next : [id] });
  }

  const idx = (a: Action) => actions.indexOf(a);
</script>

<div class="bible">
  <div class="search">
    <input
      bind:this={input}
      class="q"
      bind:value={q}
      onkeydown={onKey}
      placeholder={app.t('bible.placeholder')}
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      enterkeyhint="go"
      role="combobox"
      aria-expanded={actions.length > 0}
      aria-controls="bible-results"
      aria-activedescendant={actions.length ? `bible-opt-${sel}` : undefined}
      aria-label={app.t('bible.placeholder')}
    />
    {#if q}<button class="clear" onclick={() => setQuery('')} aria-label={app.t('common.close')}>✕</button>{/if}
  </div>

  {#if bibles.length === 0}
    <p class="empty">{app.t('bible.noBibles')}</p>
  {:else}
    <div class="row chips" aria-label={app.t('bible.translations')}>
      {#each bibles as b (b.id)}
        <button class="chip" class:on={selected.includes(b.id)} onclick={() => toggle(b.id)} aria-pressed={selected.includes(b.id)} title={b.name}>{b.abbreviation}</button>
      {/each}
    </div>
  {/if}

  {#if shownRef}
    <div class="onscreen">
      <button onclick={() => step(-1)} aria-label={app.t('bible.prevVerse')} title={app.t('bible.prevVerse')}>‹</button>
      <span class="grow"><span class="muted small">{app.t('bible.onScreen')}</span> <strong>{display(shownRef)}</strong></span>
      <button onclick={() => step(1)} aria-label={app.t('bible.nextVerse')} title={app.t('bible.nextVerse')}>›</button>
    </div>
  {/if}

  <div class="results" id="bible-results" role="listbox">
    {#if !q}
      {#if recent.length}
        <div class="sec">{app.t('bible.recent')}</div>
        <div class="row wrap">
          {#each recent as r (r)}<button class="chip" onclick={() => setQuery(display(r))}>{display(r)}</button>{/each}
        </div>
      {/if}
      <div class="sec">{app.t('bible.topics')}</div>
      <div class="row wrap">
        {#each sug.topics as t (t.id)}<button class="chip" onclick={() => setQuery(t.name)}>{t.name}</button>{/each}
      </div>
      <p class="muted small hint">{app.t('bible.hint')}</p>
    {/if}

    {#if sug.reference}
      {@const a = actions[0]!}
      <div class="ref card" id="bible-opt-0" role="option" aria-selected={sel === 0} class:sel={sel === idx(a)}>
        <div class="row">
          <strong class="grow big">{sug.reference.display}</strong>
          <button onclick={() => addToPlan({ type: 'scripture', title: sug.reference!.display, reference: sug.reference!.reference })} title={app.t('plan.addToPlan')} aria-label={app.t('plan.addToPlan')}><Icon name="plus" size={18} /></button>
          <button class="primary" onclick={() => show(sug.reference!.reference)}>{app.t('bible.show')} ⏎</button>
        </div>
        {#if passage}
          {#each passage.passage as t (t.id)}
            <div class="tr">
              {#if passage.passage.length > 1}<div class="abbr">{t.abbreviation}</div>{/if}
              {#each t.verses.slice(0, 12) as v (v.chapter + ':' + v.verse)}
                <p><sup>{v.verse}</sup> {v.text}</p>
              {/each}
              {#if t.verses.length === 0}<p class="muted">{app.t('bible.notFound')}</p>{/if}
              {#if t.verses.length > 12}<p class="muted">… +{t.verses.length - 12}</p>{/if}
            </div>
          {/each}
        {/if}
      </div>
    {/if}

    {#if gridBook && chapters.length > 1 && !parsed}
      <div class="sec">{bookName(gridBook, lang)} · {app.t('bible.chapter')}</div>
      <div class="grid">
        {#each chapters as _, i (i)}<button onclick={() => pickChapter(i + 1)}>{i + 1}</button>{/each}
      </div>
    {/if}

    {#if parsed && verseCount > 0}
      <div class="sec">{bookName(parsed.book, lang)} {parsed.chapter} · {app.t('bible.verse')}</div>
      <div class="grid">
        {#each Array(verseCount) as _, i (i)}
          {@const v = i + 1}
          <button
            class:on={parsed.verseStart !== undefined && v >= parsed.verseStart && v <= (parsed.verseEnd ?? parsed.verseStart)}
            onclick={() => pickVerse(v)}
            ondblclick={() => show(`${parsed!.book} ${parsed!.chapter}:${v}`)}>{v}</button>
        {/each}
      </div>
    {/if}

    {#if sug.books.length}
      <div class="sec">{app.t('bible.books')}</div>
      <div class="row wrap">
        {#each actions.filter((a) => a.kind === 'book') as a (a.kind === 'book' ? a.code : '')}
          {#if a.kind === 'book'}
            <button class="chip" id={`bible-opt-${idx(a)}`} role="option" aria-selected={sel === idx(a)} class:sel={sel === idx(a)} onclick={() => pickBook(a.code)}>{bookName(a.code, lang)}</button>
          {/if}
        {/each}
      </div>
    {/if}

    {#if sug.topics.length && q}
      <div class="row wrap topics">
        {#each sug.topics as t (t.id)}<span class="tag">{app.t('bible.topic')}: {t.name}</span>{/each}
      </div>
    {/if}

    {#if sug.verses.length}
      <div class="sec">{sug.topics.length ? app.t('bible.topicVerses') : app.t('bible.versesWith')}</div>
      {#each actions.filter((a) => a.kind === 'verse') as a (a.kind !== 'book' ? a.item.reference : '')}
        {#if a.kind === 'verse'}
          <div class="hit" id={`bible-opt-${idx(a)}`} role="option" aria-selected={sel === idx(a)} class:sel={sel === idx(a)}>
            <button class="hit-main" onclick={() => setQuery(a.item.display)}>
              <strong>{a.item.display}</strong>
              {#if a.item.translation && a.item.translation !== selected[0]}<span class="muted small"> · {a.item.translation}</span>{/if}
              <span class="txt">{a.item.text}</span>
            </button>
            <button class="primary" onclick={() => show(a.item.reference)} aria-label={`${app.t('bible.show')} ${a.item.display}`}>{app.t('bible.show')}</button>
          </div>
        {/if}
      {/each}
    {/if}

    {#if q && !sug.reference && !sug.books.length && !sug.verses.length && !gridBook}
      <p class="muted">{app.t('bible.noResults')}</p>
    {/if}
  </div>
</div>

<style>
  .bible { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
  .search { position: relative; }
  .q { width: 100%; font-size: 20px; padding-right: 44px; }
  .clear { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); min-height: 36px; min-width: 36px; padding: 0; border: none; background: transparent; color: var(--muted); }
  .chips, .wrap { flex-wrap: wrap; gap: 6px; }
  .chip { min-height: 38px; padding: 0 12px; }
  .chip.on { background: var(--accent); color: var(--accent-text); border-color: var(--accent); font-weight: 700; }
  .sel { outline: 2px solid var(--accent); outline-offset: 1px; }
  .onscreen { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border: 1px solid var(--live); border-radius: var(--radius); background: var(--live-soft); }
  .onscreen button { min-width: 44px; font-size: 22px; padding: 0; }
  .results { display: flex; flex-direction: column; gap: 8px; }
  .sec { font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); margin-top: 6px; }
  .small { font-size: 13px; }
  .hint { margin: 4px 0 0; }
  .big { font-size: 18px; }
  .ref .tr { margin-top: 8px; }
  .abbr { font-size: 12px; color: var(--chord); }
  p { margin: 4px 0; line-height: 1.45; }
  sup { color: var(--muted); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(44px, 1fr)); gap: 4px; }
  .grid button { min-height: 40px; padding: 0; font-variant-numeric: tabular-nums; }
  .grid button.on { background: var(--accent); color: var(--accent-text); border-color: var(--accent); }
  .tag { font-size: 12px; color: var(--chord); }
  .hit { display: flex; gap: 6px; align-items: stretch; border: 1px solid var(--line); border-radius: var(--radius); background: var(--panel); }
  .hit-main { flex: 1; min-width: 0; text-align: left; border: none; background: transparent; padding: 8px 10px; display: block; height: auto; }
  .hit .primary { margin: 6px; min-height: 36px; padding: 0 12px; align-self: center; }
  .txt { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; color: var(--muted); font-size: 14px; margin-top: 2px; font-weight: 400; }
</style>
