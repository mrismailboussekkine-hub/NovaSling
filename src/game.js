// The director: owns the current page, the camera, the clock and the flow
// between screens. Rules live in sim/, pictures in render/, words in ui/.
import { TAU, clamp, damp, lerp, smooth, ease, makeRng } from './core/math.js';
import { Input, HOLD_WORD } from './core/input.js';
import { Save } from './core/save.js';
import { Audio } from './audio/audio.js';
import { Renderer, QUALITY, hex } from './render/renderer.js';
import { Scene, starLabels } from './render/scene.js';
import { Fx } from './render/fx.js';
import { bakeCreature, bakeWordmark } from './render/relief.js';
import { FACE } from './render/labels.js';
import { World } from './sim/world.js';
import { Bot } from './sim/bot.js';
import { PLATES, PLATE_W, PLATE_H, UNIT } from './data/plates.js';
import { CREATURES } from './data/creatures.js';
import { PALETTES } from './data/palettes.js';
import { SPARKS } from './data/sparks.js';
import { MARGINALIA, offerNotes, takeNote } from './data/marginalia.js';
import { HOURS, makeHour, newRun, nameSky, todaySeed } from './data/longnight.js';
import { UI } from './ui/ui.js';

const TICK = 1 / 120, TURN_TIME = 1.15;
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

export class Game {
  constructor(canvas, root) {
    this.canvas = canvas; this.save = new Save(); this.audio = new Audio(); this.input = new Input(canvas);
    this.renderer = new Renderer(canvas); this.scene = new Scene(); this.fx = new Fx(); this.ui = new UI(root, this);
    this.cam = { x: PLATE_W / 2, y: PLATE_H / 2, zoom: 0.6, roll: 0 }; this.trauma = 0; this.time = 0; this.scale = 1; this.freeze = 0; this.last = 0;
    this.stage = null; this.paused = false; this.turn = null; this.swap = null; this.fade = 1; this.reliefs = new Map(); this.errors = 0;
    this.candle = { x: PLATE_W / 2, y: PLATE_H / 2 }; this.perf = { ema: 16, slow: 0, good: 0, hold: 1 };
    this.wire();
  }

  get set() { return this.save.data.settings; }
  get calm() { return this.set.calm ?? matchMedia('(prefers-reduced-motion: reduce)').matches; }
  get portrait() { return this.renderer.cssH > this.renderer.cssW * 1.05; }
  get spark() { return SPARKS.find(s => s.id === this.save.data.spark) || SPARKS[0]; }
  get playing() { return !!this.stage && (this.stage.kind === 'plate' || this.stage.kind === 'hour') && !this.paused && !this.ui.modal; }

  wire() {
    const i = this.input;
    i.playing = () => this.playing && this.stage.world.state !== 'lost' && !(this.stage.world.state === 'won' && this.ui.screen);
    i.on.any = () => this.audio.unlock();
    i.on.pause = k => { if (this.ui.back()) return; if (this.paused) this.resume(); else if (k !== 'KeyP' || this.playing) this.pause(); };
    i.on.nav = (x, y) => this.ui.nav(x, y); i.on.confirm = () => this.ui.confirm(); i.on.back = () => this.ui.back();
    i.on.device = d => { document.documentElement.dataset.device = d; this.ui.device(d); };
    document.documentElement.dataset.device = i.device;
    addEventListener('blur', () => this.away()); addEventListener('pagehide', () => { this.away(); this.save.flush(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.away(); this.audio.suspend(); this.save.flush(); } else { this.last = 0; this.audio.resume(); } });
    let timer = 0; const re = () => { clearTimeout(timer); timer = setTimeout(() => this.resized(), 60); };
    addEventListener('resize', re); addEventListener('orientationchange', re);
    this.renderer.onLost = () => { this.away(); this.ui.toast('The display was interrupted. Restoring the page.'); };
    this.renderer.onRestored = () => { this.last = 0; };
  }
  away() { if (this.playing && this.stage.world.state === 'play' && !this.stage.world.auto) this.pause(); }

  async start() {
    this.applySettings(); await this.renderer.ready();
    try { await Promise.race([document.fonts.load(`40px ${FACE}`), new Promise(r => setTimeout(r, 2500))]); } catch { /* the serif fallback is fine */ }
    this.renderer.resize(true); this.stageTitle(); this.ui.show('title');
    if (this.save.recovered) this.ui.toast('One copy of your save was damaged. The other was used.');
    else if (this.save.lost) this.ui.toast('Your save could not be read, so this is a clean page. The damaged copy was set aside.');
    else if (!this.save.persistent) this.ui.toast('This browser is not keeping saves, so progress lasts until you close the page.');
    else if (this.renderer.software) this.ui.toast('Your browser is not using the graphics chip, so the picture is simpler. Settings says how to turn it on.');
    requestAnimationFrame(t => this.frame(t));
  }

  applySettings() {
    const s = this.set, auto = s.quality === 'auto';
    // Only when the choice itself changes: turning the volume down must not undo what Auto has settled on.
    if (this.picture !== s.quality) { this.picture = s.quality; this.renderer.setQuality(auto ? (matchMedia('(pointer: coarse)').matches ? 'medium' : 'high') : s.quality); if (!auto) this.renderer.setDynamic(1); }
    this.fx.density = QUALITY[this.renderer.quality].particles; this.input.toggle = s.toggle; this.input.latched = false;
    for (const k of ['master', 'music', 'sfx']) this.audio.setVolume(k, s[k]);
    document.documentElement.classList.toggle('calm', this.calm);
  }
  resized() {
    const r = this.renderer; if (r.software) { r.div = 0; this.perf = { ema: 16, slow: 0, good: 0, hold: 0.5 }; }
    r.resize(); const s = this.stage;
    if (s && s.portrait !== undefined && s.portrait !== this.portrait) { if (s.kind === 'title') this.stageTitle(); else this.stageBlank(s.theme); }
    else if (s?.kind === 'title') { s.zoom = this.renderer.cssW / (s.portrait ? s.plate.w * 1.01 : clamp(1060 * (this.renderer.cssW / this.renderer.cssH), 1500, 1960)); }
    this.ui.resized();
  }

