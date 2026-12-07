/**
 * The one renderer (design doc section 8, decision 3). The audience window,
 * a TV's browser, OBS, the stage view and the controller's preview all use
 * this code, so what the operator previews is what people see.
 *
 * Draws on a virtual 1920×1080 canvas scaled to fit its container. Layers
 * change independently: moving to the next verse cross-fades only the text,
 * the background keeps playing.
 */
import {
  defaultLook,
  sanitizeStreamLook,
  streamFrame,
  type LiveState,
  type Look,
  type SlideContent,
  type StreamLook,
} from '@hosanna/core';

/** stream = the livestream page (OBS / vMix browser source), styled by state.stream. */
export type Profile = 'audience' | 'stage' | 'stream' | 'preview';

export interface RendererOptions {
  profile: Profile;
  /** Translate a section label key (for the stage view). */
  label?: (key: string, n?: number) => string;
  /** Fade duration in ms. */
  fade?: number;
  clockOffset?: () => number;
  /** Stream profile: per-page overrides (from the URL or a settings preview). */
  stream?: Partial<StreamLook>;
}

/** Key colours that video mixers (OBS chroma key, vMix, ATEM) remove best. */
export const STREAM_KEY_COLORS = { green: '#00b140', blue: '#0047bb', black: '#000000' } as const;

const W = 1920;
const H = 1080;

