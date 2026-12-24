// Reads the world and paints it. Nothing in here changes the rules.
import { TAU, clamp, lerp, smooth } from '../core/math.js';
import { KIND } from './batch.js';

const WHITE = [1, 0.96, 0.88], BLACK = [0, 0, 0], EMBER_LOW = [1, 0.22, 0.03], EMBER_MID = [1, 0.55, 0.13];
const GREEK = 'αβγδεζηθικλμνξοπρστ';
export const starLabels = n => GREEK.slice(0, n).split('');

const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Continuous strip with shared normals, so wide strokes have no seams. */
export function ribbon(b, pts, kind, width, paint) {
  const n = pts.length;
  if (n < 2) return;
  let ax = 0, ay = 0, bx = 0, by = 0, pw = 0, pc = null;
  for (let i = 0; i < n; i++) {
    const p = pts[Math.max(0, i - 1)], q = pts[Math.min(n - 1, i + 1)], l = Math.hypot(q.x - p.x, q.y - p.y) || 1, nx = -(q.y - p.y) / l, ny = (q.x - p.x) / l;
    const w = width(i, n) + (kind === KIND.LINE ? b.pad : 0), c = paint(i, n);
    const lx = pts[i].x + nx * w, ly = pts[i].y + ny * w, rx = pts[i].x - nx * w, ry = pts[i].y - ny * w;
    if (i) {
      const put = (x, y, v, ww, s) => { b.r = s[0]; b.g = s[1]; b.b = s[2]; b.a = s[3]; b.v(x, y, 0, v, kind, ww); };
      put(ax, ay, 1, pw, pc); put(bx, by, -1, pw, pc); put(lx, ly, 1, w, c); put(lx, ly, 1, w, c); put(bx, by, -1, pw, pc); put(rx, ry, -1, w, c);
    }
    ax = lx; ay = ly; bx = rx; by = ry; pw = w; pc = c;
  }
}

export class Scene {
  constructor() { this.time = 0; this.starPop = new Map(); this.pluck = 0; this.gain = 1; }
  reset() { this.starPop.clear(); this.pluck = 0; }

  draw(r, w, o) {
    const b = r.b, pal = r.pal, t = (this.time = o.time);
    this.pal = pal; this.r = r; this.w = w; this.dark = o.dark || 0; this.near = 1 / Math.max(0.35, o.zoom);
    this.gold = pal.leaf; this.emberC = o.emberColor || pal.ember;
    this.edges(b, w, o); this.holes(b, w, t); this.stars(b, w, o, t); this.note(b, w, t);
    this.wells(b, w, t); this.trail(b, w, t, o); this.motes(b, w, t); this.foes(b, w, t);
    if (w.state !== 'won') this.reach(b, w, t, o);
    this.thread(b, w, t); if (!o.hideEmber) this.ember(b, w, t, o);
    if (w.wind.gust > 0.05) this.wind(b, w, t);
  }

  seen(x, y) {
    if (!this.dark) return 1;
    const e = this.w.ember, d = Math.hypot(x - e.x, y - e.y);
    return lerp(1, smooth(520, 190, d), this.dark);
  }

  edges(b, w, o) {
    const t = w.time;
    for (const [i, j] of w.edges) {
      const p = w.stars.find(s => s.id === i), q = w.stars.find(s => s.id === j);
      if (!p || !q) continue;
      const dx = q.x - p.x, dy = q.y - p.y, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, g = 24, x0 = p.x + ux * g, y0 = p.y + uy * g, len = l - 2 * g;
      if (len < 4) continue;
      const vis = Math.min(this.seen(p.x, p.y) + this.seen(q.x, q.y), 1);
      b.pigment.style(this.pal.line, 0.55 * vis);
      for (let d = 0; d < len; d += 17) b.pigment.line(x0 + ux * d, y0 + uy * d, x0 + ux * Math.min(len, d + 8), y0 + uy * Math.min(len, d + 8), 1.8);
      if (p.lit && q.lit) {
        const k = clamp((t - Math.max(p.litAt, q.litAt)) / 0.45, 0, 1), e = 1 - (1 - k) ** 3, from = p.litAt >= q.litAt ? q : p, s = from === p ? 1 : -1;
        const ax = from.x + ux * s * g, ay = from.y + uy * s * g, bx = ax + ux * s * len * e, by = ay + uy * s * len * e;
        b.leaf.style(this.gold, 1, 0, 0, 1.15); b.leaf.line(ax, ay, bx, by, 4.4);
        b.actor.style(this.emberC, 0.30, 1, 0, 1); b.actor.line(ax, ay, bx, by, 2);
        if (k < 1) { b.actor.style(WHITE, 1 - k * 0.5, 1, 0, 2); b.actor.glow(bx, by, 26); }
      }
    }
  }

