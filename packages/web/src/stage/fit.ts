/**
 * Svelte action: make the text inside a box as big as fits. The box sets
 * `font-size: var(--fs)`; this picks --fs. Re-runs when the box resizes or
 * `key` changes (new slide, new text size).
 */
import { fitText } from '../lib/renderer';

export interface FitOptions {
  key: string;
  /** Largest size as a share of the box height (0.2 = a fifth). */
  max: number;
  min?: number;
}

export function fit(node: HTMLElement, opts: FitOptions) {
  let current = opts;
  let frame = 0;
  const run = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const h = node.clientHeight;
      if (!h) return;
      fitText(node, Math.max(16, Math.round(h * current.max)), current.min ?? 14);
    });
  };
  const ro = new ResizeObserver(run);
  ro.observe(node);
  run();
  return {
    update(next: FitOptions) {
      current = next;
      run();
    },
    destroy() {
      ro.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}
