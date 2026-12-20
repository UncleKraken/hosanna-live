<script lang="ts">
  /** Pick a picture or video from the library, or add one from this device. */
  import { app, api } from '../../store.svelte';
  import { uploadMedia } from '../../shared/mediaUpload';

  type Media = { url: string; mediaType: 'image' | 'video' | 'audio'; name?: string; duration?: number };
  let {
    kind,
    onpick,
    onclose,
  }: {
    kind: 'image' | 'video' | 'audio' | 'any';
    onpick: (m: Media) => void;
    onclose: () => void;
  } = $props();

  let media = $state<Media[]>([]);
  let uploading = $state(false);
  let fileInput: HTMLInputElement;
  const shown = $derived(media.filter((m) => (kind === 'any' ? m.mediaType !== 'audio' : m.mediaType === kind)));
  const accept = $derived(
    kind === 'image'
      ? 'image/png,image/jpeg,image/webp,image/gif'
      : kind === 'video'
        ? 'video/mp4,video/webm,video/quicktime'
        : kind === 'audio'
          ? 'audio/*,.mp3,.m4a,.wav,.ogg,.aac,.flac'
          : 'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime',
  );
  const title = $derived(app.t(kind === 'video' ? 'editor.pickVideo' : kind === 'image' ? 'editor.pickPicture' : kind === 'audio' ? 'editor.pickAudio' : 'editor.pickMedia'));

  $effect(() => {
    api<Media[]>('/api/media').then((m) => (media = m)).catch(() => {});
  });

  async function uploadFile(file: File): Promise<Media | null> {
    uploading = true;
    try {
      return (await uploadMedia(file)) as Media;
    } catch {
      app.notify(app.t('look.uploadFailed'));
      return null;
    } finally {
      uploading = false;
    }
  }

  async function onFile(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    (e.target as HTMLInputElement).value = '';
    if (!f) return;
    const m = await uploadFile(f);
    if (m) onpick(m);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') onclose();
  }
</script>

<svelte:window onkeydown={onKey} />
<div class="scrim" role="presentation" onclick={onclose}></div>
<div class="picker" role="dialog" aria-modal="true" aria-label={title}>
  <header>
    <h2>{title}</h2>
    <button class="ghost" onclick={onclose} aria-label={app.t('common.close')}>✕</button>
  </header>
  <button class="primary add" onclick={() => fileInput.click()} disabled={uploading}>{uploading ? app.t('look.uploading') : `＋ ${app.t('editor.fromDevice')}`}</button>
  <p class="muted hint">{app.t(kind === 'video' ? 'editor.videoHint' : kind === 'audio' ? 'editor.audioHint' : 'editor.pictureHint')}</p>
  <input bind:this={fileInput} type="file" {accept} hidden onchange={onFile} />
  {#if shown.length}
    <div class="grid">
      {#each shown as m (m.url)}
        <button class="item" class:music={m.mediaType === 'audio'} onclick={() => onpick(m)} aria-label={m.name ?? m.mediaType}>
          {#if m.mediaType === 'audio'}<span class="note">♪</span><span class="mname">{m.name ?? ''}</span>{:else if m.mediaType === 'image'}<img src={m.url} alt="" loading="lazy" />{:else}<video src="{m.url}#t=0.5" muted playsinline preload="metadata"></video><span class="vid">▶</span>{/if}
        </button>
      {/each}
    </div>
  {:else}
    <p class="muted empty">{app.t('editor.noMedia')}</p>
  {/if}
</div>

<style>
  .scrim { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); z-index: 60; }
  .picker { position: fixed; z-index: 61; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(760px, calc(100vw - 32px)); max-height: calc(100vh - 64px); overflow-y: auto;
    background: var(--panel); border: 1px solid var(--line); border-radius: 16px; padding: 18px 20px 20px; box-shadow: var(--shadow); display: flex; flex-direction: column; gap: 10px; }
  header { display: flex; align-items: center; justify-content: space-between; }
  h2 { margin: 0; font-size: 20px; }
  .add { min-height: 56px; font-size: 16px; }
  .hint { margin: 0; font-size: 13px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
  .item { padding: 0; aspect-ratio: 16 / 9; overflow: hidden; position: relative; min-height: 0;
    background: repeating-conic-gradient(#2a2f39 0 25%, #1f232b 0 50%) 0 0 / 20px 20px; }
  .item img, .item video { width: 100%; height: 100%; object-fit: contain; display: block; }
  .vid { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #fff; font-size: 22px; text-shadow: 0 1px 4px #000; }
  .item.music { aspect-ratio: auto; min-height: 64px; display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: var(--panel-2); text-align: left; }
  .note { font-size: 22px; color: var(--accent); }
  .mname { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .empty { text-align: center; padding: 24px 0; }
</style>
