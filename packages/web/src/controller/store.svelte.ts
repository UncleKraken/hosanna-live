/** App-wide reactive state for the controller. */
import type { LiveState, Role } from '@hosanna/core';
import { createTranslator, matchLocale, negotiateLocale, type Translator } from '@hosanna/i18n';
import { Connection, type ConnStatus } from '../lib/connection';
import { readToken, saveToken } from '../lib/token';

const LOCALE_KEY = 'hosanna.locale';
const VIEW_KEY = 'hosanna.view';
const THEME_KEY = 'hosanna.theme';
const THEMES = ['dark', 'light', 'christmas'] as const;
export type Theme = (typeof THEMES)[number];

function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY) as Theme | null;
    return saved && THEMES.includes(saved) ? saved : 'dark';
  } catch {
    return 'dark';
  }
}

/** What this device shows. Chosen on first connect; changeable any time. */
export type View = 'singer' | 'musician' | 'preacher' | 'operator';
const VIEWS: View[] = ['singer', 'musician', 'preacher', 'operator'];

function readView(): View | null {
  try {
    const v = localStorage.getItem(VIEW_KEY) as View | null;
    return v && VIEWS.includes(v) ? v : null;
  } catch {
    return null;
  }
}

function initialLocale(): string {
  try {
    const saved = localStorage.getItem(LOCALE_KEY);
    const ok = saved && matchLocale(saved);
    if (ok) return ok;
  } catch {
    /* ignore */
  }
  return negotiateLocale(navigator.languages ?? [navigator.language]);
}

