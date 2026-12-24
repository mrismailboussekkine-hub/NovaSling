// The rules of NOVASLING. No DOM, no rendering, no audio: the view reads this
// state and drains `events`. Everything here also runs headless in Node.
import { TAU, clamp, damp, segmentHit, pointSegDist2, polyArea, pointInPoly, makeRng } from '../core/math.js';
import { Ink } from './ink.js';
import { KINDS, makeFoe, makeWorm, makeEclipse, stepFoe, severWorm, wormTouches, woundEclipse } from './foes.js';

export const RULES = {
  speed: 430, orbitSpeed: 800, orbitAccel: 330, novaSpeed: 1040,
  reach: 340, minRadius: 64, trailLife: 3.4, chargeTime: 1.15, novaTime: 0.85,
  snap: 13, minLoopArea: 1500, coilPerTurn: 5,
  hurtGrace: 1.8, inkLimit: 2.6, flecksPerFlame: 24, frame: 92,
};

export const baseMods = () => ({
  trail: 1, reach: 1, charge: 1, speed: 1, foeSpeed: 1, inkRate: 1, value: 1, magnet: 1,
  sharpThread: 0, echo: 0, afterglow: 0, phoenix: 0, mending: 0,
});

export class World {
  /**
   * @param plate level data, see data/plates.js
   * @param opts  { mods, flames, maxFlames, gentle, seed }
   */
  constructor(plate, opts = {}) {
    this.plate = plate;
    this.w = plate.w; this.h = plate.h;
    const m = RULES.frame;
    this.frame = { x0: m, y0: m, x1: plate.w - m, y1: plate.h - m };
    this.rng = makeRng(opts.seed ?? plate.seed ?? 1);
    this.mods = { ...baseMods(), ...opts.mods };
    this.gentle = !!opts.gentle;
    this.maxFlames = opts.maxFlames ?? 3;
    this.time = 0; this.state = 'ready'; this.stateTime = 0;
    this.strokes = 0; this.hits = 0; this.score = 0; this.flecks = opts.flecks ?? 0; this.gilded = 0; this.bestStroke = 0;
    this.events = [];
    this.trail = []; this.foes = []; this.motes = []; this.holes = []; this.glows = []; this.echoes = [];
    this.ink = new Ink(plate.w, plate.h, makeRng((plate.seed ?? 1) + 99));
    this.stars = plate.stars.map((s, i) => ({
      id: i, x: s.x, y: s.y, homeX: s.x, homeY: s.y, vx: 0, vy: 0, mag: s.mag || 1,
      lit: false, litAt: 0, choke: 0, drown: 0, drowned: false, fade: 1, roam: s.roam || null,
    }));
    this.edges = plate.edges;
    const st = this.safeStart(plate.start);
    this.ember = {
      x: st.x, y: st.y, vx: Math.cos(st.a) * RULES.speed, vy: Math.sin(st.a) * RULES.speed, speed: RULES.speed,
      star: null, dir: 1, r: 0, vr: 0, charge: 0, nova: 0, flames: Math.min(opts.flames ?? this.maxFlames, this.maxFlames),
      safe: 0, wet: 0, soaked: 0, holeWait: 0, hookTime: 0, turns: 0,
    };
    this.needRelease = false;
    this.target = null;
    this.note = plate.note ? { ...plate.note, warm: 0, found: false } : null;
    this.script = (plate.script || []).map(s => ({ ...s, next: null, made: 0 }));
    this.wind = { x: 0, y: 0, gust: 0 };
    this.meteorWait = plate.meteor ? plate.meteor * (0.7 + this.rng() * 0.6) : Infinity;
    for (const f of plate.foes || []) this.placeFoe(f);
    for (const h of plate.holes || []) this.addHoles(h[0], h[1], true);
    this.updateTarget(null);
  }

  /** The first press must always catch something, so start within reach. */
  safeStart(st) {
    const far = RULES.reach * 0.72;
    let best = null, bd = Infinity;
    for (const s of this.stars) { const d = Math.hypot(s.x - st.x, s.y - st.y); if (d < bd) { bd = d; best = s; } }
    if (!best || bd <= far) return st;
    const k = far / bd;
    return { x: best.x + (st.x - best.x) * k, y: best.y + (st.y - best.y) * k, a: st.a };
  }

