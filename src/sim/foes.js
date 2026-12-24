// Everything that lives in the ink. Each kind has a `step`; shared rules
// (loops, nova hits, contact) live in world.js.
import { TAU, clamp, damp, wrapAngle, pointSegDist2 } from '../core/math.js';

export const KINDS = {
  blot:    { r: 20, hp: 1, value: 60, contact: true },
  moth:    { r: 17, hp: 1, value: 80, contact: true },
  fish:    { r: 13, hp: 1, value: 70, contact: false },
  spatter: { r: 9, hp: 1, value: 5, contact: true, brief: true },
  well:    { r: 34, hp: 2, value: 250, contact: false, heavy: true },
  worm:    { r: 25, hp: 1, value: 1500, contact: true, heavy: true, boss: true },
  eclipse: { r: 60, hp: 6, value: 5000, contact: true, heavy: true, boss: true },
};

let uid = 1;
export function makeFoe(kind, x, y, extra = {}) {
  const k = KINDS[kind];
  return { id: uid++, kind, x, y, vx: 0, vy: 0, r: k.r, hp: k.hp, t: 0, seed: (uid * 7919) % 1000 / 1000, state: '', wait: 0, face: 0, flash: 0, safe: 0, dead: false, ...extra };
}

const STEP = {
  // Creeps towards the nearest light and smothers it.
  blot(f, w, dt) {
    const target = nearest(w.stars.filter(s => s.lit && !s.meteor && !s.eye), f) || null;
    const goal = target || (w.ember.star ? null : w.ember);
    if (target && dist(f, target) < 30) {
      f.state = 'douse'; f.vx = damp(f.vx, (target.x - f.x) * 3, 6, dt); f.vy = damp(f.vy, (target.y - f.y) * 3, 6, dt);
      target.choke = Math.min(1, target.choke + dt / (2.4 / w.mods.foeSpeed) + dt * 0.35);
      if (target.choke >= 1) { w.snuff(target); w.ink.spill(f.x, f.y, 46, 0.55); }
    } else {
      f.state = '';
      const pulse = 0.35 + 1.3 * Math.max(0, Math.sin(f.t * 3.4 + f.seed * 9));
      const s = 62 * w.mods.foeSpeed * pulse, a = goal ? Math.atan2(goal.y - f.y, goal.x - f.x) : f.seed * TAU + f.t * 0.2;
      const wob = Math.sin(f.t * 1.3 + f.seed * 20) * 0.5;
      f.vx = damp(f.vx, Math.cos(a + wob) * s, 5, dt); f.vy = damp(f.vy, Math.sin(a + wob) * s, 5, dt);
    }
    f.x += f.vx * dt; f.y += f.vy * dt;
  },

  // Loves the flame. That is the problem.
  moth(f, w, dt) {
    const e = w.ember, a = Math.atan2(e.y - f.y, e.x - f.x), d = dist(f, e);
    const flutter = Math.sin(f.t * 5.1 + f.seed * 30) * 1.1 + Math.sin(f.t * 2.3 + f.seed * 11) * 0.8;
    const max = 165 * w.mods.foeSpeed, pull = d < 520 ? 1 : 0.55;
    f.vx += (Math.cos(a + flutter) * 560 * pull - f.vx * 2.4) * dt;
    f.vy += (Math.sin(a + flutter) * 560 * pull - f.vy * 2.4) * dt;
    const s = Math.hypot(f.vx, f.vy);
    if (s > max) { f.vx *= max / s; f.vy *= max / s; }
    f.x += f.vx * dt; f.y += f.vy * dt;
    f.face += wrapAngle(Math.atan2(f.vy, f.vx) - f.face) * Math.min(1, dt * 7);
  },

  // Eats the drawn line. Harmless to touch, ruinous to ignore.
  fish(f, w, dt) {
    const tr = w.trail;
    let goal = null, best = 640 * 640, at = -1;
    for (let i = 0; i < tr.length - 14; i += 3) {
      const d = (tr[i].x - f.x) ** 2 + (tr[i].y - f.y) ** 2;
      if (d < best) { best = d; goal = tr[i]; at = i; }
    }
    if (goal && best < 22 * 22) { w.cutTrail(at + 2, f); f.wait = 0.5; }
    f.wait = Math.max(0, f.wait - dt);
    const a = goal ? Math.atan2(goal.y - f.y, goal.x - f.x) : f.face + Math.sin(f.t * 2 + f.seed * 9) * 0.8;
    f.face += clamp(wrapAngle(a - f.face), -5 * dt, 5 * dt);
    const s = (f.wait ? 40 : goal ? 250 : 120) * w.mods.foeSpeed;
    f.vx = Math.cos(f.face) * s; f.vy = Math.sin(f.face) * s;
    f.x += f.vx * dt; f.y += f.vy * dt;
  },

  spatter(f, w, dt) {
    f.x += f.vx * dt; f.y += f.vy * dt;
    if (f.t > 5.5 || !w.inside(f.x, f.y, -4)) { f.dead = true; w.ink.spill(f.x, f.y, 26, 0.5); }
  },

  // A spilled bottle. Loop it until it runs dry.
  well(f, w, dt) {
    f.wait -= dt;
    if (f.spawn && f.wait <= 0) {
      f.wait = f.spawn;
      if (w.count('blot') < (f.max || 3)) { const a = w.rng() * TAU; w.addFoe('blot', f.x + Math.cos(a) * 40, f.y + Math.sin(a) * 40); }
    }
  },

  worm(f, w, dt) { stepWorm(f, w, dt); },
  eclipse(f, w, dt) { stepEclipse(f, w, dt); },
};

