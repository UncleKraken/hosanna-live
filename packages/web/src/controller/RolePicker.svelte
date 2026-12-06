<script lang="ts">
  import Icon from './shared/Icon.svelte';
  import { app, type View } from './store.svelte';
  import type { IconName } from './shared/Icon.svelte';

  const views: Array<{ id: View; icon: IconName }> = [
    { id: 'singer', icon: 'mic' },
    { id: 'musician', icon: 'guitar' },
    { id: 'preacher', icon: 'podium' },
    { id: 'operator', icon: 'monitor' },
  ];
</script>

<div class="picker">
  <h1>{app.t('view.pickTitle')}</h1>
  <p class="muted">{app.t('view.pickHelp')}</p>
  <div class="grid">
    {#each views as v (v.id)}
      <button class="card choice" onclick={() => app.setView(v.id)}>
        <span class="icon"><Icon name={v.icon} size={34} /></span>
        <strong>{app.t(`view.${v.id}`)}</strong>
        <span class="muted">{app.t(`view.${v.id}Help`)}</span>
      </button>
    {/each}
  </div>
  <div class="row foot">
    <button class="ghost" onclick={() => app.setLocale(app.locale === 'sq' ? 'en' : 'sq')}>
      {app.locale === 'sq' ? 'English' : 'Shqip'}
    </button>
    <button class="ghost" onclick={() => app.setTheme(app.theme === 'dark' ? 'light' : 'dark')}>
      <Icon name={app.theme === 'dark' ? 'sun' : 'moon'} size={16} />{app.theme === 'dark' ? app.t('settings.light') : app.t('settings.dark')}
    </button>
  </div>
</div>

<style>
  .picker {
    min-height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: calc(24px + env(safe-area-inset-top)) 16px calc(24px + env(safe-area-inset-bottom));
    text-align: center;
  }
  h1 { margin: 0 0 6px; font-size: clamp(24px, 4vw, 34px); }
  .grid {
    margin-top: 24px;
    width: min(100%, 880px);
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
    gap: 14px;
  }
  .choice {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 26px 16px;
    min-height: 190px;
    justify-content: center;
    font-size: 20px;
  }
  .choice .muted { font-size: 15px; line-height: 1.35; }
  .choice:hover { border-color: var(--accent); }
  .icon { width: 64px; height: 64px; border-radius: 16px; display: grid; place-items: center; background: var(--panel-2); color: var(--accent); }
  .foot { margin-top: 22px; }
</style>
