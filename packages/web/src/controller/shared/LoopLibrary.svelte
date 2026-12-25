<script lang="ts">
  /**
   * The library of moving backgrounds: the app's own loops by theme, the
   * classic ones, and the church's own videos. Pick one, then change its
   * colours and speed. Used by the Backgrounds rail panel, the song look
   * and the slide editor, so it works the same everywhere.
   */
  import { CLASSIC_MOTION, LOOPS, isChristmasSeason, isLoop, type LoopGroup, type MediaInfo, type MotionBackground } from '@hosanna/core';
  import { uploadMedia } from './mediaUpload';
  import { app, api } from '../store.svelte';
  import { hint } from './hint';
  import LoopTile from './LoopTile.svelte';
  import { loopColors } from '../../lib/loops/player';

  type MediaBg = { kind: 'media'; url: string; mediaType: 'image' | 'video' };
  type Picked = MotionBackground | MediaBg;
  type Media = MediaInfo;

  let {
    value = undefined,
    onpick,
    columns = 3,
  }: {
    /** The background in use now, to mark it and edit its colours. */
    value?: { kind: string } | null;
    onpick: (bg: Picked) => void;
    columns?: number;
  } = $props();

  type Group = 'all' | LoopGroup | 'classic' | 'mine';
  let group = $state<Group>('all');
  let media = $state<Media[]>([]);
  let uploading = $state(false);
  let fileInput = $state<HTMLInputElement | null>(null);

  // In season, Christmas comes right after All.
  const groups: Group[] = isChristmasSeason()
    ? ['all', 'christmas', 'worship', 'nature', 'abstract', 'seasons', 'classic', 'mine']
    : ['all', 'worship', 'nature', 'abstract', 'christmas', 'seasons', 'classic', 'mine'];

  $effect(() => {
    void app.libraryVersion.media;
    if (app.token) api<Media[]>('/api/media').then((m) => (media = m.filter((x) => x.mediaType !== 'audio'))).catch(() => {});
  });

  const shown = $derived(
    group === 'classic'
      ? CLASSIC_MOTION.map((id) => ({ id }))
      : group === 'all'
        ? LOOPS
        : LOOPS.filter((l) => l.group === group),
  );

  const motion = $derived(value?.kind === 'motion' ? (value as MotionBackground) : null);
  const curMedia = $derived(value?.kind === 'media' ? (value as MediaBg).url : null);
  const colors = $derived(motion && isLoop(motion.preset) ? loopColors(motion.preset, motion.colors) : null);

  function pick(id: string) {
    // Keep the speed the church set; colours belong to each loop.
    onpick({ kind: 'motion', preset: id, ...(motion?.speed ? { speed: motion.speed } : {}) });
  }
  function setColor(i: number, c: string) {
    if (!motion || !colors) return;
    const next = [...colors] as [string, string, string];
    next[i] = c;
    onpick({ ...motion, colors: next });
  }
  function resetColors() {
    if (!motion) return;
    const { colors: _drop, ...rest } = motion;
    onpick(rest);
  }
  function setSpeed(s: number) {
    if (motion) onpick({ ...motion, speed: s });
  }

  async function upload(file: File) {
    uploading = true;
    try {
      const m = await uploadMedia(file);
      if (!media.some((x) => x.url === m.url)) media = [m, ...media];
      if (m.mediaType !== 'audio') onpick({ kind: 'media', url: m.url, mediaType: m.mediaType });
      group = 'mine';
    } catch {
      app.notify(app.t('look.uploadFailed'));
    } finally {
      uploading = false;
    }
  }
</script>

