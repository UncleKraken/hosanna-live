/**
 * The app's own moving backgrounds, as WebGL fragment shaders. Each one is a
 * `scene()` body that gets:
 *   uv  0..1 screen position (0,0 = bottom left)
 *   p   centred position, x scaled to the screen's shape, y in -0.5..0.5
 *   t   seconds (already multiplied by the loop's speed)
 *   c1 c2 c3  the loop's three colours (dark, middle, light)
 * and returns a colour. Keep them gentle: words sit on top of them.
 */

export const PRELUDE = /* glsl */ `
precision mediump float;
uniform vec2 res;
uniform float t;
uniform vec3 c1;
uniform vec3 c2;
uniform vec3 c3;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y); }
float fbm(vec2 p){ float v = 0.0; float a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return v; }
vec3 ramp(float x){ x = clamp(x, 0.0, 1.0); return x < 0.5 ? mix(c1, c2, x * 2.0) : mix(c2, c3, x * 2.0 - 1.0); }
float glowDot(vec2 p, vec2 c, float r, float soft){ return smoothstep(r + soft, r - soft * 0.2, length(p - c)); }
`;

const MAIN = /* glsl */ `
void main(){
  vec2 uv = gl_FragCoord.xy / res;
  vec2 p = (gl_FragCoord.xy - 0.5 * res) / res.y;
  vec3 col = scene(uv, p);
  col += (hash(gl_FragCoord.xy + fract(t)) - 0.5) / 255.0; // dither: no banding on projectors
  gl_FragColor = vec4(col, 1.0);
}
`;