  // ── The loop ─────────────────────────────────────────────────────────────
  frame(now) {
    requestAnimationFrame(t => this.frame(t));
    try {
      const raw = this.last ? (now - this.last) / 1000 : 1 / 60; this.last = now;
      const dt = clamp(raw, 0.0005, 0.05);
      this.input.poll(dt); this.watchSpeed(raw); this.update(dt); this.draw(dt);
      if (this.errors > 0) this.errors -= dt * 0.2;
    } catch (e) { this.trouble(e); }
  }
  /** One bad frame is survivable. A run of them sends us back to the cover. */
  trouble(e) {
    console.error('Frame failed', e); this.errors++;
    if (this.errors < 5) return;
    this.errors = 0; this.turn = this.swap = null; this.paused = false;
    try { this.stageTitle(); this.ui.show('title'); this.ui.toast('That page tore. Your progress is safe.'); } catch (again) { console.error(again); this.ui.fatal(again); }
  }
  /** Auto picture: settle quickly on the best one this computer can draw smoothly. */
  watchSpeed(raw) {
    const p = this.perf, r = this.renderer;
    if ((this.set.quality !== 'auto' && !r.software) || p.settled || this.turn || document.hidden) return;
    const t = Math.min(raw, 0.5); if (p.hold > 0) { p.hold -= t; return; }
    const long = t * 1000 > p.ema * 2.5, ms = long && !p.long ? p.ema * 2.5 : t * 1000; p.long = long; // one long hitch says little, two in a row say a lot
    p.ema += (ms - p.ema) * (1 - Math.exp(-t / 0.4));
    if (p.ema > 20.5) { p.slow += t; p.good = 0; } else { p.slow = Math.max(0, p.slow - t); p.good += t; }
    if (p.slow > (p.ema > 40 ? 0.5 : 1.2)) this.easePicture(p, r);
    else if (r.software) { if (p.good > 12 && p.ema < 17.6 && !p.lowered) { p.good = 0; r.setCoarse(-1); } }
    else if (p.good > 25 && r.dynamic < 1 && (p.lowered || 0) < 4) { p.good = 0; r.setDynamic(r.dynamic + 0.08); }
  }
  /** Drawing time follows the pixel count, so step by how far off the pace we are. */
  easePicture(p, r) {
    if (r.software) {
      const helped = !p.before || p.ema < p.before * 0.92;
      if (!helped) { r.setCoarse(-1); p.settled = true; } else if (!r.setCoarse(1)) p.settled = true;
      p.before = p.ema; p.slow = 0; p.ema = 17; p.hold = 0.3; p.lowered = (p.lowered || 0) + 1; return;
    }
    const now = { quality: r.quality, dynamic: r.dynamic }, order = ['ultra', 'high', 'medium', 'low', 'lite'], floor = r.quality === 'lite' ? 0.4 : 0.62;
    // A battery saver can hold the whole browser to 30 frames. Fewer pixels would not help, so give them back.
    p.stuck = p.before && p.ema < 45 && p.ema > p.before * 0.92 ? (p.stuck || 0) + 1 : 0; if (!p.stuck) p.start = now;
    if (p.stuck >= 2) { r.setQuality(p.start.quality); r.setDynamic(p.start.dynamic); p.settled = true; }
    else if (p.ema > 60 && r.quality !== 'lite') { r.setQuality('lite'); r.setDynamic(0.8); }
    else if (r.dynamic > floor + 0.01) r.setDynamic(Math.max(floor, r.dynamic * clamp(Math.sqrt(16 / p.ema), 0.6, 0.9)));
    else if (r.quality !== 'lite') { r.setQuality(order[order.indexOf(r.quality) + 1]); r.setDynamic(0.9); }
    else p.settled = true;
    this.fx.density = QUALITY[r.quality].particles; p.before = p.ema; p.slow = 0; p.ema = 17; p.lowered = (p.lowered || 0) + 1;
  }

  update(dt) {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    if (this.turn) { this.turn.t += dt / (this.turn.time || TURN_TIME); if (this.turn.t >= 0.66 && this.turn.then) { const f = this.turn.then; this.turn.then = null; f(); } if (this.turn.t >= 1) this.turn = null; }
    if (this.fadeTo !== undefined) { this.fade = damp(this.fade, this.fadeTo, 14, dt); if (Math.abs(this.fade - this.fadeTo) < 0.02) { this.fade = this.fadeTo; this.fadeTo = undefined; const f = this.fadeThen; this.fadeThen = null; f?.(); } }
    const s = this.stage, w = s?.world; // read only now: a turn or a fade may just have changed the page
    if (!w) return this.moveCandle(dt);
    document.documentElement.classList.toggle('playing', this.playing && w.state !== 'won');
    if (this.paused) { this.audio.beds({ on: false, speed: 0, nova: 0, gust: 0, charge: 0, hooked: false, nib: 0 }); return; }
    let step = dt;
    if (this.freeze > 0) { this.freeze -= dt; step = dt * 0.04; }
    this.scale = damp(this.scale, s.slow ?? 1, 9, dt); step *= this.scale;
    if (this.turn && this.turn.t < 0.5) step = 0;
    if (step > 0) {
      const n = Math.max(1, Math.ceil(step / TICK - 0.001)), h = step / n, input = s.bot ? null : this.input.read((x, y) => this.toWorld(x, y));
      if (input && w.state === 'won') input.hold = false;
      for (let i = 0; i < n; i++) w.step(h, input || s.bot.drive(w, h));
    }
    s.age += dt; this.fx.step(step);
    if (w.events.length) { const list = w.events; w.events = []; for (const e of list) this.happen(e, w, s); }
    if (s.kind === 'title') this.titleLoop(w, s);
    else { if (w.state === 'play') this.save.data.stats.time += dt; this.coach(w, s, dt); if (w.state === 'won') this.awaken(s, w, dt); else if (w.state === 'lost') this.gutter(s, w); this.ui.hud(w, s, this); }
    this.moveCamera(dt); this.soundscape(w, s); this.trailFx(w, step);
  }

