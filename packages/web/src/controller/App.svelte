<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from './store.svelte';
  import Pair from './Pair.svelte';
  import LivePanel from './LivePanel.svelte';
  import SongsPanel from './SongsPanel.svelte';
  import BiblePanel from './BiblePanel.svelte';
  import ImportPanel from './ImportPanel.svelte';
  import SettingsPanel from './SettingsPanel.svelte';
  import Controls from './Controls.svelte';
  import Preview from './Preview.svelte';

  type Tab = 'live' | 'songs' | 'bible' | 'import' | 'settings';
  let tab = $state<Tab>('live');
  const tabs: Array<{ id: Tab; icon: string }> = [
    { id: 'live', icon: '▶' },
    { id: 'songs', icon: '♪' },
    { id: 'bible', icon: '✝' },
    { id: 'import', icon: '+' },
    { id: 'settings', icon: '⚙' },
  ];

  onMount(() => {
    document.documentElement.lang = app.locale;
    app.connect();
    // Host keyboard and presentation clickers (PageDown/PageUp).
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable]')) return;
      const map: Record<string, () => void> = {
        ArrowRight: () => app.send({ type: 'slide.next' }),
        ArrowDown: () => app.send({ type: 'slide.next' }),
        PageDown: () => app.send({ type: 'slide.next' }),
        ' ': () => app.send({ type: 'slide.next' }),
        ArrowLeft: () => app.send({ type: 'slide.prev' }),
        ArrowUp: () => app.send({ type: 'slide.prev' }),
        PageUp: () => app.send({ type: 'slide.prev' }),
        b: () => app.send({ type: 'output.black' }),
        '.': () => app.send({ type: 'output.black' }),
        c: () => app.send({ type: 'layer.clear', layer: 'content' }),
        l: () => app.send({ type: 'output.logo' }),
        Escape: () => app.send({ type: 'layer.clear', layer: 'all' }),
      };
      const fn = map[e.key];
      if (fn && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        fn();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        app.send({ type: 'history.undo' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
</script>

{#if !app.token}
  <Pair />
{:else}
  <div class="shell">
    <header>
      <strong class="brand">Hosanna Live</strong>
      <span class="status {app.status}" title={app.t(`conn.${app.status === 'online' ? 'online' : app.status === 'connecting' ? 'connecting' : 'offline'}`)}></span>
      <span class="grow plan-name muted">{app.live?.plan?.name ?? ''}</span>
      <button class="ghost lang" onclick={() => app.setLocale(app.locale === 'sq' ? 'en' : 'sq')} aria-label={app.t('settings.uiLanguage')}>
        {app.locale === 'sq' ? 'EN' : 'SQ'}
      </button>
    </header>

    {#if app.status === 'offline'}
      <div class="banner">{app.t('conn.offline')}</div>
    {/if}

    <main>
      <section class="panel">
        {#if tab === 'live'}<LivePanel />{/if}
        {#if tab === 'songs'}<SongsPanel onShown={() => (tab = 'live')} />{/if}
        {#if tab === 'bible'}<BiblePanel onShown={() => (tab = 'live')} />{/if}
        {#if tab === 'import'}<ImportPanel onShown={() => (tab = 'live')} />{/if}
        {#if tab === 'settings'}<SettingsPanel />{/if}
      </section>
      <aside class="side">
        <Preview />
        <Controls />
      </aside>
    </main>

    <nav class="tabs" aria-label="Sections">
      {#each tabs as item (item.id)}
        <button class:active={tab === item.id} onclick={() => (tab = item.id)} aria-current={tab === item.id ? 'page' : undefined}>
          <span class="icon" aria-hidden="true">{item.icon}</span>
          <span class="tab-label">{app.t(`tab.${item.id}`)}</span>
        </button>
      {/each}
    </nav>
  </div>
{/if}

{#if app.toast}
  <div class="toast" role="status">{app.toast}</div>
{/if}

<style>
  .shell {
    height: 100%;
    display: grid;
    grid-template-rows: auto auto 1fr auto;
    padding-top: env(safe-area-inset-top);
  }
  header {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 12px 6px 16px;
    border-bottom: 1px solid var(--line);
    min-height: 52px;
  }
  .brand { color: var(--accent); white-space: nowrap; }
  .plan-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lang { min-height: 40px; padding: 0 12px; font-weight: 700; }
  .status { width: 10px; height: 10px; border-radius: 50%; background: var(--muted); flex: none; }
  .status.online { background: var(--ok); }
  .status.offline, .status.unauthorized { background: var(--live); }
  .banner { background: #5a1d1d; padding: 8px 16px; font-size: 14px; }
  main {
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .panel { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; padding: 12px 12px 16px; }
  .side { flex: none; border-top: 1px solid var(--line); background: var(--panel); padding: 10px 12px; }
  .tabs {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    border-top: 1px solid var(--line);
    padding-bottom: env(safe-area-inset-bottom);
    background: var(--bg);
  }
  .tabs button {
    border: none;
    border-radius: 0;
    background: transparent;
    min-height: 56px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    padding: 4px;
    color: var(--muted);
    font-size: 12px;
  }
  .tabs button.active { color: var(--accent); }
  .icon { font-size: 20px; line-height: 1; }

  /* Tablets in landscape and the host's own window: content left, preview and controls right. */
  @media (min-width: 900px) {
    main { flex-direction: row; }
    .side {
      width: min(42%, 520px);
      border-top: none;
      border-left: 1px solid var(--line);
      overflow-y: auto;
      padding: 16px;
    }
    .tab-label { font-size: 13px; }
  }
</style>
