/**
 * The one renderer (design doc section 8, decision 3). The audience window,
 * a TV's browser, OBS, the stage view and the controller's preview all use
 * this code, so what the operator previews is what people see.
 *
 * Draws on a virtual 1920×1080 canvas scaled to fit its container. Layers
 * change independently: moving to the next verse cross-fades only the text,
 * the background keeps playing.
 */
import { defaultLook, playbackPosition, screenHeight, sanitizeStreamLook, streamFrame, type StreamLook, type Background, type ContentElement, type LiveState, type Look, type Playback, type SlideContent, type SlideDesign, type Transition } from '@hosanna/core';
import {
  FONT_STACKS,
  animateDesignIn,
  animateDesignOut,
  animateIn,
  animateOut,
  buildBackground,
  buildDesign,
  buildElement,
  fitElements,
  injectDesignCss,
  transitionFrames,
  smartMove,
} from './design-render';

export { FONT_STACKS };

/** stream = the livestream page (OBS / vMix browser source), styled by state.stream. */
export type Profile = 'audience' | 'stage' | 'stream' | 'preview';

export interface RendererOptions {
  profile: Profile;
  /** Translate a section label key (for the stage view). */
  label?: (key: string, n?: number) => string;
  /** Fixed fade duration in ms (overrides the look's transition). */
  fade?: number;
  /** Play element animations (text coming in, pictures popping). Default true. */
  animations?: boolean;
  clockOffset?: () => number;
  /** Play sound (videos and music). Default: the audience screen only. */
  sound?: boolean;
  /** Stream profile: per-page overrides (from the URL or a settings preview). */
  stream?: Partial<StreamLook>;
}

/** Music fades in over this long when it starts from the top. */
const AUDIO_FADE_IN_MS = 1200;

/** Key colours that video mixers (OBS chroma key, vMix, ATEM) remove best. */
export const STREAM_KEY_COLORS = { green: '#00b140', blue: '#0047bb', black: '#000000' } as const;

const W = 1920;
const H = 1080;