const S: Record<string, string> = {
  'light-rays': `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = mix(c1, c2, uv.y * 0.9);
  vec2 o = vec2(-0.35, 0.75);
  vec2 d = p - o;
  float a = atan(d.x, -d.y);
  float rays = 0.0;
  rays += pow(0.5 + 0.5 * sin(a * 9.0 + t * 0.35), 6.0);
  rays += 0.7 * pow(0.5 + 0.5 * sin(a * 15.0 - t * 0.25 + 1.3), 8.0);
  rays *= smoothstep(1.8, 0.0, length(d)) * smoothstep(-0.9, 0.4, -d.y);
  col += c3 * rays * 0.35;
  col += c3 * 0.35 * glowDot(p, o, 0.05, 0.6);
  col += c3 * 0.06 * fbm(p * 3.0 + vec2(0.0, -t * 0.08));
  return col;
}`,
  'worship-haze': `
vec3 scene(vec2 uv, vec2 p){
  vec2 q = vec2(fbm(p * 1.4 + t * 0.03), fbm(p * 1.4 + vec2(5.2, 1.3) - t * 0.025));
  float f = fbm(p * 1.6 + 2.2 * q + vec2(t * 0.02, 0.0));
  vec3 col = ramp(f * 1.15);
  col = mix(col, c3, smoothstep(0.62, 0.95, f) * 0.35);
  return col * (0.82 + 0.18 * uv.y);
}`,
  'stage-lights': `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = c1 + c2 * 0.08 * (1.0 - uv.y);
  for (int i = 0; i < 6; i++){
    float fi = float(i);
    vec2 o = vec2(-0.9 + fi * 0.36, -0.6);
    float ang = sin(t * (0.25 + fi * 0.05) + fi * 1.7) * 0.55;
    vec2 d = p - o;
    vec2 dir = vec2(sin(ang), cos(ang));
    float along = dot(d, dir);
    float across = abs(d.x * dir.y - d.y * dir.x);
    float beam = smoothstep(0.03 + along * 0.16, 0.0, across) * smoothstep(0.0, 0.1, along) * smoothstep(1.6, 0.2, along);
    vec3 bc = mod(fi, 2.0) < 1.0 ? c2 : c3;
    col += bc * beam * 0.55;
  }
  col += c2 * 0.12 * fbm(p * 2.0 + vec2(t * 0.05, 0.0)) * (1.0 - uv.y);
  return col;
}`,
  'cross-dawn': `
float crossShape(vec2 p){
  float v = step(abs(p.x), 0.022) * step(-0.38, p.y) * step(p.y, 0.16);
  float h = step(abs(p.y - 0.04), 0.02) * step(abs(p.x), 0.12);
  return max(v, h);
}
vec3 scene(vec2 uv, vec2 p){
  float rise = 0.5 + 0.5 * sin(t * 0.08);
  vec3 sky = mix(c2, c1, smoothstep(-0.2, 0.6, p.y));
  sky = mix(sky, c3, smoothstep(0.7, 0.0, length(p - vec2(0.0, -0.32))) * (0.75 + 0.25 * rise));
  sky += c3 * 0.08 * fbm(vec2(p.x * 1.5 + t * 0.02, p.y * 5.0)) * smoothstep(0.5, -0.1, p.y);
  float hill = -0.36 + 0.03 * sin(p.x * 3.0) + 0.02 * sin(p.x * 7.0 + 1.0);
  float ground = step(p.y, hill);
  vec3 col = mix(sky, c1 * 0.35, ground);
  float cr = crossShape(p - vec2(0.0, -0.02));
  col = mix(col, c1 * 0.25, cr);
  col += c3 * 0.12 * smoothstep(0.3, 0.0, length(p - vec2(0.0, 0.0))) * (1.0 - cr);
  return col;
}`,
  'golden-bokeh': `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = mix(c1, c2, 0.35 + 0.35 * uv.y);
  for (int i = 0; i < 22; i++){
    float fi = float(i);
    float s = hash(vec2(fi, 3.1));
    vec2 c = vec2(hash(vec2(fi, 1.0)) * 2.2 - 1.1, mod(hash(vec2(fi, 2.0)) * 1.4 + t * (0.01 + s * 0.02), 1.4) - 0.7);
    c.x += 0.05 * sin(t * 0.2 + fi);
    float r = 0.03 + s * 0.09;
    float d = glowDot(p, c, r, 0.02 + s * 0.04);
    col += c3 * d * (0.18 + 0.25 * hash(vec2(fi, 7.0)));
  }
  return col;
}`,
  'particles': `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = mix(c1, c2, uv.y * 0.6 + 0.15 * fbm(p * 2.0 + t * 0.02));
  for (int l = 0; l < 3; l++){
    float fl = float(l);
    vec2 q = p * (6.0 + fl * 5.0) + vec2(0.0, -t * (0.15 + fl * 0.1));
    vec2 id = floor(q);
    vec2 f = fract(q) - 0.5;
    float h = hash(id + fl * 17.0);
    vec2 off = vec2(hash(id + 3.0), hash(id + 9.0)) - 0.5;
    float tw = 0.5 + 0.5 * sin(t * 1.5 + h * 30.0);
    float d = length(f - off * 0.7);
    col += c3 * (smoothstep(0.11, 0.0, d) * 0.9 + smoothstep(0.35, 0.0, d) * 0.12) * step(0.55, h) * tw * (1.0 - fl * 0.25);
  }
  return col;
}`,
  'flowing-lines': `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = mix(c1, c2 * 0.35, uv.y);
  for (int i = 0; i < 9; i++){
    float fi = float(i);
    float y = 0.18 * sin(p.x * (1.6 + fi * 0.12) + t * (0.3 + fi * 0.03) + fi * 0.7) + (fi - 4.0) * 0.035;
    float d = abs(p.y - y);
    float w = 0.0025 + 0.002 * sin(fi);
    col += mix(c2, c3, fi / 8.0) * (smoothstep(w, 0.0, d) * 0.9 + smoothstep(0.06, 0.0, d) * 0.12);
  }
  return col;
}`,
  'fire': `
vec3 scene(vec2 uv, vec2 p){
  vec2 q = vec2(p.x * 2.0, uv.y * 2.4 - t * 0.6);
  float n = fbm(q + vec2(0.0, fbm(q * 1.5 - vec2(0.0, t * 0.3))));
  float flame = n * (1.25 - uv.y * 1.3);
  vec3 col = ramp(flame * 1.4);
  col *= smoothstep(-0.05, 0.35, flame);
  col += c1;
  return col;
}`,
  'clouds': `
vec3 scene(vec2 uv, vec2 p){
  vec3 sky = mix(c2, c1, uv.y);
  float f = fbm(vec2(p.x * 1.2 + t * 0.02, p.y * 2.4) * 1.5);
  f = smoothstep(0.45, 0.85, f + 0.12 * fbm(p * 6.0 + t * 0.03));
  vec3 col = mix(sky, c3, f * 0.9);
  col += c3 * 0.15 * smoothstep(0.9, 0.0, length(p - vec2(0.5, 0.45)));
  return col;
}`,
  'ocean': `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = mix(c1, c2, uv.y);
  for (int i = 0; i < 5; i++){
    float fi = float(i);
    float y = -0.05 - fi * 0.08 + 0.03 * sin(p.x * (3.0 + fi) + t * (0.4 + fi * 0.1) + fi) + 0.015 * sin(p.x * 9.0 - t * 0.7 + fi);
    float band = smoothstep(0.004, 0.0, p.y - y);
    col = mix(col, mix(c2, c1, fi / 5.0), band * 0.55);
    col += c3 * smoothstep(0.012, 0.0, abs(p.y - y)) * 0.25;
  }
  return col;
}`,
  'water-light': `
vec3 scene(vec2 uv, vec2 p){
  vec2 q = p * 4.0;
  float c = 0.0;
  for (int i = 0; i < 3; i++){
    float fi = float(i);
    q += vec2(sin(q.y * 1.3 + t * 0.4 + fi), cos(q.x * 1.1 - t * 0.35 + fi)) * 0.45;
    c += 1.0 / (1.0 + 18.0 * abs(sin(q.x) * sin(q.y)));
  }
  vec3 col = mix(c1, c2, uv.y * 0.8 + 0.2);
  col += c3 * pow(c / 3.0, 2.2) * 0.75;
  return col;
}`,
  'aurora-sky': `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = c1;
  for (int i = 0; i < 3; i++){
    float fi = float(i);
    float y = 0.1 + fi * 0.08 + 0.12 * fbm(vec2(p.x * 1.3 + t * 0.04 + fi * 3.0, fi));
    float curtain = exp(-pow((p.y - y) * 5.0, 2.0)) * (0.35 + 0.65 * fbm(vec2(p.x * 6.0 + t * 0.2, fi))) * 0.75;
    float above = smoothstep(y - 0.05, y + 0.2, p.y) * smoothstep(y + 0.6, y, p.y) * 0.55;
    col += mix(c2, c3, fi / 2.0) * (curtain + above * fbm(vec2(p.x * 3.0, p.y * 12.0 - t * 0.1)));
  }
  float st = step(0.996, hash(floor(gl_FragCoord.xy / 2.0))) * (0.5 + 0.5 * sin(t + hash(floor(gl_FragCoord.xy)) * 40.0));
  col += vec3(st) * smoothstep(-0.1, 0.4, p.y) * 0.6;
  return col;
}`,
  'starfield': `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = mix(c1, c2, smoothstep(-0.5, 0.6, p.y + 0.15 * fbm(p * 2.0)));
  for (int l = 0; l < 3; l++){
    float fl = float(l);
    vec2 q = (p + vec2(t * (0.004 + fl * 0.004), 0.0)) * (14.0 + fl * 14.0);
    vec2 id = floor(q);
    vec2 f = fract(q) - 0.5;
    float h = hash(id + fl * 31.0);
    vec2 off = vec2(hash(id + 5.0), hash(id + 11.0)) - 0.5;
    float tw = 0.6 + 0.4 * sin(t * (1.0 + h * 3.0) + h * 50.0);
    float sd = length(f - off * 0.8);
    col += c3 * (smoothstep(0.08 - fl * 0.02, 0.0, sd) + smoothstep(0.3, 0.0, sd) * 0.15) * step(0.78, h) * tw;
  }
  return col;
}`,
  'nebula': `
vec3 scene(vec2 uv, vec2 p){
  vec2 q = p * 1.6;
  float f = fbm(q + fbm(q * 2.0 + t * 0.02) * 1.6 + vec2(t * 0.01, 0.0));
  float g = fbm(q * 3.0 - t * 0.015);
  vec3 col = c1 + c2 * pow(f, 2.0) * 1.3 + c3 * pow(g * f, 3.0) * 2.2;
  vec2 sq = p * 40.0;
  float h = hash(floor(sq));
  col += vec3(1.0) * step(0.985, h) * smoothstep(0.25, 0.0, length(fract(sq) - 0.5)) * 0.8;
  return col;
}`,
  'sunrise-hills': `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = mix(c3, c1, smoothstep(-0.2, 0.5, p.y));
  col = mix(col, c2, smoothstep(0.35, -0.1, p.y) * 0.6);
  vec2 sun = vec2(0.25, -0.1 + 0.03 * sin(t * 0.1));
  col += c3 * glowDot(p, sun, 0.09, 0.02) * 0.6 + c3 * smoothstep(0.6, 0.0, length(p - sun)) * 0.35;
  for (int i = 0; i < 4; i++){
    float fi = float(i);
    float h = -0.12 - fi * 0.09 + 0.05 * sin(p.x * (2.0 + fi) + fi * 2.0 + t * 0.015 * (fi + 1.0)) + 0.03 * fbm(vec2(p.x * 3.0 + fi * 7.0, fi));
    col = mix(col, mix(c2 * 0.55, c1 * 0.4, fi / 3.0), step(p.y, h));
  }
  return col;
}`,
  'gradient-flow': `
vec3 scene(vec2 uv, vec2 p){
  vec2 a = vec2(0.6 * sin(t * 0.11), 0.3 * cos(t * 0.13));
  vec2 b = vec2(0.7 * cos(t * 0.09 + 2.0), 0.35 * sin(t * 0.12 + 1.0));
  float wa = 1.0 / (0.15 + dot(p - a, p - a) * 3.0);
  float wb = 1.0 / (0.15 + dot(p - b, p - b) * 3.0);
  float wc = 1.2;
  vec3 col = (c2 * wa + c3 * wb + c1 * wc) / (wa + wb + wc);
  return col + 0.03 * (fbm(p * 3.0 + t * 0.05) - 0.5);
}`,
  'smoke': `
vec3 scene(vec2 uv, vec2 p){
  vec2 q = vec2(fbm(p * 1.8 + vec2(t * 0.04, 0.0)), fbm(p * 1.8 + vec2(3.0, t * 0.03)));
  float f = fbm(p * 2.2 + 3.0 * q - vec2(0.0, t * 0.05));
  vec3 col = mix(c1, c2, smoothstep(0.25, 0.75, f));
  col = mix(col, c3, smoothstep(0.65, 0.95, f) * 0.45);
  return col * (0.7 + 0.3 * smoothstep(-0.6, 0.2, p.y));
}`,
  'light-leak': `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = c1;
  for (int i = 0; i < 4; i++){
    float fi = float(i);
    vec2 c = vec2(1.0 * sin(t * (0.07 + fi * 0.02) + fi * 2.1), 0.45 * cos(t * (0.06 + fi * 0.015) + fi * 1.3));
    float r = 0.35 + 0.15 * sin(fi * 3.0);
    col += mix(c2, c3, fi / 3.0) * smoothstep(r * 1.8, 0.0, length((p - c) * vec2(0.7, 1.0))) * 0.55;
  }
  return col;
}`,
  'geometric': `
vec3 scene(vec2 uv, vec2 p){
  float a = t * 0.03;
  mat2 m = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec2 q = m * p * 5.0;
  vec2 r = vec2(1.0, 1.732);
  vec2 h = r * 0.5;
  vec2 ga = mod(q, r) - h;
  vec2 gb = mod(q - h, r) - h;
  vec2 g = dot(ga, ga) < dot(gb, gb) ? ga : gb;
  vec2 id = q - g;
  float edge = 0.5 - max(abs(g.x), dot(abs(g), normalize(vec2(1.0, 1.732))));
  float pulse = 0.5 + 0.5 * sin(t * 0.6 + hash(floor(id * 10.0)) * 6.28);
  vec3 col = mix(c1, c2, 0.4 + 0.4 * uv.y);
  col += c3 * smoothstep(0.02, 0.0, edge) * 0.35;
  col += c2 * pulse * 0.2 * step(0.7, hash(floor(id * 10.0)));
  return col;
}`,
  'soft-pastel': `
vec3 scene(vec2 uv, vec2 p){
  float f = fbm(p * 1.2 + vec2(t * 0.02, -t * 0.015));
  float g = fbm(p * 1.5 + vec2(4.0, t * 0.018));
  vec3 col = mix(c1, c2, smoothstep(0.3, 0.7, f));
  col = mix(col, c3, smoothstep(0.35, 0.75, g) * 0.7);
  return col;
}`,
  'snow': `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = mix(c2, c1, uv.y);
  for (int l = 0; l < 4; l++){
    float fl = float(l);
    float sc = 4.0 + fl * 4.0;
    vec2 q = p * sc + vec2(0.3 * sin(t * 0.3 + fl), t * (0.25 + fl * 0.08));
    vec2 id = floor(q);
    vec2 f = fract(q) - 0.5;
    float h = hash(id + fl * 13.0);
    f.x += 0.25 * sin(t * 0.8 + h * 20.0);
    float r = 0.04 + 0.05 * hash(id + 2.0) - fl * 0.006;
    col += c3 * smoothstep(r, r * 0.3, length(f)) * step(0.5, h) * (0.9 - fl * 0.15);
  }
  return col;
}`,
  'christmas-lights': `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = c1;
  for (int i = 0; i < 26; i++){
    float fi = float(i);
    float s = hash(vec2(fi, 4.2));
    vec2 c = vec2(hash(vec2(fi, 1.3)) * 2.2 - 1.1 + 0.03 * sin(t * 0.2 + fi), hash(vec2(fi, 2.7)) - 0.5 + 0.02 * cos(t * 0.15 + fi));
    float tw = 0.55 + 0.45 * sin(t * (0.6 + s) + fi * 2.0);
    vec3 lc = mod(fi, 3.0) < 1.0 ? c2 : (mod(fi, 3.0) < 2.0 ? c3 : mix(c2, c3, 0.5) * 0.6 + vec3(0.0, 0.35, 0.1));
    col += lc * glowDot(p, c, 0.02 + s * 0.06, 0.03 + s * 0.05) * tw * 0.45;
  }
  return col;
}`,
  'easter-morning': `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = mix(c2, c1, smoothstep(-0.6, 0.3, p.y));
  col = mix(col, c3, smoothstep(0.1, 0.6, p.y) * 0.8);
  vec2 o = vec2(0.0, 0.62);
  vec2 d = p - o;
  float a = atan(d.x, -d.y);
  float rays = pow(0.5 + 0.5 * sin(a * 12.0 + t * 0.2), 5.0) * smoothstep(1.4, 0.0, length(d));
  col = mix(col, c3, rays * 0.5);
  col = mix(col, c2, smoothstep(0.55, 0.9, fbm(p * 1.4 + t * 0.02)) * 0.35);
  return col;
}`,
  'autumn-leaves': `
vec3 scene(vec2 uv, vec2 p){
  vec3 col = mix(c1, c2 * 0.3, uv.y);
  for (int i = 0; i < 18; i++){
    float fi = float(i);
    float s = hash(vec2(fi, 9.1));
    float y = 0.7 - mod(t * (0.04 + s * 0.04) + hash(vec2(fi, 1.0)) * 1.4, 1.4);
    float x = hash(vec2(fi, 2.0)) * 2.2 - 1.1 + 0.08 * sin(t * 0.6 + fi);
    vec2 d = p - vec2(x, y);
    float a = t * (0.5 + s) + fi;
    d = mat2(cos(a), -sin(a), sin(a), cos(a)) * d;
    float leaf = smoothstep(0.004, 0.0, length(d * vec2(1.0, 2.2)) - (0.025 + 0.03 * s));
    col = mix(col, mix(c2, c3, s), leaf * 0.9);
  }
  return col;
}`,
};

export function loopShader(id: string): string | null {
  const body = S[id];
  return body ? PRELUDE + body + MAIN : null;
}

export const SHADER_IDS = Object.keys(S);
