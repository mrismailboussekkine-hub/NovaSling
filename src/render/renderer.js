// The page as a physical thing: material → light → ink → actors → bloom → film.
import { openGL, Program, makeTexture, makeTarget, freeTarget, bindTarget } from './gl.js';
import { Batch } from './batch.js';
import { Labels } from './labels.js';
import { buildChart } from './chart.js';
import { RELIEF_W, RELIEF_H } from './relief.js';
import { triangulate, clamp } from '../core/math.js';
import * as SH from './shaders.js';

const lin = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
export const hex = h => [1, 3, 5].map(i => lin(parseInt(h.slice(i, i + 2), 16) / 255));

// Quality is a pixel budget rather than a scale, so a phone with a small dense
// screen and a desktop with a large coarse one both spend what they can afford.
export const QUALITY = {
  lite:   { pixels: 0.50e6, dpr: 1, bloom: 0, detail: 0.7, particles: 0.4 }, // its own drawing path, see finishLite
  low:    { pixels: 0.42e6, dpr: 1.5, bloom: 3, detail: 0.7, particles: 0.45 },
  medium: { pixels: 0.95e6, dpr: 2, bloom: 4, detail: 0.9, particles: 0.7 },
  high:   { pixels: 2.10e6, dpr: 2, bloom: 4, detail: 1, particles: 1 },
  ultra:  { pixels: 4.60e6, dpr: 3, bloom: 5, detail: 1.1, particles: 1.35 },
};

