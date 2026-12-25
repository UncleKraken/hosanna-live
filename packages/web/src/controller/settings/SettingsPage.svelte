<script lang="ts">
  /** Full-page settings on the church computer, grouped like a desktop app's preferences. */
  import { app } from '../store.svelte';
  import SettingsPanel from '../SettingsPanel.svelte';
  import Icon from '../shared/Icon.svelte';

  let query = $state('');

  const groups: Array<{ head: string; items: string[] }> = [
    { head: 'settings.groupGeneral', items: ['general'] },
    { head: 'settings.groupPresenting', items: ['screens', 'stream', 'slides', 'online'] },
    { head: 'settings.groupConnect', items: ['phones', 'keyboard'] },
    { head: 'settings.groupSystem', items: ['updates', 'backup', 'advanced', 'about'] },
  ];
  const all = groups.flatMap((g) => g.items);
  const visible = $derived(
    query.trim()
      ? all.filter((s) => `${app.t(`settings.nav.${s}`)} ${app.t(`settings.nav.${s}Keywords`)}`.toLowerCase().includes(query.trim().toLowerCase()))
      : all,
  );
  $effect(() => {
    if (visible.length && !visible.includes(app.settingsSection)) app.settingsSection = visible[0]!;
  });

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') app.settingsOpen = false;
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="page" role="dialog" aria-modal="true" aria-label={app.t('common.settings')}>
  <nav aria-label={app.t('common.settings')}>
    <div class="title">
      <h2>{app.t('common.settings')}</h2>
    </div>
    <label class="search">
      <Icon name="search" size={16} />
      <input bind:value={query} placeholder={app.t('settings.search')} aria-label={app.t('settings.search')} />
    </label>
    {#each groups as g (g.head)}
      {#if g.items.some((i) => visible.includes(i))}
        <div class="eyebrow">{app.t(g.head)}</div>
        {#each g.items.filter((i) => visible.includes(i)) as s (s)}
          <button class:on={app.settingsSection === s} aria-current={app.settingsSection === s ? 'page' : undefined} onclick={() => (app.settingsSection = s)}>{app.t(`settings.nav.${s}`)}{#if s === 'updates' && app.updateNews}<span class="news" aria-hidden="true"></span>{/if}</button>
        {/each}
      {/if}
    {/each}
  </nav>
  <main>
    <header>
      <h1>{app.t(`settings.nav.${app.settingsSection}`)}</h1>
      <button class="close" onclick={() => (app.settingsOpen = false)}><Icon name="close" size={16} />{app.t('common.close')}</button>
    </header>
    <div class="content">
      <SettingsPanel section={app.settingsSection} />
    </div>
  </main>
</div>

<style>
  .page { position: fixed; inset: 0; z-index: 45; display: flex; background: var(--bg); }
  nav { width: 250px; flex: none; background: var(--bg-2); border-right: 1px solid var(--line); padding: 16px 12px; display: flex; flex-direction: column; gap: 2px; overflow-y: auto; }
  .title h2 { margin: 0 0 12px 8px; font-size: 18px; font-weight: 600; }
  .search { display: flex; align-items: center; gap: 8px; padding: 0 10px; margin: 0 0 8px; border: 1px solid var(--line-2); border-radius: var(--radius); background: var(--bg); color: var(--muted); }
  .search input { border: 0; background: transparent; min-height: 36px; padding: 0; }
  .search input:focus { outline: none; }
  .eyebrow { padding: 12px 10px 4px; }
  nav button { min-height: 36px; justify-content: flex-start; padding: 0 10px; border: 0; background: transparent; color: var(--muted); font-weight: 500; }
  nav button:hover { color: var(--text); background: var(--panel-2); }
  nav button.on { background: var(--panel-2); color: var(--text); font-weight: 600; }
  .news { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); margin-left: 8px; flex: none; }
  main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { display: flex; align-items: center; gap: 12px; padding: 18px 32px 8px; }
  h1 { margin: 0; flex: 1; font-size: 22px; font-weight: 600; }
  .close { min-height: 36px; }
  .content { flex: 1; overflow-y: auto; padding: 8px 32px 32px; }
  .content :global(.settings) { max-width: 760px; }
  @media (max-width: 760px) {
    .page { flex-direction: column; }
    nav { width: auto; flex-direction: row; flex-wrap: wrap; border-right: 0; border-bottom: 1px solid var(--line); }
    .title, .eyebrow, .search { display: none; }
    header, .content { padding-left: 16px; padding-right: 16px; }
  }
</style>
