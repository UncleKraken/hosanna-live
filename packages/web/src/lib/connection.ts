/**
 * Live connection to the host. Receives a full snapshot on connect, then
 * patches. A gap in revisions triggers a fresh snapshot; a dropped socket
 * (phone locked, Wi-Fi blip) reconnects with backoff and always resyncs.
 */
import { PROTOCOL_VERSION, type Command, type LiveState, type Role, type ServerMessage } from '@hosanna/core';

export type ConnStatus = 'connecting' | 'online' | 'offline' | 'unauthorized';

export interface ConnectionOptions {
  client: 'controller' | 'output' | 'stage';
  token?: string | null;
  onState: (state: LiveState) => void;
  onStatus?: (status: ConnStatus) => void;
  onLibrary?: (what: 'songs' | 'plans' | 'bibles' | 'presentations' | 'media' | 'updates') => void;
  onError?: (code: string, message?: string) => void;
}

export class Connection {
  state: LiveState | null = null;
  role: Role | null = null;
  status: ConnStatus = 'connecting';
  /** host clock minus local clock, for clocks and countdowns. */
  clockOffset = 0;
  private ws: WebSocket | null = null;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private seq = 0;
  private pending = new Map<string, (ok: boolean, msg?: string) => void>();
  private closed = false;

  constructor(private opts: ConnectionOptions) {
    this.open();
    // iOS and Android freeze background tabs; resync as soon as we are visible.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.ensureOpen();
    });
    window.addEventListener('online', () => this.ensureOpen());
    window.addEventListener('pageshow', () => this.ensureOpen());
  }

  private setStatus(s: ConnStatus) {
    this.status = s;
    this.opts.onStatus?.(s);
  }

  private ensureOpen() {
    if (this.closed) return;
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
      this.retry = 0;
      this.open();
    } else if (this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ t: 'snapshot' }));
    }
  }

  private open() {
    if (this.timer) clearTimeout(this.timer);
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    this.setStatus('connecting');
    ws.onopen = () => {
      ws.send(JSON.stringify({ t: 'hello', protocol: PROTOCOL_VERSION, token: this.opts.token ?? undefined, client: this.opts.client }));
    };
    ws.onmessage = (ev) => this.onMessage(JSON.parse(ev.data as string) as ServerMessage);
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      for (const [, fn] of this.pending) fn(false, 'offline');
      this.pending.clear();
      if (ev.code === 4001) {
        this.setStatus('unauthorized');
        return;
      }
      this.setStatus('offline');
      if (this.closed) return;
      const delay = Math.min(5000, 300 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.open(), delay);
    };
  }

  private onMessage(msg: ServerMessage) {
    switch (msg.t) {
      case 'welcome':
        this.retry = 0;
        this.role = msg.role;
        this.clockOffset = msg.serverTime - Date.now();
        this.state = msg.state;
        this.setStatus('online');
        this.opts.onState(msg.state);
        break;
      case 'snapshot':
        this.clockOffset = msg.serverTime - Date.now();
        this.state = msg.state;
        this.opts.onState(msg.state);
        break;
      case 'patch':
        if (!this.state || msg.baseRev !== this.state.rev) {
          this.ws?.send(JSON.stringify({ t: 'snapshot' }));
          return;
        }
        this.state = { ...this.state, ...msg.changes, rev: msg.rev };
        this.opts.onState(this.state);
        break;
      case 'ack':
        if (msg.id) this.pending.get(msg.id)?.(true);
        if (msg.id) this.pending.delete(msg.id);
        break;
      case 'error':
        if (msg.id && this.pending.has(msg.id)) {
          this.pending.get(msg.id)!(false, msg.code);
          this.pending.delete(msg.id);
        } else this.opts.onError?.(msg.code, msg.message);
        if (msg.code === 'unauthorized') this.setStatus('unauthorized');
        break;
      case 'library':
        this.opts.onLibrary?.(msg.what);
        break;
      case 'pong':
        break;
    }
  }

  /** Send a command; resolves with whether the host accepted it. */
  send(cmd: Command): Promise<{ ok: boolean; code?: string }> {
    return new Promise((resolve) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return resolve({ ok: false, code: 'offline' });
      const id = String(++this.seq);
      this.pending.set(id, (ok, code) => resolve({ ok, code }));
      this.ws.send(JSON.stringify({ t: 'cmd', id, cmd }));
    });
  }

  close() {
    this.closed = true;
    this.ws?.close();
  }
}