  stars(b, w, o, t) {
    for (const s of w.stars) {
      if (s.eye) continue;
      if (s.meteor) { this.meteor(b, s, t); continue; }
      const size = 15 + s.mag * 4.5, on = s.lit ? 1 : 0; let pop = this.starPop.get(s.id) ?? on;
      const due = s.lit && w.time >= s.litAt;
      pop += ((due ? 1 : 0) - pop) * Math.min(1, o.dt * (due ? 9 : 5)); this.starPop.set(s.id, pop);
      const vis = Math.max(this.seen(s.x, s.y), pop), twist = s.id * 0.7 + (due ? Math.sin(t * 0.6 + s.id) * 0.12 : 0), since = w.time - s.litAt;
      const bump = due && since < 0.7 ? 1 + 0.75 * Math.sin(Math.min(1, since / 0.7) * Math.PI) * (1 - since / 0.7) : 1;
      if (pop < 0.98) {
        // Unlit: an engraved outline waiting for its leaf.
        const a = vis * (1 - pop) * (s.drowned ? 0.35 : 1);
        b.pigment.style(this.pal.stain, 0.5 * a, 0, 0, 0.6); b.pigment.disc(s.x, s.y, size * 0.8);
        b.pigment.style(this.pal.line, a, 0, 0, 1.35);
        const pts = []; for (let i = 0; i < 16; i++) { const q = twist + (i / 16) * TAU, rr = i % 2 ? size * 0.36 : i % 4 ? size * 0.72 : size * 1.12; pts.push([s.x + Math.cos(q) * rr, s.y + Math.sin(q) * rr]); }
        b.pigment.path(pts, 2, true); b.pigment.ring(s.x, s.y, size * 1.5, 1.5); b.pigment.disc(s.x, s.y, 2.6);
      }
      if (pop > 0.02) {
        const k = size * (0.55 + 0.45 * pop) * bump, dimmed = s.fade < 1 ? 0.45 + 0.55 * s.fade : 1;
        b.leaf.style(this.gold, Math.min(1, pop * 1.4)); b.leaf.star(s.x, s.y, 8, k * 1.5, k * 0.52, twist, 1.2, 0.5);
        b.leaf.style(this.gold, pop, 0, 0, 1); b.leaf.ring(s.x, s.y, size * 1.72, 2);
        const tw = 0.85 + 0.15 * Math.sin(t * 3.1 + s.id * 2.3);
        b.actor.style(this.emberC, pop * dimmed * 0.55, 1, 0, 1.2 * tw); b.actor.glow(s.x, s.y, size * 2.6 * bump);
        b.actor.style(WHITE, pop * dimmed, 1, 0, 1.7 * tw); b.actor.quad(KIND.FLARE, s.x, s.y, size * 2.3 * bump, size * 2.3 * bump, twist);
        b.light.style(this.emberC, 1, 1, 0, 0.62 * pop * dimmed * tw * bump); b.light.glow(s.x, s.y, 300 + s.mag * 34);
        if (s.fade < 0.995) { b.actor.style(s.fade < 0.35 ? EMBER_LOW : this.emberC, 0.95, 0.6, 0, 1.2); b.actor.arc(s.x, s.y, size * 2.05, -Math.PI / 2, -Math.PI / 2 + TAU * s.fade, 3.4, 26); }
      }
      if (s.choke > 0.01) { b.actor.style(this.pal.ink, 0.9); b.actor.arc(s.x, s.y, size * 1.95, -Math.PI / 2, -Math.PI / 2 + TAU * s.choke, 6, 26); }
      const lab = this.r.labels.get(GREEK[s.id]);
      if (lab && o.labels !== false) { const layer = pop > 0.5 ? b.leaf : b.pigment; layer.style(pop > 0.5 ? this.gold : this.pal.line, vis * 0.9); layer.text(lab, s.x + size * 1.55, s.y - size * 1.35, 30); }
    }
  }

  meteor(b, s, t) {
    const a = Math.atan2(s.vy, s.vx);
    for (let i = 0; i < 9; i++) { const d = i * 26; b.actor.style(mix(WHITE, this.emberC, i / 8), 0.5 * (1 - i / 9), 1, 0, 1.2); b.actor.quad(KIND.GLOW, s.x - Math.cos(a) * d, s.y - Math.sin(a) * d, 40 - i * 3, 15 - i, a); }
    b.actor.style(WHITE, 1, 1, 0, 2.2); b.actor.quad(KIND.FLARE, s.x, s.y, 62, 62, t * 2);
    b.leaf.style(this.gold, 1, 0, 0, 1.2); b.leaf.star(s.x, s.y, 8, 30, 10, t * 1.5);
    b.light.style(this.emberC, 1, 1, 0, 1); b.light.glow(s.x, s.y, 420);
  }

