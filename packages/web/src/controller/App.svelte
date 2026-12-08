<script lang="ts">
  import { onMount } from 'svelte';
  import { app, applyScale } from './store.svelte';
  import Pair from './Pair.svelte';
  import RolePicker from './RolePicker.svelte';
  import RemoteView from './remote/RemoteView.svelte';
  import OperatorApp from './operator/OperatorApp.svelte';
  import { groupSlides } from './shared/sections';
  import { setHapticsSource } from './shared/gestures';

  setHapticsSource(() => app.haptics);

  onMount(() => {
    document.documentElement.lang = app.locale;
    document.documentElement.dataset.theme = app.theme;
    applyScale(app.uiScale);
    app.connect();

    // Keyboard and presentation clickers (PageDown/PageUp) on every view.
    const onKey = (e: KeyboardEvent) => {
      if (!app.token || !app.view || app.view === 'singer') return;
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && app.view === 'operator') {
        e.preventDefault();
        app.send({ type: 'history.undo' });
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const operator = app.view === 'operator';
      // The planner never changes the screen; its arrow keys move through the plan.
      if (operator && app.mode === 'plan') return;
      const map: Record<string, () => void> = {
        ArrowRight: () => app.next(),
        ArrowDown: () => app.next(),
        PageDown: () => app.next(),
        ' ': () => app.next(),
        ArrowLeft: () => app.prev(),
        ArrowUp: () => app.prev(),
        PageUp: () => app.prev(),
        b: () => app.send({ type: 'output.black' }),
        '.': () => app.send({ type: 'output.black' }),
      };
      if (operator) {
        map.c = () => app.send({ type: 'layer.clear', layer: 'content' });
        map.l = () => app.send({ type: 'output.logo' });
        map.s = () => app.live && app.send({ type: 'stream.set', stream: { visible: !app.live.stream.visible } });
        map.Escape = () => app.send({ type: 'layer.clear', layer: 'all' });
        map.p = () => {
          const l = app.live?.layers;
          if (l?.video) app.send({ type: 'media.toggle', target: 'video' });
          else if (l?.audio) app.send({ type: 'media.toggle', target: 'audio' });
        };
        map.n = () => app.send({ type: 'item.next' });
      }
      if (/^[1-9]$/.test(e.key)) {
        const live = app.live?.live;
        const g = live ? groupSlides(live.slides, () => '', live.itemType)[Number(e.key) - 1] : undefined;
        if (g) map[e.key] = () => app.goToSlide(g.first);
      }
      const fn = map[e.key.length === 1 ? e.key.toLowerCase() : e.key] ?? map[e.key];
      if (fn) {
        e.preventDefault();
        fn();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
</script>

{#if !app.token}
  <Pair />
{:else if !app.view}
  <RolePicker />
{:else if app.view === 'operator'}
  <OperatorApp />
{:else}
  <RemoteView />
{/if}

{#if app.toast}
  <div class="toast" role="status">{app.toast}</div>
{/if}