export function stepFoe(f, w, dt) {
  f.t += dt; f.flash = Math.max(0, f.flash - dt * 3); f.safe = Math.max(0, f.safe - dt);
  STEP[f.kind](f, w, dt);
  if (!KINDS[f.kind].heavy && f.kind !== 'spatter') {
    f.x = clamp(f.x, w.frame.x0 - 60, w.frame.x1 + 60); f.y = clamp(f.y, w.frame.y0 - 60, w.frame.y1 + 60);
  }
}

// ── The Bookworm ────────────────────────────────────────────────────────────
const GAP = 34;

export function makeWorm(x, y, segments = 12) {
  const f = makeFoe('worm', x, y, { face: 0, segs: [], wait: 7, state: 'crawl', full: segments });
  for (let i = 0; i < segments; i++) f.segs.push({ x: x - i * GAP, y, under: false });
  return f;
}

function stepWorm(f, w, dt) {
  const e = w.ember, hurry = 1 + (1 - f.segs.length / f.full) * 0.7;
  f.wait -= dt;
  if (f.state === 'crawl') {
    // Prefers lit stars, otherwise meanders after the ember.
    const prey = nearest(w.stars.filter(s => s.lit && !s.meteor), f) || e;
    let a = Math.atan2(prey.y - f.y, prey.x - f.x) + Math.sin(f.t * 2.1) * 0.9;
    if (!w.inside(f.x, f.y, 60)) a = Math.atan2(w.h / 2 - f.y, w.w / 2 - f.x);
    f.face += clamp(wrapAngle(a - f.face), -2.1 * dt * hurry, 2.1 * dt * hurry);
    const s = 135 * hurry * w.mods.foeSpeed;
    f.x += Math.cos(f.face) * s * dt; f.y += Math.sin(f.face) * s * dt;
    for (const s2 of w.stars) if (s2.lit && !s2.meteor && dist(f, s2) < 34) w.snuff(s2);
    if (f.wait <= 0 && f.segs.length > 2 && w.inside(f.x, f.y, 130)) {
      f.state = 'dive'; f.wait = 1.7; f.from = { x: f.x, y: f.y };
      let to = null;
      for (let i = 0; i < 24 && !to; i++) {
        const p = w.randomSpot(170);
        if (dist(p, e) > 330 && dist(p, f) > 480 && !w.stars.some(s2 => dist(s2, p) < 120)) to = p;
      }
      f.to = to || { x: w.w - f.x, y: w.h - f.y };
      w.emit('burrow', { x: f.x, y: f.y });
    }
  } else {
    // Under the page: the segments follow it down one by one.
    if (f.wait <= 0) {
      w.addHoles(f.from, f.to);
      f.x = f.to.x; f.y = f.to.y; f.face = w.rng() * TAU; f.state = 'crawl'; f.wait = 6.5 + w.rng() * 3;
      f.segs.forEach(s => { s.x = f.x; s.y = f.y; s.under = true; });
      w.emit('emerge', { x: f.x, y: f.y });
    }
  }
  let px = f.x, py = f.y;
  const diving = f.state === 'dive';
  f.segs.forEach((s, i) => {
    const dx = px - s.x, dy = py - s.y, d = Math.hypot(dx, dy) || 1, gap = i === 0 || diving ? 0 : GAP;
    if (diving) { const m = Math.min(1, (260 * dt) / d); s.x += dx * m; s.y += dy * m; if (d < 14) s.under = true; if (d >= 14) { px = s.x; py = s.y; } }
    else {
      if (d > gap) { s.x += (dx / d) * (d - gap); s.y += (dy / d) * (d - gap); }
      if (s.under && Math.hypot(s.x - f.to?.x, s.y - f.to?.y) > 10) s.under = false;
      if (i === 0) s.under = false;
      px = s.x; py = s.y;
    }
  });
}

