<script lang="ts">
  import { chordSegments } from './chords';

  /** `under`: the same lines in the language on screen, shown small under each chord line. */
  let { lines, chords = true, size = 'large', under = [] }: { lines: string[]; chords?: boolean; size?: 'large' | 'small'; under?: string[] } = $props();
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
    {#if under[i]}<div class="under">{under[i]}</div>{/if}
  {/each}
</div>

<style>
  .sheet { line-height: 1.15; }
  .line { margin-bottom: 0.55em; display: flex; flex-wrap: wrap; }
  .seg { display: inline-flex; flex-direction: column; white-space: pre; }
  .chord { color: var(--chord); font-weight: 700; font-size: 0.82em; padding-right: 0.35em; min-height: 1.1em; }
  .lyric { color: var(--text); }
  .under { margin: -0.4em 0 0.6em; font-size: 0.72em; font-style: italic; color: var(--muted); }
  .large { font-size: clamp(20px, 3.2vw, 38px); }
  .small { font-size: 18px; color: var(--muted); }
  .small .lyric { color: var(--muted); }
</style>