  trailFx(w, dt) {
    const e = w.ember; if (dt <= 0 || w.state === 'lost' || w.state === 'ready') return;
    const rate = (e.nova > 0 ? 95 : 16) * dt, c = this.stage.emberC;
    if (Math.random() < rate) this.fx.sparks(e.x, e.y, 1, c, 70 + (e.nova > 0 ? 160 : 0)); if (Math.random() < rate * 0.6) this.fx.ash(e.x, e.y, 1, c);
    if (e.wet > 0.5 && Math.random() < dt * 40) this.fx.ink(e.x, e.y, 1, this.renderer.pal.ink, 90);
  }

  soundscape(w, s) {
    const e = w.ember, live = w.state === 'play', quiet = s.kind === 'title' ? 0.35 : 1;
    this.audio.beds({ on: live, speed: Math.hypot(e.vx, e.vy) * (quiet < 1 ? 0.5 : 1), wet: e.wet > 0.5, nova: e.nova > 0 ? quiet : 0, charge: e.charge, hooked: !!e.star && quiet === 1, gust: w.wind.gust, nib: s.nib || 0 });
    const foes = w.foes.length, lit = w.litCount / Math.max(1, w.realStars.length), m = this.audio.music;
    m.setLevel(s.kind === 'title' ? 0.08 : w.state !== 'play' ? 0.1 : w.boss ? 0.95 : clamp(0.18 + foes * 0.11 + lit * 0.35 + (e.flames === 1 ? 0.15 : 0), 0, 1));
  }

  moveCandle(dt) {
    // On quiet pages the pointer is a candle held over the paper.
    const f = this.ui.focusPoint(), p = this.input.device === 'mouse' && this.input.pointer.live ? this.input.pointer : f, z = this.toWorld(p ? p.x : innerWidth * (0.5 + 0.28 * Math.sin(this.time * 0.4)), p ? p.y : innerHeight * (0.45 + 0.2 * Math.sin(this.time * 0.63)));
    this.candle.x = damp(this.candle.x, z.x, 6, dt); this.candle.y = damp(this.candle.y, z.y, 6, dt);
    const q = this.stage.plate, v = this.fit(q.w * 0.92, q.h * 0.86); this.cam.zoom = damp(this.cam.zoom, v, 4, dt); this.cam.x = damp(this.cam.x, q.w / 2, 4, dt); this.cam.y = damp(this.cam.y, q.h / 2, 4, dt); this.cam.roll = damp(this.cam.roll, 0, 4, dt);
    this.fx.step(dt); this.audio.beds({ on: false, speed: 0, nova: 0, gust: 0, charge: 0, hooked: false, nib: 0 }); this.audio.music.setLevel(0.05);
  }

  // ── Camera ───────────────────────────────────────────────────────────────
  fit(w, h) { const r = this.renderer; return Math.min(r.cssW / w, r.cssH / h); }
  cover(w, h) { const r = this.renderer; return Math.max(r.cssW / w, r.cssH / h); }
  playZoom() { const r = this.renderer, area = r.cssW * r.cssH, units = (this.portrait ? 1.08e6 : 1.2e6) * (area < 4e5 ? 0.9 : 1); return Math.sqrt(area / units); }
  toWorld(x, y) { const r = this.renderer, c = this.cam, cs = Math.cos(c.roll), sn = Math.sin(c.roll), dx = (x - r.cssW / 2) / c.zoom, dy = (y - r.cssH / 2) / c.zoom; return { x: c.x + dx * cs - dy * -sn, y: c.y - dx * sn + dy * cs }; }
  pin(x, half, size, pad) { return half * 2 > size + pad * 2 ? size / 2 : clamp(x, half - pad, size + pad - half); }

  moveCamera(dt) {
    const s = this.stage, w = s.world, e = w.ember, c = this.cam, r = this.renderer;
    let zx, zy, zz, rate = 4.2, roll = 0;
    if (s.kind === 'title') { zz = s.zoom; zx = s.cx + Math.sin(this.time * 0.13) * 14; zy = s.cy + Math.cos(this.time * 0.17) * 10; rate = 3; }
    else if (w.state === 'won') {
      const T = s.wonAt, k = smooth(0.25, 1.9, T); zz = this.fit(PLATE_W * (this.portrait ? 0.87 : 0.94), PLATE_H); const low = smooth(0, 1, s.panel || 0);
      zz *= lerp(1, this.portrait ? 1 : 0.92, low); zx = PLATE_W / 2; zy = PLATE_H / 2 + low * (r.cssH * (this.portrait ? 0.20 : 0.17)) / zz; rate = 1.2 + 2.2 * k;
    } else {
      const base = this.playZoom(), v = Math.hypot(e.vx, e.vy), ready = w.state === 'ready', boss = w.boss;
      zz = base * (ready ? 1.1 : 1.06 - 0.14 * clamp((v - 420) / 620, 0, 1)); zx = e.x; zy = e.y;
      const anchor = e.star; if (anchor) { zx = lerp(e.x, anchor.x, 0.68); zy = lerp(e.y, anchor.y, 0.68); } else if (!ready) { zx += e.vx * 0.26; zy += e.vy * 0.26; }
      if (ready && w.target) { zx = (e.x + w.target.x) / 2; zy = (e.y + w.target.y) / 2; }
      if (boss) { const bx = boss.kind === 'worm' ? boss.segs[0]?.x ?? boss.x : boss.x, by = boss.kind === 'worm' ? boss.segs[0]?.y ?? boss.y : boss.y, k = boss.kind === 'eclipse' ? 0.36 : 0.2; zx = lerp(zx, bx, k); zy = lerp(zy, by, k); zz *= 0.93; }
      const hw = r.cssW / 2 / zz, hh = r.cssH / 2 / zz; zx = this.pin(zx, hw, PLATE_W, 26); zy = this.pin(zy, hh, PLATE_H, 26);
      if (!this.calm) roll = clamp((e.vx / 1000) * -0.012, -0.012, 0.012);
      if (s.age < 1.2) rate = 2.4;
    }
    c.x = damp(c.x, zx, rate, dt); c.y = damp(c.y, zy, rate, dt); c.zoom = damp(c.zoom, zz, rate * 0.62, dt); c.roll = damp(c.roll, roll, 3, dt);
  }
  shakeCam() { const k = this.trauma ** 2 * this.set.shake * (this.calm ? 0.25 : 1), t = this.time * 34; return k < 0.0005 ? this.cam : { ...this.cam, x: this.cam.x + Math.sin(t * 1.3) * 26 * k, y: this.cam.y + Math.sin(t * 1.7 + 2) * 26 * k, roll: this.cam.roll + Math.sin(t) * 0.022 * k }; }
  shake(v) { this.trauma = Math.min(1, this.trauma + v); }