function readNumber(key: string, fallback: number): number {
  try {
    const v = Number(localStorage.getItem(key));
    return localStorage.getItem(key) !== null && Number.isFinite(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

/** Settings › Updates, as the host reports it (packages/server/src/updates.ts). */
export type UpdateMode = 'ask' | 'auto' | 'stay';
export type AppRelease = { version: string; date: string; test: boolean; notes: string; page: string; file: { url: string; size: number } };
export type UpdateStatus = {
  current: string;
  mode: UpdateMode;
  tests: boolean;
  canInstall: boolean;
  checking: boolean;
  checkedAt: number | null;
  newer: string | null;
  releases: AppRelease[];
  phase: 'idle' | 'downloading' | 'ready' | 'installing';
  target: string | null;
  percent: number;
  error: 'offline' | 'download' | 'backup' | null;
};

export type SidePanelId = 'service' | 'songs' | 'bible' | 'slides' | 'text' | 'backgrounds' | 'media' | 'timers' | 'import';

/** A wish to open the slide editor, from anywhere on the operator screen. */
export type DesignRequest = { kind: 'new' } | { kind: 'edit'; presentationId: string };

function readList(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function applyScale(scale: number) {
  // Root font size drives rem-free layouts through zoom; supported by Safari, Chrome and Firefox 126+.
  (document.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom = scale === 1 ? '' : String(scale);
}

class AppStore {
  token = $state<string | null>(readToken());
  status = $state<ConnStatus>('connecting');
  role = $state<Role | null>(null);
  live = $state.raw<LiveState | null>(null);
  locale = $state(initialLocale());
  /** Chosen view; the church computer's own window is always the operator. */
  chosenView = $state<View | null>(readView());
  view = $derived<View | null>(this.role === 'admin' && !this.chosenView ? 'operator' : this.chosenView);
  /** Dark, light or Christmas controller theme (per device). */
  theme = $state<Theme>(readTheme());
  /** Interface size on this device (1 = normal). */
  uiScale = $state(readNumber('hosanna.uiScale', 1));
  /** Vibrate on taps (Android). */
  haptics = $state(readNumber('hosanna.haptics', 1) === 1);
  /** Keep the screen awake on remotes. */
  stayAwake = $state(readNumber('hosanna.stayAwake', 1) === 1);
  /** Operator screen mode: plan the order of service, get slides ready, or run the service. */
  mode = $state<'plan' | 'prepare' | 'live'>('live');
  /** The service open in the planner (may differ from the one loaded live). */
  plannerPlanId = $state<string | null>(null);
  /** Which list the operator's left rail shows: the service order or a kind of content to add. */
  panel = $state<SidePanelId>('service');
  /** Open the slide editor (it lives in Prepare, so the screen never changes by accident). */
  designRequest = $state<DesignRequest | null>(null);
  /** Full-page settings on the operator screen. */
  settingsOpen = $state(false);
  settingsSection = $state<string>('general');
  /** First-launch setup and first-time hints (stored on the host, shared by its windows). */
  setup = $state<{ done: boolean; hints: boolean } | null>(null);
  /** Hints the operator closed with "Got it" on this computer. */
  seenHints = $state<string[]>(readList('hosanna.seenHints'));
  t = $derived<Translator>(createTranslator(this.locale));
  /** Bumped when the host says the library changed, so lists reload. */
  libraryVersion = $state({ songs: 0, plans: 0, bibles: 0, presentations: 0, media: 0 });
  /** App versions (church computer only); null until loaded. */
  updates = $state.raw<UpdateStatus | null>(null);
  /** Something to tell about: a newer version (unless they chose to stay), or one waiting for a restart. */
  updateNews = $derived<'ready' | 'newer' | null>(
    this.updates?.phase === 'ready' ? 'ready' : this.updates?.phase === 'idle' && this.updates.newer && this.updates.mode === 'ask' ? 'newer' : null,
  );
  /** Files dropped anywhere on the operator screen, waiting for the import panel. */
  droppedFiles = $state.raw<File[] | null>(null);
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
        if (what === 'updates') return void this.loadUpdates();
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
    this.locale = matchLocale(locale) ?? 'en';
    document.documentElement.lang = this.locale;
    document.documentElement.dir = createTranslator(this.locale).dir;
    try {
      localStorage.setItem(LOCALE_KEY, this.locale);
    } catch {
      /* ignore */
    }
  }

  setPref(key: 'uiScale' | 'haptics' | 'stayAwake', value: number | boolean) {
    if (key === 'uiScale') {
      this.uiScale = Number(value);
      applyScale(this.uiScale);
    } else this[key] = Boolean(value);
    try {
      localStorage.setItem(`hosanna.${key}`, String(typeof value === 'boolean' ? Number(value) : value));
    } catch {
      /* ignore */
    }
  }

  setTheme(theme: Theme) {
    this.theme = theme;
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* ignore */
    }
  }

  setView(view: View | null) {
    this.chosenView = view;
    try {
      if (view) localStorage.setItem(VIEW_KEY, view);
      else localStorage.removeItem(VIEW_KEY);
    } catch {
      /* ignore */
    }
  }

  async loadSetup() {
    if (this.role !== 'admin') return;
    this.setup = await api<{ done: boolean; hints: boolean }>('/api/setup').catch(() => ({ done: true, hints: false }));
  }

  async saveSetup(change: Partial<{ done: boolean; hints: boolean }>) {
    this.setup = { ...(this.setup ?? { done: false, hints: true }), ...change };
    await api('/api/setup', { method: 'PUT', body: JSON.stringify(change) }).catch(() => {});
  }

  async loadUpdates() {
    if (this.role !== 'admin') return;
    this.updates = await api<UpdateStatus>('/api/updates').catch(() => this.updates);
  }

  /** A first-time hint is shown until closed, and only while hints are on. */
  showHint(id: string): boolean {
    return !!this.setup?.hints && !this.seenHints.includes(id);
  }

  dismissHint(id: string) {
    this.seenHints = [...this.seenHints, id];
    try {
      localStorage.setItem('hosanna.seenHints', JSON.stringify(this.seenHints));
    } catch {
      /* ignore */
    }
  }

  resetHints() {
    this.seenHints = [];
    try {
      localStorage.removeItem('hosanna.seenHints');
    } catch {
      /* ignore */
    }
    this.saveSetup({ hints: true });
  }

  /** Open the slide editor on new slides or a saved presentation. */
  openDesigner(req: DesignRequest) {
    this.mode = 'prepare';
    this.designRequest = req;
  }

  openSettings(section = 'general') {
    this.settingsSection = section;
    this.settingsOpen = true;
  }

  next() {
    return this.send({ type: 'slide.next' });
  }

  prev() {
    return this.send({ type: 'slide.prev' });
  }

  /** Jump to the first slide of a song part occurrence. */
  goToSlide(index: number) {
    return this.send({ type: 'slide.go', index });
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

/** Fetch from the host API with this device's token, returning the raw response (files, PDFs). */
export async function apiRaw(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(path, {
    ...init,
    headers: { ...(app.token ? { authorization: `Bearer ${app.token}` } : {}), ...(init.headers ?? {}) },
  });
  if (res.status === 401) {
    app.logout();
    throw new ApiError(401, 'unauthorized');
  }
  return res;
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
