/**
 * Plays the app's own moving backgrounds (see shaders.ts).
 *
 * - `buildLoop()` makes a full-size, live node for the audience screen, the
 *   stage and the big editor canvas. It cleans up after itself once it has
 *   been taken off the page.
 * - `drawLoopFrame()` paints one still frame onto a 2D canvas through one
 *   shared WebGL context, so a library of thumbnails costs one context, not
 *   one per thumbnail (browsers allow only about 16).
 */
import { loopInfo } from '@hosanna/core';
import { loopShader } from './shaders';

const VERT = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }';

interface Prog {
  prog: WebGLProgram;
  res: WebGLUniformLocation | null;
  t: WebGLUniformLocation | null;
  c: Array<WebGLUniformLocation | null>;
}

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function loopColors(preset: string, colors?: [string, string, string]): [string, string, string] {
  return colors ?? loopInfo(preset)?.colors ?? ['#000000', '#222222', '#ffffff'];
}

/** A small WebGL helper bound to one canvas: compiles each loop once and draws frames. */
class GL {
  readonly gl: WebGLRenderingContext;
  private progs = new Map<string, Prog | null>();

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', { antialias: false, depth: false, stencil: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
    if (!gl) throw new Error('no webgl');
    this.gl = gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  }

  private compile(id: string): Prog | null {
    if (this.progs.has(id)) return this.progs.get(id)!;
    const src = loopShader(id);
    const gl = this.gl;
    let out: Prog | null = null;
    if (src) {
      const sh = (type: number, s: string) => {
        const x = gl.createShader(type)!;
        gl.shaderSource(x, s);
        gl.compileShader(x);
        if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) {
          console.warn('loop shader', id, gl.getShaderInfoLog(x));
          return null;
        }
        return x;
      };
      const v = sh(gl.VERTEX_SHADER, VERT);
      const f = sh(gl.FRAGMENT_SHADER, src);
      if (v && f) {
        const prog = gl.createProgram()!;
        gl.attachShader(prog, v);
        gl.attachShader(prog, f);
        gl.bindAttribLocation(prog, 0, 'a');
        gl.linkProgram(prog);
        if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
          out = {
            prog,
            res: gl.getUniformLocation(prog, 'res'),
            t: gl.getUniformLocation(prog, 't'),
            c: ['c1', 'c2', 'c3'].map((n) => gl.getUniformLocation(prog, n)),
          };
        }
      }
    }
    this.progs.set(id, out);
    return out;
  }

  draw(id: string, colors: [string, string, string], time: number): boolean {
    const p = this.compile(id);
    if (!p) return false;
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(p.prog);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(p.res, this.canvas.width, this.canvas.height);
    gl.uniform1f(p.t, time);
    colors.forEach((c, i) => gl.uniform3fv(p.c[i]!, hexRgb(c)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

// ---- stills, through one shared context -------------------------------------

let shared: GL | null | undefined;
function sharedGL(): GL | null {
  if (shared === undefined) {
    try {
      shared = new GL(document.createElement('canvas'));
    } catch {
      shared = null;
    }
  }
  return shared;
}

/** A gentle stand-in when WebGL is missing: the loop's colours, slowly drifting. */
export function cssFallback(colors: [string, string, string]): string {
  return `linear-gradient(140deg, ${colors[0]}, ${colors[1]} 55%, ${colors[2]})`;
}

/** Paint one frame of a loop onto a 2D canvas (thumbnails, slide strips). */
export function drawLoopFrame(target: HTMLCanvasElement, preset: string, colors?: [string, string, string], time = 12): boolean {
  const gl = sharedGL();
  const cols = loopColors(preset, colors);
  const ctx = target.getContext('2d');
  if (!ctx) return false;
  if (gl) {
    gl.canvas.width = target.width;
    gl.canvas.height = target.height;
    if (gl.draw(preset, cols, time)) {
      ctx.drawImage(gl.canvas, 0, 0);
      return true;
    }
  }
  const g = ctx.createLinearGradient(0, target.height, target.width, 0);
  g.addColorStop(0, cols[0]);
  g.addColorStop(0.55, cols[1]);
  g.addColorStop(1, cols[2]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, target.width, target.height);
  return false;
}

// ---- live players -----------------------------------------------------------

export interface LoopOptions {
  colors?: [string, string, string];
  speed?: number;
  /** false: draw one frame and stop (previews that must not move). */
  play?: boolean;
  /** Share of the screen's pixels to draw; soft loops look the same at 0.5 and cost a quarter. */
  scale?: number;
}

/** A live, full-size moving background. Returns a node that fills its parent. */
export function buildLoop(preset: string, opts: LoopOptions = {}): HTMLDivElement {
  const node = document.createElement('div');
  node.className = 'hl-loop';
  node.style.cssText = 'position:absolute;inset:0;overflow:hidden';
  const colors = loopColors(preset, opts.colors);
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  if (opts.play === false) {
    // A still: painted through the shared context, so it holds no GPU context of its own.
    canvas.width = 480;
    canvas.height = 270;
    if (!drawLoopFrame(canvas, preset, opts.colors)) node.style.background = cssFallback(colors);
    node.append(canvas);
    return node;
  }
  let gl: GL | null = null;
  try {
    gl = new GL(canvas);
  } catch {
    gl = null;
  }
  if (!gl) {
    node.style.background = cssFallback(colors);
    return node;
  }
  node.append(canvas);
  const g = gl;
  const speed = opts.speed ?? 1;
  const scale = opts.scale ?? 0.6;
  // Start each loop at a random point, so two screens never look frozen in step.
  const t0 = performance.now() - Math.random() * 60000;
  let raf = 0;
  let offSince = 0;
  let last = 0;

  const size = () => {
    const r = node.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(16, Math.round(r.width * dpr * scale));
    const h = Math.max(16, Math.round(r.height * dpr * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!node.isConnected) {
      // Taken off the page: give the GPU back once it has stayed off.
      if (!offSince) offSince = now;
      else if (now - offSince > 3000) {
        cancelAnimationFrame(raf);
        g.dispose();
      }
      return;
    }
    offSince = 0;
    if (document.hidden) return;
    // 30 frames a second is plenty for slow backgrounds and halves the cost.
    if (now - last < 32) return;
    last = now;
    size();
    g.draw(preset, colors, ((now - t0) / 1000) * speed);
  };

  raf = requestAnimationFrame(frame);
  return node;
}