/** Gilds every body segment inside a loop. Returns how many were taken. */
export function severWorm(f, w, test, limit = 99) {
  let taken = 0;
  for (let i = f.segs.length - 1; i >= 0 && taken < limit; i--) {
    const s = f.segs[i];
    if (s.under || !test(s.x, s.y)) continue;
    f.segs.splice(i, 1); taken++;
    w.emit('gild', { x: s.x, y: s.y, kind: 'segment' });
    w.dropFlecks(s.x, s.y, 2);
  }
  if (taken) { f.flash = 1; f.wait = Math.min(f.wait, 2.5); if (f.segs[0]) { f.x = f.segs[0].x; f.y = f.segs[0].y; } }
  if (!f.segs.length) w.killFoe(f, 'loop');
  return taken;
}

export function wormTouches(f, x, y, r) {
  return f.segs.some((s, i) => !s.under && (s.x - x) ** 2 + (s.y - y) ** 2 < ((i === 0 ? 24 : 19) + r) ** 2);
}

// ── The Blot That Ate The Night ─────────────────────────────────────────────
export function makeEclipse(x, y, w, hp = 6) {
  const f = makeFoe('eclipse', x, y, { hp, full: hp, home: { x, y }, state: 'closed', wait: 4, open: 0, attack: 0, rays: [] });
  f.eye = { x, y, id: 'eye', eye: true, lit: true, choke: 0, vx: 0, vy: 0, mag: 3, drowned: false, asleep: true, minR: 0 };
  w.stars.push(f.eye);
  return f;
}
export const eclipseRadius = f => 56 + 19 * f.hp;