  note(b, w, t) {
    const n = w.note;
    if (!n || n.warm < 0.02) return;
    // A wren, sketched in lemon juice, browning as the flame warms it.
    const a = n.found ? 0.9 : smooth(0, 1, n.warm) * (0.8 + 0.1 * Math.sin(t * 4)), c = n.found ? this.gold : [0.55, 0.26, 0.07], L = n.found ? b.leaf : b.pigment, x = n.x, y = n.y;
    L.style(c, a);
    const P = pts => L.path(pts.map(([u, v]) => [x + u * 1.15, y + v * 1.15]), 2.6);
    P([[-30, 4], [-22, -10], [-6, -17], [8, -22], [18, -20], [22, -12], [32, -9], [21, -6], [16, 6], [4, 15], [-10, 15], [-22, 9], [-30, 4], [-44, -14], [-40, -2], [-27, 6]]);
    P([[-16, -8], [-2, -5], [4, 3], [-8, 6], [-20, 2]]); P([[-12, -3], [0, 0]]); P([[-4, 15], [-6, 25], [-12, 27]]); P([[4, 14], [5, 25], [11, 27]]);
    L.disc(x + 16, y - 16, 2.2);
  }

  holes(b, w, t) {
    for (const h of w.holes) {
      const k = Math.min(1, h.t * 2.4), R = h.r * 1.18 * k;
      b.pigment.style(this.pal.page, 1, 0, 0, 1.7); this.ragged(b.pigment, h.x, h.y, R * 1.16, h.pair * 3 + 1);
      b.actor.style(BLACK, 1); this.ragged(b.actor, h.x, h.y, R, h.pair * 3 + 1);
      b.actor.style(BLACK, 0.45); b.actor.glow(h.x, h.y, R * 1.9);
      for (let i = 0; i < 3; i++) { const a = t * (1.4 + i * 0.3) + i * 2.1 + h.pair, r = R * (0.72 - i * 0.2); b.actor.style(this.emberC, 0.5 - i * 0.12, 1); b.actor.arc(h.x, h.y, r, a, a + 2.4, 1.6, 12); }
    }
  }
  ragged(b, x, y, r, seed) { const pts = [[x, y]]; for (let i = 0; i <= 22; i++) { const a = (i / 22) * TAU, k = 1 + 0.09 * Math.sin(a * 5 + seed) + 0.07 * Math.sin(a * 9 + seed * 2.3) + 0.04 * Math.sin(a * 13); pts.push([x + Math.cos(a) * r * k, y + Math.sin(a) * r * k]); } b.fan(pts); }

  wells(b, w, t) {
    for (const f of w.foes) {
      if (f.kind !== 'well') continue;
      // An ink bottle seen from above: glass, meniscus, slow bubbles.
      const x = f.x, y = f.y, p = 1 + 0.05 * Math.sin(t * 2.2 + f.seed * 9), A = b.actor;
      A.style(BLACK, 0.55); A.glow(x + 8, y + 12, 74);
      A.style(this.pal.ink, 1, 0, 0, 1.6); A.quad(KIND.BLOB, x, y, 62 * p, 62 * p, 0, f.seed);
      A.style([0.55, 0.62, 0.72], 0.85, 0, 1); A.ring(x, y, 33, 7); A.style([0.9, 0.95, 1], 0.7, 0.4); A.arc(x, y, 33, 3.6, 4.7, 3, 8); A.arc(x, y, 27, 0.5, 1.1, 2, 6);
      for (let i = 0; i < 3; i++) { const q = (t * 0.6 + i / 3 + f.seed) % 1, a = i * 2.4 + f.seed * 9; A.style([0.35, 0.4, 0.5], (1 - q) * 0.7); A.ring(x + Math.cos(a) * 12, y + Math.sin(a) * 12, 2 + q * 7, 1.2); }
      for (let i = 0; i < f.full; i++) { const a = -Math.PI / 2 + (i - (f.full - 1) / 2) * 0.5; A.style(i < f.hp ? this.gold : [0.12, 0.12, 0.14], 1); A.disc(x + Math.cos(a) * 50, y + Math.sin(a) * 50, 4.2); }
      if (f.flash > 0) { A.style(this.emberC, f.flash, 1); A.glow(x, y, 110); }
    }
  }

