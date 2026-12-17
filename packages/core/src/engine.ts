/**
 * The core engine: the single authority over live state.
 *
 * Clients send commands; the engine validates the sender's role, applies the
 * command, increments the revision and emits a patch with only the top-level
 * keys that changed. Commands are applied in arrival order by one authority,
 * so two operators pressing "next" together move exactly one slide each,
 * never overwriting each other (design doc section 5).
 *
 * The engine has no I/O: content comes in through a ContentSource, and
 * changes go out through listeners. The server, tests and any future host
 * (headless box, Raspberry Pi) drive the same engine.
 */
import { newId } from './ids.js';
import { sanitizeMediaRef, type MediaRef, type Plan, type PlanItem, type Presentation, type Song } from './model.js';
import { canSend, type Command, type ErrorCode, type MediaTarget, type Role } from './protocol.js';
import { generateMediaSlides, generatePresentationSlides, generateSongSlides, generateTextSlides, type Slide, type SlideContent } from './slides.js';
import { itemMinutes, parseClock } from './plan.js';
import {
  initialState,
  playbackPosition,
  sanitizeBackground,
  sanitizeLook,
  sanitizeStreamLook,
  type Background,
  type LiveState,
  type Look,
  type StreamLook,
  type OutputInfo,
  type Playback,
  type SlideSummary,
  STAGE_LAYOUTS,
  timerElapsed,
  type StageLayout,
} from './state.js';
import { formatReference, parseReference, refToString, type ScriptureRef } from './bible/reference.js';

export interface PassageVerse {
  chapter: number;
  verse: number;
  text: string;
}

export interface PassageTranslation {
  id: string;
  abbreviation: string;
  language: string;
  verses: PassageVerse[];
}

export interface ContentSource {
  getPlan(id: string): Plan | undefined;
  getSong(id: string): Song | undefined;
  getPassage(ref: ScriptureRef, translations: string[]): PassageTranslation[];
  /** Imported presentations (PowerPoint, PDF, Keynote, ...). Optional for hosts without them. */
  getPresentation?(id: string): Presentation | undefined;
}

export type DispatchResult = { ok: true; rev: number } | { ok: false; code: ErrorCode; message?: string };

export interface Patch {
  rev: number;
  baseRev: number;
  changes: Partial<LiveState>;
}

type Listener = (patch: Patch, state: LiveState) => void;

/** Commands that change what is on screen are recorded for undo and the show log. */
const UNDOABLE = new Set<Command['type']>([
  'item.go', 'item.next', 'item.prev', 'slide.next', 'slide.prev', 'slide.go', 'bible.show', 'song.show', 'presentation.show',
  'text.show', 'countdown.show', 'look.set', 'background.set', 'layer.clear', 'output.black', 'output.logo', 'message.show', 'message.clear', 'plan.load',
  'plan.unload', 'media.show',
]);

/** Music fades out over this long when stopped, unless the command says otherwise. */
const AUDIO_FADE_MS = 2000;

const HISTORY_LIMIT = 100;

export interface ShowLogEntry {
  at: number;
  role: Role;
  cmd: Command;
}

export class Engine {
  private s: LiveState = initialState();
  /** State being built by the command in progress (settings apply to it). */
  private working: LiveState | null = null;
  private listeners = new Set<Listener>();
  private plan: Plan | null = null;
  /** Items shown without being in the plan (quick Bible lookup, song search). */
  private adhoc = new Map<string, PlanItem>();
  private slideCache = new Map<string, Slide[]>();
  private history: Array<Omit<LiveState, 'rev' | 'hostTime' | 'outputs' | 'devices' | 'stream' | 'stage' | 'practice'>> = [];
  readonly log: ShowLogEntry[] = [];
  /** Host clock (replaceable in tests). */
  private now: () => number = () => Date.now();

  constructor(
    private source: ContentSource,
    opts: {
      languages?: string[];
      translations?: string[];
      maxLines?: number;
      look?: Partial<Look>;
      background?: Background;
      stream?: Partial<StreamLook>;
      now?: () => number;
      stage?: { layout?: string; timerSec?: number; timerLabel?: string };
    } = {},
  ) {
    if (opts.now) this.now = opts.now;
    this.s.settings.languages = opts.languages ?? [];
    this.s.settings.translations = opts.translations ?? [];
    if (opts.maxLines && opts.maxLines >= 1 && opts.maxLines <= 8) this.s.settings.maxLines = Math.round(opts.maxLines);
    if (opts.look) this.s.look = sanitizeLook(opts.look);
    if (opts.stream) this.s.stream = sanitizeStreamLook(opts.stream);
    const bg = sanitizeBackground(opts.background);
    if (bg) this.s.layers.background = bg;
    const st = opts.stage;
    if (st?.layout && (STAGE_LAYOUTS as readonly string[]).includes(st.layout)) this.s.stage.layout = st.layout as StageLayout;
    if (typeof st?.timerSec === 'number' && st.timerSec >= 0 && st.timerSec <= 24 * 3600) this.s.stage.timer.durationSec = Math.round(st.timerSec);
    if (typeof st?.timerLabel === 'string') this.s.stage.timer.label = st.timerLabel.slice(0, 40);
  }

