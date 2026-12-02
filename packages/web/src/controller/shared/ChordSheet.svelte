<script lang="ts">
  import { chordSegments } from './chords';

  let { lines, chords = true, size = 'large' }: { lines: string[]; chords?: boolean; size?: 'large' | 'small' } = $props();
</script>

<div class="sheet {size}">
  {#each lines as line, i (i)}
    <div class="line">
      {#each chordSegments(line) as seg, j (j)}
        <span class="seg">
          {#if chords}<span class="chord">{seg.chord || ' '}</span>{/if}<span class="lyric">{seg.text || ' '}</span>
        </span>
      {/each}
    </div>
  {/each}
</div>

<style>
  .sheet { line-height: 1.15; }
  .line { margin-bottom: 0.55em; display: flex; flex-wrap: wrap; }
  .seg { display: inline-flex; flex-direction: column; white-space: pre; }
  .chord { color: var(--chord); font-weight: 700; font-size: 0.82em; padding-right: 0.35em; min-height: 1.1em; }
  .lyric { color: var(--text); }
  .large { font-size: clamp(22px, 3.2vw, 38px); }
  .small { font-size: 18px; color: var(--muted); }
  .small .lyric { color: var(--muted); }
</style>