  trail(b, w, t, o) {
    const tr = w.trail, e = w.ember;
    if (tr.length < 2) return;
    const pts = tr[tr.length - 1].x === e.x ? tr : [...tr, { x: e.x, y: e.y, t: w.time, nova: e.nova > 0 }], life = 3.4 * w.mods.trail, hot = this.emberC;
    const age = i => clamp((w.time - pts[i].t) / life, 0, 1), A = b.actor;
    // Char on the page, then flame, then the white-gold wire.
    b.pigment.style(BLACK, 1); ribbon(b.pigment, pts, KIND.LINE, i => 2.4 + 2.2 * (1 - age(i)), i => [0.02, 0.01, 0.01, 0.42 * (1 - age(i))]);
    A.style(hot, 1, 1);
    ribbon(A, pts, 10, i => (pts[i].nova ? 26 : 15) * (1 - age(i) * 0.75) + 2, i => { const k = age(i), c = k < 0.35 ? mix(hot, EMBER_MID, k / 0.35) : mix(EMBER_MID, EMBER_LOW, (k - 0.35) / 0.65), f = (pts[i].nova ? 1 : 0.62) * (1 - k) ** 0.8; return [c[0], c[1], c[2], f]; });
    A.add = 0.8;
    ribbon(A, pts, KIND.LINE, i => (pts[i].nova ? 3.4 : 2) * (1 - age(i) * 0.55), i => { const k = age(i), c = mix(WHITE, k < 0.5 ? hot : EMBER_LOW, Math.min(1, k * 1.7)), g = (2.3 - 1.6 * k) * (0.9 + 0.1 * Math.sin(i * 1.7 + t * 22)); return [c[0] * g, c[1] * g, c[2] * g, 1 - k ** 3]; });
    const step = Math.max(6, Math.floor(pts.length / 9));
    for (let i = pts.length - 1; i >= 0; i -= step) { const f = 1 - age(i); b.light.style(hot, 1, 1, 0, 0.17 * f); b.light.glow(pts[i].x, pts[i].y, 200); }
  }

  reach(b, w, t, o) {
    const e = w.ember, s = w.target;
    if (!s || e.star) return;
    const A = b.actor, size = s.eye ? s.minR * 0.72 : 15 + s.mag * 4.5, k = 1 + 0.06 * Math.sin(t * 8), ready = w.state === 'ready';
    A.style(this.pal.pale ? [0.35, 0.12, 0.02] : WHITE, 0.95, this.pal.pale ? 0 : 0.4, 0, 1.1);
    for (let i = 0; i < 4; i++) { const a = t * 1.6 + (i / 4) * TAU; A.arc(s.x, s.y, size * 2.15 * k, a, a + 0.62, 2.8, 7); }
    const dx = s.x - e.x, dy = s.y - e.y, l = Math.hypot(dx, dy), g = size * 2.3;
    A.a = 0.4;
    for (let d = 26 + ((t * 40) % 15); d < l - g; d += 15) A.disc(e.x + (dx / l) * d, e.y + (dy / l) * d, 1.5);
    if (ready) { A.a = 0.5 + 0.4 * Math.sin(t * 4); A.ring(e.x, e.y, 34 + 5 * Math.sin(t * 4), 2.4); }
  }

  thread(b, w, t) {
    const e = w.ember, s = e.star;
    if (!s) return;
    const dx = e.x - s.x, dy = e.y - s.y, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, age = e.hookTime, amp = 13 * Math.exp(-age * 5.5) + 0.7 * e.charge, n = 16, pts = [];
    for (let i = 0; i <= n; i++) { const u = i / n, o = Math.sin(u * Math.PI) * Math.sin(age * 62 + u * 3) * amp; pts.push({ x: s.x + dx * u + nx * o, y: s.y + dy * u + ny * o }); }
    const A = b.actor, c = mix(this.gold, WHITE, e.charge), sharp = w.mods.sharpThread ? 1.8 : 1;
    A.style(this.emberC, 1, 1); ribbon(A, pts, 10, () => (6 + 7 * e.charge) * sharp, () => [this.emberC[0], this.emberC[1], this.emberC[2], 0.22 + 0.35 * e.charge]);
    A.add = 0.25; ribbon(A, pts, KIND.LINE, () => 1.15 * sharp, () => [c[0] * 1.6, c[1] * 1.6, c[2] * 1.6, 1]);
    // The charge gathers as a ring around the star you hold.
    const R = (s.minR || 44) * 0.92;
    A.style(e.charge >= 1 ? WHITE : this.emberC, 0.9, 0.7, 0, e.charge >= 1 ? 1.9 : 1.1); A.arc(s.x, s.y, R, -Math.PI / 2, -Math.PI / 2 + TAU * e.charge * e.dir, 3, 32);
  }