const STYLE = `
.hl-root{position:absolute;inset:0;overflow:hidden;background:transparent}
.hl-canvas{position:absolute;left:50%;top:50%;width:${W}px;height:${H}px;transform-origin:0 0;overflow:hidden;
  font-family:var(--hl-font);color:var(--hl-color,#fff)}
.hl-layer{position:absolute;inset:0;transition:opacity var(--hl-fade,300ms) ease,transform var(--hl-fade,300ms) ease}
.tr-rise .hl-content{transform:translateY(60px)}
.tr-rise .hl-content.on{transform:none}
.no-shadow .hl-lines,.no-shadow .hl-footer{text-shadow:none}
.upper .hl-lines{text-transform:uppercase}
.pos-bottom .hl-box{top:auto;height:360px;bottom:110px}
.hl-countdown{font-size:300px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1;text-shadow:0 4px 20px rgba(0,0,0,.8)}
.hl-countdown-title{font-size:72px;font-weight:500;margin-bottom:30px;text-shadow:0 3px 12px rgba(0,0,0,.85)}
.no-shadow .hl-countdown,.no-shadow .hl-countdown-title{text-shadow:none}
.hl-bg{background:#000}
.hl-bg video,.hl-bg img{width:100%;height:100%;object-fit:cover}
.hl-slide-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
.hl-slide-img.cover{object-fit:cover}
.hl-content{opacity:0}
.hl-content.on{opacity:1}
.hl-box{position:absolute;left:120px;right:120px;top:90px;bottom:150px;display:flex;flex-direction:column;
  justify-content:center;align-items:center;text-align:center;overflow:hidden;--fs:80px}
.hl-lines{font-size:var(--fs);line-height:1.22;font-weight:600;text-shadow:0 3px 12px rgba(0,0,0,.85);text-wrap:balance}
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

/** System font stacks only: the show must never wait for the internet. */
export const FONT_STACKS: Record<Look['font'], string> = {
  sans: '"Segoe UI","Helvetica Neue",Helvetica,Arial,"Noto Sans",sans-serif',
  serif: 'Georgia,"Times New Roman",Cambria,"Noto Serif",serif',
  rounded: '"Arial Rounded MT Bold","SF Pro Rounded",Nunito,"Varela Round","Segoe UI",sans-serif',
  condensed: '"Arial Narrow","Roboto Condensed","Helvetica Neue Condensed","Segoe UI",sans-serif-condensed,sans-serif',
};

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
  private buffers: HTMLDivElement[];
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
  private stream: StreamLook = sanitizeStreamLook(undefined);
  private lastStream = '';
  private countdownTimer?: ReturnType<typeof setInterval>;
  private resizeObserver: ResizeObserver;
  private clockTimer?: ReturnType<typeof setInterval>;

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
    this.root = el('div', `hl-root p-${opts.profile}`);
    this.canvas = el('div', 'hl-canvas');
    this.canvas.style.setProperty('--hl-fade', `${opts.fade ?? 300}ms`);
    this.canvas.style.setProperty('--hl-font', FONT_STACKS.sans);
    this.bg = el('div', 'hl-layer hl-bg');
    this.buffers = [this.makeBuffer(), this.makeBuffer()];
    this.logo = el('div', 'hl-layer hl-logo');
    this.logo.textContent = 'Hosanna Live';
    this.message = el('div', 'hl-message');
    this.black = el('div', 'hl-layer hl-black');
    this.canvas.append(this.bg, ...this.buffers, this.logo, this.message, this.black);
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
    this.layout();
  }

  private makeBuffer(): HTMLDivElement {
    const b = el('div', 'hl-layer hl-content');
    b.append(el('div', 'hl-box'), el('div', 'hl-footer'));
    return b;
  }

  private layout() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    const scale = Math.min(w / W, h / H);
    this.canvas.style.transform = `scale(${scale}) translate(-50%, -50%)`;
  }

  private get isStream() {
    return this.opts.profile === 'stream';
  }

  update(state: LiveState) {
    const { layers, live } = state;
    // Look (font, colour, transition). A change re-fits the text.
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
      c.classList.toggle('tr-rise', look.transition === 'rise');
      this.lastKey = '';
    }
    // Background
    const streamBg = this.isStream ? this.stream.background : null;
    const bgKey = JSON.stringify(layers.background) + (streamBg ?? '');
    if (bgKey !== this.lastBg) {
      this.lastBg = bgKey;
      this.bg.replaceChildren();
      const b = layers.background;
      const plain = streamBg !== null && streamBg !== 'live';
      this.bg.style.background =
        streamBg === 'transparent'
          ? 'transparent'
          : plain
            ? STREAM_KEY_COLORS[streamBg as keyof typeof STREAM_KEY_COLORS]
          : b.kind === 'color'
            ? b.color
            : b.kind === 'gradient'
              ? `linear-gradient(160deg, ${b.from}, ${b.to})`
              : '#000';
      if (b.kind === 'media' && (streamBg === null || streamBg === 'live')) {
        const m = b.mediaType === 'video' ? Object.assign(document.createElement('video'), { autoplay: true, loop: true, muted: true, playsInline: true }) : document.createElement('img');
        m.src = b.url;
        this.bg.append(m);
      }
    }

    // Content: cross-fade only when it actually changes.
    const frame = this.isStream ? streamFrame(state, this.stream) : null;
    const content = frame ? frame.content : layers.contentVisible ? live.content : null;
    const key = JSON.stringify(content);
    if (key !== this.lastKey) {
      this.lastKey = key;
      const next = 1 - this.active;
      const buf = this.buffers[next]!;
      this.fill(buf, content);
      buf.classList.toggle('on', !!content);
      this.buffers[this.active]!.classList.remove('on');
      this.active = next;
    }

    const message = frame ? frame.message : layers.message;
    this.message.textContent = message ?? '';
    this.message.classList.toggle('on', !!message);
    this.logo.classList.toggle('on', frame ? frame.logo : layers.logo);
    this.black.classList.toggle('on', !frame && layers.black);

    if (this.opts.profile === 'stage') {
      const label = live.content?.labelKey ? (this.opts.label?.(live.content.labelKey, live.content.labelNumber) ?? '') : (live.itemTitle ?? '');
      this.stageLabel!.textContent = label;
      const n = live.next;
      this.stageNext!.textContent = n ? (n.lines[n.languages[0]!] ?? []).join(' / ') : '';
      this.stageBlack!.classList.toggle('on', layers.black);
    }
  }

  private fill(buf: HTMLDivElement, content: SlideContent | null) {
    const box = buf.children[0] as HTMLDivElement;
    const footer = buf.children[1] as HTMLDivElement;
    box.replaceChildren();
    buf.querySelector('.hl-slide-img')?.remove();
    footer.textContent = content?.footer ?? '';
    clearInterval(this.countdownTimer);
    this.countdownTimer = undefined;
    if (!content) return;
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
    // Imported presentation slide: the picture is the slide, or a background under the text.
    const img = content.image;
    // Bar and clean stream styles draw words only; the picture would cover the camera.
    const lowerThird = this.isStream && this.stream.style !== 'full';
    if (img && !lowerThird && (img.cover || this.opts.profile !== 'stage' || !(content.lines[content.languages[0]!] ?? []).length)) {
      const pic = el('img', `hl-slide-img${img.cover ? ' cover' : ''}`);
      pic.src = img.url;
      pic.alt = '';
      buf.insertBefore(pic, box);
      if (!img.cover && this.opts.profile !== 'stage') return;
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
    const max = lowerThird ? (this.stream.style === 'bar' ? 64 : 72) : this.opts.profile === 'stage' ? 110 : 96;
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
    clearInterval(this.clockTimer);
    clearInterval(this.countdownTimer);
    this.root.remove();
  }
}

/**
 * Pick the largest font size that fits the box (binary search on --fs).
 * Runs on the unscaled 1920×1080 canvas, so the result is the same on a
 * projector, a TV and a phone preview.
 */
export function fitText(box: HTMLElement, max: number, min: number) {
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
