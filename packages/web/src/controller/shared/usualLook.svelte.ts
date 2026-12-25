/**
 * Remembers the church's usual look while a Christmas one is on screen, so
 * going back after the holidays is one click. Kept on this computer.
 */
import { isChristmasBackground, type Background, type Look } from '@hosanna/core';

const KEY = 'hosanna.usualLook';
export interface UsualLook {
  look: Look;
  background: Background;
}

function read(): UsualLook | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as UsualLook | null;
    return v?.look && v.background ? v : null;
  } catch {
    return null;
  }
}

class Usual {
  saved = $state<UsualLook | null>(read());

  /** Call when a new background has gone on screen. `before` is what was there. */
  changed(before: UsualLook, after: Background) {
    if (!isChristmasBackground(after)) this.store(null);
    else if (!isChristmasBackground(before.background)) this.store(before);
  }

  private store(v: UsualLook | null) {
    this.saved = v;
    try {
      if (v) localStorage.setItem(KEY, JSON.stringify(v));
      else localStorage.removeItem(KEY);
    } catch {
      /* no storage: the way back lasts until the window closes */
    }
  }
}
export const usual = new Usual();
