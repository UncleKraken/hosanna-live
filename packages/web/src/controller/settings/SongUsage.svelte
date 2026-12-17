<script lang="ts">
  /** Settings › Songs and Bible: which songs went on screen, for CCLI reports. */
  import { app, api } from '../store.svelte';
  import Icon from '../shared/Icon.svelte';

  interface Row { songId: string; title: string; ccli?: string; count: number; first: number; last: number }

  const DAY = 86_400_000;
  const periods = [
    { key: 'usage.weeks4', days: 28 },
    { key: 'usage.months3', days: 91 },
    { key: 'usage.months6', days: 182 },
    { key: 'usage.year', days: 365 },
  ];
  let days = $state(91);
  let rows = $state<Row[] | null>(null);

  $effect(() => {
    const from = Date.now() - days * DAY;
    rows = null;
    api<Row[]>(`/api/usage?from=${from}`).then((r) => (rows = r)).catch(() => (rows = []));
  });

  const date = (ms: number) => new Date(ms).toLocaleDateString(app.locale, { day: 'numeric', month: 'short', year: 'numeric' });

  function download() {
    const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [['Title', 'CCLI', 'Times', 'First used', 'Last used'].join(',')];
    for (const r of rows ?? []) lines.push([q(r.title), q(r.ccli ?? ''), r.count, new Date(r.first).toISOString().slice(0, 10), new Date(r.last).toISOString().slice(0, 10)].join(','));
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `hosanna-live-song-usage-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
</script>

<section class="card">
  <h3>{app.t('usage.title')}</h3>
  <p class="muted small">{app.t('usage.help')}</p>
  <div class="bar">
    <label>{app.t('usage.period')}
      <select bind:value={days}>
        {#each periods as p (p.days)}<option value={p.days}>{app.t(p.key)}</option>{/each}
      </select>
    </label>
    <button onclick={download} disabled={!rows?.length}><Icon name="download" size={16} />{app.t('usage.download')}</button>
  </div>
  {#if rows === null}
    <p class="muted small">{app.t('common.loading')}</p>
  {:else if rows.length === 0}
    <p class="muted small">{app.t('usage.none')}</p>
  {:else}
    <table>
      <thead><tr><th>{app.t('usage.song')}</th><th>CCLI</th><th class="n">{app.t('usage.times')}</th><th>{app.t('usage.last')}</th></tr></thead>
      <tbody>
        {#each rows as r (r.songId)}
          <tr><td>{r.title}</td><td class="muted">{r.ccli ?? ''}</td><td class="n">{r.count}</td><td class="muted">{date(r.last)}</td></tr>
        {/each}
      </tbody>
    </table>
  {/if}
</section>

<style>
  h3 { margin: 0 0 4px; font-size: 16px; }
  .small { font-size: 13px; margin: 0 0 12px; }
  .bar { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; margin-bottom: 12px; }
  .bar label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  th, td { text-align: left; padding: 7px 8px; border-top: 1px solid var(--line); }
  th { font-weight: 600; color: var(--muted); font-size: 12px; border-top: 0; }
  .n { text-align: right; width: 70px; }
</style>