const STYLE = `
.hl-root{position:absolute;inset:0;overflow:hidden;background:transparent}
.hl-canvas{position:absolute;left:50%;top:50%;width:${W}px;height:${H}px;transform-origin:0 0;overflow:hidden;
  font-family:var(--hl-font);color:var(--hl-color,#fff)}
.hl-layer{position:absolute;inset:0;transition:opacity var(--hl-fade,300ms) ease,transform var(--hl-fade,300ms) ease}
.no-shadow .hl-lines,.no-shadow .hl-footer{text-shadow:none}
.upper .hl-lines{text-transform:uppercase}
.pos-bottom .hl-box{top:auto;height:360px;bottom:110px}
.hl-countdown{font-size:300px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1;text-shadow:0 4px 20px rgba(0,0,0,.8)}
.hl-countdown-title{font-size:72px;font-weight:500;margin-bottom:30px;text-shadow:0 3px 12px rgba(0,0,0,.85)}
.no-shadow .hl-countdown,.no-shadow .hl-countdown-title{text-shadow:none}
.hl-bg{background:#000}
.hl-bg video,.hl-bg img{width:100%;height:100%;object-fit:cover}
.hl-bg>.hl-dbg{position:absolute;inset:0}
.hl-slide-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
.hl-slide-img.cover{object-fit:cover}
.hl-slide-video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
.hl-content{opacity:0;transition:none}
.hl-content.on{opacity:1}
.hl-design{position:absolute;inset:0}
.hl-design>:not(.hl-dbg),.hl-deco>:not(.hl-dbg),.hl-box.designed{translate:0 var(--hl-oy,0px)}
.hl-deco{opacity:0}
.hl-deco.on{opacity:1}
.hl-box.designed{right:auto;bottom:auto;box-sizing:border-box;padding:24px 36px}
.hl-box.designed.no-sh .hl-lines{text-shadow:none}
.hl-box{position:absolute;left:120px;right:120px;top:90px;bottom:150px;display:flex;flex-direction:column;
  justify-content:center;align-items:center;text-align:center;overflow:hidden;--fs:80px}
.hl-lines{font-size:var(--fs);line-height:var(--hl-lh,1.22);font-weight:var(--hl-weight,600);text-shadow:0 3px 12px rgba(0,0,0,.85);text-wrap:balance}
.hl-lines.secondary{font-size:calc(var(--fs) * .72);font-weight:400;font-style:italic;color:#f5d67a;margin-top:calc(var(--fs) * .45)}
.hl-line{display:block}
.hl-box.nowrap .hl-line{white-space:nowrap}
.hl-footer{position:absolute;left:120px;right:120px;bottom:50px;text-align:center;font-size:36px;color:rgba(255,255,255,.85);
  text-shadow:0 2px 8px rgba(0,0,0,.8)}
.hl-message{position:absolute;left:0;right:0;top:0;padding:22px 60px;background:rgba(170,20,20,.92);font-size:48px;font-weight:600;
  text-align:center;transform:translateY(-110%);transition:transform 400ms ease}
.hl-message.on{transform:none}
.hl-logo{display:flex;align-items:center;justify-content:center;background:#000;opacity:0;font-size:120px;font-weight:300;letter-spacing:.04em;color:#f2c14e}
.hl-logo.on{opacity:1}
.hl-logo{flex-direction:column;gap:40px}
.hl-logo-img{max-width:60%;max-height:60%;object-fit:contain}
.hl-logo-text{text-align:center;max-width:90%}
.hl-black{background:#000;opacity:0;pointer-events:none}
.hl-black.on{opacity:1}
/* livestream: words over the camera picture */
.p-stream .hl-logo,.p-stream .hl-black{background:transparent}
.p-stream .hl-black{display:none}
.p-stream .hl-lines{text-shadow:none}
.p-stream .hl-lines.secondary{color:inherit;opacity:.86}
.st-outline .hl-lines,.st-outline .hl-st-foot,.st-outline .hl-countdown,.st-outline .hl-countdown-title,.st-outline .hl-footer{
  text-shadow:-3px -3px 0 #000,3px -3px 0 #000,-3px 3px 0 #000,3px 3px 0 #000,0 -3px 0 #000,0 3px 0 #000,-3px 0 0 #000,3px 0 0 #000,0 4px 18px rgba(0,0,0,.75)}
.st-plain .hl-countdown,.st-plain .hl-countdown-title{text-shadow:none}
.st-bar .hl-box,.st-clean .hl-box{top:auto;bottom:64px;height:270px;left:150px;right:150px;--fs:56px}
.st-bar .hl-box{background:var(--st-box);border-radius:16px;padding:18px 48px}
.st-top.st-bar .hl-box,.st-top.st-clean .hl-box{top:56px;bottom:auto}
.st-left .hl-box{align-items:flex-start;text-align:left}
.st-left.st-bar .hl-box,.st-left.st-clean .hl-box{left:96px;right:420px}
.hl-st-foot{font-size:calc(var(--fs) * .5);opacity:.8;margin-top:calc(var(--fs) * .22);font-weight:500}
.st-bar .hl-countdown,.st-clean .hl-countdown{font-size:150px}
.st-bar .hl-countdown-title,.st-clean .hl-countdown-title{font-size:44px;margin-bottom:6px}
.st-bar .hl-message,.st-clean .hl-message{font-size:40px;padding:16px 60px}
.st-top .hl-message{top:auto;bottom:0;transform:translateY(110%)}
.st-top .hl-message.on{transform:none}
.p-stream:not(.st-solid) .hl-logo{color:#fff;text-shadow:0 3px 14px rgba(0,0,0,.8);font-size:72px;align-items:flex-end;padding-bottom:80px}
/* stage: current big, next small, clock */
.p-stage .hl-box{top:120px;bottom:420px;left:60px;right:60px;--fs:96px}
.p-stage .hl-lines{text-shadow:none}
.hl-stage-next{position:absolute;left:60px;right:60px;bottom:40px;height:330px;border-top:4px solid #333;padding-top:24px;color:#9aa0aa;
  font-size:56px;line-height:1.2;text-align:center;overflow:hidden}
.hl-stage-label{position:absolute;left:60px;top:30px;font-size:44px;color:#f2c14e;font-weight:600}
.hl-stage-clock{position:absolute;right:60px;top:24px;font-size:64px;font-variant-numeric:tabular-nums;color:#fff}
.p-stage .hl-black,.p-stage .hl-logo{display:none}
.hl-stage-black{position:absolute;right:60px;top:100px;font-size:36px;padding:6px 18px;border-radius:8px;background:#7a1010;display:none}
.hl-stage-black.on{display:block}
`;

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

let styleInjected = false;

