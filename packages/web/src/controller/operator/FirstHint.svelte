<script lang="ts">
  /** A one-time tip shown the first few times, closed for good with "Got it". */
  import { app } from '../store.svelte';
  import Icon from '../shared/Icon.svelte';

  let { id, title, text, step = undefined }: { id: string; title: string; text: string; step?: number } = $props();
</script>

<div class="first-hint" role="note">
  {#if step}<span class="num">{step}</span>{:else}<span class="num"><Icon name="info" size={14} /></span>{/if}
  <span class="body"><strong>{title}</strong> <span>{text}</span></span>
  <button class="primary" onclick={() => app.dismissHint(id)}>{app.t('hints.gotIt')}</button>
</div>

<style>
  .first-hint { display: flex; align-items: center; gap: 12px; padding: 9px 10px 9px 12px; border-radius: var(--radius); background: var(--accent-soft); border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent); font-size: 13px; }
  .num { width: 24px; height: 24px; flex: none; border-radius: 50%; background: var(--accent); color: #fff; display: grid; place-items: center; font-size: 12px; font-weight: 700; }
  .body { flex: 1; min-width: 0; }
  .body span { color: var(--muted); }
  strong { font-weight: 600; }
  button { min-height: 30px; padding: 0 12px; font-size: 12.5px; flex: none; }
</style>
