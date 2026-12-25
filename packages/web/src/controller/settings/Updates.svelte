<script lang="ts">
  /**
   * Settings › Updates: which version this computer runs, what is new, and
   * moving to another version (newer or older) or staying on this one.
   */
  import { onMount } from 'svelte';
  import { app, api, ApiError, type AppRelease, type UpdateMode, type UpdateStatus } from '../store.svelte';
  import { hint } from '../shared/hint';
  import Icon from '../shared/Icon.svelte';

  const SHORT_LIST = 5;
  const STALE_MS = 10 * 60_000;

  let confirmBack = $state('');
  let confirmRestart = $state(false);
  let showAll = $state(false);

  const u = $derived(app.updates);
  const busy = $derived(!!u && u.phase !== 'idle');
  const newest = $derived(u?.releases.find((r) => r.version === u.newer) ?? null);
  const index = $derived(u ? u.releases.findIndex((r) => r.version === u.current) : -1);
  const listed = $derived(u ? (showAll ? u.releases : u.releases.slice(0, Math.max(SHORT_LIST, index + 1))) : []);
  const modes = $derived<UpdateMode[]>(u?.canInstall ? ['ask', 'auto', 'stay'] : ['ask', 'stay']);
  /** People are looking at a screen right now. */
  const onScreen = $derived(!!app.live?.live.itemTitle && (app.live?.outputs ?? []).some((o) => o.role === 'audience'));

  async function call(path: string, method: 'POST' | 'PUT', body?: unknown) {
    try {
      app.updates = await api<UpdateStatus>(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 401)) app.notify(app.t('common.error'));
      app.loadUpdates();
    }
  }

  const check = () => call('/api/updates/check', 'POST');
  const setMode = (mode: UpdateMode) => call('/api/updates', 'PUT', { mode });
  const cancel = () => call('/api/updates/cancel', 'POST');

  function install(version: string) {
    confirmBack = '';
    confirmRestart = false;
    call('/api/updates/install', 'POST', { version });
  }

  function restart() {
    if (onScreen && !confirmRestart) {
      confirmRestart = true;
      return;
    }
    confirmRestart = false;
    call('/api/updates/restart', 'POST');
  }

  onMount(() => {
    app.loadUpdates().then(() => {
      if (!app.updates?.checkedAt || Date.now() - app.updates.checkedAt > STALE_MS) check();
    });
    const t = setInterval(() => app.updates?.phase === 'downloading' && app.loadUpdates(), 1000);
    return () => clearInterval(t);
  });

  /** Releases come newest first, so anything below the running one is older. */
  const older = (r: AppRelease) => (index >= 0 ? u!.releases.indexOf(r) > index : !u!.newer);
  const date = (iso: string) => new Date(iso).toLocaleDateString(app.locale, { day: 'numeric', month: 'long', year: 'numeric' });
  const size = (n: number) => `${Math.round(n / 1e6)} MB`;
  const time = (ms: number) => new Date(ms).toLocaleString(app.locale, { dateStyle: 'medium', timeStyle: 'short' });
</script>