export class Renderer {
  private root: HTMLDivElement;
  private canvas: HTMLDivElement;
  private bg: HTMLDivElement;
  private under: HTMLDivElement;
  private over: HTMLDivElement;
  private buffers: HTMLDivElement[];
  /** What each buffer shows, for exit animations. */
  private shown: Array<SlideContent | null> = [null, null];
  private active = 0;
  private message: HTMLDivElement;
  private logo: HTMLDivElement;
  private black: HTMLDivElement;
  private stageNext?: HTMLDivElement;
  private stageLabel?: HTMLDivElement;
  private stageClock?: HTMLDivElement;
  private stageBlack?: HTMLDivElement;
  private lastKey = '';
  private lastBg = '';
  private lastLook = '';
  private look: Look = defaultLook();
  /** Canvas height: 1080, or taller for 16:10 and 4:3 screens. */
  private height = H;
  private stream: StreamLook = sanitizeStreamLook(undefined);
  private lastStream = '';
  private countdownTimer?: ReturnType<typeof setInterval>;
  private resizeObserver: ResizeObserver;
  private clockTimer?: ReturnType<typeof setInterval>;
  private cleanupTimers: Array<ReturnType<typeof setTimeout> | undefined> = [undefined, undefined];
  /** Last state, for keeping videos and music in step between updates. */
  private lastState: LiveState | null = null;
  private mediaTimer?: ReturnType<typeof setInterval>;
  private mediaTicks = 0;
  private audioEl?: HTMLAudioElement;
  /** Music fading out: where the fade started. */
  private audioFade: { from: number; at: number; url: string } | null = null;

  constructor(
    private container: HTMLElement,
    private opts: RendererOptions,
  ) {
    if (!styleInjected) {
      const s = document.createElement('style');
      s.textContent = STYLE;
      document.head.appendChild(s);
      styleInjected = true;
    }
    injectDesignCss();
    this.root = el('div', `hl-root p-${opts.profile}`);
    this.canvas = el('div', 'hl-canvas');
    this.canvas.style.setProperty('--hl-fade', `${opts.fade ?? 300}ms`);
    this.canvas.style.setProperty('--hl-font', FONT_STACKS.sans);
    this.bg = el('div', 'hl-layer hl-bg');
    this.under = el('div', 'hl-layer hl-deco');
    this.over = el('div', 'hl-layer hl-deco');
    this.buffers = [this.makeBuffer(), this.makeBuffer()];
    this.logo = el('div', 'hl-layer hl-logo');
    this.logo.textContent = 'Hosanna Live';
    this.message = el('div', 'hl-message');
    this.black = el('div', 'hl-layer hl-black');
    this.canvas.append(this.bg, this.under, ...this.buffers, this.over, this.logo, this.message, this.black);
    if (opts.profile === 'stage') {
      this.stageLabel = el('div', 'hl-stage-label');
      this.stageNext = el('div', 'hl-stage-next');
      this.stageClock = el('div', 'hl-stage-clock');
      this.stageBlack = el('div', 'hl-stage-black');
      this.stageBlack.textContent = '■ BLACK';
      this.canvas.append(this.stageLabel, this.stageNext, this.stageClock, this.stageBlack);
      const tick = () => {
        const now = new Date(Date.now() + (this.opts.clockOffset?.() ?? 0));
        this.stageClock!.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      };
      tick();
      this.clockTimer = setInterval(tick, 1000);
    }
    this.root.append(this.canvas);
    container.append(this.root);
    this.resizeObserver = new ResizeObserver(() => this.layout());
    this.resizeObserver.observe(container);
    document.fonts?.addEventListener('loadingdone', this.refit);
    this.layout();
  }

  /**
   * A font used for the first time arrives after its words were measured in a
   * stand-in font, often a narrower one, which cut long lines at the edges.
   * Measure again once it is here.
   */
  private readonly refit = () => {
    this.buffers.forEach((buf, i) => {
      const box = buf.children[1] as HTMLElement;
      const size = fitted.get(box);
      if (size && box.querySelector('.hl-lines')) fitText(box, size.max, size.min);
      const design = this.shown[i]?.design;
      if (design && this.designs) fitElements(buf.children[0] as HTMLElement, design);
    });
    if (this.look.design && this.designs) {
      fitElements(this.under, this.look.design);
      fitElements(this.over, this.look.design);
    }
  };

  private makeBuffer(): HTMLDivElement {
    const b = el('div', 'hl-layer hl-content');
    b.append(el('div', 'hl-design'), el('div', 'hl-box'), el('div', 'hl-footer'));
    return b;
  }

