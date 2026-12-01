<script lang="ts">
  import { onMount } from 'svelte';
  import { app, api, ApiError } from './store.svelte';

  let pin = $state('');
  let name = $state(guessDeviceName());
  let error = $state<string | null>(null);
  let busy = $state(false);

  function guessDeviceName(): string {
    const ua = navigator.userAgent;
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
    if (/iPhone/.test(ua)) return 'iPhone';
    if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
    if (/Windows/.test(ua)) return 'Windows PC';
    if (/Macintosh/.test(ua)) return 'Mac';
    return 'Device';
  }

  async function connect() {
    error = null;
    if (!/^\d{6}$/.test(pin)) {
      error = app.t('pair.wrongPin');
      return;
    }
    busy = true;
    try {
      const r = await api<{ token: string }>('/api/pair', { method: 'POST', body: JSON.stringify({ pin, deviceName: name }) });
      app.login(r.token);
    } catch (e) {
      error = e instanceof ApiError && e.status === 429 ? app.t('pair.rateLimited') : app.t('pair.wrongPin');
    } finally {
      busy = false;
    }
  }

  onMount(() => {
    // QR code opens http://host:7070/#pair=123456
    const fromHash = new URLSearchParams(location.hash.slice(1)).get('pair');
    if (fromHash && /^\d{6}$/.test(fromHash)) {
      pin = fromHash;
      history.replaceState(null, '', location.pathname);
      connect();
    }
  });
</script>

<div class="pair">
  <div class="card stack">
    <h1>Hosanna Live</h1>
    <p class="muted">{app.t('pair.help')}</p>
    <form onsubmit={(e) => { e.preventDefault(); connect(); }}>
      <label for="pin">{app.t('pair.pinLabel')}</label>
      <input id="pin" bind:value={pin} inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" maxlength="6" class="pin" />
      <label for="name">{app.t('pair.deviceName')}</label>
      <input id="name" bind:value={name} placeholder={app.t('pair.deviceNamePlaceholder')} maxlength="60" />
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <button class="primary wide" type="submit" disabled={busy}>{app.t('pair.connect')}</button>
    </form>
    <div class="row langs">
      <button class="ghost" class:sel={app.locale === 'sq'} onclick={() => app.setLocale('sq')}>Shqip</button>
      <button class="ghost" class:sel={app.locale === 'en'} onclick={() => app.setLocale('en')}>English</button>
    </div>
  </div>
</div>

<style>
  .pair { min-height: 100%; display: grid; place-items: center; padding: 24px 16px; padding-top: calc(24px + env(safe-area-inset-top)); }
  .card { width: 100%; max-width: 420px; padding: 24px; }
  h1 { margin: 0; color: var(--accent); font-size: 28px; }
  .pin { font-size: 32px; letter-spacing: 0.3em; text-align: center; font-variant-numeric: tabular-nums; }
  .wide { width: 100%; margin-top: 18px; }
  .error { color: #ff8b8b; margin: 10px 0 0; }
  .langs { justify-content: center; }
  .langs .sel { border-color: var(--accent); color: var(--accent); }
</style>