  // ── Pages ────────────────────────────────────────────────────────────────
  relief(id) { if (!this.reliefs.has(id)) { if (this.reliefs.size > 4) this.reliefs.delete(this.reliefs.keys().next().value); this.reliefs.set(id, bakeCreature(CREATURES[id])); } return this.reliefs.get(id); }
  setTheme(name) { this.palette = PALETTES[name] || PALETTES.indigo; this.ui.theme(this.palette); }

  /** Swap the page under the player's eyes: photograph the old, stage the new, turn. */
  go(stageFn, then, { back = false, quick = false } = {}) {
    if (this.swap || (this.turn && this.turn.t < 0.6)) return false;
    this.ui.hide(); this.paused = false; this.audio.play('page');
    if (this.calm) { this.fadeTo = 0; this.fadeThen = () => { stageFn(); then?.(); this.fadeTo = 1; }; return true; }
    this.swap = { stageFn, then, back, time: quick ? 0.8 : TURN_TIME }; return true;
  }

  /** Menus are printed on a sheet cut to suit the screen. */
  sheet() { const r = this.renderer; return this.portrait ? { w: 1020, h: clamp((1020 * r.cssH) / r.cssW * 0.965, 1240, 2300) } : { w: PLATE_W, h: PLATE_H }; }

  stageTitle() {
    const p = this.portrait, r = this.renderer, { w: PW, h: PH } = this.sheet(), vw = p ? PW * 1.01 : Math.max(1500, Math.min(1960, 1060 * (r.cssW / r.cssH))), zoom = r.cssW / vw, vh = r.cssH / zoom, cx = PW / 2, cy = PH / 2;
    const spots = p ? [[-0.36, -0.40], [0.06, -0.44], [0.37, -0.36], [0.38, 0.0], [-0.38, 0.02]] : [[-0.40, -0.33], [-0.13, -0.39], [0.15, -0.38], [0.41, -0.31], [0.43, 0.13], [-0.43, 0.15]], hh = Math.min(vh, PH - 210), mx = p ? 170 : 210;
    const stars = spots.map(([x, y], i) => ({ x: clamp(cx + x * vw, mx, PW - mx), y: clamp(cy + y * hh, 200, PH - 200), mag: 1 + (i % 3) }));
    const plate = { id: 'title', w: PW, h: PH, stars, edges: stars.slice(1).map((_, i) => [i, i + 1]), start: { x: stars[0].x + 120, y: stars[0].y + 150, a: -0.6 }, seed: 11, script: [], foes: [], holes: [] };
    const w = new World(plate, { gentle: true }); w.auto = true; this.setTheme('indigo');
    this.renderer.setPage(plate, this.palette, '', []); const mark = bakeWordmark(p ? ['NOVA', 'SLING'] : ['NOVASLING'], `${FACE}, Georgia, serif`); this.renderer.setRelief(mark.data);
    const scale = (vw * 0.80) / 4, by = cy - Math.min(vh * (p ? 0.19 : 0.13), p ? 420 : 260);
    this.stage = { kind: 'title', world: w, plate, bot: new Bot(1), age: 0, portrait: p, zoom, cx, cy, box: [cx, by, scale, 0], beast: { solid: true, progress: 1, alpha: 1, lift: 0.14, anim: 'wave', amount: 0 }, emberC: hex(PALETTES.indigo.ember), emboss: 1.5, chart: 0.42 };
    Object.assign(this.cam, { x: cx, y: cy, zoom, roll: 0 }); this.scene.reset(); this.fx.clear(); this.audio.music.setKey('dorian', 50, [0, 2, 4, 7, 4, 9], 'menu');
  }
  titleLoop(w, s) {
    if (w.state !== 'won') return;
    // The cover never finishes: let the lines glow, then begin the drawing again.
    s.rest = (s.rest || 0) + 1 / 60; if (s.rest < 3.2) return; s.rest = 0; w.state = 'play'; w.strokes = 0; w.stars.forEach(q => { q.lit = false; }); w.trail.length = 0;
  }
  stageBlank(palette = 'indigo') {
    const plate = { id: 'blank', ...this.sheet(), seed: 77 }; this.setTheme(palette); this.renderer.setPage(plate, this.palette, '', []);
    this.stage = { kind: 'blank', plate, world: null, age: 0, theme: palette, portrait: this.portrait, emberC: hex(this.palette.ember), chart: 0.34 }; this.fx.clear();
    Object.assign(this.cam, { x: plate.w / 2, y: plate.h / 2, zoom: this.fit(plate.w * 0.92, plate.h * 0.86), roll: 0 }); this.audio.music.setKey('dorian', 50, [0, 2, 4, 7, 4, 9], 'menu');
  }
  stagePlate(i) {
    const p = PLATES[i], k = this.spark, w = new World(p, { mods: k.mods, flames: k.flames, maxFlames: k.flames, gentle: this.set.gentle, seed: (Math.random() * 1e9) >>> 0 });
    this.setTheme(p.palette); this.renderer.setPage(p, this.palette, `Plate ${p.number}  ·  ${p.name}  ·  ${p.latin}`, starLabels(p.stars.length)); this.renderer.setRelief(this.relief(p.creature));
    this.begin({ kind: 'plate', plate: p, world: w, box: [PLATE_W / 2, PLATE_H / 2, UNIT, 0], emboss: 1, beast: { progress: 0, alpha: 1, lift: 0, anim: CREATURES[p.creature].anim, amount: 0 } });
    this.lastPlate = i;
  }
  stageHour() {
    const run = this.run, p = makeHour(run), w = new World(p, { mods: run.mods, flames: run.flames, maxFlames: run.maxFlames, flecks: run.flecks, gentle: run.gentle });
    this.setTheme(p.palette); this.renderer.setPage(p, this.palette, `${HOURS[p.index]}  ·  ${p.name}`, starLabels(p.stars.length));
    this.begin({ kind: 'hour', plate: p, world: w, box: [0, 0, 1, 0], emboss: 0, beast: null });
  }
  begin(s) {
    const p = s.plate, w = s.world, e = w.ember; Object.assign(s, { age: 0, slow: 1, wonAt: 0, panel: 0, nib: 0, chart: 0.8, emberC: hex(this.spark.id === 'candle' ? this.palette.ember : this.spark.color), told: {} });
    this.stage = s; this.perf.hold = 0.8; this.scene.reset(); this.fx.clear(); this.input.clear(); this.freeze = 0; this.trauma = 0; this.scale = 1;
    Object.assign(this.cam, { x: e.x, y: e.y, zoom: this.playZoom() * 0.9, roll: 0 }); this.audio.music.setKey(p.scale, p.root, p.melody, p.boss ? 'boss' : s.kind === 'hour' ? 'night' : 'play');
    this.ui.beginPlate(s, this);
  }