  private layout() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    const scale = Math.min(w / W, h / this.height);
    this.canvas.style.transform = `scale(${scale}) translate(-50%, -50%)`;
  }

  /** Designs are drawn on the audience screen and previews; the stage view and lower third keep their own layouts. */
  private get designs(): boolean {
    return this.opts.profile === 'audience' || this.opts.profile === 'preview';
  }

  /** Sound on this screen (videos with sound, music). */
  private get sound(): boolean {
    return this.opts.sound ?? this.opts.profile === 'audience';
  }

  private get animations(): boolean {
    return this.opts.animations !== false;
  }

  /** The song look's text box, when the look has a design. */
  private get contentBox(): ContentElement | undefined {
    if (!this.designs) return undefined;
    return this.look.design?.elements.find((e): e is ContentElement => e.kind === 'content');
  }

  private get isStream() {
    return this.opts.profile === 'stream';
  }

  update(state: LiveState) {
    const { layers, live } = state;
    this.lastState = state;
    // Look (font, colour, transition, song design). A change re-fits the text.
    const look = state.look ?? defaultLook();
    if (this.isStream) this.applyStream(sanitizeStreamLook(this.opts.stream, state.stream ?? undefined));
    const lookKey = JSON.stringify(look) + this.lastStream;
    if (lookKey !== this.lastLook) {
      this.lastLook = lookKey;
      this.look = look;
      const c = this.canvas;
      const st = this.isStream ? this.stream : null;
      c.style.setProperty('--hl-font', FONT_STACKS[st?.font ?? look.font] ?? FONT_STACKS.sans);
      c.style.setProperty('--hl-color', st?.color ?? look.color);
      if (this.opts.fade === undefined) c.style.setProperty('--hl-fade', `${look.transition === 'cut' ? 0 : look.transitionMs}ms`);
      c.classList.toggle('no-shadow', st ? false : !look.shadow);
      c.classList.toggle('upper', st?.uppercase ?? look.uppercase);
      c.classList.toggle('pos-bottom', look.position === 'bottom' && this.opts.profile !== 'stage' && !st);
      // Screen shape: a taller canvas for 16:10 and 4:3 projectors; designs stay centred in it.
      const height = this.designs ? screenHeight(look.screen) : H;
      if (height !== this.height) {
        this.height = height;
        c.style.height = `${height}px`;
        c.style.setProperty('--hl-oy', `${(height - H) / 2}px`);
        this.layout();
      }
      this.drawDecorations();
      this.drawLogo(look.logo);
      this.lastKey = '';
    }
    // Background: cross-fades, so a new video never pops in. The stream page may use a key colour instead.
    const streamBg = this.isStream ? this.stream.background : null;
    const bgKey = JSON.stringify(layers.background) + (streamBg ?? '');
    if (bgKey !== this.lastBg) {
      const first = this.lastBg === '';
      this.lastBg = bgKey;
      this.setBackground(layers.background, !first, streamBg);
    }

    // Content: transition only when it actually changes.
    const frame = this.isStream ? streamFrame(state, this.stream) : null;
    // Practice mode: the band rehearses, the church screen and the livestream stay dark and silent.
    const dark = this.practiceDark;
    const content = dark ? null : frame ? frame.content : layers.contentVisible ? live.content : null;
    const key = JSON.stringify(content);
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.swap(content);
    }

    const message = dark ? null : frame ? frame.message : layers.message;
    this.message.textContent = message ?? '';
    this.message.classList.toggle('on', !!message);
    this.logo.classList.toggle('on', !dark && (frame ? frame.logo : layers.logo));
    this.black.classList.toggle('on', !frame && (layers.black || dark));

    this.lastState = state;
    this.syncMedia(true);

    if (this.opts.profile === 'stage') {
      const label = live.content?.labelKey ? (this.opts.label?.(live.content.labelKey, live.content.labelNumber) ?? '') : (live.itemTitle ?? '');
      this.stageLabel!.textContent = label;
      const n = live.next;
      this.stageNext!.textContent = n ? (n.lines[n.languages[0]!] ?? []).join(' / ') : '';
      this.stageBlack!.classList.toggle('on', layers.black);
    }
  }

  private setBackground(b: Background, fade: boolean, streamBg: StreamLook['background'] | null = null) {
    if (streamBg !== null && streamBg !== 'live') {
      // Stream page: see-through or a key colour for the video mixer.
      this.bg.replaceChildren();
      this.bg.style.background = streamBg === 'transparent' ? 'transparent' : STREAM_KEY_COLORS[streamBg as keyof typeof STREAM_KEY_COLORS];
      return;
    }
    this.bg.style.background = '#000';
    const node = buildBackground(b.kind === 'none' ? { kind: 'color', color: '#000000' } : b);
    const old = [...this.bg.children];
    this.bg.append(node);
    if (fade && old.length) {
      const a = node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'ease-in-out' });
      a.onfinish = () => old.forEach((o) => o.remove());
      a.oncancel = a.onfinish;
    } else {
      old.forEach((o) => o.remove());
    }
  }

  /** Pictures and shapes of the song look, below and above the text box. */
  private drawDecorations() {
    this.under.replaceChildren();
    this.over.replaceChildren();
    const design = this.designs ? this.look.design : undefined;
    if (!design) return;
    let target = this.under;
    for (const e of design.elements) {
      if (e.kind === 'content') {
        target = this.over;
        continue;
      }
      target.append(buildElement(e, { play: true }));
    }
    fitElements(this.under, design);
    fitElements(this.over, design);
  }

  private transitionFor(content: SlideContent | null, previous: SlideContent | null): Transition {
    if (this.opts.fade !== undefined) return { kind: this.opts.fade > 0 ? 'fade' : 'cut', ms: this.opts.fade };
    const own = content?.design?.transition ?? (!content ? previous?.design?.transition : undefined);
    if (own && this.designs) return own;
    return { kind: this.look.transition, ms: this.look.transition === 'cut' ? 0 : this.look.transitionMs };
  }

  private swap(content: SlideContent | null) {
    const prevIndex = this.active;
    const nextIndex = 1 - prevIndex;
    const old = this.buffers[prevIndex]!;
    const neu = this.buffers[nextIndex]!;
    const previous = this.shown[prevIndex] ?? null;
    for (const b of [old, neu]) for (const a of b.getAnimations({ subtree: true })) a.finish();
    clearTimeout(this.cleanupTimers[nextIndex]);

    this.fill(neu, content);
    this.shown[nextIndex] = content;
    old.after(neu); // the incoming slide is drawn on top
    neu.classList.toggle('on', !!content);
    old.classList.remove('on');
    this.active = nextIndex;

    const tr = this.transitionFor(content, previous);
    const ms = tr.kind === 'cut' ? 0 : Math.max(tr.ms, 0);
    const frames = transitionFrames(tr.kind);
    const inDelay = frames.outFirst ? ms / 2 : 0;
    const legMs = frames.outFirst ? ms / 2 : ms;

    // Exits: elements that have their own exit animate out; the slide waits for them.
    let elementsOut = 0;
    if (previous && this.animations && this.designs && tr.kind !== 'smart') {
      if (previous.design) elementsOut = animateDesignOut(old.querySelector<HTMLElement>('.hl-design')!, previous.design);
      const box = this.contentBox;
      if (box && !previous.design && previous.lines) elementsOut = Math.max(elementsOut, animateOut(old.querySelector<HTMLElement>('.hl-box')!, box.anim));
    }
    let outMs = 0;
    // Smart move: shared parts glide between two designed slides.
    const smart =
      tr.kind === 'smart' && ms > 0 && !!previous?.design && !!content?.design && this.designs &&
      smartMove(old.querySelector<HTMLElement>('.hl-design')!, neu.querySelector<HTMLElement>('.hl-design')!, previous.design, content.design, ms);
    if (smart) {
      outMs = ms;
      old.animate([{ opacity: 1 }, { opacity: 1 }], { duration: ms });
    } else if (ms > 0 && previous) {
      const holds = elementsOut > 0 && (tr.kind === 'fade' || tr.kind === 'dip' || tr.kind === 'rise');
      outMs = holds ? elementsOut : legMs;
      old.animate(holds ? [{ opacity: 1 }, { opacity: 1 }] : frames.out, { duration: Math.max(outMs, 1), easing: 'ease-in-out' });
    } else if (elementsOut > 0) {
      outMs = elementsOut;
      old.animate([{ opacity: 1 }, { opacity: 1 }], { duration: elementsOut });
    }
    if (ms > 0 && content && !smart) neu.animate(frames.in, { duration: Math.max(legMs, 1), delay: inDelay, fill: 'backwards', easing: 'ease-in-out' });

    // Entrances of the new slide's elements, after the slide itself arrives.
    if (content && this.animations && this.designs) {
      if (content.design && !smart) animateDesignIn(neu.querySelector<HTMLElement>('.hl-design')!, content.design, inDelay);
      const box = this.contentBox;
      if (box && !content.design && !content.countdown) animateIn(neu.querySelector<HTMLElement>('.hl-box')!, box.anim, inDelay);
    }

    // Decorations of the song look show with song, Bible and text slides.
    const deco = !!content && !content.design && !(content.image && !content.image.cover);
    this.under.classList.toggle('on', deco);
    this.over.classList.toggle('on', deco);

    // Stop the old slide's videos once it is gone.
    this.cleanupTimers[prevIndex] = setTimeout(() => {
      if (this.active !== prevIndex) this.clear(old);
    }, Math.max(outMs, ms) + 100);
  }

  private clear(buf: HTMLDivElement) {
    (buf.children[0] as HTMLDivElement).replaceChildren();
    buf.querySelector('.hl-slide-img')?.remove();
    const v = buf.querySelector<HTMLVideoElement>('.hl-slide-video');
    if (v) {
      v.pause();
      v.removeAttribute('src');
      v.load();
      v.remove();
    }
  }

  private hostNow(): number {
    return Date.now() + (this.opts.clockOffset?.() ?? 0);
  }

  /**
   * Keep the video on screen and the music where the host says they are.
   * Small drift is left alone (seeking stutters); more than a third of a
   * second is corrected. Runs on every update and a few times a second.
   */
  /** The Logo layer: the church's picture and/or name, or the app name when none is set. */
  private drawLogo(logo: Look['logo']) {
    const parts: HTMLElement[] = [];
    if (logo?.url) {
      const img = document.createElement('img');
      img.src = logo.url;
      img.alt = '';
      img.className = 'hl-logo-img';
      parts.push(img);
    }
    if (logo?.text || !logo?.url) {
      const t = el('div', 'hl-logo-text');
      t.textContent = logo?.text || 'Hosanna Live';
      parts.push(t);
    }
    this.logo.replaceChildren(...parts);
  }

  /** Practice mode keeps this screen dark: the church screen and the livestream. */
  private get practiceDark(): boolean {
    return !!this.lastState?.practice && (this.opts.profile === 'audience' || this.isStream);
  }

  private syncMedia(force = false) {
    const state = this.lastState;
    if (!state) return;
    if (this.practiceDark) {
      this.buffers.forEach((b) => b.querySelectorAll<HTMLVideoElement>('video').forEach((el) => el.pause()));
      this.audioEl?.pause();
      return;
    }
    const now = this.hostNow();
    const check = force || ++this.mediaTicks % 10 === 0;
    // Video on the slide that is showing now.
    const buf = this.buffers[this.active]!;
    const v = buf.querySelector<HTMLVideoElement>('.hl-slide-video');
    const p = state.layers.video;
    if (v) {
      if (p && v.getAttribute('src') === p.url) {
        v.muted = !this.sound || p.volume === 0 || v.dataset.blocked === '1';
        v.volume = Math.min(1, Math.max(0, p.volume));
        if (check) syncElement(v, p, now);
      } else if (!v.paused) v.pause();
    }
    // Music layer (sounding screens only).
    if (this.sound) this.syncAudio(state.layers.audio, now, check);
    const needTimer = !!(v && p) || !!state.layers.audio;
    if (needTimer && !this.mediaTimer) this.mediaTimer = setInterval(() => this.syncMedia(), 100);
    else if (!needTimer && this.mediaTimer && !this.audioFade) {
      clearInterval(this.mediaTimer);
      this.mediaTimer = undefined;
    }
  }

  private syncAudio(a: Playback | null, now: number, check: boolean) {
    let el = this.audioEl;
    if (!a) {
      // Gone without a fade (stopped at once): fade the last bit quickly anyway.
      if (el && !el.paused) {
        if (!this.audioFade) this.audioFade = { from: el.volume, at: now, url: el.getAttribute('src') ?? '' };
        const k = 1 - (now - this.audioFade.at) / 400;
        if (k <= 0) {
          el.pause();
          this.audioFade = null;
        } else el.volume = Math.max(0, this.audioFade.from * k);
      } else this.audioFade = null;
      return;
    }
    if (!el) {
      el = this.audioEl = document.createElement('audio');
      el.className = 'hl-audio';
      el.preload = 'auto';
      this.root.append(el);
      el.addEventListener('loadedmetadata', () => this.syncMedia(true));
    }
    if (el.getAttribute('src') !== a.url) {
      el.src = a.url;
      this.audioFade = null;
      check = true;
    }
    if (check) syncElement(el, a, now);
    // Volume: fade in from the top, fade out when stopping.
    let k = 1;
    const pos = playbackPosition(a, now);
    if (a.playing && pos < AUDIO_FADE_IN_MS / 1000 && a.position === 0) k = Math.min(1, pos / (AUDIO_FADE_IN_MS / 1000));
    if (a.stopAt) {
      if (!this.audioFade || this.audioFade.url !== a.url) this.audioFade = { from: 1, at: now, url: a.url };
      const total = Math.max(1, a.stopAt - this.audioFade.at);
      k = Math.max(0, Math.min(k, (a.stopAt - now) / total));
    } else if (this.audioFade) this.audioFade = null;
    el.volume = Math.min(1, Math.max(0, a.volume * k));
  }

  private styleBox(box: HTMLDivElement, content: SlideContent) {
    const cb = this.contentBox;
    const designed = !!cb && !content.design;
    box.classList.toggle('designed', designed);
    if (!designed) {
      box.removeAttribute('style');
      return;
    }
    const s = box.style;
    s.left = `${cb.x}px`;
    s.top = `${cb.y}px`;
    s.width = `${cb.w}px`;
    s.height = `${cb.h}px`;
    s.transform = cb.rotation ? `rotate(${cb.rotation}deg)` : '';
    s.opacity = cb.opacity < 1 ? String(cb.opacity) : '';
    s.fontFamily = FONT_STACKS[cb.font] ?? FONT_STACKS.sans;
    s.color = cb.color;
    s.setProperty('--hl-weight', cb.bold ? '700' : '400');
    s.setProperty('--hl-lh', String(cb.lineHeight));
    s.fontStyle = cb.italic ? 'italic' : '';
    s.textTransform = cb.uppercase ? 'uppercase' : '';
    s.letterSpacing = cb.letterSpacing ? `${cb.letterSpacing}em` : '';
    s.textAlign = cb.align;
    s.alignItems = cb.align === 'left' ? 'flex-start' : cb.align === 'right' ? 'flex-end' : 'center';
    s.justifyContent = cb.valign === 'top' ? 'flex-start' : cb.valign === 'bottom' ? 'flex-end' : 'center';
    s.background = cb.fill ?? '';
    s.borderRadius = cb.radius ? `${cb.radius}px` : '';
    if (cb.outlineWidth > 0) {
      s.setProperty('-webkit-text-stroke', `${cb.outlineWidth * 2}px ${cb.outlineColor}`);
      s.setProperty('paint-order', 'stroke fill');
    }
    box.classList.toggle('no-sh', !cb.shadow);
  }

  private fill(buf: HTMLDivElement, content: SlideContent | null) {
    const design = buf.children[0] as HTMLDivElement;
    const box = buf.children[1] as HTMLDivElement;
    const footer = buf.children[2] as HTMLDivElement;
    design.replaceChildren();
    box.replaceChildren();
    buf.querySelector('.hl-slide-img')?.remove();
    footer.textContent = content?.footer ?? '';
    clearInterval(this.countdownTimer);
    this.countdownTimer = undefined;
    if (!content) return;
    this.styleBox(box, content);
    if (content.countdown) {
      const cd = content.countdown;
      const title = (content.lines[content.languages[0]!] ?? []).join(' ');
      if (title) box.append(Object.assign(el('div', 'hl-countdown-title'), { textContent: title }));
      const clock = el('div', 'hl-countdown');
      const tick = () => {
        clock.textContent = formatCountdown(cd.to ? cd.to - (Date.now() + (this.opts.clockOffset?.() ?? 0)) : cd.seconds * 1000);
      };
      tick();
      box.append(clock);
      if (cd.to) this.countdownTimer = setInterval(tick, 250);
      return;
    }
    // Full-screen video: drawn whole; the video layer says where it is.
    if (content.video) {
      if ((this.isStream && this.stream.style !== 'full') || this.opts.profile === 'stage') return;
      const v = el('video', 'hl-slide-video');
      Object.assign(v, { muted: true, playsInline: true, preload: 'auto' });
      v.src = content.video.url;
      v.addEventListener('loadedmetadata', () => this.syncMedia(true));
      buf.insertBefore(v, design);
      return;
    }
    if (content.audio) return;
    // Imported presentation slide: the picture is the slide, or a background under the text.
    const img = content.image;
    // Bar and clean stream styles draw words only; the picture would cover the camera.
    const lowerThird = this.isStream && this.stream.style !== 'full';
    const designed = !!content.design && this.designs;
    if (img && !lowerThird && (img.cover || designed || this.opts.profile !== 'stage' || !(content.lines[content.languages[0]!] ?? []).length)) {
      const pic = el('img', `hl-slide-img${img.cover ? ' cover' : ''}`);
      pic.src = img.url;
      pic.alt = '';
      buf.insertBefore(pic, design);
      if (!img.cover && this.opts.profile !== 'stage' && !designed) return;
    }
    // Designed slide: the text boxes are the text.
    if (designed) {
      buildDesign(design, content.design as SlideDesign, { play: true, sound: this.sound });
      return;
    }
    if (img && !img.cover && lowerThird) return;
    const langs = this.opts.profile === 'stage' ? content.languages.slice(0, 1) : content.languages.slice(0, 2);
    langs.forEach((lang, i) => {
      const block = el('div', `hl-lines${i > 0 ? ' secondary' : ''}`);
      block.lang = /^[a-z]{2,3}$/.test(lang) ? lang : '';
      for (const line of content.lines[lang] ?? []) {
        const span = el('span', 'hl-line');
        span.textContent = line;
        block.append(span);
      }
      box.append(block);
    });
    if (lowerThird && content.footer) {
      // In a bar the reference belongs with the words, not at the screen's edge.
      footer.textContent = '';
      box.append(Object.assign(el('div', 'hl-st-foot'), { textContent: content.footer }));
    }
    const cb = this.contentBox;
    const max = cb ? cb.size : lowerThird ? (this.stream.style === 'bar' ? 64 : 72) : this.opts.profile === 'stage' ? 110 : 96;
    const scale = this.isStream ? this.stream.scale : this.look.scale;
    fitText(box, this.opts.profile === 'stage' ? max : Math.round(max * scale), 24);
  }

  /** Stream profile: apply the stream look as classes on the canvas. */
  private applyStream(st: StreamLook) {
    const key = JSON.stringify(st);
    if (key === this.lastStream) return;
    this.lastStream = key;
    this.stream = st;
    const c = this.canvas;
    for (const s of ['bar', 'clean', 'full'] as const) c.classList.toggle(`st-${s}`, st.style === s);
    c.classList.toggle('st-top', st.position === 'top');
    c.classList.toggle('st-left', st.align === 'left');
    c.classList.toggle('st-outline', st.outline);
    c.classList.toggle('st-plain', !st.outline);
    c.classList.toggle('st-solid', st.background !== 'transparent');
    c.style.setProperty('--st-box', hexToRgba(st.boxColor, st.boxOpacity));
  }

  destroy() {
    this.resizeObserver.disconnect();
    document.fonts?.removeEventListener('loadingdone', this.refit);
    clearInterval(this.mediaTimer);
    this.audioEl?.pause();
    this.buffers.forEach((b) => this.clear(b));
    clearInterval(this.clockTimer);
    clearInterval(this.countdownTimer);
    this.cleanupTimers.forEach((t) => clearTimeout(t));
    this.root.remove();
  }
}

