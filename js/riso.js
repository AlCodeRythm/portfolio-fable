// Three-ink halftone "risograph" renderer. Every picture on the page is
// separated into yellow, blue and brown plates and printed onto cream paper.

const PAPER = [247, 238, 214];
const INKS = { y: [244, 213, 106], b: [138, 180, 216], k: [58, 36, 23] };
const unit = (c) => c.map((v) => v / 255);
const transmittance = (ink) => ink.map((v, i) => Math.min(1, v / PAPER[i]));

const VERT = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const FRAG = `precision highp float;
uniform sampler2D uTex;
uniform vec2 uRes, uTexSize, uFocus, uOffY, uOffB, uOffK;
uniform vec4 uFade;
uniform vec3 uFlood, uOp, uLoupe, uPaper, uYT, uBT, uKT, uInk;
uniform float uPitch, uDpr, uKeyFloor;
const vec3 LUM = vec3(.2126, .7152, .0722);

vec2 coverUV(vec2 p){
  float rc = uRes.x / uRes.y, rt = uTexSize.x / uTexSize.y;
  vec2 s = rc > rt ? vec2(1., rt / rc) : vec2(rc / rt, 1.);
  return clamp((p / uRes - .5) * s + .5 + (uFocus - .5) * (1. - s), 0., 1.);
}
vec3 sep(vec2 p){
  vec3 c = texture2D(uTex, coverUV(p)).rgb;
  float ay = clamp(((c.r + c.g) * .5 - c.b - .15) / .30, 0., 1.);
  float ab = clamp((c.b - c.r + .05) / .27, 0., 1.);
  vec3 pred = uPaper * mix(vec3(1.), uYT, ay) * mix(vec3(1.), uBT, ab);
  float ak = clamp((1. - dot(c, LUM) / dot(pred, LUM)) / .74, 0., 1.);
  ak = clamp((ak - uKeyFloor) / (1. - uKeyFloor), 0., 1.);
  return vec3(ay, ab, ak);
}
float edge(vec2 p){
  float m = 1.;
  if (uFade.x > 0.) m *= smoothstep(0., uFade.x, p.x);
  if (uFade.y > 0.) m *= smoothstep(0., uFade.y, p.y);
  if (uFade.z > 0.) m *= smoothstep(0., uFade.z, uRes.x - p.x);
  if (uFade.w > 0.) m *= smoothstep(0., uFade.w, uRes.y - p.y);
  return m;
}
float ht(vec2 p, float ang, float cov, float aa){
  float s = sin(ang), c = cos(ang);
  vec2 q = mat2(c, -s, s, c) * p / uPitch;
  float d = length(fract(q) - .5);
  float r = sqrt(cov) * .6 + smoothstep(.72, 1., cov) * (.16 + 2. * aa);
  return smoothstep(r + aa, r - aa, d) * step(.004, cov);
}
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float dl = distance(p, uLoupe.xy);
  float inL = uLoupe.z > 1. ? step(dl, uLoupe.z) : 0.;
  float zoom = mix(1., 3.4, inL);
  vec2 q = uLoupe.xy + (p - uLoupe.xy) / zoom;
  float aa = .8 / (uPitch * zoom);
  float m = edge(q);
  float ay = mix(uFlood.x, sep(q + uOffY).x, m * uOp.x);
  float ab = mix(uFlood.y, sep(q + uOffB).y, m * uOp.y);
  float ak = mix(uFlood.z, sep(q + uOffK).z, m * uOp.z);
  float iy = ht(q, .2618, ay, aa);
  float ib = ht(q, 1.309, ab, aa);
  float ik = ht(q, .7854, ak, aa);
  vec3 col = uPaper * mix(vec3(1.), uYT, iy) * mix(vec3(1.), uBT, ib) * mix(vec3(1.), uKT, ik);
  float ring = uLoupe.z > 1. ? smoothstep(1.6 * uDpr, .6 * uDpr, abs(dl - uLoupe.z)) : 0.;
  gl_FragColor = vec4(mix(col, uInk, ring), 1.);
}`;

