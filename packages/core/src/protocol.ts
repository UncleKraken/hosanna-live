/**
 * Command protocol, version 1. This is also the public API (design doc
 * section 11, decision 9): the controller, the HTTP API and future Stream Deck
 * / Companion integrations all send these same commands. Add commands freely;
 * never change the meaning of an existing one without bumping PROTOCOL_VERSION.
 */
import type { MediaRef } from './model.js';
import type { Background, LiveState, Look, StageLayout, StreamLook } from './state.js';

export const PROTOCOL_VERSION = 1;

export type Role = 'admin' | 'operator' | 'editor' | 'stage' | 'viewer';

export type LayerName = 'background' | 'content' | 'props' | 'message';

export type Command =
  | { type: 'plan.load'; planId: string }
  | { type: 'plan.unload' }
  | { type: 'item.go'; itemId: string; slide?: number }
  | { type: 'item.next' }
  | { type: 'item.prev' }
  | { type: 'slide.next' }
  | { type: 'slide.prev' }
  | { type: 'slide.go'; index: number }
  | { type: 'preview.set'; itemId: string; slide?: number }
  | { type: 'bible.show'; reference: string; translations?: string[] }
  | { type: 'song.show'; songId: string; arrangementId?: string; slide?: number }
  | { type: 'presentation.show'; presentationId: string; slide?: number }
  | { type: 'text.show'; text: string; title?: string }
  | { type: 'countdown.show'; seconds: number; title?: string }
  | { type: 'look.set'; look: Partial<Look> }
  | { type: 'background.set'; background: Background }
  | { type: 'stream.set'; stream: Partial<StreamLook> }
  | { type: 'layer.clear'; layer: LayerName | 'all' }
  | { type: 'output.black'; on?: boolean }
  | { type: 'practice.set'; on?: boolean }
  | { type: 'output.logo'; on?: boolean }
  | { type: 'message.show'; text: string }
  | { type: 'message.clear' }
  | { type: 'settings.languages'; languages: string[] }
  | { type: 'settings.translations'; translations: string[] }
  | { type: 'settings.maxLines'; maxLines: number }
  | { type: 'history.undo' }
  /** Show a library file now: a picture or video fills the screen; music starts playing under everything. */
  | { type: 'media.show'; media: MediaRef; loop?: boolean }
  | { type: 'media.play'; target: MediaTarget }
  | { type: 'media.pause'; target: MediaTarget }
  | { type: 'media.toggle'; target: MediaTarget }
  /** Jump to this many seconds into the file. */
  | { type: 'media.seek'; target: MediaTarget; position: number }
  | { type: 'media.volume'; target: MediaTarget; volume: number }
  | { type: 'media.loop'; target: MediaTarget; on: boolean }
  /** Stop: music fades out over `fadeMs` (default 2 s); a video leaves the screen. */
  | { type: 'media.stop'; target: MediaTarget; fadeMs?: number }
  /** Pause or resume an announcement loop. */
  | { type: 'autoadvance.pause'; on?: boolean }
  /** Private message to stage screens and team devices; empty text clears it. */
  | { type: 'stage.message'; text: string }
  | { type: 'stage.message.clear' }
  /**
   * The shared timer. start / pause / toggle / reset; `set` changes the
   * countdown length (seconds, 0 = count up) and/or label, keeping the time already run.
   */
  | { type: 'stage.timer'; action: 'start' | 'pause' | 'toggle' | 'reset' | 'set'; seconds?: number; label?: string }
  | { type: 'stage.layout'; layout: StageLayout }
  /** When the service should end (host ms since epoch), or null to clear. */
  | { type: 'stage.endsAt'; at: number | null };

/** The video on screen, or the music layer. */
export type MediaTarget = 'video' | 'audio';

export type CommandType = Command['type'];

/** Which roles may send which command. The host enforces this for every command. */
const OPERATE: Role[] = ['admin', 'operator'];
export const COMMAND_ROLES: Record<CommandType, Role[]> = {
  'plan.load': OPERATE,
  'plan.unload': OPERATE,
  'item.go': OPERATE,
  'item.next': OPERATE,
  'item.prev': OPERATE,
  'slide.next': OPERATE,
  'slide.prev': OPERATE,
  'slide.go': OPERATE,
  'preview.set': OPERATE,
  'bible.show': OPERATE,
  'song.show': OPERATE,
  'presentation.show': OPERATE,
  'text.show': OPERATE,
  'countdown.show': OPERATE,
  'look.set': OPERATE,
  'background.set': OPERATE,
  'stream.set': OPERATE,
  'layer.clear': OPERATE,
  'output.black': OPERATE,
  'practice.set': OPERATE,
  'output.logo': OPERATE,
  'message.show': OPERATE,
  'message.clear': OPERATE,
  'settings.languages': OPERATE,
  'settings.translations': OPERATE,
  'settings.maxLines': OPERATE,
  'history.undo': OPERATE,
  'media.show': OPERATE,
  'media.play': OPERATE,
  'media.pause': OPERATE,
  'media.toggle': OPERATE,
  'media.seek': OPERATE,
  'media.volume': OPERATE,
  'media.loop': OPERATE,
  'media.stop': OPERATE,
  'autoadvance.pause': OPERATE,
  'stage.message': OPERATE,
  'stage.message.clear': OPERATE,
  'stage.timer': OPERATE,
  'stage.layout': OPERATE,
  'stage.endsAt': OPERATE,
};

export function canSend(role: Role, type: CommandType): boolean {
  return COMMAND_ROLES[type]?.includes(role) ?? false;
}

// ---- WebSocket messages ---------------------------------------------------

export type ClientMessage =
  | { t: 'hello'; protocol: number; token?: string; client: 'controller' | 'output' | 'stage' | 'api' }
  | { t: 'cmd'; id?: string; cmd: Command }
  | { t: 'snapshot' }
  | { t: 'ping'; at: number };

export type ServerMessage =
  | { t: 'welcome'; protocol: number; role: Role; state: LiveState; serverTime: number }
  | { t: 'patch'; rev: number; baseRev: number; changes: Partial<LiveState>; serverTime: number }
  | { t: 'snapshot'; state: LiveState; serverTime: number }
  | { t: 'ack'; id?: string; ok: true; rev: number }
  | { t: 'error'; id?: string; code: ErrorCode; message?: string }
  | { t: 'pong'; at: number; serverTime: number }
  | { t: 'library'; what: 'songs' | 'plans' | 'bibles' | 'presentations' | 'media' | 'updates' };

export type ErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'bad-request'
  | 'not-found'
  | 'protocol-mismatch'
  | 'internal';
