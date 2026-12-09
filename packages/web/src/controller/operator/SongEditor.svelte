<script lang="ts">
  /**
   * Edit a song's words as plain text, PowerPoint-simple: one block per part
   * with a label line ("Verse 1", "Chorus"). Chords stay inline as [G].
   */
  import { importLyrics, type Song } from '@hosanna/core';
  import { app, api } from '../store.svelte';

  let { songId, onclose }: { songId: string; onclose: () => void } = $props();

  const LABELS: Record<string, string> = {
    verse: 'Verse',
    prechorus: 'Pre-Chorus',
    chorus: 'Chorus',
    bridge: 'Bridge',
    tag: 'Tag',
    intro: 'Intro',
    outro: 'Outro',
    ending: 'Ending',
    other: 'Verse',
  };

  let song = $state<Song | null>(null);
  let title = $state('');
  let text = $state('');
  let busy = $state(false);

  function toText(s: Song): string {
    const lang = s.languages[0] ?? 'und';
    const byId = new Map(s.sections.map((x) => [x.id, x]));
    const order = s.arrangements.find((a) => a.id === s.defaultArrangementId)?.order ?? s.sections.map((x) => x.id);
    return order
      .map((id) => byId.get(id))
      .filter((x) => !!x)
      .map((x) => `[${x!.label ?? `${LABELS[x!.kind] ?? 'Verse'}${x!.number ? ` ${x!.number}` : ''}`}]\n${(x!.lines[lang] ?? []).join('\n')}`)
      .join('\n\n');
  }

  $effect(() => {
    api<Song>(`/api/songs/${songId}`).then((s) => {
      song = s;
      title = s.title;
      text = toText(s);
    });
  });

  async function save() {
    if (!song) return;
    busy = true;
    try {
      const lang = song.languages[0] ?? 'und';
      const parsed = importLyrics(text, { language: lang, fallbackTitle: title }).song;
      // Keep translations when the parts still line up one to one.
      if (song.languages.length > 1 && parsed.sections.length === song.sections.length) {
        parsed.sections.forEach((sec, i) => {
          for (const l of song!.languages.slice(1)) {
            const old = song!.sections[i]!.lines[l];
            if (old) sec.lines[l] = old;
          }
        });
        parsed.languages = song.languages;
      }
      const updated: Song = {
        ...song,
        title: title.trim() || song.title,
        sections: parsed.sections,
        arrangements: parsed.arrangements,
        defaultArrangementId: parsed.defaultArrangementId,
        languages: parsed.languages.length ? parsed.languages : song.languages,
      };
      await api(`/api/songs/${song.id}`, { method: 'PUT', body: JSON.stringify({ ...updated, expectedVersion: song.version }) });
      app.notify(app.t('import.saved', { title: updated.title }));
      onclose();
    } catch {
      app.notify(app.t('common.error'));
    } finally {
      busy = false;
    }
  }
</script>

<div class="editor">
  <div class="head">
    <input class="title" bind:value={title} aria-label={app.t('import.titleLabel')} />
    <button onclick={onclose}>{app.t('common.cancel')}</button>
    <button class="primary" onclick={save} disabled={busy || !song}>{app.t('common.save')}</button>
  </div>
  <p class="muted help">{app.t('prepare.editHelp')}</p>
  <textarea bind:value={text} spellcheck="false" aria-label={app.t('prepare.editSong')}></textarea>
</div>

<style>
  .editor { height: 100%; display: flex; flex-direction: column; gap: 10px; }
  .head { display: flex; gap: 8px; }
  .title { flex: 1; font-size: 20px; font-weight: 600; }
  .help { margin: 0; font-size: 14px; }
  textarea { flex: 1; min-height: 300px; font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; font-size: 16px; line-height: 1.55; }
</style>
