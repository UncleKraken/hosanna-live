<script lang="ts">
  /** Settings › Online songs: which song sites are searched, offline copies, Worship Together. */
  import { app, api } from '../store.svelte';
  import { hint } from '../shared/hint';

  let { admin = false }: { admin?: boolean } = $props();

  type Info = { songs: number; updated?: string };
  type State = {
    asb: { enabled: boolean };
    ows: { enabled: boolean };
    lrclib: { enabled: boolean };
    info: { asb: Info; ows: Info };
    canBrowse: boolean;
  };
  type Source = 'asb' | 'ows' | 'lrclib';
  const SOURCES: Source[] = ['asb', 'ows', 'lrclib'];

  let s = $state<State | null>(null);
  let updating = $state(false);
  let failed = $state(false);
  const canBrowse = $derived(!!s?.canBrowse);

  async function load() {
    // canBrowse: the song browser only exists in the desktop app.
    s = await api<State>('/api/online/settings').catch(() => null);
  }
  $effect(() => {
    if (app.token) load();
  });

  async function toggle(src: Source, enabled: boolean) {
    await api('/api/online/settings', { method: 'PUT', body: JSON.stringify({ [src]: { enabled } }) }).catch(() => app.notify(app.t('common.error')));
    await load();
  }

  async function update() {
    updating = true;
    failed = false;
    try {
      const r = await api<{ result: Record<string, string> }>('/api/online/refresh', { method: 'POST', body: '{}' });
      failed = Object.values(r.result).some((v) => v !== 'ok');
      await load();
    } catch {
      failed = true;
    } finally {
      updating = false;
    }
  }

  const offlineCount = $derived(s ? s.info.asb.songs + s.info.ows.songs : 0);
  const updated = $derived.by(() => {
    const d = [s?.info.asb.updated, s?.info.ows.updated].filter(Boolean).sort().pop();
    return d ? new Date(d).toLocaleString(app.locale) : '';
  });
</script>

<section class="card">
  <h3>{app.t('settings.online.title')}</h3>
  <p class="muted small">{app.t('settings.online.help')}</p>
  {#if s}
    {#each SOURCES as src (src)}
      <label class="toggle">
        <span>{app.t(`settings.online.${src}`)}<small class="muted">{app.t(`settings.online.${src}Help`)}</small></span>
        <input type="checkbox" checked={s[src].enabled} disabled={!admin} onchange={(e) => toggle(src, (e.target as HTMLInputElement).checked)} />
      </label>
    {/each}
    <div class="row adv">
      <span class="grow">
        {app.t('settings.online.offlineCount', { count: offlineCount })}
        {#if updated}<small class="muted">{updated}</small>{/if}
        {#if failed}<small class="warn">{app.t('settings.online.updateFailed')}</small>{/if}
      </span>
      <button onclick={update} disabled={updating}>{updating ? app.t('settings.online.updating') : app.t('settings.online.update')}</button>
    </div>
  {/if}
  {#if canBrowse}
    <div class="row adv">
      <span class="grow">{app.t('settings.online.browse')}<small class="muted">{app.t('settings.online.browseHelp')}</small></span>
      <button onclick={() => api('/api/online/browse', { method: 'POST', body: JSON.stringify({ site: 'worshiptogether' }) })} use:hint={app.t('online.browseHelp')}>{app.t('settings.online.open')}</button>
    </div>
  {/if}
  <p class="muted small note">{app.t('settings.online.licence')}</p>
</section>

<style>
  h3 { margin: 0 0 12px; font-size: 16px; }
  .small { font-size: 13px; margin: 0 0 8px; }
  .toggle { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0; padding: 10px 0; border-top: 1px solid var(--line); color: var(--text); font-size: 15px; }
  .toggle span { display: flex; flex-direction: column; }
  .toggle small { font-size: 13px; }
  .toggle input { width: 46px; min-height: 26px; height: 26px; flex: none; accent-color: var(--accent); }
  .adv { padding: 10px 0; border-top: 1px solid var(--line); align-items: center; }
  .adv small { display: block; font-size: 12.5px; }
  .warn { color: var(--chord); }
  .note { margin-top: 10px; }
</style>