{#snippet notes(r: AppRelease)}
  <details>
    <summary>{app.t('updates.whatsNew')}</summary>
    <p class="notes">{r.notes || app.t('updates.noNotes')}</p>
    <a href={r.page} target="_blank" rel="noopener">{app.t('updates.onGithub')}</a>
  </details>
{/snippet}

{#if !u}
  <section class="card"><p class="muted small">{app.t('common.loading')}</p></section>
{:else}
  <section class="card">
    <div class="head">
      <div class="grow">
        <div class="muted small">{app.t('updates.youHave')}</div>
        <div class="version">Hosanna Live {u.current}</div>
        <div class="muted small" role="status">
          {#if u.checking}{app.t('updates.checking')}
          {:else if u.checkedAt}{u.newer ? '' : `${app.t('updates.upToDate')} `}{app.t('updates.checkedAt', { when: time(u.checkedAt) })}
          {:else}{app.t('updates.notChecked')}{/if}
        </div>
      </div>
      <button disabled={u.checking || busy} onclick={check} use:hint={app.t('updates.checkHint')}><Icon name="sync" size={16} />{app.t('updates.check')}</button>
    </div>

    {#if u.error}<p class="box bad" role="alert">{app.t(`updates.err.${u.error}`)}</p>{/if}

    {#if u.phase === 'downloading'}
      <div class="box">
        <div class="row">
          <strong class="grow">{app.t('updates.downloading', { version: u.target ?? '' })}</strong>
          <span class="muted small">{u.percent}%</span>
          <button onclick={cancel}>{app.t('common.cancel')}</button>
        </div>
        <progress max="100" value={u.percent} aria-label={app.t('updates.downloading', { version: u.target ?? '' })}></progress>
        <p class="muted small">{app.t('updates.keepWorking')}</p>
      </div>
    {:else if u.phase === 'ready'}
      <div class="box good">
        <strong>{app.t('updates.ready', { version: u.target ?? '' })}</strong>
        <p class="muted small">{app.t('updates.readyHelp')}</p>
        {#if confirmRestart}<p class="small warn" role="alert">{app.t('updates.onScreen')}</p>{/if}
        <div class="row end">
          <button onclick={cancel} use:hint={app.t('updates.keepHint')}>{app.t('updates.keep', { version: u.current })}</button>
          <button class="primary" onclick={restart} use:hint={app.t('updates.restartHint')}>{app.t(confirmRestart ? 'updates.restartAnyway' : 'updates.restart')}</button>
        </div>
      </div>
    {:else if u.phase === 'installing'}
      <div class="box good"><strong>{app.t('updates.installing', { version: u.target ?? '' })}</strong></div>
    {:else if newest}
      <div class="box good">
        <div class="row">
          <div class="grow">
            <strong>{app.t('updates.isOut', { version: newest.version })}</strong>
            {#if newest.test}<span class="pill">{app.t('updates.test')}</span>{/if}
            <div class="muted small">{date(newest.date)} · {size(newest.file.size)}</div>
          </div>
          {#if u.canInstall}
            <button class="primary" onclick={() => install(newest.version)} use:hint={app.t('updates.updateHint')}><Icon name="download" size={16} />{app.t('updates.update')}</button>
          {:else}
            <a class="btn primary" href={newest.file.url} target="_blank" rel="noopener"><Icon name="download" size={16} />{app.t('updates.download')}</a>
          {/if}
        </div>
        {@render notes(newest)}
      </div>
    {/if}
    {#if !u.canInstall}<p class="muted small after">{app.t('updates.manual')}</p>{/if}
  </section>

  <section class="card">
    <h3>{app.t('updates.modeTitle')}</h3>
    <div role="radiogroup" aria-label={app.t('updates.modeTitle')}>
      {#each modes as m (m)}
        <label class="mode" class:on={u.mode === m}>
          <input type="radio" name="update-mode" value={m} checked={u.mode === m} onchange={() => setMode(m)} />
          <span><strong>{app.t(`updates.mode.${m}`)}</strong><small class="muted">{app.t(`updates.mode.${m}Help`)}</small></span>
        </label>
      {/each}
    </div>
  </section>

  <section class="card">
    <h3>{app.t('updates.all')}</h3>
    <p class="muted small">{app.t('updates.allHelp')}</p>
    {#if listed.length === 0}<p class="muted small">{app.t('updates.none')}</p>{/if}
    <ul>
      {#each listed as r (r.version)}
        <li>
          <div class="row">
            <div class="grow">
              <strong>{r.version}</strong>
              {#if r.test}<span class="pill">{app.t('updates.test')}</span>{/if}
              <div class="muted small">{date(r.date)}</div>
            </div>
            {#if r.version === u.current}
              <span class="have"><Icon name="check" size={15} />{app.t('updates.have')}</span>
            {:else if !u.canInstall}
              <a class="btn" href={r.file.url} target="_blank" rel="noopener">{app.t('updates.download')}</a>
            {:else if older(r)}
              <button disabled={busy} onclick={() => (confirmBack = r.version)} use:hint={app.t('updates.goBackHint')}>{app.t('updates.goBack')}</button>
            {:else}
              <button disabled={busy} onclick={() => install(r.version)} use:hint={app.t('updates.updateHint')}>{app.t('updates.update')}</button>
            {/if}
          </div>
          {#if confirmBack === r.version}
            <div class="box">
              <strong>{app.t('updates.backTitle', { version: r.version })}</strong>
              <p class="small">{app.t('updates.backHelp')}</p>
              <div class="row end">
                <button onclick={() => (confirmBack = '')}>{app.t('common.cancel')}</button>
                <button class="primary" disabled={busy} onclick={() => install(r.version)}>{app.t('updates.goBack')}</button>
              </div>
            </div>
          {/if}
          {@render notes(r)}
        </li>
      {/each}
    </ul>
    {#if u.releases.length > listed.length}<button class="wide" onclick={() => (showAll = true)}>{app.t('updates.showAll')}</button>{/if}
    <label class="toggle">
      <span><strong>{app.t('updates.tests')}</strong><small class="muted">{app.t('updates.testsHelp')}</small></span>
      <input type="checkbox" checked={u.tests} onchange={(e) => call('/api/updates', 'PUT', { tests: (e.target as HTMLInputElement).checked })} />
    </label>
  </section>
{/if}

<style>
  h3 { margin: 0 0 8px; font-size: 16px; }
  p { margin: 6px 0; }
  .small { font-size: 13px; }
  .head { display: flex; align-items: center; gap: 12px; }
  .version { font-size: 20px; font-weight: 600; margin: 2px 0; }
  .box { margin-top: 12px; padding: 12px; border: 1px solid var(--line-2); border-radius: var(--radius); background: var(--bg-2); }
  .box.good { border-color: var(--accent); }
  .box.bad { border-color: var(--live); font-size: 13.5px; }
  .warn { font-weight: 600; }
  .after { margin: 12px 0 0; }
  .end { justify-content: flex-end; flex-wrap: wrap; margin-top: 10px; }
  progress { width: 100%; height: 8px; margin: 10px 0 4px; accent-color: var(--accent); }
  .pill { font-size: 11.5px; font-weight: 600; border: 1px solid var(--line-2); border-radius: 999px; padding: 1px 8px; margin-left: 6px; color: var(--muted); }
  .mode { display: flex; align-items: flex-start; gap: 10px; margin: 0 0 6px; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius); cursor: pointer; color: var(--text); }
  .mode.on { border-color: var(--accent); }
  .mode input { width: 18px; min-height: 18px; height: 18px; margin: 2px 0 0; flex: none; accent-color: var(--accent); }
  .mode span { display: flex; flex-direction: column; font-size: 14.5px; }
  .mode small { font-size: 13px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { padding: 10px 0; border-top: 1px solid var(--line); }
  .have { display: inline-flex; align-items: center; gap: 6px; font-size: 13.5px; font-weight: 600; color: var(--ok); }
  details { margin-top: 6px; font-size: 13px; }
  summary { cursor: pointer; color: var(--muted); width: fit-content; }
  .notes { white-space: pre-line; line-height: 1.5; }
  details a { color: var(--accent); }
  .btn { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 14px; border: 1px solid var(--line-2); border-radius: var(--radius); color: var(--text); text-decoration: none; font-weight: 500; }
  .btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-text); font-weight: 600; }
  .wide { width: 100%; margin: 4px 0 10px; }
  .toggle { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0; padding: 12px 0 0; border-top: 1px solid var(--line); color: var(--text); font-size: 15px; }
  .toggle span { display: flex; flex-direction: column; }
  .toggle small { font-size: 13px; }
  .toggle input { width: 46px; min-height: 26px; height: 26px; flex: none; accent-color: var(--accent); }
</style>
