<script lang="ts">
  /**
   * Settings › Backup and sync: keep the library the same on the church
   * computer and at home (through a Google Drive / OneDrive / Dropbox folder),
   * save or restore one backup file, and automatic backups.
   */
  import { onMount } from 'svelte';
  import { app, api, apiRaw, ApiError } from '../store.svelte';
  import { hint } from '../shared/hint';
  import Icon from '../shared/Icon.svelte';

  type Conflict = { kind: string; title: string; copyTitle?: string; winner: 'here' | 'there' };
  type SyncResult = { at: string; pulled: number; pushed: number; removedHere: number; removedThere: number; mediaIn: number; mediaOut: number; conflicts: Conflict[] };
  type SyncInfo = {
    configured: boolean;
    folder: string;
    root: string;
    auto: boolean;
    name: string;
    running: boolean;
    lastSync: string | null;
    lastResult: SyncResult | null;
    error: { code: string; count?: number; message?: string } | null;
    computers: Array<{ name: string; lastSync: string; thisComputer: boolean }>;
    suggestions: Array<{ name: string; path: string }>;
    canDialog: boolean;
  };
  type Counts = { songs: number; plans: number; presentations: number; media: number; bibles: number };
  type BackupFile = { name: string; size: number; createdAt: string; kind: 'auto' | 'manual' | 'before-restore'; counts?: Counts; computer?: string };
  type BackupInfo = {
    settings: { auto: boolean; everyHours: number; keep: number; folder: string };
    dir: string;
    folderMissing: boolean;
    files: BackupFile[];
    lastError: string | null;
    canDialog: boolean;
    canOpenFolder: boolean;
  };
  type Restored = { added: number; updated: number; removed: number; safetyBackup?: string };
  type Mode = 'merge' | 'replace';
  const MODES: Mode[] = ['merge', 'replace'];

  let sync = $state<SyncInfo | null>(null);
  let backup = $state<BackupInfo | null>(null);
  let typedFolder = $state('');
  let videos = $state(true);
  let busy = $state<'' | 'sync' | 'save' | 'restore'>('');
  let notice = $state<{ text: string; bad?: boolean } | null>(null);
  /** Restore in progress: which backup (a listed file name, or "file" for one picked from disk) and how. */
  let restoring = $state<{ source: string; mode: Mode } | null>(null);
  let confirmDelete = $state('');
  let fileInput = $state<HTMLInputElement>();

  const loadSync = async () => (sync = await api<SyncInfo>('/api/sync').catch(() => sync));
  const loadBackup = async () => (backup = await api<BackupInfo>('/api/backup').catch(() => backup));

  onMount(() => {
    loadSync();
    loadBackup();
    const t = setInterval(loadSync, 5000);
    return () => clearInterval(t);
  });

  function errText(prefix: 'sync' | 'backup', err: unknown): string {
    if (err instanceof ApiError) {
      const key = `${prefix}.err.${err.code}`;
      const msg = app.t(key, { count: (err.data as { count?: number })?.count ?? 0, message: (err.data as { message?: string })?.message ?? '' });
      if (msg !== key) return msg;
    }
    return app.t('common.error');
  }

  function ago(iso: string | null): string {
    if (!iso) return '';
    const s = Math.round((Date.parse(iso) - Date.now()) / 1000);
    const rtf = new Intl.RelativeTimeFormat(app.locale, { numeric: 'auto' });
    if (Math.abs(s) < 60) return rtf.format(Math.min(0, s), 'second');
    if (Math.abs(s) < 3600) return rtf.format(Math.round(s / 60), 'minute');
    if (Math.abs(s) < 86400) return rtf.format(Math.round(s / 3600), 'hour');
    return rtf.format(Math.round(s / 86400), 'day');
  }
  const when = (iso: string) => new Date(iso).toLocaleString(app.locale, { dateStyle: 'medium', timeStyle: 'short' });
  const size = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

  // ---- sync -----------------------------------------------------------------

  async function useFolder(folder: string) {
    busy = 'sync';
    notice = null;
    try {
      sync = await api<SyncInfo>('/api/sync', { method: 'PUT', body: JSON.stringify({ folder }) });
      typedFolder = '';
    } catch (err) {
      notice = { text: errText('sync', err), bad: true };
    } finally {
      busy = '';
    }
  }

  async function pickSyncFolder() {
    busy = 'sync';
    try {
      sync = await api<SyncInfo>('/api/sync/pick-folder', { method: 'POST' });
    } finally {
      busy = '';
    }
  }

  async function syncNow(force = false) {
    busy = 'sync';
    try {
      sync = await api<SyncInfo>('/api/sync/now', { method: 'POST', body: JSON.stringify({ force }) });
    } catch (err) {
      const status = (err instanceof ApiError && (err.data as { status?: SyncInfo })?.status) || null;
      if (status) sync = status;
      else notice = { text: errText('sync', err), bad: true };
    } finally {
      busy = '';
    }
  }

  async function setSync(patch: { auto?: boolean; name?: string; folder?: string }) {
    sync = await api<SyncInfo>('/api/sync', { method: 'PUT', body: JSON.stringify(patch) });
  }

  // ---- backup file ------------------------------------------------------------

  async function download(name: string) {
    const res = await apiRaw(`/api/backup/files/${encodeURIComponent(name)}`);
    if (!res.ok) throw new ApiError(res.status, 'not-found');
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function saveBackup() {
    busy = 'save';
    notice = { text: app.t('backup.saving') };
    try {
      if (backup?.canDialog) {
        const r = await api<{ path?: string; cancelled?: boolean }>('/api/backup/save-as', {
          method: 'POST',
          body: JSON.stringify({ videos, title: app.t('backup.save').replace('…', '') }),
        });
        notice = r.path ? { text: app.t('backup.saved', { path: r.path }) } : null;
      } else {
        const made = await api<{ name: string }>('/api/backup/create', { method: 'POST', body: JSON.stringify({ videos }) });
        await download(made.name);
        notice = { text: app.t('backup.saved', { path: made.name }) };
      }
    } catch (err) {
      notice = { text: errText('backup', err), bad: true };
    } finally {
      busy = '';
      loadBackup();
    }
  }

  function done(r: Restored) {
    notice = {
      text: `${app.t('backup.restored', { added: r.added, updated: r.updated, removed: r.removed })} ${r.safetyBackup ? app.t('backup.restoredSafety', { name: r.safetyBackup }) : ''}`,
    };
    restoring = null;
    loadBackup();
  }

  async function runRestore() {
    if (!restoring) return;
    const { source, mode } = restoring;
    if (source === 'file' && !backup?.canDialog) {
      fileInput?.click();
      return;
    }
    busy = 'restore';
    notice = { text: app.t('backup.restoring') };
    try {
      const r =
        source === 'file'
          ? await api<Restored & { cancelled?: boolean }>('/api/backup/restore-dialog', {
              method: 'POST',
              body: JSON.stringify({ mode, title: app.t('backup.chooseFile') }),
            })
          : await api<Restored>(`/api/backup/files/${encodeURIComponent(source)}/restore`, { method: 'POST', body: JSON.stringify({ mode }) });
      if ('cancelled' in r && r.cancelled) notice = null;
      else done(r);
    } catch (err) {
      notice = { text: errText('backup', err), bad: true };
    } finally {
      busy = '';
    }
  }

  async function uploadPicked(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    (e.target as HTMLInputElement).value = '';
    if (!file || !restoring) return;
    busy = 'restore';
    notice = { text: app.t('backup.restoring') };
    try {
      const res = await apiRaw(`/api/backup/restore-upload?mode=${restoring.mode}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-hosanna-backup' },
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? 'error', data);
      done(data as Restored);
    } catch (err) {
      notice = { text: errText('backup', err), bad: true };
    } finally {
      busy = '';
    }
  }

  // ---- automatic backups -------------------------------------------------------

  async function setBackup(patch: Partial<BackupInfo['settings']>) {
    try {
      await api('/api/backup/settings', { method: 'PUT', body: JSON.stringify(patch) });
    } catch (err) {
      notice = { text: errText('backup', err), bad: true };
    }
    loadBackup();
  }

  async function pickBackupFolder() {
    await api('/api/backup/pick-folder', { method: 'POST' }).catch(() => {});
    loadBackup();
  }

  async function backupNow() {
    busy = 'save';
    try {
      await api('/api/backup/create', { method: 'POST', body: JSON.stringify({ videos: false }) });
    } catch (err) {
      notice = { text: errText('backup', err), bad: true };
    } finally {
      busy = '';
      loadBackup();
    }
  }

  async function remove(name: string) {
    if (confirmDelete !== name) {
      confirmDelete = name;
      return;
    }
    confirmDelete = '';
    await api(`/api/backup/files/${encodeURIComponent(name)}`, { method: 'DELETE' }).catch(() => {});
    loadBackup();
  }

  const syncState = $derived(
    !sync ? '' : busy === 'sync' || sync.running ? 'running' : sync.error ? 'error' : sync.lastSync ? 'ok' : 'never',
  );
</script>

{#snippet restoreChooser()}
  <div class="chooser" role="group" aria-label={app.t('backup.modeTitle')}>
    <strong>{app.t('backup.modeTitle')}</strong>
    {#each MODES as m (m)}
      <label class="mode" class:on={restoring?.mode === m}>
        <input type="radio" name="restore-mode" value={m} checked={restoring?.mode === m} onchange={() => restoring && (restoring.mode = m)} />
        <span><strong>{app.t(`backup.mode.${m}`)}</strong><small class="muted">{app.t(`backup.mode.${m}Help`)}</small></span>
      </label>
    {/each}
    <p class="muted small">{app.t('backup.safetyNote')}</p>
    <div class="row end">
      <button onclick={() => (restoring = null)}>{app.t('common.cancel')}</button>
      <button class="primary" class:danger={restoring?.mode === 'replace'} disabled={!!busy} onclick={runRestore}>
        {restoring?.source === 'file' ? app.t('backup.chooseFile') : app.t('backup.restoreThis')}
      </button>
    </div>
  </div>
{/snippet}

{#if notice}
  <div class="notice" class:bad={notice.bad} role="status">
    <span class="grow">{notice.text}</span>
    <button class="icon" onclick={() => (notice = null)} aria-label={app.t('common.close')}><Icon name="close" size={14} /></button>
  </div>
{/if}

<!-- ---- Sync between computers ---- -->
<section class="card">
  <div class="head">
    <h3><Icon name="cloud" size={18} />{app.t('sync.title')}</h3>
    {#if sync?.configured}
      <span class="pill {syncState}">
        <span class="dot"></span>
        {app.t(`sync.status.${syncState}`)}
      </span>
    {/if}
  </div>

  {#if !sync}
    <p class="muted small">{app.t('common.loading')}</p>
  {:else if !sync.configured}
    <p class="muted small">{app.t('sync.intro')}</p>
    {#if sync.suggestions.length}
      <div class="suggest">
        {#each sync.suggestions as s (s.path)}
          <button class="big" disabled={!!busy} onclick={() => useFolder(s.path)} use:hint={app.t('sync.useFolderHint', { path: s.path })}>
            <Icon name="cloud" size={20} />
            <span><strong>{app.t('sync.useFolder', { name: s.name })}</strong><small class="muted">{s.path}</small></span>
          </button>
        {/each}
      </div>
    {:else}
      <p class="muted small">{app.t('sync.noCloud')}</p>
    {/if}
    {#if sync.canDialog}
      <button class="wide" disabled={!!busy} onclick={pickSyncFolder} use:hint={app.t('sync.chooseFolderHint')}><Icon name="folder" size={16} />{app.t('sync.chooseFolder')}</button>
    {:else}
      <div class="field col">
        <label class="lbl" for="sync-path">{app.t('sync.pathLabel')}</label>
        <div class="row">
          <input id="sync-path" class="grow" bind:value={typedFolder} placeholder={app.t('sync.pathPlaceholder')} />
          <button class="primary" disabled={!typedFolder.trim() || !!busy} onclick={() => useFolder(typedFolder)}>{app.t('sync.useThis')}</button>
        </div>
      </div>
    {/if}
  {:else}
    {#if sync.error}
      <div class="warn">
        <p>{app.t(`sync.err.${sync.error.code}`, { count: sync.error.count ?? 0, message: sync.error.message ?? '' })}</p>
        {#if sync.error.code === 'mass-delete'}
          <button class="danger on" onclick={() => syncNow(true)} use:hint={app.t('sync.forceDeleteHint')}>{app.t('sync.forceDelete')}</button>
        {/if}
      </div>
    {/if}
    <div class="status">
      <div class="grow">
        <div class="small">{sync.lastSync ? app.t('sync.lastSync', { when: ago(sync.lastSync) }) : app.t('sync.status.never')}</div>
        {#if sync.lastResult}
          <div class="muted small">{app.t('sync.result', { pulled: sync.lastResult.pulled + sync.lastResult.removedHere, pushed: sync.lastResult.pushed + sync.lastResult.removedThere })}</div>
        {/if}
        <code class="path">{sync.root}</code>
      </div>
      <button class="primary" disabled={!!busy || sync.running} onclick={() => syncNow()} use:hint={app.t('sync.nowHint')}><Icon name="sync" size={16} />{app.t('sync.now')}</button>
    </div>

    {#if sync.lastResult?.conflicts.length}
      <div class="conflicts">
        <strong class="small">{app.t('sync.conflictsTitle')}</strong>
        <ul>
          {#each sync.lastResult.conflicts as c, i (i)}
            <li class="small">{c.copyTitle ? app.t('sync.conflict', { title: c.title, copy: c.copyTitle }) : app.t('sync.conflictSetting', { title: c.title })}</li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if sync.computers.length}
      <div class="field col">
        <span class="lbl">{app.t('sync.computers')}</span>
        <ul class="computers">
          {#each sync.computers as c (c.name + c.lastSync)}
            <li><Icon name="monitor" size={15} /><span class="grow">{c.name}{#if c.thisComputer} <span class="muted">· {app.t('sync.thisComputer')}</span>{/if}</span><small class="muted">{ago(c.lastSync)}</small></li>
          {/each}
        </ul>
      </div>
    {/if}

    <label class="toggle">
      <span><strong>{app.t('sync.auto')}</strong><small class="muted">{app.t('sync.autoHelp')}</small></span>
      <input type="checkbox" checked={sync.auto} onchange={(e) => setSync({ auto: (e.target as HTMLInputElement).checked })} />
    </label>
    <div class="field">
      <label class="lbl" for="sync-name">{app.t('sync.name')}</label>
      <input id="sync-name" value={sync.name} onchange={(e) => setSync({ name: (e.target as HTMLInputElement).value })} use:hint={app.t('sync.nameHint')} />
    </div>
    <div class="row end">
      {#if sync.canDialog}
        <button onclick={() => api('/api/sync/open-folder', { method: 'POST' })} use:hint={app.t('sync.openHint')}><Icon name="folder" size={16} />{app.t('sync.open')}</button>
      {/if}
      <button onclick={() => setSync({ folder: '' })} use:hint={app.t('sync.stopHint')}>{app.t('sync.stop')}</button>
    </div>
  {/if}
</section>

<!-- ---- Backup file ---- -->
<section class="card">
  <h3><Icon name="download" size={18} />{app.t('backup.fileTitle')}</h3>
  <p class="muted small">{app.t('backup.fileIntro')}</p>
  <div class="two">
    <button class="big" disabled={!!busy} onclick={saveBackup} use:hint={backup?.canDialog ? app.t('backup.saveHint') : app.t('backup.downloadHint')}>
      <Icon name="download" size={20} /><strong>{backup?.canDialog ? app.t('backup.save') : app.t('backup.download')}</strong>
    </button>
    <button class="big" disabled={!!busy} onclick={() => (restoring = { source: 'file', mode: 'merge' })} use:hint={app.t('backup.restoreHint')}>
      <Icon name="upload" size={20} /><strong>{app.t('backup.restore')}</strong>
    </button>
  </div>
  <label class="toggle">
    <span><strong>{app.t('backup.videos')}</strong><small class="muted">{app.t('backup.videosHelp')}</small></span>
    <input type="checkbox" bind:checked={videos} />
  </label>
  {#if restoring?.source === 'file'}{@render restoreChooser()}{/if}
  <input bind:this={fileInput} type="file" accept=".hosanna,application/zip" hidden onchange={uploadPicked} />
</section>

<!-- ---- Automatic backups ---- -->
<section class="card">
  <h3><Icon name="timer" size={18} />{app.t('backup.autoTitle')}</h3>
  {#if !backup}
    <p class="muted small">{app.t('common.loading')}</p>
  {:else}
    <label class="toggle first">
      <span><strong>{app.t('backup.auto')}</strong><small class="muted">{app.t('backup.autoHelp')}</small></span>
      <input type="checkbox" checked={backup.settings.auto} onchange={(e) => setBackup({ auto: (e.target as HTMLInputElement).checked })} />
    </label>
    {#if backup.settings.auto}
      <div class="field">
        <label class="lbl" for="bk-every">{app.t('backup.every')}</label>
        <select id="bk-every" value={backup.settings.everyHours} onchange={(e) => setBackup({ everyHours: Number((e.target as HTMLSelectElement).value) })}>
          {#each [6, 24, 168] as h (h)}<option value={h}>{app.t(`backup.every.${h}`)}</option>{/each}
          {#if ![6, 24, 168].includes(backup.settings.everyHours)}<option value={backup.settings.everyHours}>{backup.settings.everyHours} h</option>{/if}
        </select>
      </div>
      <div class="field">
        <label class="lbl" for="bk-keep">{app.t('backup.keep')}</label>
        <select id="bk-keep" value={backup.settings.keep} onchange={(e) => setBackup({ keep: Number((e.target as HTMLSelectElement).value) })}>
          {#each [5, 10, 20, 50] as n (n)}<option value={n}>{app.t('backup.keepN', { n })}</option>{/each}
          {#if ![5, 10, 20, 50].includes(backup.settings.keep)}<option value={backup.settings.keep}>{app.t('backup.keepN', { n: backup.settings.keep })}</option>{/if}
        </select>
      </div>
    {/if}
    <div class="field col">
      <span class="lbl">{app.t('backup.where')}</span>
      <div class="row">
        <code class="path grow">{backup.dir}</code>
        {#if backup.canDialog}
          <button onclick={pickBackupFolder} use:hint={app.t('backup.changeHint')}>{app.t('backup.change')}</button>
        {/if}
        {#if backup.canOpenFolder}
          <button class="icon" onclick={() => api('/api/backup/open-folder', { method: 'POST' })} use:hint={app.t('sync.open')} aria-label={app.t('sync.open')}><Icon name="folder" size={16} /></button>
        {/if}
      </div>
      {#if backup.folderMissing}<p class="warn small">{app.t('backup.folderMissing')}</p>{/if}
      {#if backup.settings.folder}
        <button class="link" onclick={() => setBackup({ folder: '' })}>{app.t('backup.useDefault')}</button>
      {/if}
    </div>

    <div class="list-head">
      <strong>{app.t('backup.list')}</strong>
      <button disabled={!!busy} onclick={backupNow} use:hint={app.t('backup.backupNowHint')}><Icon name="plus" size={15} />{app.t('backup.backupNow')}</button>
    </div>
    {#if !backup.files.length}
      <p class="muted small">{app.t('backup.none')}</p>
    {/if}
    <ul class="files">
      {#each backup.files as f (f.name)}
        <li>
          <div class="grow">
            <div><strong>{when(f.createdAt)}</strong> <span class="badge {f.kind}">{app.t(`backup.kind.${f.kind}`)}</span></div>
            <small class="muted">
              {#if f.counts}{app.t('backup.counts', f.counts)} · {/if}{size(f.size)}{#if f.computer} · {app.t('backup.from', { computer: f.computer })}{/if}
            </small>
          </div>
          <button disabled={!!busy} onclick={() => (restoring = { source: f.name, mode: 'merge' })} use:hint={app.t('backup.restoreItemHint')}>{app.t('backup.restoreShort')}</button>
          <button class="icon" onclick={() => download(f.name)} use:hint={app.t('backup.downloadItemHint')} aria-label={app.t('backup.downloadItemHint')}><Icon name="download" size={16} /></button>
          <button class="icon" class:danger={confirmDelete === f.name} class:on={confirmDelete === f.name} onclick={() => remove(f.name)} use:hint={confirmDelete === f.name ? app.t('backup.deleteConfirm') : app.t('backup.deleteHint')} aria-label={app.t('backup.delete')}><Icon name="trash" size={16} /></button>
        </li>
        {#if restoring?.source === f.name}<li class="inline">{@render restoreChooser()}</li>{/if}
      {/each}
    </ul>
  {/if}
</section>

<style>
  .card { display: flex; flex-direction: column; gap: 10px; }
  h3 { margin: 0; font-size: 16px; display: flex; align-items: center; gap: 8px; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .small { font-size: 13px; margin: 0; }
  p.small { line-height: 1.45; }
  .row { display: flex; gap: 8px; align-items: center; }
  .row.end { justify-content: flex-end; flex-wrap: wrap; }
  .grow { flex: 1; min-width: 0; }
  .wide { width: 100%; }
  .field { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .field.col { flex-direction: column; align-items: stretch; gap: 6px; }
  .lbl { margin: 0; font-size: 14px; color: var(--muted); }
  .field select, .field > input { max-width: 55%; }
  .toggle { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0; padding: 10px 0 0; border-top: 1px solid var(--line); color: var(--text); font-size: 15px; }
  .toggle.first { border-top: 0; padding-top: 0; }
  .toggle span { display: flex; flex-direction: column; }
  .toggle small { font-size: 13px; }
  .toggle input { width: 46px; min-height: 26px; height: 26px; flex: none; accent-color: var(--accent); }
  .suggest { display: grid; gap: 8px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  button.big { min-height: 56px; justify-content: flex-start; gap: 12px; padding: 10px 14px; text-align: left; }
  button.big span { display: flex; flex-direction: column; min-width: 0; }
  button.big small { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button.icon { min-width: 36px; padding: 0 8px; }
  button.link { align-self: flex-start; border: 0; background: none; color: var(--accent); padding: 0; min-height: 0; font-size: 13px; }
  .path { font-size: 12.5px; color: var(--muted); word-break: break-all; display: block; }
  .status { display: flex; align-items: center; gap: 12px; padding: 12px; border-radius: 10px; background: var(--bg); border: 1px solid var(--line); }
  .pill { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 600; padding: 3px 10px; border-radius: 999px; background: var(--panel-2); color: var(--muted); }
  .pill .dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; }
  .pill.ok { color: var(--ok); }
  .pill.running { color: var(--accent); }
  .pill.running .dot { animation: pulse 1s ease-in-out infinite; }
  .pill.error { color: var(--live); }
  @keyframes pulse { 50% { opacity: 0.3; } }
  .warn { padding: 10px 12px; border-radius: 10px; border: 1px solid var(--live); background: color-mix(in srgb, var(--live) 10%, transparent); display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
  .warn p { margin: 0; font-size: 13.5px; }
  p.warn { font-size: 13px; }
  .conflicts ul { margin: 6px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; }
  .computers { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .computers li { display: flex; align-items: center; gap: 8px; font-size: 14px; }
  .chooser { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 10px; border: 1px solid var(--accent); background: var(--bg); }
  .mode { display: flex; gap: 10px; align-items: flex-start; padding: 10px; border-radius: 8px; border: 1px solid var(--line); cursor: pointer; margin: 0; color: var(--text); }
  .mode.on { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
  .mode input { margin-top: 3px; accent-color: var(--accent); width: auto; min-height: 0; }
  .mode span { display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
  .mode small { font-size: 12.5px; }
  button.primary.danger { background: var(--live); border-color: var(--live); color: #fff; }
  .list-head { display: flex; align-items: center; justify-content: space-between; padding-top: 10px; border-top: 1px solid var(--line); font-size: 14px; }
  .list-head button { min-height: 32px; font-size: 13px; }
  .files { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .files li { display: flex; align-items: center; gap: 6px; padding: 8px 0; border-bottom: 1px solid var(--line); font-size: 14px; }
  .files li.inline { display: block; }
  .files li button { min-height: 32px; font-size: 13px; }
  .badge { font-size: 11px; font-weight: 600; padding: 1px 7px; border-radius: 999px; background: var(--panel-2); color: var(--muted); margin-left: 4px; }
  .badge.manual { color: var(--accent); }
  .badge.before-restore { color: var(--chord); }
  .notice { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 10px; background: var(--panel-2); border: 1px solid var(--line-2); font-size: 13.5px; }
  .notice.bad { border-color: var(--live); }
  @media (max-width: 560px) {
    .two { grid-template-columns: 1fr; }
  }
</style>