  ember(b, w, t, o) {
    const e = w.ember, A = b.actor;
    if (w.state === 'lost') return;
    const v = Math.hypot(e.vx, e.vy) || 1, a = Math.atan2(e.vy, e.vx), nova = e.nova > 0 ? Math.min(1, e.nova * 3) : 0, wet = e.wet, blink = e.safe > 0 && e.nova <= 0 ? 0.55 + 0.45 * Math.sin(t * 34) : 1;
    const s = (1 + 0.35 * e.charge + 0.7 * nova) * (1 - wet * 0.45), still = w.state === 'ready' ? 0.35 : 1, len = (24 + v * 0.034 * still) * s, hot = mix(this.emberC, EMBER_LOW, wet * 0.7), fl = 0.92 + 0.08 * Math.sin(t * 41) + 0.05 * Math.sin(t * 67);
    A.style(hot, 0.5 * blink, 1, 0, 1); A.glow(e.x, e.y, (56 + 34 * nova) * s * fl);
    A.style(hot, 0.95 * blink, 0.75, 0, 1.9); A.quad(KIND.FLAME, e.x - Math.cos(a) * len * 0.62, e.y - Math.sin(a) * len * 0.62, len, 13 * s, a + Math.PI, 0);
    A.style(WHITE, blink, 0.6, 0, 2.4); A.quad(KIND.FLAME, e.x - Math.cos(a) * len * 0.28, e.y - Math.sin(a) * len * 0.28, len * 0.55, 7.5 * s, a + Math.PI, 0);
    A.style(WHITE, blink, 1, 0, 2.6); A.disc(e.x, e.y, 5.4 * s); A.quad(KIND.FLARE, e.x, e.y, (27 + 30 * nova + 10 * e.charge) * s, (27 + 30 * nova + 10 * e.charge) * s, t * 0.9);
    if (nova) { b.light.style(this.emberC, 1, 1, 0, 0.9 * nova); b.light.glow(e.x, e.y, 520); }
    if (e.charge >= 1) { A.style(WHITE, 0.7 + 0.3 * Math.sin(t * 26), 1, 0, 1.4); A.ring(e.x, e.y, 20 + 2 * Math.sin(t * 26), 2); }
  }

  motes(b, w, t) {
    for (const m of w.motes) { const a = Math.min(1, m.t * 5) * Math.min(1, (11 - m.t) * 1.2), s = 5.5 + m.seed * 3.5; b.actor.style(this.gold, a, 0, 0.6, 1.5); b.actor.quad(KIND.LEAF, m.x, m.y, s, s * (0.3 + 0.7 * Math.abs(Math.cos(t * 4 + m.seed * 20))), m.seed * 9 + t, m.seed); b.actor.style(this.emberC, a * 0.35, 1); b.actor.glow(m.x, m.y, 16); }
  }

  shadow(b, x, y, r, a = 0.5) {
    const e = this.w.ember, dx = x - e.x, dy = y - e.y, d = Math.hypot(dx, dy) || 1, k = Math.min(26, 5 + d * 0.05);
    b.style(BLACK, a); b.quad(KIND.GLOW, x + (dx / d) * k, y + (dy / d) * k, r * 1.5, r * 1.15, Math.atan2(dy, dx));
  }

  foes(b, w, t) {
    const A = b.actor;
    for (const f of w.foes) {
      const vis = this.seen(f.x, f.y);
      if (f.kind === 'moth') this.moth(A, f, t);
      else if (f.kind === 'blot') this.blot(A, f, t, w);
      else if (f.kind === 'fish') this.fish(A, f, t);
      else if (f.kind === 'spatter') { this.shadow(A, f.x, f.y, 13, 0.5); A.style(this.pal.ink, 1, 0, 0, 1.4); A.quad(KIND.BLOB, f.x, f.y, 17, 17, 0, f.seed); A.style([0.6, 0.66, 0.85], 0.5, 0.6); A.ring(f.x, f.y, 12, 1.6); }
      else if (f.kind === 'worm') this.worm(A, f, t);
      else if (f.kind === 'eclipse') this.eclipse(b, f, t, w);
      if (vis < 1 && f.kind === 'moth') { A.style([0.95, 0.85, 0.6], (1 - vis) * 0.9, 1); A.disc(f.x + 4, f.y - 3, 2); A.disc(f.x - 4, f.y - 3, 2); }
    }
  }