  emit(type, data = {}) { data.type = type; this.events.push(data); return data; }
  get realStars() { return this.stars.filter(s => !s.meteor && !s.eye); }
  get litCount() { let n = 0; for (const s of this.stars) if (s.lit && !s.meteor && !s.eye) n++; return n; }
  get boss() { return this.foes.find(f => KINDS[f.kind].boss) || null; }
  count(kind) { let n = 0; for (const f of this.foes) if (f.kind === kind) n++; return n; }
  inside(x, y, pad = 0) { const f = this.frame; return x > f.x0 + pad && x < f.x1 - pad && y > f.y0 + pad && y < f.y1 - pad; }
  randomSpot(pad = 150) { const f = this.frame; return { x: this.rng.range(f.x0 + pad, f.x1 - pad), y: this.rng.range(f.y0 + pad, f.y1 - pad) }; }

  // ── Spawning ─────────────────────────────────────────────────────────────
  placeFoe(d) {
    if (d.kind === 'worm') return this.foes.push(makeWorm(d.x, d.y, d.segments)) && this.boss;
    if (d.kind === 'eclipse') { const f = makeEclipse(d.x, d.y, this, d.hp); this.foes.push(f); return f; }
    const f = this.addFoe(d.kind, d.x, d.y, d);
    if (d.kind === 'well') {
      f.wait = d.spawn || 0; f.full = f.hp;
      f.source = this.ink.addWell(d.x, d.y, d.r || 46, d.pool || 90, d.leash);
      f.r = KINDS.well.r;
    }
    return f;
  }
  addFoe(kind, x, y, extra) {
    if (this.foes.length > 90) return null;
    const f = makeFoe(kind, x, y, extra);
    this.foes.push(f);
    return f;
  }
  spawnAtEdge(kind) {
    const f = this.frame, e = this.ember;
    let x = 0, y = 0;
    for (let i = 0; i < 12; i++) {
      const side = this.rng.int(0, 3);
      x = side < 2 ? this.rng.range(f.x0, f.x1) : side === 2 ? f.x0 - 30 : f.x1 + 30;
      y = side >= 2 ? this.rng.range(f.y0, f.y1) : side === 0 ? f.y0 - 30 : f.y1 + 30;
      if (Math.hypot(x - e.x, y - e.y) > 420) break;
    }
    const foe = this.addFoe(kind, x, y);
    if (foe) { foe.face = Math.atan2(this.h / 2 - y, this.w / 2 - x); this.emit('arrive', { kind, x, y }); }
    return foe;
  }
  addHoles(a, b, fixed = false) {
    const pair = this.holes.length ? Math.max(...this.holes.map(h => h.pair)) + 1 : 0;
    const p = { x: a.x, y: a.y, r: 34, pair, fixed, t: 0 }, q = { x: b.x, y: b.y, r: 34, pair, fixed, t: 0 };
    p.to = q; q.to = p;
    this.holes.push(p, q);
    const loose = [...new Set(this.holes.filter(h => !h.fixed).map(h => h.pair))];
    if (loose.length > 2) this.holes = this.holes.filter(h => h.pair !== loose[0]);
  }
  launchMeteor() {
    const f = this.frame, left = this.rng() < 0.5, y = this.rng.range(f.y0 + 160, f.y1 - 260);
    const a = (left ? 0 : Math.PI) + (left ? 1 : -1) * this.rng.range(0.05, 0.3), s = 270;
    this.stars.push({ id: 'meteor' + this.time.toFixed(2), meteor: true, x: left ? f.x0 - 60 : f.x1 + 60, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, mag: 2, lit: true, litAt: 0, choke: 0, drown: 0, drowned: false, fade: 1 });
    this.emit('meteor', { x: left ? f.x0 : f.x1, y });
  }
  dropFlecks(x, y, n, spread = 150) {
    for (let i = 0; i < n && this.motes.length < 160; i++) {
      const a = this.rng() * TAU, s = this.rng.range(0.3, 1) * spread;
      this.motes.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: 0, seed: this.rng() });
    }
  }

  // ── Step ─────────────────────────────────────────────────────────────────
  /** input: { hold, aim: {x,y}|null (a point), lean: {x,y}|null (a direction) } */
  step(dt, input) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 1 / 30);
    this.stateTime += dt;
    if (this.state === 'ready') {
      this.moveStars(dt); this.updateTarget(input);
      this.ink.step(dt * 0.25, 1);
      if (input.hold && this.target) { this.state = 'play'; this.stateTime = 0; this.emit('begin'); }
      else return;
    }
    if (this.state === 'lost') { this.ink.step(dt, this.plate.inkRate ?? 1); for (const f of this.foes) stepFoe(f, this, dt); return; }
    this.time += dt;
    this.moveStars(dt);
    if (this.state === 'won') { this.settle(dt); this.ink.step(dt * 2, 1); return; }

    this.blowWind(dt);
    this.moveEmber(dt, input);
    if (this.state !== 'play') return;
    this.growTrail();
    this.checkInk(dt);
    this.runScript(dt);
    for (const f of this.foes) if (!f.dead) stepFoe(f, this, dt);
    this.collide();
    this.moveMotes(dt);
    this.runEchoes();
    this.ink.step(dt, (this.plate.inkRate ?? 1) * this.mods.inkRate);
    this.foes = this.foes.filter(f => !f.dead);
    if (this.note && !this.note.found) {
      const d = Math.hypot(this.note.x - this.ember.x, this.note.y - this.ember.y);
      this.note.warm = clamp(this.note.warm + (d < 210 ? dt * 1.4 : -dt * 0.12), 0, 1);
    }
    this.checkEnd();
  }

  moveStars(dt) {
    const f = this.frame;
    for (const s of this.stars) {
      if (s.meteor) {
        s.x += s.vx * dt; s.y += s.vy * dt;
        if (s.x < f.x0 - 90 || s.x > f.x1 + 90 || s.y > f.y1 + 90) s.gone = true;
        continue;
      }
      if (s.roam && this.state !== 'won') {
        const r = s.roam, a = r.phase + (this.time / r.period) * TAU, px = s.x, py = s.y;
        s.x = r.cx + Math.cos(a) * r.rx; s.y = r.cy + Math.sin(a) * r.ry;
        s.vx = clamp((s.x - px) / dt, -300, 300); s.vy = clamp((s.y - py) / dt, -300, 300);
      }
      if (s.choke > 0) s.choke = Math.max(0, s.choke - dt * 0.35);
    }
    if (this.stars.some(s => s.gone)) {
      if (this.ember.star?.gone) this.letGo('slip');
      this.stars = this.stars.filter(s => !s.gone);
    }
  }

  usable(s) { return !s.drowned && !s.asleep && !s.gone; }

  /** Which star would the thread catch right now? */
  updateTarget(input) {
    const e = this.ember, reach = RULES.reach * this.mods.reach;
    const aim = input?.aim, lean = input?.lean, hs = Math.hypot(e.vx, e.vy) || 1;
    let best = null, score = Infinity;
    for (const s of this.stars) {
      if (!this.usable(s)) continue;
      const dx = s.x - e.x, dy = s.y - e.y, d = Math.hypot(dx, dy) || 1;
      if (d > reach + (s.minR || 0)) continue;
      const ahead = (dx * e.vx + dy * e.vy) / (d * hs);
      let v = d * (1.3 - 0.45 * ahead);
      if (lean) v = d * (1.6 - 1.3 * ((dx * lean.x + dy * lean.y) / d));
      if (aim) {
        const da = Math.hypot(s.x - aim.x, s.y - aim.y);
        if (da < 230) v = da * 0.6 - 1000;
      }
      if (v < score) { score = v; best = s; }
    }
    this.target = best;
  }

  moveEmber(dt, input) {
    const e = this.ember, m = this.mods, top = RULES.orbitSpeed * m.speed, base = RULES.speed * m.speed;
    e.safe = Math.max(0, e.safe - dt); e.holeWait = Math.max(0, e.holeWait - dt);
    if (e.nova > 0) { e.nova -= dt; if (e.nova <= 0) { e.nova = 0; this.emit('novaEnd', { x: e.x, y: e.y }); } }
    if (!input.hold) { this.needRelease = false; if (e.star) this.letGo('release'); }
    this.updateTarget(input);
    if (input.hold && !e.star && !this.needRelease && this.target) this.catchStar(this.target);

    if (e.star) {
      const s = e.star;
      if (!this.usable(s)) this.letGo('drowned');
      else {
        const rx = e.x - s.x, ry = e.y - s.y;
        e.r = Math.max(1, Math.hypot(rx, ry));
        let a = Math.atan2(ry, rx);
        const min = s.minR || RULES.minRadius;
        const coil = e.r < min ? 190 * Math.min(1, (min - e.r) / 40 + 0.15) : (-RULES.coilPerTurn * e.speed) / (TAU * e.r);
        e.vr = damp(e.vr, coil, 11, dt);
        e.speed = Math.min(top, e.speed + RULES.orbitAccel * dt);
        const vt = Math.sqrt(Math.max(e.speed * e.speed - e.vr * e.vr, e.speed * e.speed * 0.09));
        const da = ((vt * dt) / e.r) * e.dir;
        a += da; e.turns += Math.abs(da) / TAU; e.r += e.vr * dt;
        const nx = s.x + Math.cos(a) * e.r, ny = s.y + Math.sin(a) * e.r;
        e.vx = Math.cos(a) * e.vr - Math.sin(a) * vt * e.dir; e.vy = Math.sin(a) * e.vr + Math.cos(a) * vt * e.dir;
        e.x = nx; e.y = ny; e.hookTime += dt;
        const was = e.charge;
        e.charge = Math.min(1, e.charge + (dt / RULES.chargeTime) * m.charge * (s.meteor ? 2.5 : 1));
        if (was < 1 && e.charge >= 1) this.emit('charged', { x: e.x, y: e.y });
      }
    }
    if (!e.star) {
      if (e.nova <= 0) e.speed = damp(e.speed, base, 0.95, dt);
      if (this.wind.gust > 0.02) { e.vx += this.wind.x * dt; e.vy += this.wind.y * dt; }
      const drag = e.wet > 0.5 && e.nova <= 0 ? 0.62 : 1, h = Math.hypot(e.vx, e.vy) || 1;
      e.vx = (e.vx / h) * e.speed * drag; e.vy = (e.vy / h) * e.speed * drag;
      e.x += e.vx * dt; e.y += e.vy * dt;
    }
    this.bounce();
    this.useHoles();
  }

  catchStar(s) {
    const e = this.ember, rx = e.x - s.x, ry = e.y - s.y, r = Math.hypot(rx, ry) || 1;
    const vx = e.vx - (s.vx || 0), vy = e.vy - (s.vy || 0), cross = rx * vy - ry * vx;
    e.star = s; e.r = r; e.dir = cross >= 0 ? 1 : -1;
    e.vr = clamp((e.vx * rx + e.vy * ry) / r, -e.speed * 0.95, e.speed * 0.95);
    e.hookTime = 0; e.turns = 0; e.charge = e.nova > 0 ? 0.5 : 0;
    this.emit('hook', { x: s.x, y: s.y, r, star: s });
  }

  letGo(why) {
    const e = this.ember;
    if (!e.star) return;
    const star = e.star, charged = e.charge >= 1 && why === 'release';
    e.star = null;
    if (why !== 'release') this.needRelease = true;
    if (charged) {
      e.nova = RULES.novaTime; e.speed = RULES.novaSpeed * Math.max(1, this.mods.speed);
      this.emit('nova', { x: e.x, y: e.y, a: Math.atan2(e.vy, e.vx) });
    } else {
      e.speed = Math.min(e.speed * (1.05 + 0.12 * e.charge), 900);
      this.emit('release', { x: e.x, y: e.y, charge: e.charge, why, star });
    }
    e.charge = 0;
  }

  bounce() {
    const e = this.ember, f = this.frame;
    let hit = false;
    if (e.x < f.x0 + 8) { e.x = f.x0 + 8; e.vx = Math.abs(e.vx); hit = true; } else if (e.x > f.x1 - 8) { e.x = f.x1 - 8; e.vx = -Math.abs(e.vx); hit = true; }
    if (e.y < f.y0 + 8) { e.y = f.y0 + 8; e.vy = Math.abs(e.vy); hit = true; } else if (e.y > f.y1 - 8) { e.y = f.y1 - 8; e.vy = -Math.abs(e.vy); hit = true; }
    if (!hit) return;
    if (e.star) { e.dir = -e.dir; e.vr = -40; }
    this.emit('bounce', { x: e.x, y: e.y, speed: e.speed });
  }

  useHoles() {
    const e = this.ember;
    for (const h of this.holes) h.t += 1 / 120;
    if (e.holeWait > 0) return;
    for (const h of this.holes) {
      if ((h.x - e.x) ** 2 + (h.y - e.y) ** 2 > h.r * h.r) continue;
      if (e.star) this.letGo('hole');
      const from = { x: e.x, y: e.y }, s = Math.hypot(e.vx, e.vy) || 1;
      this.trail.length = 0;
      e.x = h.to.x + (e.vx / s) * 6; e.y = h.to.y + (e.vy / s) * 6; e.holeWait = 0.7;
      e.speed = Math.max(e.speed, 620);
      this.emit('hole', { from, x: e.x, y: e.y });
      break;
    }
  }

  blowWind(dt) {
    const p = this.plate.wind;
    if (!p) return;
    const k = Math.max(0, Math.sin((this.time / p.period) * TAU)) ** 2, a = p.angle + Math.sin(this.time * 0.17) * 0.6;
    if (k > 0.3 && this.wind.gust <= 0.3) this.emit('gust', { a });
    this.wind.gust = k; this.wind.x = Math.cos(a) * p.strength * k; this.wind.y = Math.sin(a) * p.strength * k;
    for (const f of this.foes) if (f.kind === 'moth') { f.vx += this.wind.x * dt * 0.8; f.vy += this.wind.y * dt * 0.8; }
  }

  // ── The burning line ─────────────────────────────────────────────────────
  growTrail() {
    const e = this.ember, tr = this.trail, life = RULES.trailLife * this.mods.trail;
    let drop = 0;
    while (drop < tr.length && tr[drop].t < this.time - life) drop++;
    if (drop) tr.splice(0, drop);
    if (e.wet > 0.5 && e.nova <= 0) { if (tr.length > 1) { this.emit('douse', { x: e.x, y: e.y }); tr.length = 0; } return; }
    const last = tr[tr.length - 1];
    if (last && (last.x - e.x) ** 2 + (last.y - e.y) ** 2 < 49) return;
    const len = last ? last.len + Math.hypot(last.x - e.x, last.y - e.y) : 0;
    if (last && len - last.len > 240) tr.length = 0;
    tr.push({ x: e.x, y: e.y, t: this.time, len, nova: e.nova > 0 ? 1 : 0 });
    if (tr.length > 700) tr.splice(0, tr.length - 700);
    this.findLoop(last);
  }

  findLoop(prev) {
    const tr = this.trail, n = tr.length;
    if (!prev || n < 10) return;
    const h = tr[n - 1], snap2 = RULES.snap * RULES.snap;
    for (let i = n - 8; i > 0; i--) {
      const a = tr[i - 1], b = tr[i], along = h.len - b.len;
      if (along < 90) continue;
      const t = segmentHit(prev.x, prev.y, h.x, h.y, a.x, a.y, b.x, b.y);
      if (t < 0 && (along < 230 || pointSegDist2(h.x, h.y, a.x, a.y, b.x, b.y) > snap2)) continue;
      const cx = t >= 0 ? prev.x + (h.x - prev.x) * t : h.x, cy = t >= 0 ? prev.y + (h.y - prev.y) * t : h.y;
      const poly = [cx, cy];
      for (let k = i; k < n - 1; k++) poly.push(tr[k].x, tr[k].y);
      const area = Math.abs(polyArea(poly));
      if (area < RULES.minLoopArea || area / along < 9) continue;
      this.trail = [{ x: h.x, y: h.y, t: this.time, len: 0, nova: h.nova }];
      this.closeLoop(poly, area, cx, cy, false);
      return;
    }
  }

  cutTrail(i, by) {
    if (i <= 0 || i >= this.trail.length) return;
    const p = this.trail[i];
    this.trail.splice(0, i);
    this.emit('cut', { x: p.x, y: p.y, by });
  }

  closeLoop(poly, area, x, y, echo) {
    const inside = (px, py) => pointInPoly(poly, px, py);
    const inked = this.ink.burnPoly(poly, x, y);
    const newly = [], refreshed = [];
    let wish = null;
    for (const s of this.stars) {
      if (s.eye || !inside(s.x, s.y)) continue;
      if (s.meteor) { wish = s; continue; }
      s.drowned = false; s.drown = 0; s.choke = 0; s.fade = 1;
      if (!s.lit) newly.push(s); else refreshed.push(s);
    }
    newly.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
    if (newly.length && !echo) this.strokes++;
    this.bestStroke = Math.max(this.bestStroke, newly.length);
    newly.forEach((s, i) => this.light(s, i, newly.length));
    let foes = 0;
    for (const f of this.foes) {
      if (f.dead || f.safe > 0) continue;
      if (f.kind === 'worm') { foes += severWorm(f, this, inside); continue; }
      if (!inside(f.x, f.y)) continue;
      if (f.kind === 'eclipse') { if (woundEclipse(f, this)) foes++; continue; }
      this.damage(f, 'loop'); foes++;
    }
    const points = Math.round((newly.length ** 2 * 100 + foes * foes * 20) * this.mods.value);
    this.score += points;
    if (this.mods.mending && newly.length >= 3) this.heal(x, y);
    this.emit('loop', { poly, area, x, y, stars: newly, foes, inked, echo, points, empty: !newly.length && !foes && !wish && inked < 0.02 });
    if (wish) this.grantWish(wish);
    if (this.note && !this.note.found && this.note.warm > 0.12 && inside(this.note.x, this.note.y)) {
      this.note.found = true; this.score += 500; this.emit('note', { x: this.note.x, y: this.note.y });
    }
    if (this.mods.afterglow) this.glows.push({ poly, until: this.time + 2.6 });
    if (this.mods.echo && !echo) this.echoes.push({ poly, at: this.time + 0.65, x, y });
  }

  runEchoes() {
    for (const q of this.echoes) if (!q.done && this.time >= q.at) {
      q.done = true;
      let cx = 0, cy = 0; const n = q.poly.length / 2;
      for (let i = 0; i < q.poly.length; i += 2) { cx += q.poly[i] / n; cy += q.poly[i + 1] / n; }
      const big = q.poly.map((v, i) => (i % 2 ? cy + (v - cy) * 1.4 : cx + (v - cx) * 1.4));
      this.closeLoop(big, Math.abs(polyArea(big)), cx, cy, true);
    }
    this.echoes = this.echoes.filter(q => !q.done);
    if (!this.glows.length) return;
    this.glows = this.glows.filter(g => g.until > this.time);
    for (const f of this.foes) if (!KINDS[f.kind].heavy && !f.dead && this.glows.some(g => pointInPoly(g.poly, f.x, f.y))) this.damage(f, 'loop');
  }

  light(s, order, of) {
    s.lit = true; s.litAt = this.time + order * 0.09; s.fade = 1;
    this.emit('light', { star: s, order, of, count: this.litCount, delay: order * 0.09 });
  }
  snuff(s) {
    if (!s.lit) return;
    s.lit = false; s.choke = 0;
    this.emit('snuff', { star: s, x: s.x, y: s.y });
  }
  grantWish(m) {
    m.gone = true;
    if (this.ember.star === m) this.letGo('slip');
    this.stars = this.stars.filter(s => s !== m);
    const dark = this.realStars.filter(s => !s.lit).sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y));
    dark.slice(0, 2).forEach((s, i) => { s.drowned = false; s.drown = 0; this.light(s, i, 2); });
    this.score += Math.round(400 * this.mods.value); this.dropFlecks(m.x, m.y, 10, 240); this.heal(m.x, m.y);
    this.emit('wish', { x: m.x, y: m.y, stars: dark.slice(0, 2) });
  }

  // ── Harm and healing ─────────────────────────────────────────────────────
  damage(f, how) {
    if (f.dead || f.safe > 0) return;
    f.hp--; f.flash = 1; f.safe = KINDS[f.kind].heavy ? 0.5 : 0;
    if (f.hp <= 0) this.killFoe(f, how); else this.emit('crack', { x: f.x, y: f.y, kind: f.kind, left: f.hp });
  }
  killFoe(f, how) {
    if (f.dead) return;
    f.dead = true;
    const k = KINDS[f.kind];
    if (f.source) f.source.flow = 0;
    if (f.kind === 'eclipse') {
      this.stars = this.stars.filter(s => !s.eye);
      if (this.ember.star?.eye) this.letGo('slip');
      for (const o of this.foes) if (o !== f && !o.dead) { o.dead = true; this.emit('gild', { x: o.x, y: o.y, kind: o.kind }); }
      this.realStars.filter(s => !s.lit).forEach((s, i) => this.light(s, i, 3));
    }
    if (!k.brief) { this.gilded++; this.score += Math.round(k.value * this.mods.value); this.dropFlecks(f.x, f.y, k.boss ? 24 : k.heavy ? 9 : how === 'loop' ? 4 : 2); }
    if (how !== 'loop' && f.kind === 'blot') this.ink.spill(f.x, f.y, 40, 0.5);
    this.emit(k.boss ? 'bossDown' : 'gild', { x: f.x, y: f.y, kind: f.kind, how });
  }
  hurt(by) {
    const e = this.ember;
    if (this.state !== 'play' || e.safe > 0 || e.nova > 0) return;
    e.safe = RULES.hurtGrace; this.hits++;
    this.trail.length = 0;
    if (!this.gentle) e.flames--;
    if (e.flames <= 0 && this.mods.phoenix > 0) {
      this.mods.phoenix--; e.flames = 1; e.nova = 1.1; e.speed = RULES.novaSpeed;
      this.ink.burnDisc(e.x, e.y, 240); this.emit('phoenix', { x: e.x, y: e.y });
      return;
    }
    this.emit('hurt', { x: e.x, y: e.y, left: e.flames, by: by?.kind });
    if (e.flames <= 0) { if (e.star) this.letGo('out'); this.state = 'lost'; this.stateTime = 0; this.emit('lost', { x: e.x, y: e.y }); }
  }
  heal(x, y) {
    const e = this.ember;
    if (e.flames >= this.maxFlames) return false;
    e.flames++; this.emit('heal', { x, y }); return true;
  }

  checkInk(dt) {
    const e = this.ember, ink = this.ink;
    if (e.nova > 0) { if (ink.active && ink.burnDisc(e.x, e.y, 52)) this.emit('sizzle', { x: e.x, y: e.y }); e.wet = damp(e.wet, 0, 10, dt); }
    else {
      const here = ink.active ? ink.at(e.x, e.y) : 0;
      e.wet = damp(e.wet, here > 0.5 ? 1 : 0, here > 0.5 ? 9 : 5, dt);
    }
    e.soaked = e.wet > 0.5 ? e.soaked + dt : Math.max(0, e.soaked - dt * 2);
    if (e.soaked > RULES.inkLimit) { e.soaked = 0; ink.burnDisc(e.x, e.y, 130); this.hurt({ kind: 'ink' }); }
    if (!ink.active) { for (const s of this.stars) if (s.drowned) { s.drowned = false; s.drown = 0; } return; }
    for (const s of this.stars) {
      if (s.meteor || s.eye) continue;
      const under = ink.at(s.x, s.y) > 0.5;
      s.drown = clamp(s.drown + (under ? dt / 1.3 : -dt), 0, 1);
      if (!s.drowned && s.drown >= 1) { s.drowned = true; this.snuff(s); }
      else if (s.drowned && s.drown <= 0.2) s.drowned = false;
    }
  }

  collide() {
    const e = this.ember, s = e.star, thread = this.mods.sharpThread && s;
    for (const f of this.foes) {
      if (f.dead) continue;
      const k = KINDS[f.kind];
      if (f.kind === 'worm') {
        if (wormTouches(f, e.x, e.y, 8)) { if (e.nova > 0) { if (f.safe <= 0) { severWorm(f, this, (x, y) => Math.hypot(x - e.x, y - e.y) < 60, 1); f.safe = 0.25; } } else this.hurt(f); }
        continue;
      }
      if (thread && !k.heavy && pointSegDist2(f.x, f.y, s.x, s.y, e.x, e.y) < (f.r + 5) ** 2) { this.damage(f, 'thread'); continue; }
      const d = Math.hypot(f.x - e.x, f.y - e.y);
      if (d > f.r + (e.nova > 0 ? 22 : 7)) continue;
      if (e.nova > 0 && f.kind !== 'eclipse') this.damage(f, 'nova');
      else if (k.contact) {
        if (f.kind === 'spatter') f.dead = true;
        if (f.kind === 'eclipse') { const a = Math.atan2(e.y - f.y, e.x - f.x); if (e.star) this.letGo('shove'); e.x = f.x + Math.cos(a) * (f.r + 12); e.y = f.y + Math.sin(a) * (f.r + 12); e.vx = Math.cos(a) * e.speed; e.vy = Math.sin(a) * e.speed; }
        this.hurt(f);
      }
    }
  }

  moveMotes(dt) {
    const e = this.ember, pull = 170 * this.mods.magnet;
    let took = 0;
    for (const m of this.motes) {
      m.t += dt;
      const dx = e.x - m.x, dy = e.y - m.y, d = Math.hypot(dx, dy) || 1;
      if (m.t > 0.35 && d < pull) { const k = (1 - d / pull) * 2600 + 500; m.vx += (dx / d) * k * dt; m.vy += (dy / d) * k * dt; }
      const drag = Math.exp(-2.6 * dt);
      m.vx *= drag; m.vy *= drag; m.x += m.vx * dt; m.y += m.vy * dt;
      if (d < 26 && m.t > 0.25) { m.dead = true; took++; } else if (m.t > 11) m.dead = true;
    }
    if (!took) { if (this.motes.length && this.motes.some(m => m.dead)) this.motes = this.motes.filter(m => !m.dead); return; }
    this.motes = this.motes.filter(m => !m.dead);
    this.score += Math.round(took * 10 * this.mods.value);
    this.emit('fleck', { x: e.x, y: e.y, n: took });
    if (e.flames < this.maxFlames) {
      this.flecks += took;
      if (this.flecks >= RULES.flecksPerFlame) { this.flecks -= RULES.flecksPerFlame; this.heal(e.x, e.y); }
    }
  }

  // ── Pacing ───────────────────────────────────────────────────────────────
  runScript(dt) {
    const lit = this.litCount;
    for (const s of this.script) {
      if (lit < (s.lit ?? 0) || this.time < (s.after ?? 0)) continue;
      if (s.next === null) s.next = this.time + (s.delay ?? 0);
      if (this.time < s.next || s.made >= (s.times ?? Infinity)) continue;
      if (this.count(s.foe) >= (s.max ?? 3)) { s.next = this.time + 1; continue; }
      s.made++; s.next = this.time + (s.every ?? Infinity);
      for (let i = 0; i < (s.n ?? 1); i++) this.spawnAtEdge(s.foe);
    }
    this.meteorWait -= dt;
    if (this.meteorWait <= 0) { this.meteorWait = this.plate.meteor * (0.8 + this.rng() * 0.6); this.launchMeteor(); }
    // Lonely stars burn down; a lit neighbour keeps them company.
    if (this.plate.lonely) {
      for (const s of this.stars) {
        if (!s.lit || s.meteor || s.eye) continue;
        const company = this.edges.some(([a, b]) => (a === s.id && this.stars[b]?.lit) || (b === s.id && this.stars[a]?.lit));
        if (company) s.fade = Math.min(1, s.fade + dt * 0.5);
        else { s.fade -= dt / this.plate.lonely; if (s.fade <= 0) { s.fade = 1; this.snuff(s); } }
      }
    }
  }

  checkEnd() {
    if (this.state !== 'play' || this.boss) return;
    const all = this.realStars;
    if (!all.every(s => s.lit)) return;
    this.state = 'won'; this.stateTime = 0;
    if (this.ember.star) this.letGo('won');
    for (const f of this.foes) if (!f.dead) { f.dead = true; if (f.source) f.source.flow = 0; this.emit('gild', { x: f.x, y: f.y, kind: f.kind }); }
    this.foes = [];
    // Whatever ink is left burns off the page, outwards from the flame.
    if (this.ink.active) this.ink.burnPoly([0, 0, this.w, 0, this.w, this.h, 0, this.h], this.ember.x, this.ember.y, 700);
    this.emit('won', { x: this.ember.x, y: this.ember.y });
  }

  /** After the last star: everything drifts home so the drawing lines up. */
  settle(dt) {
    for (const s of this.stars) { s.x = damp(s.x, s.homeX ?? s.x, 4, dt); s.y = damp(s.y, s.homeY ?? s.y, 4, dt); }
    const e = this.ember, cx = this.w / 2, cy = this.h / 2;
    e.nova = 0; e.wet = 0; e.speed = damp(e.speed, 260, 2, dt);
    // A slow lap of honour around the plate.
    const a = Math.atan2((e.y - cy) / 0.62, e.x - cx) + 0.55, gx = cx + Math.cos(a) * this.w * 0.4, gy = cy + Math.sin(a) * this.w * 0.4 * 0.62;
    const d = Math.hypot(gx - e.x, gy - e.y) || 1;
    e.vx = damp(e.vx, ((gx - e.x) / d) * e.speed, 2.5, dt); e.vy = damp(e.vy, ((gy - e.y) / d) * e.speed, 2.5, dt);
    e.x += e.vx * dt; e.y += e.vy * dt;
    const life = RULES.trailLife, tr = this.trail;
    while (tr.length && tr[0].t < this.time - life) tr.shift();
    const last = tr[tr.length - 1];
    if (!last || (last.x - e.x) ** 2 + (last.y - e.y) ** 2 > 49) tr.push({ x: e.x, y: e.y, t: this.time, len: (last?.len || 0) + 7, nova: 0 });
    this.motes.length && this.moveMotes(dt);
  }
}
