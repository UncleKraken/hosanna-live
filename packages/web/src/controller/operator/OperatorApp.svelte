<script lang="ts">
  import { mediaQueue } from '../shared/mediaQueue.svelte';
  /**
   * The church computer's control screen. Top bar (mode, what is connected),
   * the labelled rail, Prepare or Live, and a status bar that always says
   * which screen shows what.
   */
  import { onMount } from 'svelte';
  import { app, api } from '../store.svelte';
  import LiveMode from './LiveMode.svelte';
  import PrepareMode from './PrepareMode.svelte';
  import PlannerPage from '../planner/PlannerPage.svelte';
  import Rail from './Rail.svelte';
  import SettingsPage from '../settings/SettingsPage.svelte';
  import Welcome from './Welcome.svelte';
  import Icon from '../shared/Icon.svelte';
  import { hint } from '../shared/hint';
  import { filesFromDrop } from '../importFiles';

  let dropping = $state(false);
  let dragDepth = 0;
  let pairing = $state<{ url: string; pin: string } | null>(null);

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
    // Pictures, videos and music go to the media library; everything else is imported.
    const rest = mediaQueue.add(files);
    if (!rest.length) {
      app.panel = 'media';
      return;
    }
    app.panel = 'import';
    app.droppedFiles = rest;
  }

  const isAdmin = $derived(app.role === 'admin');
  const devices = $derived(app.live?.devices ?? 0);
  const outputs = $derived(app.live?.outputs ?? []);
  const audience = $derived(outputs.find((o) => o.role === 'audience'));
  const stage = $derived(outputs.find((o) => o.role === 'stage'));
  const onAir = $derived(app.live?.live.itemTitle);

  $effect(() => {
    if (app.role === 'admin' && !app.setup) app.loadSetup();
  });

  $effect(() => {
    if (app.role === 'admin' && !app.updates) app.loadUpdates();
  });

  onMount(() => {
    // Help › Updates and versions in the desktop app's menu.
    const open = () => app.openSettings('updates');
    window.addEventListener('hosanna:updates', open);
    if (app.role === 'admin' || app.token) {
      api<{ url: string; pin: string }>('/api/pairing').then((p) => (pairing = p)).catch(() => {});
    }
    return () => window.removeEventListener('hosanna:updates', open);
  });
</script>

<svelte:window ondragenter={onDragEnter} ondragleave={onDragLeave} ondragover={(e) => hasFiles(e) && e.preventDefault()} ondrop={onDrop} />

