/**
 * The one renderer (design doc section 8, decision 3). The audience window,
 * a TV's browser, OBS, the stage view and the controller's preview all use
 * this code, so what the operator previews is what people see.
 *
 * Draws on a virtual 1920×1080 canvas scaled to fit its container. Layers
 * change independently: moving to the next verse cross-fades only the text,
 * the background keeps playing.
 */
import { defaultLook, type LiveState, type Look, type SlideContent } from '@hosanna/core';

export type Profile = 'audience' | 'stage' | 'lower-third' | 'preview';

export interface RendererOptions {
  profile: Profile;
  /** Translate a section label key (for the stage view). */
  label?: (key: string, n?: number) => string;
  /** Fade duration in ms. */
  fade?: number;
  clockOffset?: () => number;
}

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
/* lower third: transparent, text in a bar */
.p-lower-third .hl-bg{background:transparent}
.p-lower-third .hl-box{top:auto;height:250px;bottom:60px;left:160px;right:160px;background:rgba(10,12,20,.82);border-radius:14px;padding:20px 40px;--fs:56px}
.p-lower-third .hl-lines{text-shadow:none}
.p-lower-third .hl-footer{bottom:20px;font-size:28px}
.p-lower-third .hl-logo,.p-lower-third .hl-black{background:transparent}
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

  update(state: LiveState) {
    const { layers, live } = state;
    // Look (font, colour, transition). A change re-fits the text.
    const look = state.look ?? defaultLook();
    const lookKey = JSON.stringify(look);
    if (lookKey !== this.lastLook) {
      this.lastLook = lookKey;
      this.look = look;
      const c = this.canvas;
      c.style.setProperty('--hl-font', FONT_STACKS[look.font] ?? FONT_STACKS.sans);
      c.style.setProperty('--hl-color', look.color);
      if (this.opts.fade === undefined) c.style.setProperty('--hl-fade', `${look.transition === 'cut' ? 0 : look.transitionMs}ms`);
      c.classList.toggle('no-shadow', !look.shadow);
      c.classList.toggle('upper', look.uppercase);
      c.classList.toggle('pos-bottom', look.position === 'bottom' && this.opts.profile !== 'stage');
      c.classList.toggle('tr-rise', look.transition === 'rise');
      this.lastKey = '';
    }
    // Background
    const bgKey = JSON.stringify(layers.background);
    if (bgKey !== this.lastBg) {
      this.lastBg = bgKey;
      this.bg.replaceChildren();
      const b = layers.background;
      this.bg.style.background =
        this.opts.profile === 'lower-third'
          ? 'transparent'
          : b.kind === 'color'
            ? b.color
            : b.kind === 'gradient'
              ? `linear-gradient(160deg, ${b.from}, ${b.to})`
              : '#000';
      if (b.kind === 'media' && this.opts.profile !== 'lower-third') {
        const m = b.mediaType === 'video' ? Object.assign(document.createElement('video'), { autoplay: true, loop: true, muted: true, playsInline: true }) : document.createElement('img');
        m.src = b.url;
        this.bg.append(m);
      }
    }

    // Content: cross-fade only when it actually changes.
    const content = layers.contentVisible ? live.content : null;
    const key = JSON.stringify(content);
    if (key !== this.lastKey) {
      this.lastKey = key;
      const next = 1 - this.active;
      const buf = this.buffers[next]!;
      this.fill(buf, content);
      buf.classList.toggle('on', !!content);
      const old = this.buffers[this.active]!;
      old.classList.remove('on');
      // A video slide that leaves the screen stops (and goes quiet) as it fades.
      old.querySelector<HTMLVideoElement>('video.hl-slide-img')?.pause();
      this.active = next;
    }

    this.message.textContent = layers.message ?? '';
    this.message.classList.toggle('on', !!layers.message);
    this.logo.classList.toggle('on', layers.logo);
    this.black.classList.toggle('on', layers.black);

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
    const lowerThird = this.opts.profile === 'lower-third';
    if (img && !lowerThird && (img.cover || this.opts.profile !== 'stage' || !(content.lines[content.languages[0]!] ?? []).length)) {
      if (img.video) {
        // Planned video: plays once with sound on the audience screen; previews stay silent.
        const vid = el('video', `hl-slide-img${img.cover ? ' cover' : ''}`);
        Object.assign(vid, { autoplay: true, playsInline: true, muted: this.opts.profile !== 'audience', src: img.url });
        buf.insertBefore(vid, box);
      } else {
        const pic = el('img', `hl-slide-img${img.cover ? ' cover' : ''}`);
        pic.src = img.url;
        pic.alt = '';
        buf.insertBefore(pic, box);
      }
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
    const max = this.opts.profile === 'lower-third' ? 64 : this.opts.profile === 'stage' ? 110 : 96;
    fitText(box, this.opts.profile === 'stage' ? max : Math.round(max * this.look.scale), 24);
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

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}
