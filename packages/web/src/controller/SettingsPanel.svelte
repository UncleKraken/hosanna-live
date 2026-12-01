<script lang="ts">
  import { LOCALES } from '@hosanna/i18n';
  import { app, api } from './store.svelte';

  type Pairing = { url: string; pin: string; svg: string; urls: string[] };
  type Device = { id: string; name: string; role: string; last_seen: string | null };
  let pairing = $state<Pairing | null>(null);
  let devices = $state<Device[]>([]);

  const isAdmin = $derived(app.role === 'admin');
  const songLangs = $derived(app.live?.settings.languages ?? []);

  async function loadAdmin() {
    if (!isAdmin) return;
    pairing = await api<Pairing>('/api/pairing').catch(() => null);
    devices = await api<Device[]>('/api/devices').catch(() => []);
  }

  $effect(() => {
    if (isAdmin) loadAdmin();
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

  const base = $derived(pairing?.urls[0] ?? location.origin);
</script>

<div class="stack">
  <div class="card">
    <label for="ui">{app.t('settings.uiLanguage')}</label>
    <select id="ui" value={app.locale} onchange={(e) => app.setLocale((e.target as HTMLSelectElement).value)}>
      {#each Object.entries(LOCALES) as [code, l] (code)}
        <option value={code}>{l.name}</option>
      {/each}
    </select>

    <label for="sl1">{app.t('settings.songLanguages')}</label>
    <div class="row">
      <select id="sl1" value={songLangs[0] ?? ''} onchange={(e) => setSongLangs((e.target as HTMLSelectElement).value, songLangs[1] ?? '')}>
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

  {#if isAdmin && pairing}
    <div class="card">
      <h3>{app.t('settings.connectPhone')}</h3>
      <p class="muted">{app.t('settings.connectHelp')}</p>
      <div class="pair">
        <div class="qr">{@html pairing.svg}</div>
        <div>
          <div class="url">{base}</div>
          <div class="muted">{app.t('settings.pin')}</div>
          <div class="pin">{pairing.pin}</div>
          <button onclick={rotate}>{app.t('settings.newPin')}</button>
        </div>
      </div>
    </div>

    <div class="card">
      <h3>{app.t('settings.devices')}</h3>
      {#if devices.length === 0}<p class="muted">{app.t('settings.noDevices')}</p>{/if}
      {#each devices as d (d.id)}
        <div class="row dev">
          <span class="grow">{d.name} <span class="muted">· {app.t(`role.${d.role}`)}</span></span>
          <button onclick={() => forget(d.id)}>{app.t('settings.forget')}</button>
        </div>
      {/each}
      {#if devices.length > 1}<button class="wide" onclick={() => forget()}>{app.t('settings.forgetAll')}</button>{/if}
    </div>
  {/if}

  <div class="card">
    <h3>{app.t('settings.outputs')}</h3>
    <p class="muted">{app.t('settings.outputLinks')}</p>
    <ul class="links">
      <li><code>{base}/output/main</code></li>
      <li><code>{base}/stage</code></li>
      <li><code>{base}/output/lower-third</code></li>
    </ul>
  </div>
</div>

<style>
  h3 { margin: 0 0 6px; font-size: 17px; }
  .pair { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; }
  .qr { width: 180px; height: 180px; background: #fff; border-radius: 10px; padding: 8px; }
  .qr :global(svg) { width: 100%; height: 100%; display: block; }
  .url { font-weight: 600; word-break: break-all; }
  .pin { font-size: 36px; letter-spacing: 0.2em; font-variant-numeric: tabular-nums; color: var(--accent); margin-bottom: 8px; }
  .dev { padding: 6px 0; border-bottom: 1px solid var(--line); }
  .wide { width: 100%; margin-top: 10px; }
  .links { padding-left: 18px; margin: 0; }
  code { word-break: break-all; font-size: 14px; }
</style>