  // ── Flow ─────────────────────────────────────────────────────────────────
  openTitle() { this.save.flush(); this.go(() => this.stageTitle(), () => this.ui.show('title'), { back: true }); }
  openBlank(screen, palette, back) { if (this.stage?.kind === 'blank') { this.ui.show(screen); return; } this.go(() => this.stageBlank(palette), () => this.ui.show(screen), { back }); }
  play(i) { if (!this.save.unlocked(i)) return this.audio.play('deny'); this.go(() => this.stagePlate(i)); }
  nextPlate() { const i = PLATES.findIndex((p, k) => !this.save.data.plates[p.id]?.woken && this.save.unlocked(k)); return i < 0 ? 0 : i; }
  again() { if (this.stage.kind !== 'plate') return this.startNight(this.run?.daily); const i = this.stage.plate.index; this.go(() => this.stagePlate(i), null, { quick: true }); }
  pause() { if (!this.stage?.world || this.stage.kind === 'title' || this.stage.world.state === 'won' || this.stage.world.state === 'lost' || this.turn || this.swap) return; this.paused = true; this.input.clear(); this.audio.play('back'); this.ui.show('pause'); }
  resume() { if (!this.paused) return; this.ui.hide(); this.ui.resumed(this.stage); this.paused = false; this.last = 0; this.input.clear(); this.audio.play('press'); }

  startNight(daily = false) {
    this.run = newRun(daily ? todaySeed() : (Math.random() * 4294967296) >>> 0, daily ? SPARKS[0] : this.spark, this.set.gentle);
    Object.assign(this.run, { daily: !!daily, day: dayKey(), picks: [], points: [] }); this.save.data.night.run = null; this.save.data.night.runs++; this.save.now(); this.go(() => this.stageHour());
  }
  resumeNight() {
    const v = this.save.data.night.run; if (!v) return this.startNight();
    const run = newRun(v.seed, SPARKS.find(s => s.id === v.spark) || SPARKS[0], v.gentle);
    for (const id of v.picks) { const m = MARGINALIA.find(x => x.id === id); if (m) takeNote(run, m); }
    Object.assign(run, { hour: v.hour, picks: v.picks.slice(), points: [], score: v.score, flecks: v.flecks, strokes: v.strokes, gilded: v.gilded, bestStroke: v.bestStroke, daily: v.daily, day: dayKey() }); run.flames = clamp(v.flames, 1, run.maxFlames);
    this.run = run; this.go(() => this.stageHour());
  }
  keepRun() { const r = this.run; this.save.data.night.run = { seed: r.seed, spark: r.spark, hour: r.hour, picks: r.picks, score: r.score, flames: r.flames, flecks: r.flecks, strokes: r.strokes, gilded: r.gilded, bestStroke: r.bestStroke, daily: r.daily, gentle: r.gentle }; this.save.now(); }
  bank(w) { const r = this.run; r.score += w.score; r.strokes += w.strokes; r.gilded += w.gilded; r.flecks = w.flecks; r.flames = Math.max(1, w.ember.flames); r.bestStroke = Math.max(r.bestStroke, w.bestStroke); r.points.push(...(w.firsts || []).slice(0, 4)); }
  pickNote(id) {
    const n = MARGINALIA.find(m => m.id === id); if (!n || this.stage.picked) return; this.stage.picked = true; takeNote(this.run, n); this.run.picks.push(id); this.run.hour++; this.keepRun(); this.audio.play('seal', { i: 1 }); this.go(() => this.stageHour());
  }
  endNight(dawn) {
    const r = this.run, n = this.save.data.night, rng = makeRng(r.seed ^ (r.score + 1)), pts = r.points.length > 1 ? r.points : [[0.3, 0.5, 2], [0.7, 0.45, 1]], hour = dawn ? 12 : r.hour;
    const keep = pts.length > 26 ? pts.filter((_, i) => i % Math.ceil(pts.length / 26) === 0) : pts, sky = { name: nameSky(rng), stars: keep, edges: keep.slice(1).map((_, i) => [i, i + 1]), hour, score: r.score, day: r.day };
    r.sky = sky; r.record = r.score > n.bestScore; n.skies = [sky, ...n.skies].slice(0, 24); n.bestScore = Math.max(n.bestScore, r.score); n.bestHour = Math.max(n.bestHour, hour); if (dawn) n.dawns++; n.run = null;
    if (r.daily && (n.daily?.day !== r.day || n.daily.score < r.score)) n.daily = { day: r.day, score: r.score, hour };
    this.save.now();
  }

