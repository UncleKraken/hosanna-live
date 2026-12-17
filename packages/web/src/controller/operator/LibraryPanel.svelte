<script lang="ts">
  import Icon, { type IconName } from '../shared/Icon.svelte';
  /** Everything the operator can put in a service: songs, Bible, text, countdowns, new songs. */
  import { app } from '../store.svelte';
  import SongsPanel from '../SongsPanel.svelte';
  import BiblePanel from '../BiblePanel.svelte';
  import ImportPanel from '../ImportPanel.svelte';
  import MediaPanel from './MediaPanel.svelte';
  import { addToPlan } from '../planActions';
  import { hint } from '../shared/hint';

  type Tab = 'songs' | 'bible' | 'text' | 'media' | 'countdown' | 'import';
  /** only: show one kind (chosen from the left rail) without the tab row. */
  let {
    onedit = undefined,
    only = undefined,
    onnewslides = undefined,
    ondesign = undefined,
  }: { onedit?: (id: string) => void; only?: Tab; onnewslides?: () => void; ondesign?: (presentationId: string) => void } = $props();

  let picked = $state<Tab>('songs');
  const tab = $derived<Tab>(only ?? picked);
  // Files dropped anywhere on the window open the import tab.
  $effect(() => {
    if (app.droppedFiles?.length) picked = 'import';
  });
  const tabs: Array<{ id: Tab; icon: IconName; key: string }> = [
    { id: 'songs', icon: 'song', key: 'tab.songs' },
    { id: 'bible', icon: 'bible', key: 'tab.bible' },
    { id: 'text', icon: 'text', key: 'prepare.text' },
    { id: 'media', icon: 'media', key: 'rail.media' },
    { id: 'countdown', icon: 'timer', key: 'prepare.countdown' },
    { id: 'import', icon: 'upload', key: 'tab.import' },
  ];

  let textTitle = $state('');
  let text = $state('');
  let minutes = $state(5);
  let cdTitle = $state('');

  async function addText(show: boolean) {
    if (!text.trim()) return;
    if (show) await app.send({ type: 'text.show', text, title: textTitle || undefined });
    else if (await addToPlan({ type: 'custom', title: textTitle || text.split('\n')[0]!.slice(0, 40), text })) {
      text = '';
      textTitle = '';
    }
  }

  async function addCountdown(show: boolean) {
    const seconds = Math.round(minutes * 60);
    if (!(seconds > 0)) return;
    if (show) await app.send({ type: 'countdown.show', seconds, title: cdTitle || undefined });
    else await addToPlan({ type: 'countdown', title: cdTitle || app.t('prepare.countdownDefault', { minutes }), durationSec: seconds });
  }
</script>

<div class="library">
  {#if !only}
  <div class="eyebrow">{app.t('prepare.library')}</div>
  <div class="tabs" role="tablist">
    {#each tabs as t (t.id)}
      <button role="tab" aria-selected={tab === t.id} onclick={() => (picked = t.id)} title={app.t(t.key)}>
        <span class="ic"><Icon name={t.icon} size={17} /></span><span class="lb">{app.t(t.key)}</span>
      </button>
    {/each}
  </div>
  {/if}
  <div class="content">
    {#if tab === 'songs'}<SongsPanel {onedit} {ondesign} />{/if}
    {#if tab === 'bible'}<BiblePanel />{/if}
    {#if tab === 'import'}<ImportPanel />{/if}
    {#if tab === 'media'}<MediaPanel />{/if}
    {#if tab === 'text'}
      <div class="stack">
        {#if onnewslides}
          <button class="design-new" onclick={onnewslides} use:hint={app.t('editor.tip.newSlides')}>
            <span class="dn-title">＋ {app.t('editor.newSlides')}</span>
            <span class="dn-sub">{app.t('editor.newSlidesHelp')}</span>
          </button>
          <div class="or muted">{app.t('editor.orQuickText')}</div>
        {/if}
        <input bind:value={textTitle} placeholder={app.t('import.titleLabel')} aria-label={app.t('import.titleLabel')} />
        <textarea bind:value={text} placeholder={app.t('prepare.textPlaceholder')} aria-label={app.t('prepare.text')}></textarea>
        <div class="row">
          <button class="grow" onclick={() => addText(false)} disabled={!text.trim()}><Icon name="plus" size={16} />{app.t('plan.addToPlan')}</button>
          <button class="primary grow" onclick={() => addText(true)} disabled={!text.trim()}>{app.t('songs.showNow')}</button>
        </div>
      </div>
    {/if}
    {#if tab === 'countdown'}
      <div class="stack">
        <label for="cdm">{app.t('prepare.minutes')}</label>
        <div class="row presets">
          {#each [1, 3, 5, 10, 15] as m (m)}
            <button class="chip" aria-pressed={minutes === m} onclick={() => (minutes = m)}>{m}</button>
          {/each}
          <input id="cdm" class="num" type="number" min="0.5" max="600" step="0.5" bind:value={minutes} />
        </div>
        <input bind:value={cdTitle} placeholder={app.t('prepare.countdownTitle')} aria-label={app.t('prepare.countdownTitle')} />
        <div class="row">
          <button class="grow" onclick={() => addCountdown(false)}><Icon name="plus" size={16} />{app.t('plan.addToPlan')}</button>
          <button class="primary grow" onclick={() => addCountdown(true)}>{app.t('songs.showNow')}</button>
        </div>
      </div>
    {/if}
  </div>
</div>

<style>
  .library { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
  .eyebrow { padding: 0 4px; }
  .tabs { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; background: var(--bg); border: 1px solid var(--line); border-radius: 11px; padding: 3px; }
  .tabs button { min-height: 50px; padding: 2px; border: 0; background: transparent; border-radius: 8px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; color: var(--muted); }
  .tabs button[aria-selected='true'] { background: var(--panel-2); color: var(--text); box-shadow: var(--shadow); }
  .ic { font-size: 17px; line-height: 1; }
  .lb { font-size: 11px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
  .content { min-height: 0; }
  .content :global(input), .content :global(select) { min-height: 44px; font-size: 16px; }
  .content :global(textarea) { min-height: 160px; font-size: 16px; }
  .content :global(.song) { padding: 10px 12px; flex-wrap: wrap; }
  .content :global(.song > .grow) { flex-basis: 100%; }
  /* A song picture stays beside the title, the buttons go below. */
  .content :global(.song > img + .grow) { flex-basis: calc(100% - 82px); }
  .content :global(.song .actions) { width: 100%; justify-content: flex-end; }
  .content :global(.song .primary) { padding: 0 10px; font-size: 14px; }
  .content :global(h2) { font-size: 16px; }
  .presets { flex-wrap: wrap; }
  .chip { min-height: 40px; min-width: 44px; padding: 0 10px; }
  .chip[aria-pressed='true'] { background: var(--accent); color: var(--accent-text); border-color: var(--accent); font-weight: 700; }
  .num { width: 90px; flex: none; }
  label { margin-top: 0; }
  .design-new { min-height: 76px; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 2px; text-align: left; border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 10%, var(--panel)); }
  .dn-title { font-weight: 700; font-size: 16px; }
  .dn-sub { font-size: 13px; color: var(--muted); }
  .or { font-size: 12px; text-align: center; margin: 2px 0; }
</style>
