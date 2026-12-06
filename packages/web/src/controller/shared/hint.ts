/**
 * Hover hints: a small bubble that says in plain words what a control does,
 * with its keyboard shortcut. Shown after a short pause on mouse hover or
 * keyboard focus. On touch screens: press and hold (a quick tap just works).
 *
 *   <button use:hint={{ text: 'Undo the last change', keys: 'Ctrl+Z' }}>
 *   <button use:hint={'Add a picture'}>
 */
export type HintValue = string | { text: string; keys?: string } | null | undefined;

let bubble: HTMLDivElement | null = null;
let showTimer: ReturnType<typeof setTimeout> | undefined;
let owner: HTMLElement | null = null;

const CSS = `
.hl-hint{position:fixed;z-index:1000;max-width:280px;padding:7px 10px;border-radius:8px;background:#f2f4f7;color:#14171c;
  font:500 13px/1.35 'Inter Variable',Inter,-apple-system,'Segoe UI',sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.35);
  pointer-events:none;opacity:0;transform:translateY(2px);transition:opacity 120ms ease,transform 120ms ease}
.hl-hint.on{opacity:1;transform:none}
.hl-hint kbd{display:inline-block;margin-left:8px;padding:0 5px;border:1px solid #c9ced8;border-radius:4px;background:#fff;
  font:600 11px/1.6 'Inter Variable',Inter,sans-serif;color:#4a5160}
`;

function ensureBubble(): HTMLDivElement {
  if (bubble) return bubble;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  bubble = document.createElement('div');
  bubble.className = 'hl-hint';
  bubble.setAttribute('role', 'tooltip');
  bubble.id = 'hl-hint';
  document.body.appendChild(bubble);
  return bubble;
}

function normalize(v: HintValue): { text: string; keys?: string } | null {
  if (!v) return null;
  return typeof v === 'string' ? { text: v } : v.text ? v : null;
}

function place(node: HTMLElement, b: HTMLDivElement) {
  const r = node.getBoundingClientRect();
  const bw = b.offsetWidth;
  const bh = b.offsetHeight;
  let left = r.left + r.width / 2 - bw / 2;
  left = Math.max(8, Math.min(left, window.innerWidth - bw - 8));
  let top = r.bottom + 8;
  if (top + bh > window.innerHeight - 8) top = r.top - bh - 8;
  b.style.left = `${left}px`;
  b.style.top = `${Math.max(8, top)}px`;
}

function hide() {
  clearTimeout(showTimer);
  owner?.removeAttribute('aria-describedby');
  owner = null;
  bubble?.classList.remove('on');
}

export function hint(node: HTMLElement, value: HintValue) {
  let current = normalize(value);
  // Screen readers get the words even without hovering.
  const setLabel = () => {
    if (current && !node.getAttribute('aria-label') && !node.textContent?.trim()) node.setAttribute('aria-label', current.text);
  };
  setLabel();

  const show = (delay: number) => {
    if (!current) return;
    clearTimeout(showTimer);
    showTimer = setTimeout(() => {
      if (!current || !node.isConnected) return;
      const b = ensureBubble();
      b.replaceChildren(document.createTextNode(current.text));
      if (current.keys) {
        const k = document.createElement('kbd');
        k.textContent = current.keys;
        b.append(k);
      }
      owner = node;
      node.setAttribute('aria-describedby', b.id);
      place(node, b);
      b.classList.add('on');
    }, delay);
  };
  // Touch: press and hold to see the hint; the tap that follows is not a click.
  let held = false;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  const onEnter = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || e.pointerType === 'pen') show(450);
  };
  const onTouchDown = (e: PointerEvent) => {
    if (e.pointerType !== 'touch' || !current) return;
    held = false;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      held = true;
      show(0);
    }, 550);
  };
  const onTouchEnd = () => {
    clearTimeout(holdTimer);
    if (held) setTimeout(hide, 1600);
  };
  const onClick = (e: MouseEvent) => {
    if (!held) return;
    held = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onContext = (e: Event) => {
    if (held) e.preventDefault();
  };
  const onFocus = () => {
    if (node.matches(':focus-visible')) show(250);
  };
  node.addEventListener('pointerenter', onEnter);
  node.addEventListener('pointerleave', (e: PointerEvent) => e.pointerType !== 'touch' && hide());
  node.addEventListener('pointerdown', (e: PointerEvent) => (e.pointerType === 'touch' ? onTouchDown(e) : hide()));
  node.addEventListener('pointerup', onTouchEnd);
  node.addEventListener('pointercancel', onTouchEnd);
  node.addEventListener('click', onClick, true);
  node.addEventListener('contextmenu', onContext);
  node.addEventListener('focus', onFocus);
  node.addEventListener('blur', hide);

  return {
    update(v: HintValue) {
      current = normalize(v);
      setLabel();
      if (owner === node && !current) hide();
    },
    destroy() {
      if (owner === node) hide();
      clearTimeout(holdTimer);
      node.removeEventListener('pointerenter', onEnter);
      node.removeEventListener('pointerup', onTouchEnd);
      node.removeEventListener('pointercancel', onTouchEnd);
      node.removeEventListener('click', onClick, true);
      node.removeEventListener('contextmenu', onContext);
      node.removeEventListener('focus', onFocus);
      node.removeEventListener('blur', hide);
    },
  };
}