  /** The library item (song, presentation) behind a plan or ad-hoc item, if any. */
  itemRef(itemId: string | null): { type: PlanItem['type']; refId?: string } | undefined {
    const item = itemId ? this.findItem(itemId) : undefined;
    return item ? { type: item.type, ...(item.refId ? { refId: item.refId } : {}) } : undefined;
  }

  get state(): LiveState {
    return this.s;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  dispatch(cmd: Command, role: Role = 'operator'): DispatchResult {
    if (!cmd || typeof cmd !== 'object' || typeof (cmd as { type?: unknown }).type !== 'string') {
      return { ok: false, code: 'bad-request', message: 'command.type missing' };
    }
    if (!canSend(role, cmd.type)) return { ok: false, code: 'forbidden', message: cmd.type };

    const before = this.s;
    const next: LiveState = structuredClone(before);
    if (UNDOABLE.has(cmd.type)) this.pushHistory(before);
    let result: true | { code: ErrorCode; message?: string };
    try {
      this.working = next;
      result = this.apply(next, cmd);
    } catch (err) {
      result = { code: 'internal', message: err instanceof Error ? err.message : String(err) };
    } finally {
      this.working = null;
    }
    if (result !== true) {
      if (UNDOABLE.has(cmd.type)) this.history.pop();
      return { ok: false, ...result };
    }
    this.log.push({ at: Date.now(), role, cmd });
    if (this.log.length > 10_000) this.log.splice(0, this.log.length - 10_000);
    this.commit(before, next);
    return { ok: true, rev: this.s.rev };
  }

  /** Host-only: the desktop shell reports which outputs exist. */
  setOutputs(outputs: OutputInfo[]): void {
    const next = structuredClone(this.s);
    next.outputs = outputs;
    this.commit(this.s, next);
  }

  /** Host-only: number of connected controller devices. */
  setDevices(count: number): void {
    if (count === this.s.devices) return;
    const next = structuredClone(this.s);
    next.devices = count;
    this.commit(this.s, next);
  }

  /**
   * Host-only, called a few times a second: moves announcement loops on,
   * stops or continues videos that reached their end, and removes music that
   * finished or faded out.
   */
  tick(now: number = this.now()): void {
    const s = this.s;
    let next: LiveState | null = null;
    const edit = () => (next ??= structuredClone(this.s));
    const aa = s.live.autoAdvance;
    if (aa && !aa.paused && now >= aa.at && s.live.itemId && s.live.slides.length > 1) {
      const n = edit();
      this.working = n;
      try {
        this.resolveLive(n, s.live.itemId, (s.live.slideIndex + 1) % s.live.slides.length);
      } finally {
        this.working = null;
      }
    }
    const v = s.layers.video;
    if (v && v.playing && !v.loop && v.duration && playbackPosition(v, now) >= v.duration - 0.05) {
      const n = edit();
      const item = s.live.itemId ? this.findItem(s.live.itemId) : undefined;
      let moved = false;
      if (item?.videoEnd === 'next' && this.plan) {
        this.working = n;
        try {
          this.apply(n, { type: 'item.next' });
          this.advancePreview(n);
        } finally {
          this.working = null;
        }
        moved = n.live.itemId !== s.live.itemId;
      }
      if (!moved && n.layers.video) n.layers.video = { ...n.layers.video, playing: false, position: v.duration, at: now };
    }
    const a = s.layers.audio;
    if (a && ((a.stopAt && now >= a.stopAt) || (a.playing && !a.loop && a.duration && playbackPosition(a, now) >= a.duration))) {
      edit().layers.audio = null;
    }
    if (next) this.commit(this.s, next);
  }

  /** Slides of an item in the loaded plan, for previews in Prepare mode. */
  slidesForPlanItem(planId: string, itemId: string): Slide[] | undefined {
    const plan = this.plan?.id === planId ? this.plan : this.source.getPlan(planId);
    const item = plan?.items.find((i) => i.id === itemId);
    if (!item) return undefined;
    // Items of a plan that is not loaded must not pollute the cache.
    return this.plan?.id === planId ? this.slidesFor(item) : this.buildSlides(item);
  }

  /** Library content changed (song edited, plan saved): re-resolve what is live. */
  refresh(changed?: { planId?: string; songId?: string; presentationId?: string }): void {
    const next = structuredClone(this.s);
    // Editing slides that are on screen must not change the screen: the new
    // version shows when the operator moves to another slide or presses Show now.
    const liveItem = next.live.itemId ? this.findItem(next.live.itemId) : undefined;
    const keepLive = !!changed?.presentationId && liveItem?.type === 'presentation' && liveItem.refId === changed.presentationId;
    this.slideCache.clear();
    if (this.plan && (!changed || changed.planId === this.plan.id)) {
      const plan = this.source.getPlan(this.plan.id);
      if (plan) {
        // Removing the item that is on screen from the plan must not blank the screen.
        const liveId = next.live.itemId;
        const old = liveId ? this.plan.items.find((i) => i.id === liveId) : undefined;
        if (old && !plan.items.some((i) => i.id === liveId)) this.adhoc.set(old.id, old);
        this.plan = plan;
        next.plan = summarizePlan(plan);
      }
    }
    if (next.live.itemId && !keepLive) this.resolveLive(next, next.live.itemId, next.live.slideIndex);
    else if (keepLive && liveItem) next.live.slides = this.slidesFor(liveItem).map(summarizeSlide);
    this.commit(this.s, next);
  }

  // ---------------------------------------------------------------------

  private apply(s: LiveState, cmd: Command): true | { code: ErrorCode; message?: string } {
    switch (cmd.type) {
      case 'plan.load': {
        const plan = this.source.getPlan(cmd.planId);
        if (!plan) return { code: 'not-found', message: 'plan' };
        this.plan = plan;
        this.slideCache.clear();
        s.plan = summarizePlan(plan);
        // Section headings are never shown, so the first press of Next starts the first real item.
        s.preview = { itemId: plan.items.find((i) => i.type !== 'header')?.id ?? null, slideIndex: 0 };
        return true;
      }
      case 'plan.unload':
        this.plan = null;
        s.plan = null;
        s.preview = { itemId: null, slideIndex: 0 };
        return true;
      case 'item.go': {
        if (!this.findItem(cmd.itemId)) return { code: 'not-found', message: 'item' };
        this.resolveLive(s, cmd.itemId, cmd.slide ?? 0);
        this.advancePreview(s);
        return true;
      }
      case 'item.next':
      case 'item.prev': {
        const items = this.plan?.items.filter((i) => i.type !== 'header') ?? [];
        if (items.length === 0) return { code: 'not-found', message: 'plan' };
        const idx = items.findIndex((i) => i.id === s.live.itemId);
        const target = cmd.type === 'item.next' ? (idx < 0 ? 0 : idx + 1) : idx - 1;
        const item = items[target];
        if (!item) return true; // at either end: stay
        this.resolveLive(s, item.id, 0);
        this.advancePreview(s);
        return true;
      }
      case 'slide.next':
      case 'slide.prev': {
        if (!s.live.itemId) {
          if (cmd.type === 'slide.next' && s.preview.itemId && this.findItem(s.preview.itemId)?.type !== 'header') {
            this.resolveLive(s, s.preview.itemId, s.preview.slideIndex);
            this.advancePreview(s);
          } else if (cmd.type === 'slide.next' && this.plan) {
            // Nothing on screen yet: Next (or a clicker) starts the service at its first item.
            return this.apply(s, { type: 'item.next' });
          }
          return true;
        }
        const delta = cmd.type === 'slide.next' ? 1 : -1;
        const target = s.live.slideIndex + delta;
        if (target >= 0 && target < s.live.slides.length) {
          this.resolveLive(s, s.live.itemId, target);
          s.layers.contentVisible = true;
        } else if (target >= s.live.slides.length) {
          // End of item: continue into the next plan item, like PowerPoint.
          return this.apply(s, { type: 'item.next' });
        } else if (target < 0 && this.plan) {
          const items = this.plan.items.filter((i) => i.type !== 'header');
          const idx = items.findIndex((i) => i.id === s.live.itemId);
          const prev = items[idx - 1];
          if (prev) this.resolveLive(s, prev.id, this.slidesFor(prev).length - 1);
        }
        return true;
      }
      case 'slide.go': {
        if (!s.live.itemId) return { code: 'not-found', message: 'live item' };
        if (!Number.isInteger(cmd.index) || cmd.index < 0 || cmd.index >= s.live.slides.length) {
          return { code: 'bad-request', message: 'index' };
        }
        this.resolveLive(s, s.live.itemId, cmd.index);
        s.layers.contentVisible = true;
        return true;
      }
      case 'preview.set':
        if (!this.findItem(cmd.itemId)) return { code: 'not-found', message: 'item' };
        s.preview = { itemId: cmd.itemId, slideIndex: cmd.slide ?? 0 };
        return true;
      case 'bible.show': {
        const parsed = parseReference(cmd.reference);
        if (!parsed.ref) return { code: 'bad-request', message: 'reference' };
        const translations = cmd.translations?.length ? cmd.translations : s.settings.translations;
        const item: PlanItem = {
          id: `adhoc:${newId()}`,
          type: 'scripture',
          title: formatReference(parsed.ref, 'en'),
          reference: refToString(parsed.ref),
          translations,
        };
        if (this.slidesFor(item).length === 0) return { code: 'not-found', message: 'verses' };
        this.addAdhoc(item);
        this.resolveLive(s, item.id, 0);
        return true;
      }
      case 'song.show': {
        const song = this.source.getSong(cmd.songId);
        if (!song) return { code: 'not-found', message: 'song' };
        const item: PlanItem = {
          id: `adhoc:${newId()}`,
          type: 'song',
          title: song.title,
          refId: song.id,
          arrangementId: cmd.arrangementId,
        };
        this.addAdhoc(item);
        this.resolveLive(s, item.id, cmd.slide ?? 0);
        return true;
      }
      case 'presentation.show': {
        const pres = this.source.getPresentation?.(cmd.presentationId);
        if (!pres) return { code: 'not-found', message: 'presentation' };
        const item: PlanItem = { id: `adhoc:${newId()}`, type: 'presentation', title: pres.title, refId: pres.id };
        if (this.slidesFor(item).length === 0) return { code: 'not-found', message: 'slides' };
        this.addAdhoc(item);
        this.resolveLive(s, item.id, cmd.slide ?? 0);
        return true;
      }
      case 'text.show': {
        if (!cmd.text?.trim()) return { code: 'bad-request', message: 'text' };
        const item: PlanItem = { id: `adhoc:${newId()}`, type: 'custom', title: cmd.title ?? '', text: cmd.text };
        this.addAdhoc(item);
        this.resolveLive(s, item.id, 0);
        return true;
      }
      case 'countdown.show': {
        const seconds = Math.round(Number(cmd.seconds));
        if (!Number.isFinite(seconds) || seconds < 1 || seconds > 24 * 3600) return { code: 'bad-request', message: 'seconds' };
        const item: PlanItem = { id: `adhoc:${newId()}`, type: 'countdown', title: cmd.title ?? '', durationSec: seconds };
        this.addAdhoc(item);
        this.resolveLive(s, item.id, 0);
        return true;
      }
      case 'look.set':
        s.look = sanitizeLook(cmd.look, s.look);
        return true;
      case 'stream.set':
        s.stream = sanitizeStreamLook(cmd.stream, s.stream);
        return true;
      case 'background.set': {
        const bg = sanitizeBackground(cmd.background);
        if (!bg) return { code: 'bad-request', message: 'background' };
        s.layers.background = bg;
        return true;
      }
      case 'layer.clear':
        if (cmd.layer === 'content' || cmd.layer === 'all') {
          s.layers.contentVisible = false;
          // A hidden video stops: showing the slide again starts it from the top.
          s.layers.video = null;
          s.live.autoAdvance = null;
        }
        if (cmd.layer === 'all' && s.layers.audio && !s.layers.audio.stopAt) s.layers.audio = { ...s.layers.audio, stopAt: this.now() + AUDIO_FADE_MS };
        if (cmd.layer === 'message' || cmd.layer === 'all') s.layers.message = null;
        if (cmd.layer === 'background' || cmd.layer === 'all') s.layers.background = { kind: 'color', color: '#000000' };
        if (cmd.layer === 'all') {
          s.layers.logo = false;
          s.layers.black = false;
        }
        return true;
      case 'output.black':
        s.layers.black = cmd.on ?? !s.layers.black;
        return true;
      case 'practice.set':
        s.practice = cmd.on ?? !s.practice;
        return true;
      case 'output.logo':
        s.layers.logo = cmd.on ?? !s.layers.logo;
        return true;
      case 'message.show':
        if (!cmd.text?.trim()) return { code: 'bad-request', message: 'text' };
        s.layers.message = cmd.text.trim().slice(0, 300);
        return true;
      case 'message.clear':
        s.layers.message = null;
        return true;
      case 'settings.languages':
        if (!Array.isArray(cmd.languages)) return { code: 'bad-request' };
        s.settings.languages = cmd.languages.filter((l) => typeof l === 'string').slice(0, 2);
        this.slideCache.clear();
        if (s.live.itemId) this.resolveLive(s, s.live.itemId, s.live.slideIndex);
        return true;
      case 'settings.translations':
        if (!Array.isArray(cmd.translations)) return { code: 'bad-request' };
        s.settings.translations = cmd.translations.filter((l) => typeof l === 'string').slice(0, 2);
        this.slideCache.clear();
        if (s.live.itemId) this.resolveLive(s, s.live.itemId, s.live.slideIndex);
        return true;
      case 'settings.maxLines': {
        const n = Math.round(Number(cmd.maxLines));
        if (!(n >= 1 && n <= 8)) return { code: 'bad-request', message: 'maxLines' };
        s.settings.maxLines = n;
        this.slideCache.clear();
        if (s.live.itemId) this.resolveLive(s, s.live.itemId, s.live.slideIndex);
        return true;
      }
      case 'history.undo': {
        const prev = this.history.pop();
        if (!prev) return true;
        const playing = { video: s.layers.video, audio: s.layers.audio };
        Object.assign(s, structuredClone(prev));
        // Media comes back where it is now (same file) or resumes from where it was.
        for (const t of ['video', 'audio'] as const) {
          const restored = s.layers[t];
          if (!restored) continue;
          const cur = playing[t];
          s.layers[t] = cur && cur.url === restored.url ? cur : { ...restored, at: this.now(), stopAt: undefined };
        }
        if (s.live.autoAdvance) s.live.autoAdvance = { ...s.live.autoAdvance, at: this.now() + s.live.autoAdvance.everySec * 1000 };
        if (s.plan) this.plan = this.source.getPlan(s.plan.id) ?? this.plan;
        else this.plan = null;
        return true;
      }
      case 'media.show': {
        const media = sanitizeMediaRef(cmd.media);
        if (!media) return { code: 'bad-request', message: 'media' };
        if (media.mediaType === 'audio') {
          s.layers.audio = newPlayback(media, this.now(), cmd.loop ?? false, s.layers.audio?.volume ?? 1);
          return true;
        }
        const item: PlanItem = {
          id: `adhoc:${newId()}`,
          type: 'media',
          title: media.name ?? '',
          media,
          videoEnd: cmd.loop ? 'loop' : 'stop',
        };
        this.addAdhoc(item);
        this.resolveLive(s, item.id, 0);
        return true;
      }
      case 'media.play':
      case 'media.pause':
      case 'media.toggle':
      case 'media.seek':
      case 'media.volume':
      case 'media.loop':
      case 'media.stop': {
        if (cmd.target !== 'video' && cmd.target !== 'audio') return { code: 'bad-request', message: 'target' };
        const cur = s.layers[cmd.target];
        if (!cur) return { code: 'not-found', message: cmd.target };
        const r = this.transport(s, cmd.target, cur, cmd);
        return r;
      }
      case 'autoadvance.pause': {
        const aa = s.live.autoAdvance;
        if (!aa) return { code: 'not-found', message: 'loop' };
        const paused = cmd.on ?? !aa.paused;
        s.live.autoAdvance = { ...aa, paused, at: this.now() + aa.everySec * 1000 };
        return true;
      }
      case 'stage.message': {
        const text = typeof cmd.text === 'string' ? cmd.text.trim().slice(0, 200) : '';
        s.stage.message = text ? { text, at: Date.now() } : null;
        return true;
      }
      case 'stage.message.clear':
        s.stage.message = null;
        return true;
      case 'stage.timer': {
        const t = s.stage.timer;
        const now = Date.now();
        const action = cmd.action === 'toggle' ? (t.startedAt ? 'pause' : 'start') : cmd.action;
        if (action === 'start') {
          if (!t.startedAt) t.startedAt = now;
        } else if (action === 'pause') {
          t.elapsedMs = timerElapsed(t, now);
          t.startedAt = null;
        } else if (action === 'reset') {
          t.elapsedMs = 0;
          t.startedAt = null;
        } else if (action === 'set') {
          if (cmd.seconds !== undefined) {
            const sec = Math.round(Number(cmd.seconds));
            if (!Number.isFinite(sec) || sec < 0 || sec > 24 * 3600) return { code: 'bad-request', message: 'seconds' };
            t.durationSec = sec;
          }
          if (typeof cmd.label === 'string') t.label = cmd.label.trim().slice(0, 40);
          // Changing the length keeps the time already run: the preacher can
          // stretch a sermon without losing the clock. Reset is its own action.
        } else return { code: 'bad-request', message: 'action' };
        return true;
      }
      case 'stage.layout':
        if (!STAGE_LAYOUTS.includes(cmd.layout)) return { code: 'bad-request', message: 'layout' };
        s.stage.layout = cmd.layout;
        return true;
      case 'stage.endsAt': {
        if (cmd.at === null) {
          s.stage.endsAt = null;
          return true;
        }
        const at = Number(cmd.at);
        if (!Number.isFinite(at) || Math.abs(at - Date.now()) > 24 * 3600 * 1000) return { code: 'bad-request', message: 'at' };
        s.stage.endsAt = Math.round(at);
        return true;
      }
      default: {
        const unknown: never = cmd;
        return { code: 'bad-request', message: `unknown command ${(unknown as { type: string }).type}` };
      }
    }
  }

  private transport(
    s: LiveState,
    target: MediaTarget,
    cur: Playback,
    cmd: Extract<Command, { type: `media.${'play' | 'pause' | 'toggle' | 'seek' | 'volume' | 'loop' | 'stop'}` }>,
  ): true | { code: ErrorCode; message?: string } {
    const now = this.now();
    const p: Playback = { ...cur, position: playbackPosition(cur, now), at: now };
    const atEnd = !!p.duration && !p.loop && p.position >= p.duration - 0.05;
    switch (cmd.type) {
      case 'media.play':
        if (atEnd) p.position = 0;
        p.playing = true;
        delete p.stopAt;
        break;
      case 'media.pause':
        p.playing = false;
        break;
      case 'media.toggle':
        if (!p.playing && atEnd) p.position = 0;
        p.playing = !p.playing;
        delete p.stopAt;
        break;
      case 'media.seek': {
        const pos = Number(cmd.position);
        if (!Number.isFinite(pos)) return { code: 'bad-request', message: 'position' };
        p.position = Math.max(0, p.duration ? Math.min(pos, p.duration) : pos);
        break;
      }
      case 'media.volume': {
        const v = Number(cmd.volume);
        if (!Number.isFinite(v)) return { code: 'bad-request', message: 'volume' };
        p.volume = Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;
        break;
      }
      case 'media.loop':
        p.loop = !!cmd.on;
        break;
      case 'media.stop': {
        if (target === 'video') {
          s.layers.video = null;
          s.layers.contentVisible = false;
          s.live.autoAdvance = null;
          return true;
        }
        const fade = cmd.fadeMs === undefined ? AUDIO_FADE_MS : Math.min(10_000, Math.max(0, Number(cmd.fadeMs) || 0));
        if (fade === 0 || !p.playing) {
          s.layers.audio = null;
          return true;
        }
        p.stopAt = now + fade;
        break;
      }
    }
    s.layers[target] = p;
    return true;
  }

  private findItem(id: string): PlanItem | undefined {
    return this.plan?.items.find((i) => i.id === id) ?? this.adhoc.get(id);
  }

  private addAdhoc(item: PlanItem): void {
    this.adhoc.set(item.id, item);
    // Keep only recent ad-hoc items (they back undo history).
    if (this.adhoc.size > HISTORY_LIMIT + 10) {
      const first = this.adhoc.keys().next().value;
      if (first) {
        this.adhoc.delete(first);
        this.slideCache.delete(first);
      }
    }
  }

  slidesFor(item: PlanItem): Slide[] {
    const cached = this.slideCache.get(item.id);
    if (cached) return cached;
    const slides = this.buildSlides(item);
    this.slideCache.set(item.id, slides);
    return slides;
  }

  private buildSlides(item: PlanItem): Slide[] {
    let slides: Slide[] = [];
    const settings = (this.working ?? this.s).settings;
    const langs = item.languages?.length ? item.languages : settings.languages;
    switch (item.type) {
      case 'song': {
        const song = item.refId ? this.source.getSong(item.refId) : undefined;
        if (song) {
          slides = generateSongSlides(song, {
            arrangementId: item.arrangementId,
            languages: langs.length ? langs : undefined,
            maxLines: settings.maxLines,
          });
        }
        break;
      }
      case 'scripture': {
        const parsed = item.reference ? parseReference(item.reference) : {};
        if (parsed.ref) {
          const translations = item.translations?.length ? item.translations : settings.translations;
          slides = scriptureSlides(parsed.ref, this.source.getPassage(parsed.ref, translations));
        }
        break;
      }
      case 'custom':
      case 'announcement':
        slides = generateTextSlides(item.text ?? item.title);
        break;
      case 'header':
        slides = [];
        break;
      case 'media':
        slides = item.media ? generateMediaSlides(item.media, item.title) : item.title ? generateTextSlides(item.title) : [];
        break;
      case 'presentation': {
        const pres = item.refId ? this.source.getPresentation?.(item.refId) : undefined;
        slides = pres ? generatePresentationSlides(pres) : [];
        break;
      }
      case 'countdown': {
        const seconds = item.durationSec && item.durationSec > 0 ? item.durationSec : 300;
        slides = [
          {
            id: 'countdown',
            groupIndex: 0,
            languages: ['und'],
            lines: { und: item.title ? [item.title] : [] },
            countdown: { to: 0, seconds },
          },
        ];
        break;
      }
      default:
        slides = item.title ? generateTextSlides(item.title) : [];
    }
    return slides;
  }

  private resolveLive(s: LiveState, itemId: string, slideIndex: number): void {
    const item = this.findItem(itemId);
    if (!item) {
      s.live = { itemId: null, itemTitle: null, itemType: null, slideIndex: 0, slides: [], content: null, next: null, autoAdvance: null };
      s.layers.video = null;
      return;
    }
    const slides = this.slidesFor(item);
    const index = Math.max(0, Math.min(slideIndex, slides.length - 1));
    const current = slides[index];
    const following = slides[index + 1];
    const previous = s.live;
    s.live = {
      itemId,
      itemTitle: item.title,
      itemType: item.type,
      itemLanguages: item.type === 'song' && item.refId ? this.source.getSong(item.refId)?.languages : undefined,
      slideIndex: index,
      slides: slides.map(summarizeSlide),
      content: current ? toContent(current) : null,
      next: following ? toContent(following) : this.nextItemFirstSlide(itemId),
      autoAdvance: null,
    };
    const now = this.now();
    const same = previous.itemId === itemId && previous.slideIndex === index;
    // Announcement loop: keep the timer on a refresh, restart it on a new slide.
    const every = item.loopSec && item.loopSec > 0 && slides.length > 1 ? Math.min(3600, Math.max(1, item.loopSec)) : 0;
    if (every) {
      const prevAa = previous.itemId === itemId ? previous.autoAdvance : null;
      s.live.autoAdvance = same && prevAa ? prevAa : { everySec: every, at: now + every * 1000, paused: prevAa?.paused ?? false };
    }
    // Video slide: starts playing when it goes live; a refresh keeps its place.
    const video = current?.video;
    if (video) {
      const keep = same && s.layers.video?.url === video.url ? s.layers.video : null;
      s.layers.video = keep ?? {
        ...newPlayback({ url: video.url, mediaType: 'video', name: video.name, duration: item.media?.duration }, now, item.videoEnd === 'loop', s.layers.video?.volume ?? 1),
      };
    } else {
      s.layers.video = null;
    }
    // Music item: starts the music layer; the screen keeps what it shows.
    const audio = current?.audio;
    if (audio && !(same && s.layers.audio?.url === audio.url && !s.layers.audio.stopAt)) {
      s.layers.audio = newPlayback({ url: audio.url, mediaType: 'audio', name: audio.name, duration: item.media?.duration }, now, item.videoEnd === 'loop', s.layers.audio?.volume ?? 1);
    }
    // Sound on a designed slide: starts with the slide; stops on its own when its time is over.
    const sound = current?.design?.audio;
    const playingNow = s.layers.audio;
    if (sound) {
      if (!(playingNow?.url === sound.url && !playingNow.stopAt)) {
        s.layers.audio = {
          ...newPlayback({ url: sound.url, mediaType: 'audio', name: sound.name, duration: sound.duration }, now, sound.loop, sound.volume),
          ...(sound.until !== 'service' ? { scope: { until: sound.until, itemId, slideIndex: index } } : {}),
        };
      } else if (sound.until !== 'service') {
        s.layers.audio = { ...playingNow, scope: { until: sound.until, itemId, slideIndex: index } };
      }
    } else if (playingNow?.scope && !playingNow.stopAt && !audio) {
      const sc = playingNow.scope;
      const over = sc.itemId !== itemId || (sc.until === 'slide' && sc.slideIndex !== index);
      if (over) s.layers.audio = { ...playingNow, stopAt: now + AUDIO_FADE_MS };
    }
    const cd = s.live.content?.countdown;
    if (cd) {
      // A countdown starts when it goes live and keeps running across refreshes.
      const keep = previous.itemId === itemId && previous.content?.countdown?.to ? previous.content.countdown.to : 0;
      cd.to = keep || Date.now() + cd.seconds * 1000;
    }
    s.layers.contentVisible = true;
  }

  private nextItemFirstSlide(itemId: string): SlideContent | null {
    if (!this.plan) return null;
    const items = this.plan.items.filter((i) => i.type !== 'header');
    const idx = items.findIndex((i) => i.id === itemId);
    const next = idx >= 0 ? items[idx + 1] : undefined;
    const first = next ? this.slidesFor(next)[0] : undefined;
    return first ? toContent(first) : null;
  }

  private advancePreview(s: LiveState): void {
    if (!this.plan || !s.live.itemId) return;
    const items = this.plan.items.filter((i) => i.type !== 'header');
    const idx = items.findIndex((i) => i.id === s.live.itemId);
    if (idx >= 0) s.preview = { itemId: items[idx + 1]?.id ?? null, slideIndex: 0 };
  }

  private pushHistory(state: LiveState): void {
    // Stream settings are set-up, not show content, and the stage timer and messages must never
    // be reset by undoing a slide: undo never changes them.
    const { rev: _rev, hostTime: _t, outputs: _o, devices: _d, stream: _st, stage: _sg, practice: _pr, ...rest } = state;
    this.history.push(structuredClone(rest));
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
  }

  private commit(before: LiveState, next: LiveState): void {
    const changes: Partial<LiveState> = {};
    let changed = false;
    for (const key of Object.keys(next) as Array<keyof LiveState>) {
      if (key === 'rev' || key === 'hostTime') continue;
      if (JSON.stringify(before[key]) !== JSON.stringify(next[key])) {
        (changes as Record<string, unknown>)[key] = next[key];
        changed = true;
      }
    }
    if (!changed) return;
    next.rev = before.rev + 1;
    next.hostTime = Date.now();
    changes.hostTime = next.hostTime;
    this.s = next;
    const patch: Patch = { rev: next.rev, baseRev: before.rev, changes };
    for (const fn of this.listeners) fn(patch, next);
  }
}

function summarizePlan(plan: Plan): NonNullable<LiveState['plan']> {
  return {
    id: plan.id,
    name: plan.name,
    ...(parseClock(plan.startTime) !== undefined ? { startTime: plan.startTime } : {}),
    items: plan.items.map((i) => ({
      id: i.id,
      type: i.type,
      title: i.title,
      notes: i.notes,
      minutes: i.type === 'header' ? 0 : itemMinutes(i),
      ...(i.refId ? { refId: i.refId } : {}),
      ...(i.media ? { mediaType: i.media.mediaType } : {}),
      ...(i.loopSec ? { loopSec: i.loopSec } : {}),
      ...(i.videoEnd ? { videoEnd: i.videoEnd } : {}),
    })),
  };
}

function summarizeSlide(slide: Slide): SlideSummary {
  const primary = slide.languages[0];
  const lines = primary ? (slide.lines[primary] ?? []) : [];
  return {
    id: slide.id,
    labelKey: slide.labelKey,
    labelNumber: slide.labelNumber,
    groupIndex: slide.groupIndex,
    preview: lines.slice(0, 2).join(' / '),
    text: lines,
    ...(slide.countdown ? { countdownSec: slide.countdown.seconds } : {}),
    ...(slide.image ? { image: slide.image.url, ...(slide.image.cover ? {} : { imageOnly: true }) } : {}),
    ...(slide.design ? { design: slide.design } : {}),
    ...(slide.video ? { video: slide.video.url } : {}),
    ...(slide.audio ? { audio: slide.audio.url } : {}),
  };
}

function newPlayback(media: MediaRef, now: number, loop: boolean, volume: number): Playback {
  return {
    url: media.url,
    ...(media.name ? { name: media.name } : {}),
    playing: true,
    position: 0,
    at: now,
    ...(media.duration ? { duration: media.duration } : {}),
    loop,
    volume,
  };
}

function toContent(slide: Slide): SlideContent {
  const { lines, languages, labelKey, labelNumber, footer, chords, chordsLanguage, countdown, image, notes, design, video, audio } = slide;
  return {
    lines,
    languages,
    labelKey,
    labelNumber,
    footer,
    ...(chords ? { chords } : {}),
    ...(chordsLanguage ? { chordsLanguage } : {}),
    ...(countdown ? { countdown: { ...countdown } } : {}),
    ...(image ? { image: { ...image } } : {}),
    ...(notes ? { notes } : {}),
    ...(design ? { design } : {}),
    ...(video ? { video: { ...video } } : {}),
    ...(audio ? { audio: { ...audio } } : {}),
  };
}

/** One verse per slide; parallel translations side by side. */
export function scriptureSlides(ref: ScriptureRef, passage: PassageTranslation[]): Slide[] {
  const primary = passage.find((p) => p.verses.length > 0);
  if (!primary) return [];
  const languages = passage.filter((p) => p.verses.length > 0).map((p) => p.id);
  return primary.verses.map((v, i) => {
    const lines: Record<string, string[]> = {};
    const footers: string[] = [];
    for (const t of passage) {
      const match = t.verses.find((x) => x.chapter === v.chapter && x.verse === v.verse);
      if (!match) continue;
      lines[t.id] = [match.text];
      footers.push(
        `${formatReference({ book: ref.book, chapter: v.chapter, verseStart: v.verse }, t.language)} (${t.abbreviation})`,
      );
    }
    return {
      id: `${ref.book}.${v.chapter}.${v.verse}`,
      groupIndex: i,
      languages,
      lines,
      footer: [...new Set(footers)].join('  ·  '),
    };
  });
}