const UNIFORMS = ['uTex', 'uRes', 'uTexSize', 'uFocus', 'uOffY', 'uOffB', 'uOffK', 'uFade', 'uFlood', 'uOp', 'uLoupe', 'uPaper', 'uYT', 'uBT', 'uKT', 'uInk', 'uPitch', 'uDpr', 'uKeyFloor'];
const PLATE_DELAY = [0, 200, 400];
const PLATE_MS = 560;
const PLATE_DIR = [[-1, 0.2], [0.7, -1], [0.4, 1]];
const REST = [[0, 0], [1.1, -0.7], [-0.7, 0.9]];
const csv = (s, fallback) => (s ? s.split(',').map(Number) : fallback);
const QUALITY_STEPS = [1, 0.7, 0.5];
const easeOut = (x) => 1 - Math.pow(1 - x, 4);

export class Riso {
  // Canvas resolution multiplier, lowered by main.js when frames run slow.
  static quality = 1;
  static degrade() {
    const i = QUALITY_STEPS.indexOf(Riso.quality);
    if (i < 0 || i === QUALITY_STEPS.length - 1) return false;
    Riso.quality = QUALITY_STEPS[i + 1];
    return true;
  }

  constructor(el, { reducedMotion = false, narrow = false } = {}) {
    this.el = el;
    this.img = el.querySelector('img');
    this.reduced = reducedMotion;
    const d = el.dataset;
    this.fadeWide = csv(d.fade, [0, 0, 0, 0]);
    this.fadeNarrow = csv(d.fadeM, this.fadeWide);
    this.flood = csv(d.flood, [0, 0, 0]);
    this.focus = csv(d.focus, [0.5, 0.5]);
    this.pitch = Number(d.pitch || 5);
    // Brown coverage below this is dropped, so a flat painted ground prints clean.
    this.keyFloor = Number(d.keyFloor || 0);
    this.narrow = narrow;
    this.loupe = { x: 0, y: 0, r: 0, target: 0 };
    this.t0 = -1;
    this.visible = false;
    this.ready = false;
    this.dirty = true;
    this.texSize = [1, 1];

    const canvas = (this.canvas = document.createElement('canvas'));
    canvas.setAttribute('aria-hidden', 'true');
    const gl = (this.gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' }));
    if (!gl) return;
    if (!this.setup()) { this.gl = null; return; }
    el.appendChild(canvas);

    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ready = false; el.classList.remove('is-live'); });
    canvas.addEventListener('webglcontextrestored', () => { if (this.setup()) this.upload(this.source()); });

    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();