  moth(b, f, t) {
    const c = Math.cos(f.face), s = Math.sin(f.face), flap = 0.35 + 0.65 * Math.abs(Math.sin(t * 15 + f.seed * 40)), K = 1.18;
    this.shadow(b, f.x, f.y, 30, 0.5);
    const at = (u, v) => [f.x + (c * u - s * v) * K, f.y + (s * u + c * v) * K];
    for (const m of [-1, 1]) {
      const W = (u, v) => at(u, v * m * flap);
      b.style([0.50, 0.40, 0.27], 1, 0, 1); b.fan([W(-1, 3), W(-9, 13), W(-19, 20), W(-25, 15), W(-20, 6), W(-9, 2)]);
      b.style([0.78, 0.68, 0.50], 1, 0, 1); b.fan([W(5, 2), W(13, 15), W(14, 29), W(5, 32), W(-6, 24), W(-9, 11), W(-4, 3)]);
      b.style([0.26, 0.17, 0.11], 1, 0, 1); b.path([W(9, 8), W(6, 18), W(-3, 24)], 1.7); b.path([W(3, 5), W(0, 14), W(-6, 18)], 1.3); b.path([W(-6, 6), W(-13, 12), W(-20, 14)], 1.3);
      const e = W(5, 22); b.style([0.16, 0.09, 0.07], 1, 0, 1); b.disc(e[0], e[1], 4.4); b.style([0.95, 0.80, 0.45], 1, 0, 1); b.disc(e[0], e[1], 2);
      b.style([0.85, 0.78, 0.62], 1, 0, 1); b.path([at(11, 1.5 * m), at(19, 6 * m), at(23, 12 * m)], 1.4);
    }
    const h = at(9, 0), k = at(-6, 0);
    b.style([0.36, 0.27, 0.19], 1, 0, 1); b.oval(k[0], k[1], 14 * K, 4.8 * K, f.face); b.style([0.66, 0.55, 0.40], 1, 0, 1); b.oval(...at(3, 0), 7.5 * K, 6 * K, f.face); b.style([0.30, 0.21, 0.15], 1, 0, 1); b.disc(h[0], h[1], 4.4);
  }

  blot(b, f, t, w) {
    const v = Math.hypot(f.vx, f.vy), a = Math.atan2(f.vy, f.vx), st = Math.min(0.35, v / 260), eat = f.state === 'douse';
    this.shadow(b, f.x, f.y, 34, 0.55);
    b.style(this.pal.ink, 1, 0, 0, 1.5); b.quad(KIND.BLOB, f.x, f.y, 37 * (1 + st) * (eat ? 1.2 : 1), 37 * (1 - st * 0.6) * (eat ? 1.2 : 1), a, f.seed);
    for (let i = 0; i < 3; i++) { const q = f.seed * 20 + i * 2.1 + t * 0.4; b.disc(f.x - Math.cos(a) * (24 + i * 9) + Math.cos(q) * 6, f.y - Math.sin(a) * (24 + i * 9) + Math.sin(q) * 6, 5 - i * 1.3); }
    // Two small eyes, looking at whatever it means to put out.
    const g = eat ? w.ember : { x: f.x + f.vx, y: f.y + f.vy }, la = Math.atan2(g.y - f.y, g.x - f.x), blink = Math.sin(t * 0.9 + f.seed * 30) > 0.985 ? 0.12 : 1;
    for (const m of [-1, 1]) { const ex = f.x + m * 8 + Math.cos(la) * 5, ey = f.y - 4 + Math.sin(la) * 5; b.style([0.92, 0.90, 0.80], 1); b.oval(ex, ey, 5, 5.6 * blink); b.style(BLACK, 1); b.disc(ex + Math.cos(la) * 1.7, ey + Math.sin(la) * 1.7, 2.1 * blink); }
  }