  // ── What the simulation tells us ─────────────────────────────────────────
  happen(e, w, s) {
    const a = this.audio, fx = this.fx, r = this.renderer, gold = r.pal.leaf, hot = s.emberC, ink = r.pal.ink, quiet = s.kind === 'title', pan = clamp((e.x - this.cam.x) * this.cam.zoom / (r.cssW * 0.5), -0.8, 0.8) || 0;
    const say = (n, o) => { if (!quiet) a.play(n, { pan, ...o }); };
    switch (e.type) {
      case 'hook': say('hook', { k: (e.star.id | 0) % 5 }); fx.ring(e.x, e.y, 62, hot, 0.35, 3); break;
      case 'release': say('release', { charge: e.charge }); break;
      case 'charged': say('charged'); fx.ring(e.x, e.y, 44, [1, 0.95, 0.8], 0.3, 3); this.buzz(8); break;
      case 'nova': say('nova'); fx.sparks(e.x, e.y, 26, hot, 420, e.a + Math.PI, 1.5); fx.ring(e.x, e.y, 130, hot, 0.5, 7); if (!quiet) { fx.shock(e.x, e.y, 15, 330, 0.5); this.shake(0.22); this.buzz(14); } break;
      case 'novaEnd': break;
      case 'loop': this.onLoop(e, w, s, quiet, say); break;
      case 'light': say('light', { count: e.count, order: e.order, of: e.of, delay: e.delay }); fx.ring(e.star.x, e.star.y, 110, gold, 0.8, 4); fx.leaf(e.star.x, e.star.y, 12, gold, 210); (w.firsts ||= []).push([e.star.x / w.w, e.star.y / w.h, e.star.mag]); if (!quiet) this.save.data.stats.stars++; break;
      case 'snuff': say('snuff'); fx.ink(e.x, e.y, 18, ink); fx.ash(e.x, e.y, 10, [0.4, 0.35, 0.3]); break;
      case 'gild': say('gild'); fx.leaf(e.x, e.y, e.kind === 'spatter' ? 4 : 20, gold, 240); fx.sparks(e.x, e.y, 8, hot, 260); fx.ring(e.x, e.y, 60, gold, 0.4, 4); if (e.how === 'nova') { this.freeze = 0.035; this.shake(0.16); } if (e.kind === 'well') { fx.shock(e.x, e.y, 20, 420); this.shake(0.4); } break;
      case 'crack': say('crack'); fx.ink(e.x, e.y, 22, ink, 300); this.shake(0.25); break;
      case 'fleck': say('fleck'); break;
      case 'bounce': say('bounce'); fx.sparks(e.x, e.y, 9, hot, 230); this.shake(0.07); break;
      case 'sizzle': say('sizzle'); fx.sparks(e.x, e.y, 3, hot, 170); fx.ash(e.x, e.y, 2, [0.5, 0.45, 0.4]); break;
      case 'douse': say('douse'); fx.ink(e.x, e.y, 16, ink); fx.ash(e.x, e.y, 12, [0.5, 0.48, 0.45]); break;
      case 'cut': say('cut'); fx.sparks(e.x, e.y, 10, hot, 190); break;
      case 'hurt': say('hurt'); fx.sparks(e.x, e.y, 34, hot, 460); fx.ink(e.x, e.y, 12, ink); fx.shock(e.x, e.y, 26, 460, 0.6); fx.ring(e.x, e.y, 170, [1, 0.3, 0.1], 0.6, 8); this.freeze = 0.09; this.shake(0.75); this.buzz([30, 40, 60], 1); this.ui.flash(); break;
      case 'heal': say('heal'); fx.ring(e.x, e.y, 90, hot, 0.7, 5); this.ui.pulse(); break;
      case 'phoenix': say('phoenix'); fx.sparks(e.x, e.y, 80, hot, 700); fx.ring(e.x, e.y, 420, hot, 1, 12); fx.shock(e.x, e.y, 34, 700, 0.9); this.freeze = 0.2; this.shake(0.8); this.buzz([20, 30, 90], 1); this.ui.say('Not yet.', 1.8); break;
      case 'hole': say('hole'); fx.sparks(e.from.x, e.from.y, 16, hot, 300); fx.sparks(e.x, e.y, 22, hot, 380); fx.shock(e.x, e.y, 20, 300, 0.5); this.cam.x = lerp(this.cam.x, e.x, 0.25); this.cam.y = lerp(this.cam.y, e.y, 0.25); break;
      case 'arrive': say('arrive', { kind: e.kind }); this.meet(e.kind, s); break;
      case 'meteor': say('meteor'); this.meet('meteor', s); break;
      case 'wish': say('wish'); fx.leaf(e.x, e.y, 60, gold, 420); fx.ring(e.x, e.y, 340, gold, 1.1, 9); fx.shock(e.x, e.y, 26, 640, 0.9); this.shake(0.3); this.ui.say(e.stars.length ? 'A wish, granted.' : 'A wish.', 1.8); break;
      case 'note': say('note'); fx.leaf(e.x, e.y, 26, gold, 160); fx.ring(e.x, e.y, 120, gold, 0.9, 4); if (s.kind === 'plate') { const d = (this.save.data.plates[s.plate.id] ||= { woken: false, unsinged: false, few: false, note: false, best: 0, time: 0 }); d.note = true; this.save.touch(); } this.ui.letter(s.plate.note.text); break;
      case 'gust': say('gust'); break;
      case 'burrow': say('burrow'); fx.leaf(e.x, e.y, 16, r.pal.page, 220); this.shake(0.3); break;
      case 'emerge': say('emerge'); fx.leaf(e.x, e.y, 34, r.pal.page, 340); fx.shock(e.x, e.y, 18, 300, 0.5); this.shake(0.45); this.meet('holes', s); break;
      case 'eye': say('eye', { open: e.open }); fx.shock(e.x, e.y, e.open ? 16 : 22, 620, 0.8); this.shake(0.3); if (e.open) this.meet('eye', s); break;
      case 'wound': say('wound'); fx.leaf(e.x, e.y, 70, gold, 520); fx.ink(e.x, e.y, 50, ink, 620); fx.shock(e.x, e.y, 40, 900, 1); fx.ring(e.x, e.y, 520, hot, 1, 14); this.freeze = 0.16; this.shake(0.9); this.buzz([40, 30, 80], 1); break;
      case 'spit': say('spit'); this.shake(0.15); break;
      case 'warn': say('warn'); break;
      case 'lash': say('lash'); this.shake(0.4); for (let d = 120; d < 900; d += 70) fx.ink(e.x + Math.cos(e.a) * d, e.y + Math.sin(e.a) * d, 4, ink, 260); break;
      case 'bossDown': say('bossDown'); fx.leaf(e.x, e.y, 150, gold, 760); fx.sparks(e.x, e.y, 90, hot, 900); fx.ring(e.x, e.y, 900, gold, 1.6, 20); fx.shock(e.x, e.y, 60, 1300, 1.5); this.freeze = 0.3; this.shake(1); this.buzz([80, 40, 160], 1); break;
      case 'begin': this.ui.begun(); break;
      case 'won': this.onWon(w, s, e, quiet); break;
      case 'lost': say('lost'); fx.ash(e.x, e.y, 60, [0.7, 0.6, 0.5]); fx.sparks(e.x, e.y, 40, hot, 320); s.slow = 0.35; break;
    }
  }