function stepEclipse(f, w, dt) {
  const e = w.ember, R = (f.r = damp(f.r, eclipseRadius(f), 3, dt));
  const px = f.x, py = f.y;
  f.x = f.home.x + Math.sin(f.t * 0.23) * 210; f.y = f.home.y + Math.sin(f.t * 0.37) * 90;
  f.vx = (f.x - px) / dt; f.vy = (f.y - py) / dt;
  Object.assign(f.eye, { x: f.x, y: f.y, vx: f.vx, vy: f.vy, minR: R + 52, asleep: f.state !== 'open' });
  f.face = Math.atan2(e.y - f.y, e.x - f.x);
  f.open = damp(f.open, f.state === 'open' ? 1 : 0, 7, dt);
  f.wait -= dt;
  const rage = 1 - f.hp / f.full;

  if (f.state === 'closed') {
    const lit = w.stars.filter(s => s.lit && !s.eye && !s.meteor).length;
    if (f.wait <= 0 || lit >= 4) { f.state = 'open'; f.wait = 7.5 - rage * 1.5; w.emit('eye', { x: f.x, y: f.y, open: true }); }
  } else if (f.state === 'open') {
    if (f.wait <= 0 && w.ember.star !== f.eye) closeEye(f, w);
  } else if (f.state === 'attack') {
    f.beat = (f.beat || 0) - dt;
    if (f.beat <= 0 && f.shots > 0) { f.shots--; ATTACKS[f.move](f, w, rage); }
    if (f.wait <= 0) { f.state = 'closed'; f.wait = 2.6 - rage * 1.2; }
  }
  for (const r of f.rays) {
    r.t += dt;
    if (!r.done && r.t > 1.15) {
      r.done = true;
      for (let d = R; d < 1500; d += 26) {
        const x = f.x + Math.cos(r.a) * d, y = f.y + Math.sin(r.a) * d;
        if (!w.inside(x, y, -10)) break;
        w.ink.spill(x, y, 48, 1);
      }
      w.emit('lash', { x: f.x, y: f.y, a: r.a });
      const ex = Math.cos(r.a), ey = Math.sin(r.a);
      if (pointSegDist2(e.x, e.y, f.x, f.y, f.x + ex * 1500, f.y + ey * 1500) < 44 * 44) w.hurt(f);
    }
  }
  f.rays = f.rays.filter(r => r.t < 1.6);
}

function closeEye(f, w) {
  f.state = 'attack'; f.move = f.attack++ % 4; f.beat = 0.5;
  f.shots = [3, 1, 2, 1][f.move]; f.wait = [3.4, 2.2, 3.4, 2][f.move];
  if (w.ember.star === f.eye) w.letGo('shut');
  w.emit('eye', { x: f.x, y: f.y, open: false });
}

const ATTACKS = [
  // Rings of ink with a gap to slip through.
  (f, w, rage) => {
    const n = 16 + Math.round(rage * 6), gap = Math.floor(w.rng() * n), off = w.rng() * TAU;
    for (let i = 0; i < n; i++) {
      if ((i - gap + n) % n < 4) continue;
      const a = off + (i / n) * TAU, s = 185 + rage * 50;
      w.addFoe('spatter', f.x + Math.cos(a) * f.r, f.y + Math.sin(a) * f.r, { vx: Math.cos(a) * s, vy: Math.sin(a) * s });
    }
    f.beat = 0.95; w.emit('spit', { x: f.x, y: f.y });
  },
  (f, w, rage) => { for (let i = 0; i < 2 + Math.round(rage * 2); i++) { const a = w.rng() * TAU; w.addFoe('blot', f.x + Math.cos(a) * (f.r + 20), f.y + Math.sin(a) * (f.r + 20)); } w.emit('spit', { x: f.x, y: f.y }); },
  // Lashes: a warning line, then a wall of ink.
  (f, w, rage) => {
    const n = 2 + Math.round(rage * 2), base = Math.atan2(w.ember.y - f.y, w.ember.x - f.x);
    for (let i = 0; i < n; i++) f.rays.push({ a: base + (i / n) * TAU, t: 0, done: false });
    f.beat = 1.5; w.emit('warn', { x: f.x, y: f.y });
  },
  (f, w) => { for (let i = 0; i < 2; i++) w.spawnAtEdge('moth'); },
];

/** A loop closed around the open eye. */
export function woundEclipse(f, w) {
  if (f.state !== 'open') return false;
  f.hp--; f.flash = 1; f.safe = 0.6;
  w.emit('wound', { x: f.x, y: f.y, left: f.hp });
  w.dropFlecks(f.x, f.y, 6, 260);
  if (f.hp <= 0) w.killFoe(f, 'loop'); else closeEye(f, w);
  return true;
}

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function nearest(list, p) {
  let best = null, bd = Infinity;
  for (const s of list) { const d = dist(s, p); if (d < bd) { bd = d; best = s; } }
  return best;
}
