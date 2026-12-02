/** Touch helpers for the remotes: swipe left/right on a slide to move. */

export interface SwipeOptions {
  onLeft: () => void;
  onRight: () => void;
  /** Called on a tap without movement. */
  onTap?: () => void;
}

/** Svelte action: horizontal swipe with mouse, pen or finger. */
export function swipe(node: HTMLElement, opts: SwipeOptions) {
  let x0 = 0;
  let y0 = 0;
  let t0 = 0;
  let id: number | null = null;
  const down = (e: PointerEvent) => {
    if (e.button > 0) return;
    id = e.pointerId;
    x0 = e.clientX;
    y0 = e.clientY;
    t0 = Date.now();
  };
  const up = (e: PointerEvent) => {
    if (id !== e.pointerId) return;
    id = null;
    const dx = e.clientX - x0;
    const dy = e.clientY - y0;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - t0 < 800) {
      buzz();
      // Swipe left (finger moves left) = next, like turning a page.
      if (dx < 0) opts.onLeft();
      else opts.onRight();
    } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      opts.onTap?.();
    }
  };
  const cancel = () => (id = null);
  node.addEventListener('pointerdown', down);
  node.addEventListener('pointerup', up);
  node.addEventListener('pointercancel', cancel);
  node.style.touchAction = 'pan-y';
  return {
    update(next: SwipeOptions) {
      opts = next;
    },
    destroy() {
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointerup', up);
      node.removeEventListener('pointercancel', cancel);
    },
  };
}

/** Short vibration on Android as touch feedback (iOS ignores it). */
let hapticsOn = () => true;
export function setHapticsSource(fn: () => boolean) {
  hapticsOn = fn;
}

export function buzz() {
  if (!hapticsOn()) return;
  try {
    navigator.vibrate?.(12);
  } catch {
    /* not supported */
  }
}

/** Keep a tablet's screen on while the remote is open. */
export function keepAwake(): () => void {
  type Sentinel = { release: () => Promise<void> };
  let sentinel: Sentinel | null = null;
  const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } };
  const request = async () => {
    try {
      if (document.visibilityState === 'visible') sentinel = (await nav.wakeLock?.request('screen')) ?? null;
    } catch {
      /* not allowed (e.g. plain http on some browsers) */
    }
  };
  const onVis = () => void request();
  void request();
  document.addEventListener('visibilitychange', onVis);
  return () => {
    document.removeEventListener('visibilitychange', onVis);
    void sentinel?.release().catch(() => {});
  };
}
