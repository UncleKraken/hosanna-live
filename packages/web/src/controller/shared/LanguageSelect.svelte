<script lang="ts">
  /** Compact app-language picker for phones and tablets. Lists every locales/<code>.json. */
  import { LOCALES } from '@hosanna/i18n';
  import { app } from '../store.svelte';
</script>

<label class="lang">
  <span class="globe" aria-hidden="true">🌐</span>
  <select aria-label={app.t('settings.uiLanguage')} value={app.locale} onchange={(e) => app.setLocale((e.target as HTMLSelectElement).value)}>
    {#each Object.entries(LOCALES) as [code, l] (code)}
      <option value={code}>{l.name}</option>
    {/each}
  </select>
</label>

<style>
  .lang { display: inline-flex; align-items: center; gap: 8px; }
  .globe { font-size: 18px; }
  select { min-height: 44px; font-size: 16px; }
</style>
