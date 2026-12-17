<script lang="ts">
  /** The column next to the rail: the service order, or the kind of content picked in the rail. */
  import { app } from '../store.svelte';
  import ServiceList from './ServiceList.svelte';
  import LibraryPanel from './LibraryPanel.svelte';
  import SlidesPanel from './SlidesPanel.svelte';
  import BackgroundsPanel from './BackgroundsPanel.svelte';
  import { hint } from '../shared/hint';
  import Icon from '../shared/Icon.svelte';

  let {
    editable = false,
    selectedId = null,
    onselect = undefined,
    onedit = undefined,
    onnewslides = undefined,
    ondesign = undefined,
  }: {
    editable?: boolean;
    selectedId?: string | null;
    onselect?: (id: string) => void;
    onedit?: (id: string) => void;
    onnewslides?: () => void;
    ondesign?: (presentationId: string) => void;
  } = $props();

  const only = $derived(app.panel === 'timers' ? 'countdown' : app.panel === 'service' || app.panel === 'slides' || app.panel === 'backgrounds' ? undefined : app.panel);
</script>

<div class="side">
  {#if app.panel === 'service'}
    <ServiceList {editable} {selectedId} {onselect} />
  {:else}
    <div class="head">
      <h2>{app.t(`rail.${app.panel}`)}</h2>
      <button class="back" onclick={() => (app.panel = 'service')} use:hint={app.t('rail.backHint')}><Icon name="left" size={16} />{app.t('rail.service')}</button>
    </div>
    <p class="muted help">{app.t(`rail.${app.panel}Help`)}</p>
    {#if app.panel === 'slides'}<SlidesPanel />
    {:else if app.panel === 'backgrounds'}<BackgroundsPanel />
    {:else}<LibraryPanel only={only} {onedit} {onnewslides} {ondesign} />{/if}
  {/if}
</div>

<style>
  .side { display: flex; flex-direction: column; gap: 8px; min-height: 0; height: 100%; }
  .head { display: flex; align-items: center; gap: 8px; padding: 0 4px; }
  h2 { margin: 0; flex: 1; font-size: 15px; font-weight: 600; }
  .back { min-height: 30px; padding: 0 10px 0 6px; font-size: 12px; background: transparent; color: var(--muted); }
  .help { margin: 0 4px 4px; font-size: 12.5px; }
</style>