  onLoop(e, w, s, quiet, say) {
    const r = this.renderer, fx = this.fx, n = e.stars.length, big = n + e.foes; r.addGild(e.poly, e.x, e.y, e.echo ? 1.3 : 1);
    fx.edgeLeaf(e.poly, clamp(e.poly.length / 5, 10, 46), r.pal.leaf); say('loop', { inked: e.inked });
    if (quiet) return;
    if (n) this.save.data.stats.strokes++; if (big) { this.freeze = Math.min(0.11, 0.022 * big); this.shake(0.10 + 0.09 * big); this.buzz(10 + big * 8); }
    if (n > 1 || e.foes > 1) { fx.shock(e.x, e.y, 9 + big * 4, 420, 0.6); this.ui.praise(e, this.cam, r, n > 1 ? n : 0, e.foes); }
  }

  buzz(p, strong = 0) {
    if (!this.set.haptics) return;
    try { if (this.input.device === 'touch') navigator.vibrate?.(p); else if (this.input.device === 'pad') for (const g of navigator.getGamepads()) g?.vibrationActuator?.playEffect?.('dual-rumble', { duration: Array.isArray(p) ? p.reduce((a, b) => a + b) : p * 5, strongMagnitude: strong ? 0.8 : 0.15, weakMagnitude: strong ? 0.6 : 0.35 }).catch?.(() => {}); } catch { /* haptics are a nicety */ }
  }

  // ── Teaching, by doing ───────────────────────────────────────────────────
  coach(w, s, dt) {
    if (s.plate.index !== 0 || s.kind !== 'plate' || w.state !== 'play') return;
    const t = s.told, e = w.ember, lit = w.litCount, ui = this.ui;
    if (!lit) { if (e.star && !t.round) { t.round = 1; ui.hint('Keep holding. Go all the way round.'); } else if (!e.star && t.round && w.time > 1.5) { if (!t.missed) { t.missed = 1; ui.hint(`Let go too soon. ${HOLD_WORD[this.input.device]} until the ring closes.`); } } if (e.star && t.missed) { t.missed = 0; t.round = 0; } }
    else if (lit === 1 && !t.fly) { t.fly = 1; ui.hint('Lit. Let go to fly, and catch the next one.'); }
    else if (lit === 2 && !t.nova) { t.nova = 1; ui.hint('Hold until the ring fills, then let go. That is a nova. Nothing can touch you.', 6); }
    else if (lit === 4 && !t.big) { t.big = 1; ui.hint('Catch a star from far off and the circle is wider. One loop may hold several.', 6); }
  }
  meet(kind, s) {
    const seen = this.save.data.seen, line = { blot: 'A blot. It puts stars out. Circle it.', moth: 'A moth. It only wants the flame. Circle it, or burn through it with a nova.', fish: 'Silverfish. They eat the line behind you.', meteor: 'A falling star. Catch it, circle it, and make a wish.', eye: 'Its eye is open. Catch it, and go all the way round.', holes: 'It has chewed holes in the page. You can fly through them.' }[kind];
    if (!line || seen[kind]) return; seen[kind] = true; this.save.touch(); this.ui.hint(line, 5.5);
  }

  // ── Winning: the drawing wakes up ────────────────────────────────────────
  onWon(w, s, e, quiet) {
    if (quiet) return;
    this.audio.play('won'); this.fx.shock(e.x, e.y, 34, 1300, 1.3); this.shake(0.35); s.wonAt = 0; s.slow = 0.22; this.input.clear(); this.ui.clearPlay(); this.buzz([20, 40, 20, 40, 60]);
    if (s.kind === 'plate') this.record(w, s);
  }
  record(w, s) {
    const all = this.save.data.plates, p = s.plate, d = (all[p.id] ||= { woken: false, unsinged: false, few: false, note: false, best: 0, time: 0 }), was = { ...d }, before = this.save.seals();
    d.woken = true; if (w.hits === 0) d.unsinged = true; if (w.strokes <= p.par) d.few = true; d.best = d.best ? Math.min(d.best, w.strokes) : w.strokes; d.time = d.time ? Math.min(d.time, w.time) : w.time;
    if (p.index === PLATES.length - 1) this.save.data.finished = true; this.save.data.stats.gilded += w.gilded;
    const now = this.save.seals(); s.result = { woken: true, unsinged: w.hits === 0, few: w.strokes <= p.par, was, strokes: w.strokes, time: w.time, unlocked: SPARKS.filter(k => k.need > before && k.need <= now) }; this.save.now();
  }

