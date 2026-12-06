<script lang="ts">
  import Icon from '../shared/Icon.svelte';
  /** The full control screen: Prepare (get ready) and Live (run the service). */
  import { app } from '../store.svelte';
  import LiveMode from './LiveMode.svelte';
  import PrepareMode from './PrepareMode.svelte';
  import SettingsPanel from '../SettingsPanel.svelte';
  import { filesFromDrop } from '../importFiles';

  let settingsOpen = $state(false);
  let dropping = $state(false);
  let dragDepth = 0;

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

  // Drop files from other presenter apps anywhere on the window.
  function onDragEnter(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    dropping = true;
  }
  function onDragLeave(e: DragEvent) {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropping = false;
  }
  async function onDrop(e: DragEvent) {
    if (!hasFiles(e) || !e.dataTransfer) return;
    e.preventDefault();
    dragDepth = 0;
    dropping = false;
    const files = await filesFromDrop(e.dataTransfer);
    if (!files.length) return;
    app.mode = 'prepare';
    app.droppedFiles = files;
  }
  const devices = $derived(app.live?.devices ?? 0);
  const onAir = $derived(app.live?.live.itemTitle);
</script>

<svelte:window ondragenter={onDragEnter} ondragleave={onDragLeave} ondragover={(e) => hasFiles(e) && e.preventDefault()} ondrop={onDrop} />

{#if dropping}
  <div class="dropping" aria-live="polite"><div class="drop-msg">⇩ {app.t('importFiles.dropAnywhere')}</div></div>
{/if}

<div class="op">
  <header class="top">
    <div class="brand"><span class="logo"><Icon name="logo" size={22} /></span><span class="name">Hosanna Live</span></div>
    <div class="seg-ctl" role="tablist" aria-label="Mode">
      <button role="tab" aria-selected={app.mode === 'prepare'} onclick={() => (app.mode = 'prepare')}>{app.t('mode.prepare')}</button>
      <button role="tab" class="live" aria-selected={app.mode === 'live'} onclick={() => (app.mode = 'live')}>● {app.t('mode.live')}</button>
    </div>
    <div class="center">
      {#if app.mode === 'prepare' && onAir}
        <span class="onair"><span class="dot"></span>{app.t('mode.onScreen', { title: onAir })} · <span class="muted">{app.t('mode.prepareHint')}</span></span>
      {:else}
        <span class="plan muted">{app.live?.plan?.name ?? ''}</span>
      {/if}
    </div>
    <span class="status {app.status}" title={app.t(app.status === 'online' ? 'conn.online' : 'conn.offline')}></span>
    {#if app.role === 'admin'}
      <span class="devices" title={app.t('live.devices', { count: devices })}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="7" y="2" width="10" height="20" rx="2"></rect><line x1="11" y1="18" x2="13" y2="18"></line></svg>
        {devices}
      </span>
    {/if}
    <button class="icon-btn" onclick={() => app.setTheme(app.theme === 'dark' ? 'light' : 'dark')} aria-label={app.t('settings.theme')} title={app.t('settings.theme')}>{app.theme === 'dark' ? '☀' : '☾'}</button>
    <button class="icon-btn" onclick={() => (settingsOpen = true)} aria-label={app.t('common.settings')} title={app.t('common.settings')}><Icon name="settings" /></button>
  </header>

  {#if app.status === 'offline'}
    <div class="banner">{app.t('conn.offline')}</div>
  {/if}

  <div class="body">
    {#if app.mode === 'live'}<LiveMode />{:else}<PrepareMode />{/if}
  </div>
</div>

{#if settingsOpen}
  <div class="scrim" role="presentation" onclick={() => (settingsOpen = false)}></div>
  <aside class="drawer" aria-label={app.t('common.settings')}>
    <div class="drawer-head">
      <h2>{app.t('common.settings')}</h2>
      <button class="icon-btn" onclick={() => (settingsOpen = false)} aria-label={app.t('common.close')}><Icon name="close" /></button>
    </div>
    <SettingsPanel />
  </aside>
{/if}

<style>
  .op { height: 100%; display: flex; flex-direction: column; padding-top: env(safe-area-inset-top); }
  .top {
    flex: none;
    height: 60px;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 0 16px;
    background: var(--bg-2);
    border-bottom: 1px solid var(--line);
  }
  .brand { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 17px; white-space: nowrap; }
  .logo { color: var(--accent); font-size: 20px; }
  .center { flex: 1; min-width: 0; text-align: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
  .onair { display: inline-flex; align-items: center; gap: 8px; border: 1px solid var(--line); border-radius: 999px; padding: 6px 14px; background: var(--panel); max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--live); flex: none; }
  .status { width: 10px; height: 10px; border-radius: 50%; background: var(--muted); flex: none; }
  .status.online { background: var(--ok); }
  .status.offline, .status.unauthorized { background: var(--live); }
  .devices { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--muted); border: 1px solid var(--line); border-radius: 999px; padding: 5px 11px; }
  .devices svg { color: var(--ok); }
  .icon-btn { min-height: 40px; width: 40px; padding: 0; font-size: 18px; background: transparent; }
  .banner { background: #5a1d1d; color: #fff; padding: 8px 16px; font-size: 14px; }
  .body { flex: 1; min-height: 0; }
  .dropping { position: fixed; inset: 0; z-index: 60; background: rgba(10, 16, 30, 0.6); display: flex; align-items: center; justify-content: center; pointer-events: none; }
  .drop-msg { border: 3px dashed var(--accent); border-radius: 18px; padding: 34px 48px; font-size: 24px; font-weight: 700; color: #fff; background: rgba(0, 0, 0, 0.35); }
  .scrim { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.45); z-index: 40; }
  .drawer {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(460px, 100%);
    background: var(--bg);
    border-left: 1px solid var(--line);
    z-index: 41;
    overflow-y: auto;
    padding: calc(14px + env(safe-area-inset-top)) 16px calc(16px + env(safe-area-inset-bottom));
    box-shadow: -10px 0 30px rgba(0, 0, 0, 0.3);
  }
  .drawer-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
  .drawer-head h2 { margin: 0; font-size: 20px; }
  @media (max-width: 720px) {
    .name, .center { display: none; }
    .top { gap: 8px; padding: 0 10px; justify-content: space-between; }
  }
</style>
