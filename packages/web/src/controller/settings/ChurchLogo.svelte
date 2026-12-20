<script lang="ts">
  /** Settings › Screens: the church's logo and name, shown by the Logo button (L) in Live. */
  import { app } from '../store.svelte';
  import { hint } from '../shared/hint';
  import Icon from '../shared/Icon.svelte';
  import { uploadMedia } from '../shared/mediaUpload';

  const logo = $derived(app.live?.look.logo ?? {});
  let name = $state('');
  let busy = $state(false);
  let error = $state('');
  let input = $state<HTMLInputElement>();

  $effect(() => {
    name = app.live?.look.logo?.text ?? '';
  });

  function save(next: { url?: string; text?: string }) {
    app.send({ type: 'look.set', look: { logo: next } });
  }

  async function pick(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    (e.target as HTMLInputElement).value = '';
    if (!file) return;
    busy = true;
    error = '';
    try {
      const info = await uploadMedia(file);
      save({ ...logo, url: info.url });
    } catch {
      error = app.t('logo.failed');
    } finally {
      busy = false;
    }
  }
</script>

<section class="card">
  <h3>{app.t('logo.title')}</h3>
  <p class="muted small">{app.t('logo.help')}</p>
  <div class="row">
    <div class="preview" aria-hidden="true">
      {#if logo.url}<img src={logo.url} alt="" />{/if}
      {#if logo.text || !logo.url}<span>{logo.text || 'Hosanna Live'}</span>{/if}
    </div>
    <div class="controls">
      <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif" bind:this={input} onchange={pick} hidden />
      <div class="btns">
        <button onclick={() => input?.click()} disabled={busy}><Icon name="upload" size={16} />{busy ? app.t('logo.uploading') : app.t('logo.picture')}</button>
        {#if logo.url}<button onclick={() => save({ text: logo.text })}>{app.t('logo.removePicture')}</button>{/if}
      </div>
      <label class="name">
        <span>{app.t('logo.name')}</span>
        <input bind:value={name} maxlength="60" onchange={() => save({ ...logo, text: name })} />
      </label>
      <button class="show" onclick={() => app.send({ type: 'output.logo', on: true })} use:hint={{ text: app.t('live.logoHint'), key: 'L' }}>{app.t('logo.preview')}</button>
      {#if error}<p class="error small">{error}</p>{/if}
    </div>
  </div>
</section>

<style>
  h3 { margin: 0 0 4px; font-size: 16px; }
  .small { font-size: 13px; margin: 0 0 12px; }
  .row { display: flex; gap: 18px; align-items: flex-start; flex-wrap: wrap; }
  .preview { width: 240px; aspect-ratio: 16 / 9; background: #000; border: 1px solid var(--line-2); border-radius: 6px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; overflow: hidden; color: #f2c14e; font-size: 18px; font-weight: 300; text-align: center; padding: 8px; }
  .preview img { max-width: 60%; max-height: 60%; object-fit: contain; }
  .controls { flex: 1; min-width: 220px; display: flex; flex-direction: column; gap: 10px; }
  .btns { display: flex; gap: 8px; flex-wrap: wrap; }
  .name { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
  .show { align-self: flex-start; }
  .error { color: var(--live); }
</style>