    if (d.loupe !== 'off' && matchMedia('(hover: hover) and (pointer: fine)').matches) {
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        this.loupe.x = e.clientX - r.left;
        this.loupe.y = e.clientY - r.top;
        this.loupe.target = Math.min(120, r.width * 0.2);
        this.dirty = true;
      });
      el.addEventListener('pointerleave', () => { this.loupe.target = 0; this.dirty = true; });
    }
    if (d.reprint !== 'off') el.addEventListener('click', () => this.reprint());
  }

  get ok() { return !!this.gl; }

  setup() {
    const gl = this.gl;
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : (console.warn(gl.getShaderInfoLog(s)), null);
    };
    const vs = compile(gl.VERTEX_SHADER, VERT), fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return false;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    this.u = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(prog, n)]));
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.uniform1i(this.u.uTex, 0);
    gl.uniform3fv(this.u.uPaper, unit(PAPER));
    gl.uniform3fv(this.u.uYT, transmittance(INKS.y));
    gl.uniform3fv(this.u.uBT, transmittance(INKS.b));
    gl.uniform3fv(this.u.uKT, transmittance(INKS.k));
    gl.uniform3fv(this.u.uInk, unit(INKS.k));
    return true;
  }

  resize() {
    const r = this.el.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2) * Riso.quality;
    const w = Math.max(1, Math.round(r.width * this.dpr)), h = Math.max(1, Math.round(r.height * this.dpr));
    if (w !== this.canvas.width || h !== this.canvas.height) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.gl.viewport(0, 0, w, h);
    }
    this.dirty = true;
  }

  setNarrow(narrow) { this.narrow = narrow; this.dirty = true; }

  source() { return this.playing ? this.video : this.still || this.img; }

  upload(src) {
    const gl = this.gl;
    const w = src.videoWidth || src.naturalWidth, h = src.videoHeight || src.naturalHeight;
    if (!w || !h) return;
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
    } catch (err) {
      return;
    }
    this.texSize = [w, h];
    this.dirty = true;
    if (!this.ready) {
      this.ready = true;
      this.el.classList.add('is-live');
    }
  }

  // Called once the element is close to the viewport: load the still, then the loop.
  wake() {
    if (this.woken || !this.gl) return;
    this.woken = true;
    const img = this.img;
    img.loading = 'eager';
    const go = () => this.upload(this.source());
    if (img.complete && img.naturalWidth) go();
    else img.addEventListener('load', go, { once: true });

    const src = this.el.dataset.video;
    if (!src || this.reduced) return;
    const v = (this.video = document.createElement('video'));
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.setAttribute('aria-hidden', 'true');
    v.addEventListener('playing', () => { this.playing = true; });
    v.addEventListener('pause', () => { this.playing = false; });
    // Re-print only when the decoder hands over a new frame, not on every repaint.
    if (v.requestVideoFrameCallback) {
      const onFrame = () => { this.fresh = true; v.requestVideoFrameCallback(onFrame); };
      v.requestVideoFrameCallback(onFrame);
    } else {
      v.addEventListener('timeupdate', () => { this.fresh = true; });
    }
    v.src = src;
    if (this.visible) v.play().catch(() => {});
  }

  setVisible(visible) {
    this.visible = visible;
    if (visible) {
      this.dirty = true;
      if (this.t0 < 0 && this.ready) this.t0 = performance.now();
    }
    if (this.video) visible ? this.video.play().catch(() => {}) : this.video.pause();
  }

  reprint() { this.t0 = performance.now(); this.dirty = true; }

  // Swap the still picture (used by the portrait) and run the plates again.
  swap(img) {
    this.still = img;
    const go = () => { this.upload(img); this.reprint(); };
    if (img.complete && img.naturalWidth) go();
    else img.addEventListener('load', go, { once: true });
  }

  frame(now, vel) {
    if (!this.visible || !this.ready) return false;
    if (this.t0 < 0) this.t0 = now;
    const gl = this.gl, u = this.u, dpr = this.dpr;

    if (this.playing && this.fresh && this.video.readyState >= 2) { this.fresh = false; this.upload(this.video); }

    const L = this.loupe;
    if (Math.abs(L.target - L.r) > 0.5) { L.r += (L.target - L.r) * 0.28; this.dirty = true; } else L.r = L.target;

    const age = now - this.t0;
    const printing = !this.reduced && age < PLATE_DELAY[2] + PLATE_MS + 50;
    if (printing || Math.abs(vel) > 0.05 || this.lastVel) this.dirty = true;
    this.lastVel = Math.abs(vel) > 0.05;
    if (!this.dirty) return false;
    this.dirty = false;

    const W = this.canvas.width, H = this.canvas.height;
    const slip = [0, Math.max(-16, Math.min(16, vel * 0.5)), Math.max(-16, Math.min(16, -vel * 0.3))];
    const op = [], off = [];
    for (let i = 0; i < 3; i++) {
      const p = this.reduced ? 1 : easeOut(Math.max(0, Math.min(1, (age - PLATE_DELAY[i]) / PLATE_MS)));
      op[i] = p;
      off[i] = [(REST[i][0] + PLATE_DIR[i][0] * 30 * (1 - p)) * dpr, (REST[i][1] + PLATE_DIR[i][1] * 30 * (1 - p) + slip[i]) * dpr];
    }
    const f = this.narrow ? this.fadeNarrow : this.fadeWide;
    gl.uniform2f(u.uRes, W, H);
    gl.uniform2f(u.uTexSize, this.texSize[0], this.texSize[1]);
    gl.uniform2f(u.uFocus, this.focus[0], this.focus[1]);
    gl.uniform2f(u.uOffY, off[0][0], off[0][1]);
    gl.uniform2f(u.uOffB, off[1][0], off[1][1]);
    gl.uniform2f(u.uOffK, off[2][0], off[2][1]);
    gl.uniform4f(u.uFade, f[0] * W, f[1] * H, f[2] * W, f[3] * H);
    gl.uniform3f(u.uFlood, this.flood[0], this.flood[1], this.flood[2]);
    gl.uniform3f(u.uOp, op[0], op[1], op[2]);
    gl.uniform3f(u.uLoupe, L.x * dpr, L.y * dpr, L.r * dpr);
    gl.uniform1f(u.uPitch, this.pitch * dpr);
    gl.uniform1f(u.uKeyFloor, this.keyFloor);
    gl.uniform1f(u.uDpr, dpr);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  }
}
