<script lang="ts">
  /** Settings › Online songs: add a ready song library, a whole language at a time. */
  import { app, api } from '../store.svelte';

  let { canAdd = false }: { canAdd?: boolean } = $props();

  type Lang = { language: string; songs: number; added: number };
  let langs = $state<Lang[] | null>(null);
  let offline = $state(false);
  let picked = $state<string[]>([]);
  let busy = $state(false);
  let result = $state<number | null>(null);

  async function load() {
    const r = await api<{ languages: Lang[]; offline?: boolean }>('/api/online/starter').catch(() => ({ languages: [], offline: true }));
    langs = r.languages;
    offline = !!r.offline;
  }
  $effect(() => {
    if (app.token) load();
  });

  function name(code: string): string {
    const key = `common.language.${code}`;
    const known = app.t(key);
    if (known !== key) return known;
    try {
      return new Intl.DisplayNames([app.locale], { type: 'language' }).of(code) ?? code;
    } catch {
      return code;
    }
  }

  async function add() {
    busy = true;
    result = null;
    try {
      const r = await api<{ added: number; languages: Lang[] }>('/api/online/starter', { method: 'POST', body: JSON.stringify({ languages: picked }) });
      result = r.added;
      langs = r.languages;
      picked = [];
    } catch {
      app.notify(app.t('settings.starter.offline'));
    } finally {
      busy = false;
    }
  }
</script>

<section class="card" id="starter-library">
  <h3>{app.t('settings.starter.title')}</h3>
  <p class="muted small">{app.t('settings.starter.help')}</p>
  {#if langs === null}
    <p class="muted small">{app.t('settings.online.updating')}</p>
  {:else if offline || !langs.length}
    <p class="muted small warn">{app.t('settings.starter.offline')}</p>
  {:else}
    {#each langs as l (l.language)}
      <label class="toggle">
        <span>
          {name(l.language)}
          <small class="muted">{app.t('settings.starter.count', { count: l.songs })}{#if l.added} · {app.t('settings.starter.added', { count: l.added })}{/if}</small>
        </span>
        <input
          type="checkbox"
          disabled={!canAdd || l.added >= l.songs}
          checked={picked.includes(l.language)}
          onchange={(e) => (picked = (e.target as HTMLInputElement).checked ? [...picked, l.language] : picked.filter((x) => x !== l.language))}
        />
      </label>
    {/each}
    <div class="row adv">
      <span class="grow">{#if result !== null}{app.t('settings.starter.done', { count: result })}{/if}</span>
      <button class="primary" onclick={add} disabled={!canAdd || busy || !picked.length}>{busy ? app.t('settings.starter.adding') : app.t('settings.starter.add')}</button>
    </div>
  {/if}
  <p class="muted small note">{app.t('settings.starter.licence')}</p>
</section>

<style>
  h3 { margin: 0 0 12px; font-size: 16px; }
  .small { font-size: 13px; margin: 0 0 8px; }
  .toggle { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0; padding: 10px 0; border-top: 1px solid var(--line); color: var(--text); font-size: 15px; }
  .toggle span { display: flex; flex-direction: column; }
  .toggle small { font-size: 13px; }
  .toggle input { width: 46px; min-height: 26px; height: 26px; flex: none; accent-color: var(--accent); }
  .adv { padding: 10px 0; border-top: 1px solid var(--line); align-items: center; }
  .warn { color: var(--chord); }
  .note { margin-top: 10px; }
</style>
