<script lang="ts">
  let { dir = 'right' }: { dir?: 'left' | 'right' } = $props();
</script>

<svg class="arrow" width="0.8em" height="0.8em" viewBox="0 0 10 10" aria-hidden="true">
  {#if dir === 'right'}<path d="M2 0.8 L9 5 L2 9.2 Z" fill="currentColor" />{:else}<path d="M8 0.8 L1 5 L8 9.2 Z" fill="currentColor" />{/if}
</svg>

<style>
  .arrow { flex: none; }
</style>
