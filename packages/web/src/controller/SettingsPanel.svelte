<script lang="ts">
  import Icon from './shared/Icon.svelte';
  import { LOCALES } from '@hosanna/i18n';
  import { app, api, type View } from './store.svelte';
  import { hint } from './shared/hint';
  import Displays from './settings/Displays.svelte';
  import ChurchLogo from './settings/ChurchLogo.svelte';
  import SongUsage from './settings/SongUsage.svelte';
  import Stream from './settings/Stream.svelte';
  import { streamUrl } from './settings/stream';
  import StageSettings from './settings/StageSettings.svelte';
  import BackupSync from './settings/BackupSync.svelte';
  import Updates from './settings/Updates.svelte';
  import OnlineSongs from './settings/OnlineSongs.svelte';
  import StarterLibrary from './settings/StarterLibrary.svelte';

  /** One section of the settings page, or everything (phone drawer). */
  let { section = undefined }: { section?: string } = $props();
  const show = (s: string) => !section || section === s;
  const SHORTCUTS: Array<[string, string]> = [
    ['→  ↓  Space  PageDown', 'keys.next'],
    ['←  ↑  PageUp', 'keys.prev'],
    ['1 … 9', 'keys.part'],
    ['N', 'keys.nextItem'],
    ['B  .', 'keys.black'],
    ['C', 'keys.text'],
    ['L', 'keys.logo'],
    ['S', 'keys.stream'],
    ['Esc', 'keys.clear'],
    ['Ctrl+Z', 'keys.undo'],
  ];

  type Pairing = { url: string; pin: string; svg: string; urls: string[] };
  type Device = { id: string; name: string; role: string; last_seen: string | null };
  type Bible = { id: string; abbreviation: string; name: string; language: string; license: string };
  let pairing = $state<Pairing | null>(null);
  let devices = $state<Device[]>([]);
  let bibles = $state<Bible[]>([]);

  const isAdmin = $derived(app.role === 'admin');
  const canEditBibles = $derived(app.role === 'admin' || app.role === 'editor');
  let importing = $state(false);
  let confirmRemove = $state<string | null>(null);
  const canOperate = $derived(app.role === 'admin' || app.role === 'operator');
  const songLangs = $derived(app.live?.settings.languages ?? []);
  const translations = $derived(app.live?.settings.translations ?? []);
  const maxLines = $derived(app.live?.settings.maxLines ?? 4);

  const sizes = [
    { v: 0.9, key: 'settings.sizeCompact' },
    { v: 1, key: 'settings.sizeNormal' },
    { v: 1.15, key: 'settings.sizeLarge' },
    { v: 1.3, key: 'settings.sizeXL' },
  ];
  const views: View[] = ['singer', 'musician', 'preacher', 'operator'];
  /** Phone and tablet options (screen lock, vibration) mean nothing on the church computer. */
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  async function loadAdmin() {
    if (!isAdmin) return;
    pairing = await api<Pairing>('/api/pairing').catch(() => null);
    devices = await api<Device[]>('/api/devices').catch(() => []);
  }

  $effect(() => {
    if (isAdmin) loadAdmin();
  });

  $effect(() => {
    void app.libraryVersion.bibles;
    if (app.token) api<Bible[]>('/api/bibles').then((b) => (bibles = b)).catch(() => {});
  });

  async function rotate() {
    pairing = await api<Pairing>('/api/pairing/rotate', { method: 'POST' });
  }

  async function forget(id?: string) {
    await api(id ? `/api/devices/${id}` : '/api/devices', { method: 'DELETE' });
    loadAdmin();
  }

  function setSongLangs(primary: string, secondary: string) {
    const langs = [primary, secondary].filter((l, i, a) => l && a.indexOf(l) === i);
    app.send({ type: 'settings.languages', languages: langs });
  }

  function setTranslation(i: number, id: string) {
    const next = [...translations];
    next[i] = id;
    const clean = next.filter((x, j, a) => x && a.indexOf(x) === j);
    if (clean.length) app.send({ type: 'settings.translations', translations: clean });
  }

  async function importBible(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    importing = true;
    try {
      const res = await fetch(`/api/bibles/import?filename=${encodeURIComponent(file.name)}`, {
        method: 'POST',
        body: file,
        headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${app.token}` },
      });
      if (!res.ok) throw new Error(String(res.status));
      const r = (await res.json()) as { name: string; verses: number };
      app.notify(app.t('settings.bibleImported', { name: r.name, count: r.verses }));
    } catch {
      app.notify(app.t('settings.bibleImportFailed'));
    } finally {
      importing = false;
    }
  }

  async function removeBible(id: string) {
    if (confirmRemove !== id) {
      confirmRemove = id;
      setTimeout(() => confirmRemove === id && (confirmRemove = null), 4000);
      return;
    }
    confirmRemove = null;
    await api(`/api/bibles/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => app.notify(app.t('common.error')));
  }

  const langName = (l: string) => (['en', 'sq'].includes(l) ? app.t(`common.language.${l}`) : l);
  const licenseName = (l: string) => (['public-domain', 'imported'].includes(l) ? app.t(`settings.license.${l}`) : l);

  const base = $derived(pairing?.urls[0] ?? location.origin);
</script>

<div class="settings">
  {#if show('general')}
  <section class="card">
    <h3>{app.t('settings.appearance')}</h3>
    <div class="field">
      <span class="lbl">{app.t('settings.theme')}</span>
      <div class="seg-ctl">
        <button aria-pressed={app.theme === 'dark'} onclick={() => app.setTheme('dark')}><Icon name="moon" size={15} />{app.t('settings.dark')}</button>
        <button aria-pressed={app.theme === 'light'} onclick={() => app.setTheme('light')}><Icon name="sun" size={15} />{app.t('settings.light')}</button>
        <button aria-pressed={app.theme === 'christmas'} onclick={() => app.setTheme('christmas')} use:hint={app.t('settings.christmasHint')}><Icon name="tree" size={15} />{app.t('settings.christmas')}</button>
      </div>
    </div>
    <div class="field">
      <label for="ui" class="lbl">{app.t('settings.uiLanguage')}</label>
      <select id="ui" value={app.locale} onchange={(e) => app.setLocale((e.target as HTMLSelectElement).value)}>
        {#each Object.entries(LOCALES) as [code, l] (code)}
          <option value={code}>{l.name}</option>
        {/each}
      </select>
    </div>
    <div class="field col">
      <span class="lbl">{app.t('settings.uiSize')}</span>
      <div class="seg-ctl full">
        {#each sizes as s (s.v)}
          <button aria-pressed={app.uiScale === s.v} onclick={() => app.setPref('uiScale', s.v)}>{app.t(s.key)}</button>
        {/each}
      </div>
    </div>
    {#if isAdmin}
      <label class="toggle">
        <span><strong>{app.t('settings.hints')}</strong><small class="muted">{app.t('settings.hintsHelp')}</small></span>
        <input type="checkbox" checked={!!app.setup?.hints} onchange={(e) => app.saveSetup({ hints: (e.target as HTMLInputElement).checked })} />
      </label>
      <button class="wide" onclick={() => { app.resetHints(); app.settingsOpen = false; }} use:hint={app.t('rail.guideHint')}>{app.t('settings.replayTour')}</button>
    {/if}
  </section>

  {#if (!isAdmin || touch)}
  <section class="card">
    <h3>{app.t('settings.thisDevice')}</h3>
    <div class="field col">
      <span class="lbl">{app.t('settings.myView')}</span>
      <div class="views">
        {#each views as v (v)}
          <button class="view" aria-pressed={app.view === v} onclick={() => app.setView(v)}>{app.t(`view.${v}`)}</button>
        {/each}
      </div>
    </div>
    {#if touch}
    <label class="toggle">
      <span><strong>{app.t('settings.stayAwake')}</strong><small class="muted">{app.t('settings.stayAwakeHelp')}</small></span>
      <input type="checkbox" checked={app.stayAwake} onchange={(e) => app.setPref('stayAwake', (e.target as HTMLInputElement).checked)} />
    </label>
    <label class="toggle">
      <span><strong>{app.t('settings.haptics')}</strong><small class="muted">{app.t('settings.hapticsHelp')}</small></span>
      <input type="checkbox" checked={app.haptics} onchange={(e) => app.setPref('haptics', (e.target as HTMLInputElement).checked)} />
    </label>
    {/if}
    {#if !isAdmin}
      <button class="wide" onclick={() => app.logout()}>{app.t('settings.disconnectMe')}</button>
    {/if}
  </section>
  {/if}

  {/if}

  {#if show('screens') && isAdmin}
    <Displays />
    <ChurchLogo />
  {/if}
  {#if show('screens') && canOperate}
    <StageSettings {base} />
  {/if}

  {#if canOperate && section === 'stream'}
    <Stream {base} />
  {/if}

  {#if canOperate && show('slides')}
    <section class="card">
      <h3>{app.t('settings.slides')}</h3>
      <div class="field col">
        <span class="lbl">{app.t('settings.songLanguages')}</span>
        <div class="row">
          <select value={songLangs[0] ?? ''} onchange={(e) => setSongLangs((e.target as HTMLSelectElement).value, songLangs[1] ?? '')} aria-label={app.t('settings.songLanguages')}>
            <option value="">—</option>
            <option value="sq">{app.t('common.language.sq')}</option>
            <option value="en">{app.t('common.language.en')}</option>
          </select>
          <select aria-label={app.t('settings.twoLanguages')} value={songLangs[1] ?? ''} onchange={(e) => setSongLangs(songLangs[0] ?? '', (e.target as HTMLSelectElement).value)}>
            <option value="">{app.t('settings.oneLanguage')}</option>
            <option value="sq">+ {app.t('common.language.sq')}</option>
            <option value="en">+ {app.t('common.language.en')}</option>
          </select>
        </div>
      </div>
      <div class="field col">
        <span class="lbl">{app.t('settings.linesPerSlide')}</span>
        <div class="seg-ctl full">
          {#each [2, 3, 4, 5, 6] as n (n)}
            <button aria-pressed={maxLines === n} onclick={() => app.send({ type: 'settings.maxLines', maxLines: n })}>{n}</button>
          {/each}
        </div>
      </div>
      {#if bibles.length}
        <div class="field col">
          <span class="lbl">{app.t('bible.translations')}</span>
          <div class="row">
            <select value={translations[0] ?? ''} onchange={(e) => setTranslation(0, (e.target as HTMLSelectElement).value)} aria-label={app.t('bible.translations')}>
              {#each bibles as b (b.id)}<option value={b.id}>{b.abbreviation} · {b.name}</option>{/each}
            </select>
            <select value={translations[1] ?? ''} onchange={(e) => setTranslation(1, (e.target as HTMLSelectElement).value)} aria-label={app.t('settings.secondBible')}>
              <option value="">{app.t('settings.oneBible')}</option>
              {#each bibles as b (b.id)}<option value={b.id}>+ {b.abbreviation}</option>{/each}
            </select>
          </div>
        </div>
      {/if}
      <p class="muted small">{app.t('settings.lookHint')}</p>
    </section>
  {/if}

  {#if isAdmin && pairing && show('phones')}
    <section class="card">
      <h3>{app.t('settings.connectPhone')}</h3>
      <p class="muted small">{app.t('settings.connectHelp')}</p>
      <div class="pair">
        <div class="qr">{@html pairing.svg}</div>
        <div>
          <div class="url">{base}</div>
          <div class="muted small">{app.t('settings.pin')}</div>
          <div class="pin">{pairing.pin}</div>
          <button onclick={rotate}>{app.t('settings.newPin')}</button>
        </div>
      </div>
    </section>

    <section class="card">
      <h3>{app.t('settings.devices')}</h3>
      {#if devices.length === 0}<p class="muted small">{app.t('settings.noDevices')}</p>{/if}
      {#each devices as d (d.id)}
        <div class="row dev">
          <span class="grow">{d.name} <span class="muted">· {app.t(`role.${d.role}`)}</span></span>
          <button onclick={() => forget(d.id)}>{app.t('settings.forget')}</button>
        </div>
      {/each}
      {#if devices.length > 1}<button class="wide" onclick={() => forget()}>{app.t('settings.forgetAll')}</button>{/if}
    </section>
  {/if}

  {#if canEditBibles && show('slides')}
    <section class="card">
      <h3>{app.t('settings.bibles')}</h3>
      {#each bibles as b (b.id)}
        <div class="row dev">
          <span class="grow">{b.abbreviation} · {b.name} <span class="muted">· {langName(b.language)} · {licenseName(b.license)}</span></span>
          {#if isAdmin}
            <button class:danger={confirmRemove === b.id} onclick={() => removeBible(b.id)}>
              {confirmRemove === b.id ? app.t('settings.removeBibleConfirm') : app.t('settings.removeBible')}
            </button>
          {/if}
        </div>
      {/each}
      {#if bibles.length === 0}<p class="muted small">{app.t('bible.noBibles')}</p>{/if}
      <p class="muted small help">{app.t('settings.biblesHelp')}</p>
      <label class="button wide import" aria-disabled={importing}>
        {importing ? app.t('settings.importing') : app.t('settings.importBible')}
        <input
          type="file"
          accept=".xml,.osis,.usfx,.usfm,.sfm,.zip,.gz,.json,.fsb,.sqlite,.csv,.tsv,.txt"
          disabled={importing}
          onchange={importBible}
          hidden
        />
      </label>
    </section>
  {/if}

  {#if canOperate && section === 'slides'}<SongUsage />{/if}

  {#if show('screens')}
  <section class="card">
    <h3>{app.t('settings.outputsBrowser')}</h3>
    <p class="muted small">{app.t('settings.outputLinks')}</p>
    <ul class="links">
      <li><span class="muted">{app.t('settings.outMain')}</span><code>{base}/output/main</code></li>
      <li><span class="muted">{app.t('settings.outStage')}</span><code>{base}/stage</code></li>
      <li><span class="muted">{app.t('settings.outLower')}</span><code>{streamUrl(base)}</code></li>
    </ul>
    {#if canOperate}<button class="wide" onclick={() => (app.settingsSection = 'stream')}>{app.t('stream.openSettings')}</button>{/if}
  </section>
  {/if}

  {#if show('online') && canOperate}<OnlineSongs admin={isAdmin} />{/if}
  {#if show('online') && canOperate}<StarterLibrary canAdd={isAdmin || app.role === 'editor'} />{/if}

  {#if show('keyboard')}
  <section class="card">
    <h3>{app.t('settings.keyboard')}</h3>
    <p class="muted small">{app.t('settings.keyboardHelp')}</p>
    <dl class="keys">
      {#each SHORTCUTS as [k, d] (k)}
        <dt><kbd>{k}</kbd></dt><dd>{app.t(d)}</dd>
      {/each}
    </dl>
  </section>
  {/if}

  {#if section === 'backup' && isAdmin}
    <BackupSync />
  {/if}

  {#if section === 'updates' && isAdmin}
    <Updates />
  {/if}

  {#if show('advanced') && isAdmin}
  <section class="card">
    <h3>{app.t('settings.advanced')}</h3>
    <p class="muted small">{app.t('settings.advancedHelp')}</p>
    <div class="row adv"><span class="grow">{app.t('settings.rerunSetup')}<small class="muted">{app.t('settings.rerunSetupHelp')}</small></span><button onclick={() => { app.saveSetup({ done: false }); app.settingsOpen = false; }}>{app.t('settings.rerunSetupBtn')}</button></div>
    <div class="row adv"><span class="grow">{app.t('settings.forgetAll')}<small class="muted">{app.t('settings.forgetAllHelp')}</small></span><button onclick={() => forget()}>{app.t('settings.forget')}</button></div>
  </section>
  {/if}

  {#if show('about')}
  <section class="card about">
    <h3>{app.t('settings.about')}</h3>
    <p class="small">Hosanna Live {app.updates?.current ?? __APP_VERSION__} · GPL-3.0</p>
    <p class="muted small">{app.t('settings.aboutText')}</p>
    <a href="https://github.com/UncleKraken/hosanna-live" target="_blank" rel="noopener">github.com/UncleKraken/hosanna-live</a>
  </section>
  {/if}
</div>

<style>
  .settings { display: flex; flex-direction: column; gap: 12px; }
  h3 { margin: 0 0 12px; font-size: 16px; }
  .field { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
  .field.col { flex-direction: column; align-items: stretch; gap: 8px; }
  .field select { max-width: 60%; }
  .field.col select { max-width: none; }
  .lbl { margin: 0; font-size: 14px; color: var(--muted); }
  .full { display: flex; width: 100%; }
  .full button { flex: 1; padding: 0 6px; }
  .views { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
  .view { min-height: 44px; font-size: 14px; }
  .view[aria-pressed='true'] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); font-weight: 600; }
  .toggle { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0; padding: 10px 0; border-top: 1px solid var(--line); color: var(--text); font-size: 15px; }
  .toggle span { display: flex; flex-direction: column; }
  .toggle small { font-size: 13px; }
  .toggle input { width: 46px; min-height: 26px; height: 26px; flex: none; accent-color: var(--accent); }
  .small { font-size: 13px; margin: 0 0 8px; }
  .pair { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; }
  .qr { width: 170px; height: 170px; background: #fff; border-radius: 10px; padding: 8px; }
  .qr :global(svg) { width: 100%; height: 100%; display: block; }
  .url { font-weight: 600; word-break: break-all; }
  .pin { font-size: 36px; letter-spacing: 0.2em; font-variant-numeric: tabular-nums; color: var(--chord); margin-bottom: 8px; font-weight: 700; }
  .dev { padding: 6px 0; border-bottom: 1px solid var(--line); }
  .wide { width: 100%; margin-top: 10px; }
  .help { margin-top: 10px; }
  .import { display: flex; align-items: center; justify-content: center; min-height: 44px; border: 1px solid var(--line); border-radius: 10px; cursor: pointer; font-weight: 600; }
  .import[aria-disabled='true'] { opacity: 0.6; pointer-events: none; }
  .danger { border-color: var(--live); color: var(--live); }
  .links { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
  .links li { display: flex; flex-direction: column; font-size: 13px; }
  code { word-break: break-all; font-size: 13px; }
  .about a { color: var(--accent); font-size: 14px; }
  .keys { display: grid; grid-template-columns: max-content 1fr; gap: 8px 18px; margin: 0; align-items: center; }
  .keys dt { margin: 0; }
  .keys dd { margin: 0; }
  .keys kbd { font: 600 12px/1.8 'Inter Variable', Inter, sans-serif; border: 1px solid var(--line-2); border-radius: 5px; padding: 1px 8px; background: var(--panel-2); white-space: nowrap; }
  .adv { padding: 10px 0; border-top: 1px solid var(--line); }
  .adv small { display: block; font-size: 12.5px; }
</style>
