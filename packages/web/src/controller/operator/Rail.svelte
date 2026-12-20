<script lang="ts">
  /**
   * The labelled rail on the left of the operator screen, like Canva's:
   * every kind of thing you can show has an icon and a word, never a mystery.
   */
  import { app, type SidePanelId } from '../store.svelte';
  import Icon, { type IconName } from '../shared/Icon.svelte';
  import { hint } from '../shared/hint';

  const items: Array<{ id: SidePanelId; icon: IconName }> = [
    { id: 'service', icon: 'header' },
    { id: 'songs', icon: 'song' },
    { id: 'bible', icon: 'bible' },
    { id: 'slides', icon: 'slides' },
    { id: 'text', icon: 'text' },
    { id: 'backgrounds', icon: 'backgrounds' },
    { id: 'media', icon: 'media' },
    { id: 'timers', icon: 'timer' },
    { id: 'import', icon: 'upload' },
  ];

  $effect(() => {
    if (app.droppedFiles?.length) app.panel = 'import';
  });
</script>

<nav class="rail" aria-label={app.t('rail.label')}>
  {#each items as it (it.id)}
    <button
      class:on={app.panel === it.id}
      aria-pressed={app.panel === it.id}
      onclick={() => (app.panel = it.id)}
      use:hint={{ title: app.t(`rail.${it.id}`), text: app.t(`rail.${it.id}Hint`) }}>
      <Icon name={it.icon} size={20} />
      <span>{app.t(`rail.${it.id}`)}</span>
    </button>
  {/each}
  <span class="grow"></span>
  <button class="guide" onclick={() => app.resetHints()} use:hint={app.t('rail.guideHint')}>
    <Icon name="help" size={20} />
    <span>{app.t('rail.guide')}</span>
  </button>
</nav>

<style>
  .rail {
    width: 76px;
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 6px;
    background: var(--bg);
    border-right: 1px solid var(--line);
    overflow-y: auto;
  }
  button {
    min-height: 54px;
    padding: 4px 2px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--muted);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
  }
  button span { font-size: 11px; font-weight: 500; line-height: 1.15; text-align: center; }
  button:hover { color: var(--text); background: var(--panel-2); }
  button.on { color: var(--text); background: var(--panel-2); box-shadow: inset 0 0 0 1px var(--line-2); }
  button.on :global(.icon) { color: var(--accent); }
  .grow { flex: 1; }
  @media (max-width: 860px) {
    .rail { width: 100%; flex-direction: row; overflow-x: auto; border-right: 0; border-bottom: 1px solid var(--line); padding: 4px; }
    button { min-width: 64px; min-height: 52px; }
    .grow { display: none; }
  }
</style>
