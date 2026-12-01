/** App-wide reactive state for the controller. */
import type { LiveState, Role } from '@hosanna/core';
import { createTranslator, negotiateLocale, type Translator } from '@hosanna/i18n';
import { Connection, type ConnStatus } from '../lib/connection';
import { readToken, saveToken } from '../lib/token';

const LOCALE_KEY = 'hosanna.locale';

function initialLocale(): string {
  try {
    const saved = localStorage.getItem(LOCALE_KEY);
    if (saved) return saved;
  } catch {
    /* ignore */
  }
  return negotiateLocale(navigator.languages ?? [navigator.language]);
}

class AppStore {
  token = $state<string | null>(readToken());
  status = $state<ConnStatus>('connecting');
  role = $state<Role | null>(null);
  live = $state.raw<LiveState | null>(null);
  locale = $state(initialLocale());
  t = $derived<Translator>(createTranslator(this.locale));
  /** Bumped when the host says the library changed, so lists reload. */
  libraryVersion = $state({ songs: 0, plans: 0, bibles: 0 });
  toast = $state<string | null>(null);
  conn: Connection | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  connect() {
    this.conn?.close();
    if (!this.token) return;
    this.conn = new Connection({
      client: 'controller',
      token: this.token,
      onState: (s) => {
        this.live = s;
        this.role = this.conn?.role ?? null;
      },
      onStatus: (s) => {
        this.status = s;
        if (s === 'unauthorized') this.logout();
      },
      onLibrary: (what) => {
        this.libraryVersion = { ...this.libraryVersion, [what]: this.libraryVersion[what] + 1 };
      },
      onError: () => this.notify(this.t('common.error')),
    });
  }

  login(token: string) {
    saveToken(token);
    this.token = token;
    this.connect();
  }

  logout() {
    saveToken(null);
    this.token = null;
    this.conn?.close();
    this.conn = null;
    this.live = null;
  }

  setLocale(locale: string) {
    this.locale = locale;
    document.documentElement.lang = locale;
    try {
      localStorage.setItem(LOCALE_KEY, locale);
    } catch {
      /* ignore */
    }
  }

  async send(cmd: Parameters<Connection['send']>[0]) {
    const r = (await this.conn?.send(cmd)) ?? { ok: false, code: 'offline' };
    if (!r.ok && r.code !== 'offline') this.notify(this.t('common.error'));
    return r;
  }

  notify(text: string) {
    this.toast = text;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toast = null), 3500);
  }

  /** "Verse 1", "Refreni" ... */
  label(key?: string, n?: number): string {
    if (!key) return '';
    return `${this.t(key)}${n ? ` ${n}` : ''}`;
  }
}

export const app = new AppStore();

/** Fetch from the host API with this device's token. */
export async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(app.token ? { authorization: `Bearer ${app.token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (res.status === 401) {
    app.logout();
    throw new ApiError(401, 'unauthorized');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? 'error', data);
  return data as T;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public data?: unknown,
  ) {
    super(code);
  }
}
