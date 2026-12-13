/**
 * Hover hints: every control says what it does in plain words, plus its
 * keyboard shortcut. `use:hint={app.t('…')}` or `use:hint={{ text, key }}`.
 *
 * One shared bubble for the whole page; it appears after a short pause so it
 * never flickers while the mouse is just passing by. On touch screens a
 * long press (about half a second) shows it instead, and that press does not
 * also click the button.
 */
export type HintValue = string | { text: string; title?: string; key?: string; keys?: string } | null | undefined;

let bubble: HTMLDivElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let owner: HTMLElement | null = null;

function ensureBubble(): HTMLDivElement {
  if (bubble) return bubble;
  bubble = document.createElement('div');
  bubble.className = 'hl-hint';
  bubble.setAttribute('role', 'tooltip');
  bubble.id = 'hl-hint';
  document.body.appendChild(bubble);
  window.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);
  return bubble;
}

function normalize(v: HintValue): { text: string; title?: string; key?: string } | null {
  if (!v) return null;
  return typeof v === 'string' ? { text: v } : v.text ? { text: v.text, title: v.title, key: v.key ?? v.keys } : null;
}

function hide() {
  clearTimeout(timer);
  if (bubble) bubble.classList.remove('show');
  if (owner) owner.removeAttribute('aria-describedby');
  owner = null;
}

function place(el: HTMLElement, b: HTMLDivElement) {
  const r = el.getBoundingClientRect();
  const bw = b.offsetWidth;
  const bh = b.offsetHeight;
  const gap = 8;
  let top = r.bottom + gap;
  let below = true;
  if (top + bh > window.innerHeight - 6) {
    top = r.top - bh - gap;
    below = false;
  }
  let left = r.left + r.width / 2 - bw / 2;
  left = Math.max(6, Math.min(left, window.innerWidth - bw - 6));
  b.style.top = `${Math.max(6, top)}px`;
  b.style.left = `${left}px`;
  b.dataset.side = below ? 'below' : 'above';
  b.style.setProperty('--arrow-x', `${Math.max(12, Math.min(bw - 12, r.left + r.width / 2 - left))}px`);
}

function show(el: HTMLElement, v: { text: string; title?: string; key?: string }) {
  const b = ensureBubble();
  b.replaceChildren();
  if (v.title) {
    const t = document.createElement('strong');
    t.textContent = v.title;
    b.appendChild(t);
  }
  const p = document.createElement('span');
  p.textContent = v.text;
  b.appendChild(p);
  if (v.key) {
    const k = document.createElement('kbd');
    k.textContent = v.key;
    b.appendChild(k);
  }
  b.classList.add('show');
  place(el, b);
  owner = el;
  el.setAttribute('aria-describedby', 'hl-hint');
}

export function hint(el: HTMLElement, value: HintValue) {
  let current = normalize(value);
  // Icon-only buttons still need a name for screen readers.
  const setLabel = () => {
    if (current && !el.getAttribute('aria-label') && !el.textContent?.trim()) el.setAttribute('aria-label', current.title ?? current.text);
  };
  setLabel();
  const enter = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || !current) return;
    clearTimeout(timer);
    const v = current;
    timer = setTimeout(() => show(el, v), bubble?.classList.contains('show') ? 80 : 450);
  };
  const focus = () => {
    if (!current || !el.matches(':focus-visible')) return;
    show(el, current);
  };
  let pressTimer: ReturnType<typeof setTimeout> | undefined;
  let pressed = false;
  const down = (e: PointerEvent) => {
    hide();
    if (e.pointerType !== 'touch' || !current) return;
    pressed = false;
    const v = current;
    pressTimer = setTimeout(() => {
      pressed = true;
      show(el, v);
      timer = setTimeout(hide, 2500);
    }, 550);
  };
  const up = () => clearTimeout(pressTimer);
  // A long press only explains; it must not also press the button.
  const click = (e: Event) => {
    if (!pressed) return;
    pressed = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const noMenu = (e: Event) => pressed && e.preventDefault();
  el.addEventListener('pointerenter', enter);
  el.addEventListener('pointerleave', hide);
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('click', click, true);
  el.addEventListener('contextmenu', noMenu);
  el.addEventListener('focus', focus);
  el.addEventListener('blur', hide);
  return {
    update(v: HintValue) {
      current = normalize(v);
      setLabel();
      if (owner === el && current) show(el, current);
      else if (owner === el) hide();
    },
    destroy() {
      if (owner === el) hide();
      el.removeEventListener('pointerenter', enter);
      el.removeEventListener('pointerleave', hide);
      clearTimeout(pressTimer);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('click', click, true);
      el.removeEventListener('contextmenu', noMenu);
      el.removeEventListener('focus', focus);
      el.removeEventListener('blur', hide);
    },
  };
}
