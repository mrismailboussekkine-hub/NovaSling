// Particles and short-lived marks. Pure decoration: a fixed pool, no garbage.
import { TAU } from '../core/math.js';
import { KIND } from './batch.js';

const MAX = 1400;
const T = { SPARK: 0, LEAF: 1, INK: 2, ASH: 3, MOTE: 4 };

export class Fx {
  constructor() {
    this.p = Array.from({ length: MAX }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, t: 0, life: 1, size: 1, kind: 0, c: null, seed: 0, drag: 1, curl: 0 }));
    this.at = 0; this.rings = []; this.shocks = []; this.density = 1; this.live = 0;
  }
  clear() { for (const p of this.p) p.on = false; this.rings.length = 0; this.shocks.length = 0; }
  add(kind, x, y, vx, vy, life, size, c, drag = 2, curl = 0) {
    const p = this.p[this.at]; this.at = (this.at + 1) % MAX;
    p.on = true; p.kind = kind; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.t = 0; p.life = life; p.size = size; p.c = c; p.seed = Math.random(); p.drag = drag; p.curl = curl;
  }
  many(n, fn) { n = n * this.density; n = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); for (let i = 0; i < n; i++) fn(i); }

  sparks(x, y, n, c, speed = 260, dir = null, spread = TAU) { this.many(n, () => { const a = (dir ?? 0) + (Math.random() - 0.5) * spread, s = speed * (0.25 + Math.random() * 0.75); this.add(T.SPARK, x, y, Math.cos(a) * s, Math.sin(a) * s, 0.25 + Math.random() * 0.55, 1.6 + Math.random() * 2.2, c, 3.2); }); }
  leaf(x, y, n, c, speed = 170) { this.many(n, () => { const a = Math.random() * TAU, s = speed * Math.random(); this.add(T.LEAF, x, y, Math.cos(a) * s, Math.sin(a) * s, 0.9 + Math.random() * 1.5, 3 + Math.random() * 6, c, 1.9, (Math.random() - 0.5) * 5); }); }
  ink(x, y, n, c, speed = 230) { this.many(n, () => { const a = Math.random() * TAU, s = speed * (0.2 + Math.random() * 0.8); this.add(T.INK, x, y, Math.cos(a) * s, Math.sin(a) * s, 0.35 + Math.random() * 0.5, 3 + Math.random() * 7, c, 4.5); }); }
  ash(x, y, n, c) { this.many(n, () => this.add(T.ASH, x + (Math.random() - 0.5) * 14, y + (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 34, -14 - Math.random() * 34, 0.8 + Math.random() * 1.3, 1.4 + Math.random() * 2.2, c, 0.8, (Math.random() - 0.5) * 3)); }
  /** Leaf torn along the edge of a closed loop. */
  edgeLeaf(poly, n, c) { this.many(n, () => { const i = Math.floor(Math.random() * (poly.length / 2)) * 2, a = Math.random() * TAU, s = 20 + Math.random() * 90; this.add(T.LEAF, poly[i], poly[i + 1], Math.cos(a) * s, Math.sin(a) * s, 0.8 + Math.random() * 1.6, 3 + Math.random() * 5, c, 1.6, (Math.random() - 0.5) * 5); }); }
  ring(x, y, r, c, life = 0.6, w = 5) { this.rings.push({ x, y, r, c, t: 0, life, w }); if (this.rings.length > 40) this.rings.shift(); }
  shock(x, y, force = 22, reach = 520, life = 0.7) { this.shocks.unshift({ x, y, r: 0, force: 0, t: 0, f0: force, reach, life }); this.shocks.length = Math.min(this.shocks.length, 2); }

  step(dt) {
    this.live = 0;
    for (const p of this.p) {
      if (!p.on) continue;
      p.t += dt;
      if (p.t >= p.life) { p.on = false; continue; }
      this.live++;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vy *= k;
      if (p.curl) { const a = p.curl * dt, c = Math.cos(a), s = Math.sin(a), vx = p.vx * c - p.vy * s; p.vy = p.vx * s + p.vy * c; p.vx = vx; }
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    for (const r of this.rings) r.t += dt;
    if (this.rings.length && this.rings.some(r => r.t >= r.life)) this.rings = this.rings.filter(r => r.t < r.life);
    for (const s of this.shocks) { s.t += dt; const k = Math.min(1, s.t / s.life); s.r = s.reach * (1 - (1 - k) ** 2.2); s.force = s.f0 * (1 - k) ** 1.6; }
    this.shocks = this.shocks.filter(s => s.t < s.life);
  }

  draw(b) {
    for (const r of this.rings) { const k = r.t / r.life; b.style(r.c, (1 - k) ** 1.5, 1, 0, 1.3); b.ring(r.x, r.y, r.r * (1 - (1 - k) ** 3), r.w * (1 - k * 0.7) + 0.6); }
    for (const p of this.p) {
      if (!p.on) continue;
      const k = p.t / p.life, f = 1 - k;
      if (p.kind === T.SPARK) { b.style(p.c, f, 1, 0, 2.2); b.line(p.x, p.y, p.x - p.vx * 0.045, p.y - p.vy * 0.045, p.size * f + 0.5, 0.2); }
      else if (p.kind === T.LEAF) { b.style(p.c, Math.min(1, f * 2.5), 0, 0.7, 1.25); const flip = Math.abs(Math.cos(p.t * (5 + p.seed * 6) + p.seed * 9)); b.quad(KIND.LEAF, p.x, p.y, p.size, p.size * (0.22 + 0.78 * flip), p.seed * TAU + p.t * 2, p.seed); }
      else if (p.kind === T.INK) { b.style(p.c, Math.min(1, f * 3), 0); const s = p.size * (0.4 + 0.6 * f); b.oval(p.x, p.y, s * 1.4, s, Math.atan2(p.vy, p.vx)); }
      else { b.style(p.c, f * 0.8, p.kind === T.ASH ? 0.85 : 1, 0, 1.4 * f + 0.2); b.quad(KIND.DISC, p.x, p.y, p.size, p.size * 0.8, p.seed * 9, p.size); }
    }
  }
}