/** The size limits each text box was last fitted with, to fit it again when its font arrives. */
const fitted = new WeakMap<HTMLElement, { max: number; min: number }>();

/**
 * Pick the largest font size that fits the box (binary search on --fs).
 * Runs on the unscaled 1920×1080 canvas, so the result is the same on a
 * projector, a TV and a phone preview.
 */
export function fitText(box: HTMLElement, max: number, min: number) {
  fitted.set(box, { max, min });
  // Keep each lyric line on one line when it can stay readable (≥ 60% of the
  // largest size); only wrap inside a line when it would get too small.
  box.classList.add('nowrap');
  if (fitBetween(box, max, Math.round(max * 0.6))) return;
  box.classList.remove('nowrap');
  fitBetween(box, max, min);
}

function fitBetween(box: HTMLElement, max: number, min: number): boolean {
  let lo = min;
  let hi = max;
  const fits = () => box.scrollHeight <= box.clientHeight + 1 && box.scrollWidth <= box.clientWidth + 1;
  box.style.setProperty('--fs', `${hi}px`);
  if (fits()) return true;
  box.style.setProperty('--fs', `${lo}px`);
  if (!fits()) return false;
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) / 2;
    box.style.setProperty('--fs', `${mid}px`);
    if (fits()) lo = mid;
    else hi = mid;
  }
  box.style.setProperty('--fs', `${Math.floor(lo)}px`);
  return true;
}

/** Seek, play or pause a video/audio element to match the host's playback. */
function syncElement(m: HTMLMediaElement, p: Playback, now: number) {
  const duration = p.duration ?? (Number.isFinite(m.duration) && m.duration > 0 ? m.duration : undefined);
  const target = playbackPosition({ ...p, duration }, now);
  const ended = !p.loop && !!duration && target >= duration - 0.05;
  m.loop = p.loop;
  if (m.readyState >= 1 && Math.abs(m.currentTime - target) > 0.35 && !(ended && m.ended)) {
    try {
      m.currentTime = target;
    } catch {
      /* not seekable yet */
    }
  }
  const shouldPlay = p.playing && !ended;
  if (shouldPlay && m.paused) {
    m.play().catch(() => {
      // A browser that refuses sound without a tap still shows the picture.
      if (m instanceof HTMLVideoElement && !m.muted) {
        m.dataset.blocked = '1';
        m.muted = true;
        m.play().catch(() => {});
      }
    });
  } else if (!shouldPlay && !m.paused) m.pause();
}

export function hexToRgba(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  if (!Number.isFinite(n)) return `rgba(0,0,0,${alpha})`;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}
