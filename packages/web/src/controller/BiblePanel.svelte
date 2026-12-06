<script lang="ts">
  import Icon from './shared/Icon.svelte';
  import type { PassageTranslation } from '@hosanna/core';
  import { bookName } from '@hosanna/core';
  import { app, api, ApiError } from './store.svelte';
  import { addToPlan } from './planActions';

  let { onShown = () => {} }: { onShown?: () => void } = $props();

  type Bible = { id: string; name: string; abbreviation: string; language: string };
  let bibles = $state<Bible[]>([]);
  let ref = $state('');
  let result = $state<{ reference: string; display: string; passage: PassageTranslation[] } | null>(null);
  let error = $state<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const selected = $derived(app.live?.settings.translations ?? []);

  $effect(() => {
    void app.libraryVersion.bibles;
    api<Bible[]>('/api/bibles').then((b) => (bibles = b)).catch(() => {});
  });

  async function lookup() {
    error = null;
    if (!ref.trim()) {
      result = null;
      return;
    }
    try {
      result = await api(`/api/bible/lookup?ref=${encodeURIComponent(ref)}&lang=${app.locale}`);
      if (!result!.passage.some((p) => p.verses.length)) error = app.t('bible.notFound');
    } catch (e) {
      result = null;
      const candidates = (e instanceof ApiError ? (e.data as { candidates?: string[] })?.candidates : undefined) ?? [];
      error = candidates.length > 1
        ? app.t('bible.ambiguous', { books: candidates.slice(0, 6).map((c) => bookName(c, app.locale)).join(', ') })
        : app.t('bible.badReference');
    }
  }

  $effect(() => {
    void ref;
    void selected;
    clearTimeout(timer);
    timer = setTimeout(lookup, 200);
  });

  function toggle(id: string) {
    const next = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id].slice(-2);
    app.send({ type: 'settings.translations', translations: next.length ? next : [id] });
  }

  async function show() {
    if (!result) return;
    const r = await app.send({ type: 'bible.show', reference: result.reference });
    if (r.ok) onShown();
  }
</script>

<div class="stack">
  <form onsubmit={(e) => { e.preventDefault(); show(); }} class="row">
    <input class="grow ref" bind:value={ref} placeholder={app.t('bible.placeholder')} autocomplete="off" autocapitalize="off" enterkeyhint="go" aria-label={app.t('bible.placeholder')} />
    <button class="primary" type="submit" disabled={!result || !!error}>{app.t('bible.show')}</button>
  </form>

  {#if bibles.length === 0}
    <p class="empty">{app.t('bible.noBibles')}</p>
  {:else}
    <div>
      <span class="muted small">{app.t('bible.translations')}</span>
      <div class="row chips">
        {#each bibles as b (b.id)}
          <button class="chip" class:on={selected.includes(b.id)} onclick={() => toggle(b.id)} aria-pressed={selected.includes(b.id)}>{b.abbreviation}</button>
        {/each}
      </div>
    </div>
  {/if}

  {#if error}<p class="muted">{error}</p>{/if}

  {#if result && !error}
    <div class="card">
      <div class="row">
        <strong class="grow">{result.display}</strong>
        <button onclick={() => addToPlan({ type: 'scripture', title: result!.display, reference: result!.reference })} aria-label={app.t('plan.addToPlan')}><Icon name="plus" size={18} /></button>
      </div>
      {#each result.passage as t (t.id)}
        <div class="tr">
          <div class="abbr">{t.abbreviation}</div>
          {#each t.verses.slice(0, 30) as v (v.chapter + ':' + v.verse)}
            <p><sup>{v.verse}</sup> {v.text}</p>
          {/each}
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .ref { font-size: 20px; }
  .small { font-size: 13px; }
  .chips { flex-wrap: wrap; margin-top: 6px; }
  .chip { min-height: 40px; }
  .chip.on { background: var(--accent); color: var(--accent-text); border-color: var(--accent); font-weight: 700; }
  .tr { margin-top: 10px; }
  .abbr { font-size: 12px; color: var(--chord); }
  p { margin: 4px 0; line-height: 1.45; }
  sup { color: var(--muted); }
</style>