  fish(b, f, t) {
    const n = 9; let x = f.x, y = f.y, a = f.face;
    this.shadow(b, f.x - Math.cos(a) * 14, f.y - Math.sin(a) * 14, 24, 0.45);
    for (const m of [-1, 1]) { b.style([0.70, 0.74, 0.80], 0.9, 0, 1); const q = a + m * (0.45 + 0.15 * Math.sin(t * 11)); b.line(x, y, x + Math.cos(q) * 21, y + Math.sin(q) * 21, 1.5, 0.5); }
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), r = 8.2 * Math.sin(Math.PI * (0.22 + u * 0.72)) ** 0.8, sh = 0.62 + 0.38 * Math.sin(t * 9 - i * 0.9);
      if (i % 2 === 0) for (const m of [-1, 1]) { const q = a + m * (1.7 + 0.3 * Math.sin(t * 24 + i)); b.style([0.45, 0.48, 0.55], 0.9, 0, 1); b.line(x, y, x + Math.cos(q) * (r + 6), y + Math.sin(q) * (r + 6), 1.2, 0.4); }
      b.style([0.66 * sh, 0.71 * sh, 0.80 * sh], 1, 0, 0.9, 1.35); b.oval(x, y, 6.2, r, a);
      x -= Math.cos(a) * 5.4; y -= Math.sin(a) * 5.4; a += Math.sin(t * 13 - i * 0.8) * 0.11;
    }
    for (const m of [-1, 0, 1]) { b.style([0.66, 0.70, 0.78], 0.9, 0, 1); const q = a + Math.PI + m * 0.4; b.line(x, y, x + Math.cos(q) * 17, y + Math.sin(q) * 17, 1.4, 0.3); }
  }

  worm(b, f, t) {
    const S = f.segs;
    for (let i = S.length - 1; i >= 0; i--) { const s = S[i]; if (!s.under) this.shadow(b, s.x, s.y, 36, 0.42); }
    for (let i = S.length - 1; i >= 0; i--) {
      const s = S[i]; if (s.under) continue;
      const p = S[i - 1] || { x: f.x + Math.cos(f.face), y: f.y + Math.sin(f.face) }, a = Math.atan2(p.y - s.y, p.x - s.x), u = i / Math.max(1, S.length - 1), r = (i ? 23 - 8 * u * u : 25) * (1 + 0.06 * Math.sin(t * 8 - i * 0.9)), fl = f.flash;
      b.style([0.42, 0.23, 0.15], 1, 0, 1); b.oval(s.x, s.y, 20, r, a);
      b.style(mix([0.86, 0.66, 0.46], [1, 0.9, 0.5], fl), 1, 0, 1); b.oval(s.x + Math.cos(a) * 2, s.y + Math.sin(a) * 2, 17, r - 2.5, a);
      b.style([1, 0.86, 0.68], 0.65, 0, 1); b.oval(s.x + Math.cos(a) * 3 - Math.sin(a) * -r * 0.3, s.y + Math.sin(a) * 3 - Math.cos(a) * r * 0.3, 8, r * 0.36, a);
      b.style([0.45, 0.24, 0.14], 0.8, 0, 1); b.arc(s.x - Math.cos(a) * 9, s.y - Math.sin(a) * 9, r * 0.86, a - 1.2, a + 1.2, 1.7, 8);
      if (i === 0) {
        b.style([0.34, 0.13, 0.08], 1, 0, 1); b.oval(s.x + Math.cos(a) * 11, s.y + Math.sin(a) * 11, 15, 18, a);
        const g = 0.45 + 0.35 * Math.sin(t * 11);
        for (const m of [-1, 1]) { const q = a + m * g; b.style([0.13, 0.05, 0.03], 1); b.line(s.x + Math.cos(a) * 20, s.y + Math.sin(a) * 20, s.x + Math.cos(a) * 20 + Math.cos(q) * 17, s.y + Math.sin(a) * 20 + Math.sin(q) * 17, 6.5, 1);
          const ex = s.x + Math.cos(a + m * 0.75) * 17, ey = s.y + Math.sin(a + m * 0.75) * 17; b.style([0.98, 0.93, 0.78], 1); b.disc(ex, ey, 4.6); b.style(BLACK, 1); b.disc(ex + Math.cos(a) * 1.5, ey + Math.sin(a) * 1.5, 2.3);
          // Reading spectacles. It is, after all, a bookworm.
          b.style(this.gold, 1, 0, 0.6, 1.3); b.ring(ex, ey, 7.6, 1.7); }
        b.line(s.x + Math.cos(a + 0.35) * 17, s.y + Math.sin(a + 0.35) * 17, s.x + Math.cos(a - 0.35) * 17, s.y + Math.sin(a - 0.35) * 17, 1.7);
      }
    }
  }

  eclipse(L, f, t, w) {
    const b = L.actor, R = f.r, open = f.open, x = f.x, y = f.y;
    b.style(BLACK, 0.8); b.glow(x, y, R * 2.5);
    for (const r of f.rays) {
      const k = Math.min(1, r.t / 1.15), c = Math.cos(r.a), s = Math.sin(r.a);
      if (!r.done) { b.style([1, 0.25, 0.12], 0.35 + 0.35 * Math.sin(t * 24), 0.5); for (let d = R; d < 1500; d += 34) { if (!w.inside(x + c * d, y + s * d)) break; b.line(x + c * d, y + s * d, x + c * (d + 17), y + s * (d + 17), 2 + 5 * k); } }
    }
    // Tendrils, then the body, then the thing inside it.
    for (let i = 0; i < 13; i++) {
      const a0 = (i / 13) * TAU + Math.sin(t * 0.5 + i) * 0.2, l = R * (0.72 + 0.26 * Math.sin(t * 1.3 + i * 2.1)) * (1.2 - open * 0.45), pts = [];
      for (let k = 0; k <= 7; k++) { const u = k / 7, a = a0 + Math.sin(t * 1.7 + i + u * 3) * 0.32 * u; pts.push({ x: x + Math.cos(a) * (R * 0.78 + l * u), y: y + Math.sin(a) * (R * 0.78 + l * u) }); }
      b.style(this.pal.ink, 1); ribbon(b, pts, KIND.LINE, k => lerp(R * 0.15, 0.8, (k / 7) ** 0.7), () => [this.pal.ink[0], this.pal.ink[1], this.pal.ink[2], 1]);
    }
    b.style(this.pal.ink, 1, 0, 0, 1.4); b.quad(KIND.BLOB, x, y, R * 1.40, R * 1.40, t * 0.1, 2 + f.seed);
    if (f.flash > 0) { b.style(this.emberC, f.flash * 0.9, 1); b.glow(x, y, R * 1.9); }
    const ew = R * 0.66, eh = R * 0.50 * open + 1.5, la = f.face, lx = Math.cos(la) * R * 0.13, ly = Math.sin(la) * R * 0.10;
    const lid = []; for (let i = 0; i <= 28; i++) { const a = (i / 28) * TAU; lid.push([x + Math.cos(a) * ew, y + Math.sin(a) * eh * (0.55 + 0.45 * Math.abs(Math.sin(a)))]); }
    if (open > 0.04) {
      b.style([0.96, 0.90, 0.74], 1, 0, 0, 0.95); b.fan([[x, y], ...lid]);
      const ir = Math.min(R * 0.34, eh * 0.96);
      b.style(this.gold, 1, 0, 0, 1.2); b.disc(x + lx, y + ly, ir); b.style([0.32, 0.10, 0.02], 1);
      for (let i = 0; i < 26; i++) { const a = (i / 26) * TAU + 0.05 * Math.sin(t * 2 + i); b.line(x + lx + Math.cos(a) * ir * 0.45, y + ly + Math.sin(a) * ir * 0.45, x + lx + Math.cos(a) * ir * 0.94, y + ly + Math.sin(a) * ir * 0.94, 2.4, 0.8); }
      b.ring(x + lx, y + ly, ir, 3); b.style(BLACK, 1); b.disc(x + lx, y + ly, ir * (0.46 + 0.05 * Math.sin(t * 3)));
      b.style([1, 1, 1], 0.95, 0.5); b.disc(x + lx - ir * 0.30, y + ly - ir * 0.34, ir * 0.13); L.light.style(this.emberC, 1, 1, 0, 0.6 * open); L.light.glow(x, y, R * 3.4);
    }
    b.style([0.42, 0.40, 0.52], 0.9); b.path(lid, 3.2);
    for (let i = 0; i < f.full; i++) { const a = -Math.PI / 2 + (i - (f.full - 1) / 2) * 0.17, q = R + 30; b.style(i < f.hp ? [0.75, 0.13, 0.08] : [0.2, 0.18, 0.2], 1, 0, 0, i < f.hp ? 1.5 : 1); b.disc(x + Math.cos(a) * q, y + Math.sin(a) * q, 5); }
  }

  wind(b, w, t) {
    const g = w.wind.gust, a = Math.atan2(w.wind.y, w.wind.x), c = Math.cos(a), s = Math.sin(a), f = w.frame, W = f.x1 - f.x0, H = f.y1 - f.y0;
    for (let i = 0; i < 26; i++) {
      const h = (i * 0.618) % 1, k = (i * 0.377 + t * (0.22 + h * 0.2)) % 1, u = (k - 0.5) * W * 1.2, v = (h - 0.5) * H * 1.3, x = w.w / 2 + c * u - s * v, y = w.h / 2 + s * u + c * v;
      if (!w.inside(x, y, 60)) continue;
      const pts = []; for (let j = 0; j < 9; j++) { const q = j * 17, o = Math.sin(j * 0.7 + t * 3 + i) * 7; pts.push({ x: x + c * q - s * o, y: y + s * q + c * o }); }
      b.actor.style(this.pal.line, 1, 0.5); ribbon(b.actor, pts, KIND.LINE, j => 1.6 * Math.sin((j / 8) * Math.PI), () => [this.pal.line[0], this.pal.line[1], this.pal.line[2], g * 0.8 * Math.sin(k * Math.PI)]);
    }
  }
}