<div class="lib">
  <div class="chips" role="tablist" aria-label={app.t('loops.groups')}>
    {#each groups as g (g)}
      <button role="tab" class="chip" aria-selected={group === g} onclick={() => (group = g)}>{app.t(`loops.group.${g}`)}</button>
    {/each}
  </div>

  {#if colors && motion}
    <div class="tune">
      <div class="row">
        <span class="lbl">{app.t('loops.colors')}</span>
        {#each colors as c, i (i)}
          <input type="color" value={c} aria-label="{app.t('loops.colors')} {i + 1}" onchange={(e) => setColor(i, (e.target as HTMLInputElement).value)} use:hint={app.t('loops.tip.color')} />
        {/each}
        {#if motion.colors}<button class="link" onclick={resetColors}>{app.t('loops.reset')}</button>{/if}
      </div>
      <label class="row">
        <span class="lbl">{app.t('loops.speed')}</span>
        <input type="range" min="0.25" max="3" step="0.25" value={motion.speed ?? 1} onchange={(e) => setSpeed(Number((e.target as HTMLInputElement).value))} />
        <span class="val">{(motion.speed ?? 1).toFixed(2).replace(/\.?0+$/, '')}×</span>
      </label>
    </div>
  {/if}

  {#if group === 'mine'}
    <div class="grid" style="--cols:{columns}">
      {#each media as m (m.url)}
        <button class="tile" aria-pressed={curMedia === m.url} onclick={() => onpick({ kind: 'media', url: m.url, mediaType: m.mediaType as 'image' | 'video' })} use:hint={app.t(m.mediaType === 'video' ? 'loops.tip.myVideo' : 'loops.tip.myPicture')}>
          {#if m.poster}<img src={m.poster} alt="" />{:else if m.mediaType === 'image'}<img src={m.url} alt="" />{:else}<video src={m.url} muted preload="metadata"></video>{/if}
          <span class="name">{m.name}</span>
        </button>
      {/each}
    </div>
    {#if !media.length}<p class="muted small">{app.t('loops.mineEmpty')}</p>{/if}
  {:else}
    <div class="grid" style="--cols:{columns}">
      {#each shown as l (l.id)}
        <button class="tile" aria-pressed={motion?.preset === l.id} onclick={() => pick(l.id)} use:hint={app.t('loops.tip.pick')}>
          <LoopTile preset={l.id} colors={motion?.preset === l.id ? motion.colors : undefined} speed={motion?.speed ?? 1} playing={motion?.preset === l.id} />
          <span class="name">{app.t(`editor.motion.${l.id}`)}</span>
        </button>
      {/each}
    </div>
  {/if}

  <button class="add" onclick={() => fileInput?.click()} disabled={uploading} use:hint={app.t('loops.tip.add')}>＋ {uploading ? app.t('loops.uploading') : app.t('loops.addOwn')}</button>
  <input bind:this={fileInput} type="file" accept="video/*,image/*" hidden onchange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) upload(f); (e.target as HTMLInputElement).value = ''; }} />

</div>

<style>
  .lib { display: flex; flex-direction: column; gap: 10px; }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; }
  .chip { min-height: 32px; padding: 0 10px; border-radius: 999px; font-size: 12.5px; background: var(--panel); border: 1px solid var(--line); color: var(--muted); }
  .chip[aria-selected='true'] { background: var(--panel-2); color: var(--text); border-color: var(--line-2); font-weight: 600; }
  .grid { display: grid; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); gap: 8px; }
  .tile { position: relative; aspect-ratio: 16 / 9; min-height: 0; padding: 0; border: 0; border-radius: 8px; overflow: hidden; box-shadow: 0 0 0 1px var(--line); background: #000; }
  .tile[aria-pressed='true'] { box-shadow: 0 0 0 2px var(--accent); }
  .tile img, .tile video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .name { position: absolute; left: 6px; right: 6px; bottom: 3px; font-size: 11px; font-weight: 600; color: #fff; text-shadow: 0 1px 3px #000, 0 0 6px rgba(0, 0, 0, 0.6); text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .add { min-height: 40px; border-style: dashed; }
  .tune { display: flex; flex-direction: column; gap: 8px; padding: 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--panel); }
  .row { display: flex; align-items: center; gap: 8px; margin: 0; }
  .lbl { font-size: 13px; color: var(--muted); min-width: 64px; }
  input[type='color'] { width: 40px; height: 32px; padding: 0; border: 1px solid var(--line); border-radius: 6px; background: none; }
  input[type='range'] { flex: 1; min-height: 28px; padding: 0; border: 0; background: transparent; accent-color: var(--accent); }
  .val { font-size: 13px; min-width: 36px; text-align: right; }
  .link { min-height: 30px; padding: 0 8px; font-size: 12px; background: transparent; border: 0; color: var(--accent); }
  .small { font-size: 12.5px; margin: 0; }
</style>