const GILD_SLOTS = 8, SHEET = 1536, DESK = 240;
const ANIMS = { bound: 0, swim: 1, flap: 2, slither: 3, sail: 4, glide: 5, walk: 6, wave: 7 };

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas; this.lost = false; this.quality = 'high'; this.dynamic = 1; this.page = null; this.relief = null;
    const g = openGL(canvas);
    if (!g) throw new Error('NO_WEBGL2');
    this.build(g);
    this.onLost = null; this.onRestored = null;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; this.onLost?.(); });
    canvas.addEventListener('webglcontextrestored', () => {
      try { this.build(openGL(canvas)); this.prime(); this.lost = false; this.resize(true); if (this.page) this.setPage(this.page.plate, this.page.palette, this.page.title, this.page.extra); if (this.relief) this.setRelief(this.relief); this.onRestored?.(); }
      catch (err) { console.warn('Could not restore graphics', err); }
    });
  }

  build(g) {
    const gl = (this.gl = g.gl); this.software = g.software; this.div = 0; this.sheet = this.grain = null; this.hdr = g.hdr; this.ldr = g.ldr;
    const P = (v, f, n) => new Program(gl, v, f, n);
    this.p = {
      page: P(SH.FULL_VS, SH.PAGE_FS, 'page'), chart: P(SH.CHART_VS, SH.CHART_FS, 'chart'), gild: P(SH.GILD_VS, SH.GILD_FS, 'gild'),
      beast: P(SH.BEAST_VS, SH.BEAST_FS, 'beast'), batch: P(SH.BATCH_VS, SH.BATCH_FS, 'batch'), comp: P(SH.FULL_VS, SH.COMPOSITE_FS, 'composite'),
      down: P(SH.FULL_VS, SH.DOWN_FS, 'down'), up: P(SH.FULL_VS, SH.UP_FS, 'up'), final: P(SH.FULL_VS, SH.FINAL_FS, 'final'),
      turn: P(SH.TURN_VS, SH.TURN_FS, 'turn'), shade: P(SH.FULL_VS, SH.SHADE_FS, 'shade'),
      paper: P(SH.FULL_VS, SH.PAPER_FS, 'paper'), leaf: P(SH.FULL_VS, SH.LEAF_FS, 'leaf'), slope: P(SH.FULL_VS, SH.SLOPE_FS, 'slope'),
    };
    if (this.software) { this.quality = 'lite'; this.canvas.style.imageRendering = 'pixelated'; } if (this.quality === 'lite') this.liteShaders();
    this.empty = gl.createVertexArray();
    this.white = makeTexture(gl, 1, 1, this.ldr, { data: new Uint8Array([255, 255, 255, 255]) });
    this.black = makeTexture(gl, 1, 1, this.ldr, { data: new Uint8Array([0, 0, 0, 0]) });
    this.b = { light: new Batch(gl, 3000), pigment: new Batch(gl, 16000), leaf: new Batch(gl, 9000), actor: new Batch(gl, 42000) };
    this.labels = new Labels(gl);
    this.reliefTex = makeTexture(gl, RELIEF_W, RELIEF_H, this.ldr, { mip: true }); gl.generateMipmap(gl.TEXTURE_2D);
    this.inkTex = null; this.inkVersion = -1;
    this.chart = { ink: this.mesh(7, [4, 3]), leaf: this.mesh(7, [4, 3]) };
    this.gilds = Array.from({ length: GILD_SLOTS }, () => ({ ...this.mesh(2, [2]), on: false }));
    this.grid = this.gridMesh(48, 30);
    this.t = {}; this.W = 0; this.H = 0; this.hasPage = false; this.turnGrid = null;
  }

  liteShaders() {
    if (this.p.lite) return; const P = (v, f, n) => new Program(this.gl, v, f, n);
    Object.assign(this.p, { sheet: P(SH.LITE_VS, SH.SHEET_FS, 'sheet'), grain: P(SH.LITE_VS, SH.GRAIN_FS, 'grain'), glow: P(SH.LITE_VS, SH.GLOW_FS, 'glow'), lite: P(SH.LITE_VS, SH.LITE_FS, 'lite'), actorLite: P(SH.BATCH_VS, SH.ACTOR_LITE_FS, 'actorLite') });
  }

  /** Wait for the shaders without blocking the page, then bake the paper and leaf. */
  async ready() {
    const ext = this.gl.getExtension('KHR_parallel_shader_compile'), t0 = performance.now();
    while (!Object.values(this.p).every(p => p.compiled(ext)) && performance.now() - t0 < 20000) await new Promise(r => setTimeout(r, 12));
    this.prime();
  }
  prime() { this.paper = this.bakeTile(this.p.paper, 2.6); this.leafTex = this.bakeTile(this.p.leaf, 10); for (const k of ['paper', 'leaf', 'slope']) { this.gl.deleteProgram(this.p[k].p); delete this.p[k]; } }

  bakeTile(p, gain) {
    const gl = this.gl, S = 512, raw = makeTarget(gl, S, S, this.ldr), t = makeTarget(gl, S, S, this.ldr, { wrap: gl.REPEAT });
    gl.disable(gl.BLEND); bindTarget(gl, raw); p.use(); this.full();
    bindTarget(gl, t); this.p.slope.use({ uSrc: raw, uGain: gain }); this.full(); freeTarget(gl, raw);
    gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(t.fb);
    return t;
  }
  mesh(stride, layout) {
    const gl = this.gl, vao = gl.createVertexArray(), vbo = gl.createBuffer(); let off = 0;
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    layout.forEach((n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, off * 4); off += n; });
    gl.bindVertexArray(null);
    return { vao, vbo, stride, n: 0 };
  }
  fill(m, data) { const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, m.vbo); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); m.n = data.length / m.stride; }
  gridMesh(nx, ny) { const d = []; for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const a = x / nx, b = y / ny, c = (x + 1) / nx, e = (y + 1) / ny; d.push(a, b, c, b, c, e, a, b, c, e, a, e); } const m = this.mesh(2, [2]); this.fill(m, new Float32Array(d)); return m; }
  drawMesh(m) { const gl = this.gl; gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); }
  full() { const gl = this.gl; gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  // ── Sizing ───────────────────────────────────────────────────────────────
  setQuality(q) { if (this.software) q = 'lite'; // whatever was asked for: anything richer runs at a few frames a second
     if (!QUALITY[q]) q = 'high'; if (q === 'lite') this.liteShaders(); if (q !== this.quality) { this.quality = q; this.resize(true); } }
  setDynamic(k) { k = clamp(k, 0.4, 1); if (Math.abs(k - this.dynamic) > 0.01) { this.dynamic = k; this.resize(true); } }
  /** Software drawing only: a coarser (+1) or finer (-1) fraction of the screen. False when there is none. */
  setCoarse(by) { const d = this.div + by; if (d < 1 || d > 8 || (by > 0 && this.W < 330)) return false; this.div = d; this.resize(true); return true; }
  resize(force) {
    const gl = this.gl, q = QUALITY[this.quality], c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, q.dpr);
    const cw = Math.max(1, c.clientWidth || window.innerWidth), ch = Math.max(1, c.clientHeight || window.innerHeight);
    const k = Math.min(dpr, Math.sqrt(q.pixels / (cw * ch))) * this.dynamic;
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096; let W = clamp(Math.round(cw * k), 2, max), H = clamp(Math.round(ch * k), 2, max);
    if (this.software) {
      // Without a graphics chip, even stretching the picture smoothly over the window costs more than a frame.
      // Drawing at a whole fraction of the screen lets the browser double or triple pixels instead, which is nearly free.
      const real = window.devicePixelRatio || 1, sw = cw * real, sh = ch * real, budget = 0.24e6 * clamp((navigator.hardwareConcurrency || 4) / 4, 1, 4);
      this.div ||= clamp(Math.ceil(Math.sqrt(sw * sh / budget) - 0.08), 1, 8); W = Math.max(2, Math.ceil(sw / this.div)); H = Math.max(2, Math.ceil(sh / this.div));
    }
    this.cssW = cw; this.cssH = ch; this.px = W / cw;
    if (!force && W === this.W && H === this.H) return;
    this.W = c.width = W; this.H = c.height = H;
    for (const t of Object.values(this.t)) Array.isArray(t) ? t.forEach(x => freeTarget(gl, x)) : freeTarget(gl, t);
    const mk = (w, h, f = this.hdr.fmt) => makeTarget(gl, w, h, f);
    this.t = this.quality === 'lite' ? { mat: mk(W, H, this.ldr), light: mk(W / 6, H / 6), glow: mk(W / 2, H / 2, this.ldr), page: mk(W, H, this.ldr) } : { mat: mk(W, H, this.ldr), hdr: mk(W, H), light: mk(W / 8, H / 8), bloom: Array.from({ length: q.bloom }, (_, i) => mk(W / 2 ** (i + 1), H / 2 ** (i + 1))), page: mk(W, H, this.ldr) };
    this.hasPage = false;
  }

  // ── Content ──────────────────────────────────────────────────────────────
  setPage(plate, palette, title, extra = []) {
    this.page = { plate, palette, title, extra };
    const c = buildChart(plate, title);
    this.chartLabels = c.labels;
    this.fill(this.chart.ink, c.ink); this.fill(this.chart.leaf, c.leaf);
    this.labels.set([...c.labels.map(l => l.text), ...extra]);
    this.pal = Object.fromEntries(['page', 'stain', 'line', 'leaf', 'ink', 'ember'].map(k => [k, hex(palette[k])]));
    this.pal.ambient = palette.ambient; this.pal.pale = palette.pale;
    this.gilds.forEach(g => { g.on = false; });
    this.inkVersion = -1; this.sheetFor = null;
  }
  setRelief(data) {
    const gl = this.gl; this.relief = data; this.sheetFor = null;
    gl.bindTexture(gl.TEXTURE_2D, this.reliefTex.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, RELIEF_W, RELIEF_H, gl.RGBA, gl.UNSIGNED_BYTE, data); gl.generateMipmap(gl.TEXTURE_2D);
  }
  uploadInk(ink) {
    const gl = this.gl;
    if (!this.inkTex || this.inkTex.w !== ink.gw || this.inkTex.h !== ink.gh) { if (this.inkTex) gl.deleteTexture(this.inkTex.tex); this.inkTex = makeTexture(gl, ink.gw, ink.gh, this.ldr); this.inkVersion = -1; }
    if (this.inkVersion === ink.version) return;
    this.inkVersion = ink.version;
    gl.bindTexture(gl.TEXTURE_2D, this.inkTex.tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ink.gw, ink.gh, gl.RGBA, gl.UNSIGNED_BYTE, ink.pixels);
  }
  /** Lay leaf over a closed loop. */
  addGild(poly, x, y, speed = 1) {
    const slot = this.gilds.find(g => !g.on) || this.gilds.reduce((a, b) => (a.t > b.t ? a : b)), idx = triangulate(poly), d = new Float32Array(idx.length * 2);
    idx.forEach((v, i) => { d[i * 2] = poly[v * 2]; d[i * 2 + 1] = poly[v * 2 + 1]; });
    this.fill(slot, d); Object.assign(slot, { on: true, t: 0, x, y, seed: Math.random(), speed });
  }

  view(cam) { const c = Math.cos(cam.roll || 0), s = Math.sin(cam.roll || 0); return { uView: [cam.x, cam.y, (2 * cam.zoom) / this.cssW, (-2 * cam.zoom) / this.cssH], uRoll: [c, s] }; }
  // Roll must happen in square units, so the shader rotates world offsets.

  begin(cam) { for (const b of Object.values(this.b)) { b.reset(); b.pad = 0.6 / (cam.zoom * this.px); } return this.b; }

  /** frame: { cam, time, dt, ink, ember, ambient, emboss, beast, shocks, fade, tint, sat, turn, capture, vignette } */
  render(f) {
    if (this.lost) return;
    const gl = this.gl, { p, t, b, pal } = this, V = this.view(f.cam), px = 1 / (f.cam.zoom * this.px), q = QUALITY[this.quality], ambient = pal.ambient * (f.ambient ?? 1), box = f.beast?.box || [0, 0, 1, 0];
    if (f.ink) this.uploadInk(f.ink);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND);

    bindTarget(gl, t.light); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.blendFunc(gl.ONE, gl.ONE);
    p.batch.use({ ...V, uMode: 0, uTime: f.time, uAmbient: 1, uPx: px, uLabels: this.black, uLeafTex: this.leafTex, uLight: this.black }); b.light.draw();

    const pigment = () => gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA), leaf = () => gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const page = (V, px, a = f.chartAlpha ?? 0.8) => {
      gl.disable(gl.BLEND); p.page.use({ ...V, uPaper: this.paper, uPage: pal.page, uStain: pal.stain, uSize: [this.page.plate.w, this.page.plate.h], uAge: 1 }); this.full(); gl.enable(gl.BLEND);
      pigment(); p.chart.use({ ...V, uPx: px, uColor: pal.line, uAlpha: a }); this.drawMesh(this.chart.ink);
      leaf(); p.chart.set({ uColor: pal.leaf, uAlpha: a * 1.1 }); this.drawMesh(this.chart.leaf);
    };
    if (q === QUALITY.lite) this.laySheet(page, V, f.chartAlpha ?? 0.8, f.emboss || 0, box); else { bindTarget(gl, t.mat); page(V, px); }
    const flat = { ...V, uTime: f.time, uAmbient: ambient, uPx: px, uLabels: this.labels.tex, uLeafTex: this.leafTex, uLight: t.light };
    pigment(); p.batch.use({ ...flat, uMode: 1 }); b.pigment.draw();

    const live = this.gilds.filter(g => g.on);
    if (live.length) {
      leaf(); p.gild.use({ ...V, uPaper: this.paper, uLeafTex: this.leafTex, uLeaf: pal.leaf });
      for (const g of live) { g.t += f.dt * g.speed; p.gild.set({ uFire: [g.x, g.y, g.t, g.seed], uAlpha: 0.62 }); this.drawMesh(g); if (g.t > 2.6) g.on = false; }
    }
    if (f.beast && f.beast.alpha > 0.001) this.drawBeast(f.beast, V, pigment, leaf);
    leaf(); p.batch.use({ ...flat, uMode: 2 }); b.leaf.draw();

    const e = f.ember || { x: 0, y: 0, power: 0 };
    if (q === QUALITY.lite) return this.finishLite(f, V, flat, e, ambient);
    bindTarget(gl, t.hdr); gl.disable(gl.BLEND);
    p.comp.use({ ...V, uMat: t.mat, uLight: t.light, uInk: f.ink && this.inkTex ? this.inkTex : this.black, uPaper: this.paper, uLeafTex: this.leafTex, uRelief: this.reliefTex,
      uLightPx: [1 / t.light.w, 1 / t.light.h], uInkSize: f.ink ? [f.ink.gw, f.ink.gh] : [1, 1], uEmber: [e.x, e.y, e.power, 0], uEmberCol: e.color || pal.ember, uInkCol: pal.ink,
      uAmbient: ambient, uInkOn: f.ink && f.ink.active ? 1 : 0, uEmboss: f.emboss || 0, uTime: f.time, uDetail: q.detail, uBox: box }); this.full();

    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    p.batch.use({ ...flat, uMode: 0 }); b.actor.draw();

    gl.disable(gl.BLEND);
    let src = t.hdr;
    t.bloom.forEach((d, i) => { bindTarget(gl, d); p.down.use({ uSrc: src, uPxl: [0.5 / src.w, 0.5 / src.h].map(v => v * 1.5), uCut: i ? 0 : 0.95 }); this.full(); src = d; });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = t.bloom.length - 1; i > 0; i--) { const s = t.bloom[i], d = t.bloom[i - 1]; bindTarget(gl, d); p.up.use({ uSrc: s, uPxl: [0.9 / s.w, 0.9 / s.h], uGain: 0.8 }); this.full(); }
    gl.disable(gl.BLEND);

    const out = target => {
      bindTarget(gl, target, this.W, this.H);
      const S = (f.shocks || []).map(s => this.shock(s, f.cam));
      p.final.use({ uHdr: t.hdr, uBloom: t.bloom[0], uRes: [this.W, this.H], uTime: f.time % 97, uBloomK: 0.42, uVig: f.vignette ?? 0.55, uFade: f.fade ?? 1, uGrain: pal.pale ? 0.02 : 0.028, uSat: f.sat ?? 1.06, uTint: f.tint || [1, 1, 1], uShock: S[0] || [0, 0, 0, 0], uShock2: S[1] || [0, 0, 0, 0] });
      this.full();
    };
    if (f.capture) { out(t.page); this.hasPage = true; }
    out(null);
    if (f.turn && this.hasPage) this.drawTurn(f.turn, f.time);
    gl.bindVertexArray(null);
  }

  /** The bare page never changes during a plate, so it is painted once and then only copied. */
  laySheet(page, V, alpha, emboss, box) {
    const { gl, p, t } = this, { w, h } = this.page.plate, W = w + DESK * 2, H = h + DESK * 2, key = `${alpha} ${emboss} ${box}`;
    this.map = [1 / W, -1 / H, DESK / W, 1 - DESK / H];
    if (this.sheetFor !== key) {
      const flat = { uView: [w / 2, h / 2, 2 / W, -2 / H], uRoll: [1, 0] }, mips = t => { gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST); gl.generateMipmap(gl.TEXTURE_2D); };
      this.sheet ||= makeTarget(gl, SHEET, SHEET * H / W, this.ldr, { mip: true }); this.grain ||= makeTarget(gl, SHEET, SHEET * H / W, this.ldr, { mip: true }); this.sheetFor = key;
      bindTarget(gl, this.sheet); page(flat, W / SHEET, alpha); mips(this.sheet);
      bindTarget(gl, this.grain); gl.disable(gl.BLEND); p.grain.use({ ...flat, uMap: this.map, uPaper: this.paper, uRelief: this.reliefTex, uBox: box, uEmboss: emboss }); this.full(); mips(this.grain);
    }
    bindTarget(gl, t.mat); gl.disable(gl.BLEND); p.sheet.use({ ...V, uSheet: this.sheet, uMap: this.map }); this.full(); gl.enable(gl.BLEND);
  }
  /** Light, film and actors in one go, straight to the screen: no HDR buffer and no bloom. */
  finishLite(f, V, flat, e, ambient) {
    const { gl, p, t, pal } = this, fade = f.fade ?? 1;
    const at = { ...V, uMap: this.map, uEmber: [e.x, e.y, e.power, 0], uEmberCol: e.color || pal.ember };
    gl.disable(gl.BLEND); bindTarget(gl, t.glow); p.glow.use({ ...at, uLight: t.light, uGrain: this.grain, uTint: f.tint || [1, 1, 1], uAmbient: ambient, uVig: f.vignette ?? 0.55 }); this.full();
    const out = target => {
      bindTarget(gl, target, this.W, this.H); gl.disable(gl.BLEND);
      p.lite.use({ ...at, uMat: t.mat, uGlow: t.glow, uInk: f.ink && this.inkTex ? this.inkTex : this.black, uLeafTex: this.leafTex, uInkSize: f.ink ? [f.ink.gw, f.ink.gh] : [1, 1], uInkCol: pal.ink, uInkOn: f.ink && f.ink.active ? 1 : 0, uTime: f.time, uFade: fade }); this.full();
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); p.actorLite.use({ ...flat, uMode: 0, uFade: fade }); this.b.actor.draw();
    };
    if (f.capture) { out(t.page); this.hasPage = true; }
    out(null);
    if (f.turn && this.hasPage) this.drawTurn(f.turn, f.time);
    gl.bindVertexArray(null);
  }

  shock(s, cam) {
    const c = Math.cos(cam.roll || 0), n = Math.sin(cam.roll || 0), dx = s.x - cam.x, dy = s.y - cam.y, k = cam.zoom * this.px;
    return [this.W / 2 + (dx * c - dy * n) * k, this.H / 2 - (dx * n + dy * c) * k, s.r * k, s.force * this.px];
  }

  drawBeast(o, V, pigment, leaf) {
    const { gl, p, pal } = this, u = { ...V, uRelief: this.reliefTex, uPaper: this.paper, uBox: o.box, uAnim: [ANIMS[o.anim] ?? 7, o.time || 0, o.amount || 0, o.lean || 0], uLight: o.light || [-0.5, -0.7] }, x = o.x || 0, y = o.y || 0, s = o.scale || 1, lift = o.lift || 0;
    p.beast.use(u); pigment();
    if (lift > 0.01) { p.beast.set({ uMode: 0, uPose: [x + lift * 46, y + lift * 74, s * (1 + lift * 0.02), 0], uEtch: [1, 1, 0.5 * o.alpha, 0] }); this.drawMesh(this.grid); }
    if (o.solid) { leaf(); p.beast.set({ uMode: 1, uPose: [x, y, s, 0], uColor: pal.leaf, uEtch: [o.progress, 1, o.alpha, 0] }); this.drawMesh(this.grid); gl.bindVertexArray(null); return; }
    p.beast.set({ uMode: 1, uPose: [x, y, s * (1 + lift * 0.05), lift], uColor: pal.pale ? pal.page.map(v => v * 0.7) : pal.stain.map(v => v * 0.55), uEtch: [o.progress, 1, (o.ground ?? 0.72) * o.alpha, 0] }); this.drawMesh(this.grid);
    leaf(); p.beast.set({ uMode: 2, uColor: pal.leaf, uEtch: [o.progress, o.density || 138, o.alpha, 0] }); this.drawMesh(this.grid);
    gl.bindVertexArray(null);
  }

  drawTurn(turn, time) {
    const { gl, p, t } = this, aspect = this.W / this.H, k = { uT: turn.t, uAspect: aspect, uFlip: turn.back ? 1 : 0 };
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); p.shade.use(k); this.full(); gl.disable(gl.BLEND);
    // The curl folds over itself, so this is the one thing here that needs depth.
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.clear(gl.DEPTH_BUFFER_BIT);
    p.turn.use({ ...k, uPageTex: t.page, uPaper: this.paper, uBack: turn.paper || [0.5, 0.43, 0.33] }); this.drawMesh(this.turnGrid ||= this.gridMesh(90, 24)); gl.disable(gl.DEPTH_TEST);
  }
}