{#if dropping}
  <div class="dropping" aria-live="polite"><div class="drop-msg"><Icon name="upload" size={28} />{app.t('importFiles.dropAnywhere')}</div></div>
{/if}

{#if isAdmin && app.setup && !app.setup.done}
  <Welcome />
{:else}
<div class="op">
  <header class="top">
    <div class="brand"><span class="logo"><Icon name="logo" size={22} /></span><span class="name">Hosanna Live</span></div>
    <div class="seg-ctl" role="tablist" aria-label={app.t('mode.label')}>
      <button role="tab" aria-selected={app.mode === 'plan'} onclick={() => (app.mode = 'plan')} use:hint={{ title: app.t('mode.plan'), text: app.t('mode.planTip') }}><span class="step">1</span>{app.t('mode.plan')}</button>
      <button role="tab" aria-selected={app.mode === 'prepare'} onclick={() => (app.mode = 'prepare')} use:hint={{ title: app.t('mode.prepare'), text: app.t('mode.prepareTip') }}><span class="step">2</span>{app.t('mode.prepare')}</button>
      <button role="tab" class="live" aria-selected={app.mode === 'live'} onclick={() => { app.mode = 'live'; app.panel = 'service'; }} use:hint={{ title: app.t('mode.live'), text: app.t('mode.liveTip') }}><span class="step">3</span><span class="rec"></span>{app.t('mode.live')}</button>
    </div>
    <div class="center">
      {#if app.mode !== 'live' && onAir}
        <span class="onair"><span class="dot"></span>{app.t('mode.onScreen', { title: onAir })} · <span class="muted">{app.t('mode.prepareHint')}</span></span>
      {:else}
        <span class="plan muted">{#if app.live?.plan?.name}<strong>{app.live.plan.name}</strong>{" · "}{/if}{app.t(`mode.${app.mode}Caption`)}</span>
      {/if}
    </div>
    <div class="chips">
      {#if app.updateNews && app.mode !== 'live'}
        <!-- Not in Live: nothing about updates while a service runs. -->
        <button class="chip update" onclick={() => app.openSettings('updates')} use:hint={app.t(app.updateNews === 'ready' ? 'updates.chipReadyHint' : 'updates.chipHint', { version: (app.updateNews === 'ready' ? app.updates?.target : app.updates?.newer) ?? '' })}>
          <Icon name="download" size={15} />{app.t(app.updateNews === 'ready' ? 'updates.chipReady' : 'updates.chip')}
        </button>
      {/if}
      <button class="chip practice" class:on={app.live?.practice} aria-pressed={!!app.live?.practice} onclick={() => app.send({ type: 'practice.set' })} use:hint={{ title: app.t('practice.toggle'), text: app.t('practice.hint') }}>
        <Icon name="music" size={15} />{app.t('practice.toggle')}
      </button>
      <button class="chip" class:off={!audience} onclick={() => app.openSettings('screens')} use:hint={audience ? app.t('top.audienceOn', { w: audience.width, h: audience.height }) : app.t('top.audienceOff')}>
        <span class="led"></span>{app.t('top.audience')}
      </button>
      {#if stage}
        <button class="chip" onclick={() => app.openSettings('screens')} use:hint={app.t('top.stageOn')}><span class="led"></span>{app.t('top.stage')}</button>
      {/if}
      {#if isAdmin}
        <button class="chip" onclick={() => app.openSettings('phones')} use:hint={app.t('top.devicesHint', { count: devices })}>
          <Icon name="phone" size={15} />{devices}
        </button>
      {/if}
    </div>
    <span class="status {app.status}" use:hint={app.t(app.status === 'online' ? 'conn.online' : 'conn.offline')}></span>
    <button class="icon-btn" onclick={() => app.send({ type: 'history.undo' })} use:hint={{ text: app.t('live.undoHint'), key: 'Ctrl+Z' }}><Icon name="undo" /></button>
    <button class="icon-btn" onclick={() => app.openSettings()} use:hint={app.t('top.settingsHint')}><Icon name="settings" /></button>
  </header>

  {#if app.live?.practice}
    <div class="banner practice-banner" role="status">
      <span>{app.t('practice.banner')}</span>
      <button onclick={() => app.send({ type: 'practice.set', on: false })}>{app.t('practice.end')}</button>
    </div>
  {/if}
  {#if app.status === 'offline'}
    <div class="banner">{app.t('conn.offline')}</div>
  {/if}

  <div class="body">
    {#if app.mode === 'plan'}
      <div class="mode"><PlannerPage /></div>
    {:else}
      <Rail />
      <div class="mode">
        {#if app.mode === 'live'}<LiveMode />{:else}<PrepareMode />{/if}
      </div>
    {/if}
  </div>

  <footer class="statusbar">
    <span>{audience ? app.t('top.statusAudience', { w: audience.width, h: audience.height }) : app.t('top.statusNoAudience')}</span>
    {#if stage}<span>{app.t('top.statusStage')}</span>{/if}
    <span class="grow"></span>
    {#if pairing}<span>{app.t('top.statusPhones', { url: pairing.url.replace(/^https?:\/\//, ''), pin: pairing.pin })}</span>{/if}
  </footer>
</div>
{/if}

{#if app.settingsOpen}
  <SettingsPage />
{/if}

<style>
  .op { height: 100%; display: flex; flex-direction: column; padding-top: env(safe-area-inset-top); }
  .top {
    flex: none;
    height: 50px;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 12px;
    background: var(--bg-2);
    border-bottom: 1px solid var(--line);
  }
  .brand { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14px; white-space: nowrap; }
  .logo { color: var(--accent); display: flex; }
  .step { display: inline-grid; place-items: center; width: 17px; height: 17px; border-radius: 50%; font-size: 10.5px; font-weight: 700; background: var(--panel-2); color: var(--muted); margin-right: 2px; }
  .seg-ctl button[aria-selected='true'] .step { background: rgba(255, 255, 255, 0.22); color: inherit; }
  .plan strong { color: var(--text); font-weight: 600; }
  .rec { width: 7px; height: 7px; border-radius: 50%; background: var(--live); }
  .seg-ctl button.live[aria-selected='true'] .rec { background: #fff; }
  .center { flex: 1; min-width: 0; text-align: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
  .onair { display: inline-flex; align-items: center; gap: 8px; border: 1px solid var(--line); border-radius: 999px; padding: 4px 12px; background: var(--panel); max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--live); flex: none; }
  .chips { display: flex; gap: 6px; }
  .chip { min-height: 30px; padding: 0 10px; font-size: 12px; font-weight: 500; background: transparent; gap: 6px; }
  .led { width: 7px; height: 7px; border-radius: 50%; background: var(--ok); }
  .chip.off .led { background: var(--muted); }
  .chip :global(.icon) { color: var(--muted); }
  .status { width: 9px; height: 9px; border-radius: 50%; background: var(--muted); flex: none; }
  .status.online { background: var(--ok); }
  .status.offline, .status.unauthorized { background: var(--live); }
  .icon-btn { min-height: 34px; width: 34px; padding: 0; background: transparent; border-color: transparent; color: var(--muted); }
  .icon-btn:hover { color: var(--text); background: var(--panel-2); }
  .chip.update { border-color: var(--accent); color: var(--text); }
  .chip.update :global(.icon) { color: var(--accent); }
  .chip.practice.on { background: #f5b83d; border-color: #f5b83d; color: #1b1400; }
  .chip.practice.on :global(.icon) { color: #1b1400; }
  .practice-banner { background: #3a2a05 !important; display: flex; align-items: center; gap: 14px; border-bottom: 1px solid #f5b83d; }
  .practice-banner button { min-height: 28px; padding: 0 12px; font-size: 12.5px; background: #f5b83d; color: #1b1400; border-color: #f5b83d; font-weight: 600; }
  .banner { background: #5a1d1d; color: #fff; padding: 8px 16px; font-size: 13px; }
  .body { flex: 1; min-height: 0; display: flex; }
  .mode { flex: 1; min-width: 0; min-height: 0; }
  .statusbar { flex: none; height: 26px; display: flex; align-items: center; gap: 18px; padding: 0 12px; font-size: 11.5px; color: var(--muted); background: var(--bg); border-top: 1px solid var(--line); white-space: nowrap; overflow: hidden; }
  .grow { flex: 1; }
  .dropping { position: fixed; inset: 0; z-index: 60; background: rgba(10, 16, 30, 0.6); display: flex; align-items: center; justify-content: center; pointer-events: none; }
  .drop-msg { display: flex; align-items: center; gap: 14px; border: 2px dashed var(--accent); border-radius: 14px; padding: 30px 44px; font-size: 22px; font-weight: 600; color: #fff; background: rgba(0, 0, 0, 0.4); }
  @media (max-width: 860px) {
    .name, .center, .chips, .statusbar { display: none; }
    .top { gap: 8px; padding: 0 10px; justify-content: space-between; }
    .body { flex-direction: column; }
  }
</style>