  awaken(s, w, dt) {
    const T = (s.wonAt += dt), b = s.beast; if (T > 0.55) s.slow = 1;
    if (s.kind === 'hour') { if (T > 1.9 && !s.done) { s.done = true; this.bank(w); if (this.run.hour >= 11) { this.endNight(true); this.go(() => this.stageBlank('dawn'), () => this.ui.show('dawn')); } else { s.offer = offerNotes(this.run, makeRng(this.run.seed + this.run.hour * 313)); this.ui.show('margin'); } } if (s.done) s.panel = Math.min(1, s.panel + dt * 1.5); return; }
    // Etch, lift, live, settle.
    const calm = this.calm, stars = w.realStars; const k = Math.floor((T - 0.7) / 0.17); if (T > 0.7 && k !== s.sung && k < stars.length) { s.sung = k; const q = stars[k]; this.audio.play('light', { count: k + 1, order: 0, of: 1 }); this.fx.ring(q.x, q.y, 90, this.renderer.pal.leaf, 0.6, 3); }
    s.nib = T > 1.5 && T < 3.7 ? 1 : 0; b.progress = clamp((T - 1.4) / 2.2, 0, 1); b.time = T;
    const L = calm ? 0 : smooth(3.7, 4.6, T) * (1 - smooth(8.6, 9.6, T)); b.lift = L; b.amount = L;
    if (!calm && T > 4.6 && T < 9.2) {
      const mover = !['wave', 'sail'].includes(b.anim), u = (T - 4.6) / 4.6;
      if (mover) { const out = 1750, x = u < 0.5 ? ease.inCubic(u * 2) * out : -out * (1 - ease.outCubic((u - 0.5) * 2)); b.x = x; b.y = Math.sin(u * TAU) * -60; b.lean = Math.sin(u * TAU) * -0.05; if (Math.random() < 0.5) this.fx.leaf(PLATE_W / 2 + x - 300 + Math.random() * 500, PLATE_H / 2 + (Math.random() - 0.5) * 420, 1, this.renderer.pal.leaf, 60); }
      else { b.x = Math.sin(u * TAU) * (b.anim === 'sail' ? 260 : 60); b.y = Math.sin(u * TAU * 2) * -24; b.lean = 0; }
    } else { b.x = damp(b.x || 0, 0, 6, dt); b.y = damp(b.y || 0, 0, 6, dt); b.lean = 0; }
    if (T > 1.1 && !s.done && this.input.read(() => null).hold) s.skip = true;
    if (!s.done && (T > (calm ? 4.2 : 9.3) || (s.skip && T > 3.6))) { s.done = true; if (s.skip) s.wonAt = Math.max(s.wonAt, 9.6); this.input.clear(); this.ui.show('result'); }
    if (s.done) s.panel = Math.min(1, s.panel + dt * 1.4);
  }

  gutter(s, w) { if (w.stateTime > 0.62 && !s.done) { s.done = true; if (s.kind === 'hour') { this.bank(w); this.endNight(false); this.ui.show('night'); } else { this.save.flush(); this.ui.show('lost'); } } }

  // ── Drawing ──────────────────────────────────────────────────────────────
  draw(dt) {
    const s = this.stage, r = this.renderer; if (!s || r.lost) return;
    const w = s.world, cam = this.shakeCam(); r.begin(cam);
    let ember = null, ambient = 1; const hold = this.paused ? 0 : dt;
    if (w) {
      const e = w.ember, gone = w.state === 'lost' ? Math.exp(-w.stateTime * 3) : 1; s.dark = damp(s.dark ?? s.plate.dark ?? 0, w.state === 'won' ? 0 : s.plate.dark || 0, 1.4, dt);
      this.scene.draw(r, w, { time: this.time, dt: hold, zoom: cam.zoom, dark: s.dark, emberColor: s.emberC, labels: s.kind !== 'title' });
      ember = { x: e.x, y: e.y, color: s.emberC, power: (1 + 0.5 * (e.nova > 0 ? 1 : 0) + 0.25 * e.charge + s.dark * 0.35) * (1 - 0.55 * e.wet) * gone * (0.96 + 0.04 * Math.sin(this.time * 23)) };
      ambient = lerp(1, 0.09, s.dark) * (w.state === 'lost' ? lerp(1, 0.4, Math.min(1, w.stateTime)) : 1); if (this.playing && w.state === 'play') this.pointers(r.b.actor, w, cam);
    } else ember = { x: this.candle.x, y: this.candle.y, color: s.emberC, power: 1.0 + 0.06 * Math.sin(this.time * 9) + 0.04 * Math.sin(this.time * 23) };
    this.fx.draw(r.b.actor);
    const beast = s.beast && s.beast.progress > 0 ? { ...s.beast, box: s.box, light: this.lightOn(s, ember) } : { alpha: 0, box: s.box || [0, 0, 1, 0] };
    r.render({ cam, time: this.time, dt: hold, ink: w?.ink, ember, ambient, emboss: s.emboss || 0, chartAlpha: s.chart, beast, sat: this.palette.sat, shocks: this.calm ? [] : this.fx.shocks, fade: this.fade, vignette: 0.5, turn: this.turn ? { t: smooth(0, 1, this.turn.t), back: this.turn.back, paper: this.turn.paper } : null, capture: !!this.swap });
    if (this.swap) { const q = this.swap; this.swap = null; const paper = r.pal.page.map(v => Math.min(1, Math.sqrt(v) * 1.05 + 0.04)); q.stageFn(); this.turn = { t: 0, back: q.back, then: q.then, time: q.time, paper }; this.last = 0; }
  }
  lightOn(s, e) { const dx = e.x - s.box[0], dy = e.y - s.box[1], l = Math.hypot(dx, dy) + 500; return [dx / l - 0.25, dy / l - 0.35]; }
  /** Little gold pointers for unlit stars beyond the edge of the view. */
  pointers(b, w, cam) {
    const r = this.renderer, W = r.cssW / 2 / cam.zoom, H = r.cssH / 2 / cam.zoom, hw = W - 34 / cam.zoom, hh = H - 34 / cam.zoom, list = w.realStars.filter(s => !s.lit && (Math.abs(s.x - cam.x) > W || Math.abs(s.y - cam.y) > H)), b0 = w.boss;
    list.sort((p, q) => Math.hypot(p.x - cam.x, p.y - cam.y) - Math.hypot(q.x - cam.x, q.y - cam.y)); if (b0 && b0.kind === 'eclipse' && (Math.abs(b0.x - cam.x) > W || Math.abs(b0.y - cam.y) > H)) list.unshift(b0);
    for (const s of list.slice(0, 4)) { const dx = s.x - cam.x, dy = s.y - cam.y, k = Math.min(hw / Math.abs(dx || 1), hh / Math.abs(dy || 1)), x = cam.x + dx * k, y = cam.y + dy * k, a = Math.atan2(dy, dx), z = 11 / cam.zoom; b.style(s === b0 ? [0.8, 0.1, 0.05] : r.pal.leaf, 0.95, 0, 0, 1.3); const p = (q, l) => [x + Math.cos(a + q) * l, y + Math.sin(a + q) * l]; b.fan([p(0, z), p(2.5, z * 0.9), p(Math.PI, z * 0.35), p(-2.5, z * 0.9)]); }
  }
}
