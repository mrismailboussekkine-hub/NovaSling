// Copperplate line art for the page: neatline, graticule, ecliptic, stipple.
// Built once per plate as two static meshes, one in pigment and one in leaf.
import { TAU, makeRng, clamp } from '../core/math.js';

class Lines {
  constructor() { this.d = []; }
  seg(x0, y0, x1, y1, w, a = 1) {
    const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy);
    if (l < 0.01) return;
    const nx = -dy / l, ny = dx / l, h = w / 2;
    this.d.push(x0, y0, nx, ny, h, a, 1, x0, y0, -nx, -ny, h, a, -1, x1, y1, nx, ny, h, a, 1, x1, y1, nx, ny, h, a, 1, x0, y0, -nx, -ny, h, a, -1, x1, y1, -nx, -ny, h, a, -1);
  }
  poly(pts, w, a, closed) { for (let i = 1; i < pts.length; i++) this.seg(...pts[i - 1], ...pts[i], w, a); if (closed) this.seg(...pts[pts.length - 1], ...pts[0], w, a); }
  rect(x0, y0, x1, y1, w, a) { this.poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], w, a, true); }
  circle(x, y, r, w, a, n = 48) { this.poly(Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * TAU) * r, y + Math.sin((i / n) * TAU) * r]), w, a, true); }
  dot(x, y, s, a) { this.seg(x - s / 2, y, x + s / 2, y, s, a); }
}

/** An arc clipped to the frame, optionally dashed or ticked. */
function clippedArc(L, f, cx, cy, r, w, a, { dash = 0, tick = 0, out = null } = {}) {
  const step = clamp(14 / r, 0.002, 0.12), n = Math.ceil(TAU / step);
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * TAU, p = [cx + Math.cos(t) * r, cy + Math.sin(t) * r], ok = p[0] > f.x0 && p[0] < f.x1 && p[1] > f.y0 && p[1] < f.y1;
    if (ok && prev && !(dash && Math.floor(i / dash) % 2)) L.seg(prev[0], prev[1], p[0], p[1], w, a);
    if (ok && tick && i % tick === 0) L.seg(p[0], p[1], p[0] + Math.cos(t) * 10, p[1] + Math.sin(t) * 10, w, a);
    if (ok && out) out.push(p);
    prev = ok ? p : null;
  }
}

export function buildChart(plate, title) {
  const ink = new Lines(), leaf = new Lines(), labels = [], rng = makeRng((plate.seed || 7) * 31 + 5);
  const W = plate.w, H = plate.h, m = 92, f = { x0: m, y0: m, x1: W - m, y1: H - m };

  // Neatline: a ruled scale with alternating leaf blocks.
  leaf.rect(f.x0, f.y0, f.x1, f.y1, 3.2, 1); ink.rect(f.x0 + 7, f.y0 + 7, f.x1 - 7, f.y1 - 7, 1, 0.75);
  ink.rect(f.x0 - 15, f.y0 - 15, f.x1 + 15, f.y1 + 15, 1.1, 0.9); leaf.rect(f.x0 - 22, f.y0 - 22, f.x1 + 22, f.y1 + 22, 1.8, 0.95);
  const cols = Math.round((f.x1 - f.x0) / 32), rows = Math.round((f.y1 - f.y0) / 32);
  for (let i = 0; i < cols; i++) {
    const x = f.x0 + ((f.x1 - f.x0) * i) / cols, x2 = f.x0 + ((f.x1 - f.x0) * (i + 1)) / cols;
    for (const y of [f.y0 - 8, f.y1 + 8]) { if (i % 2) leaf.seg(x, y, x2, y, 7, 0.9); ink.seg(x, y - 7, x, y + 7, 1, 0.8); }
    if (i % 5 === 0 && i) for (const y of [f.y0 - 38, f.y1 + 38]) labels.push({ text: String((i * 6) % 360), x, y, h: 15, tone: 'ink', a: 0.75 });
  }
  for (let i = 0; i < rows; i++) {
    const y = f.y0 + ((f.y1 - f.y0) * i) / rows, y2 = f.y0 + ((f.y1 - f.y0) * (i + 1)) / rows;
    for (const x of [f.x0 - 8, f.x1 + 8]) { if (i % 2) leaf.seg(x, y, x, y2, 7, 0.9); ink.seg(x - 7, y, x + 7, y, 1, 0.8); }
    if (i % 5 === 0 && i) for (const x of [f.x0 - 38, f.x1 + 38]) labels.push({ text: String(Math.abs(90 - i * 5)), x, y, h: 15, tone: 'ink', a: 0.75 });
  }

  // Corner roses.
  for (const [x, y] of [[f.x0, f.y0], [f.x1, f.y0], [f.x0, f.y1], [f.x1, f.y1]]) {
    const sx = x < W / 2 ? 1 : -1, sy = y < H / 2 ? 1 : -1;
    for (const [r, w] of [[92, 1.5], [84, 0.8], [40, 1]]) { let p = null; for (let i = 0; i <= 16; i++) { const t = (i / 16) * Math.PI * 0.5, q = [x + sx * Math.cos(t) * r, y + sy * Math.sin(t) * r]; if (p) leaf.seg(...p, ...q, w, 0.85); p = q; } }
    for (let i = 0; i <= 12; i++) { const t = (i / 12) * Math.PI * 0.5, c = Math.cos(t) * sx, s = Math.sin(t) * sy, r0 = i % 3 ? 74 : 40; ink.seg(x + c * r0, y + s * r0, x + c * 84, y + s * 84, i % 3 ? 0.9 : 1.6, 0.9); }
  }

  // Graticule from a pole off the page, so meridians fan and parallels sweep.
  const px = W * rng.range(0.2, 0.8), py = rng() < 0.5 ? -H * rng.range(0.25, 0.5) : H * rng.range(1.25, 1.5);
  for (let r = 260; r < 3400; r += 210) clippedArc(ink, f, px, py, r, 0.9, 0.34);
  for (let i = 0; i < 48; i++) {
    const t = (i / 48) * TAU; let p = null;
    for (let r = 200; r < 3200; r += 40) { const q = [px + Math.cos(t) * r, py + Math.sin(t) * r], ok = q[0] > f.x0 && q[0] < f.x1 && q[1] > f.y0 && q[1] < f.y1; if (ok && p) ink.seg(...p, ...q, 0.9, i % 4 ? 0.2 : 0.38); p = ok ? q : null; }
  }
  // Ecliptic: a double gold line with degree ticks.
  const ex = W * rng.range(0.1, 0.9), ey = py < 0 ? H * 2.1 : -H * 1.1, er = Math.abs(ey - H / 2) + rng.range(-140, 140);
  clippedArc(leaf, f, ex, ey, er, 1.4, 0.6, { tick: 3 }); clippedArc(leaf, f, ex, ey, er + 16, 0.8, 0.5);
  clippedArc(ink, f, W * rng.range(0.3, 0.7), H * rng.range(0.35, 0.65), rng.range(420, 520), 1, 0.4, { dash: 2 });

  // The Milky Way as engraver's stipple, and a field of nameless stars.
  const a0 = rng.range(-0.5, 0.5), mx = W / 2, my = H * rng.range(0.35, 0.65);
  for (let i = 0; i < 1500; i++) {
    const u = rng.range(-1, 1) * W * 0.62, v = (rng() + rng() + rng() - 1.5) * 190 * (1 + 0.35 * Math.sin(u * 0.006)), x = mx + Math.cos(a0) * u - Math.sin(a0) * v, y = my + Math.sin(a0) * u + Math.cos(a0) * v;
    if (x > f.x0 + 12 && x < f.x1 - 12 && y > f.y0 + 12 && y < f.y1 - 12) ink.dot(x, y, rng.range(1.3, 2.7), rng.range(0.25, 0.7));
  }
  for (let i = 0; i < 170; i++) {
    const x = rng.range(f.x0 + 20, f.x1 - 20), y = rng.range(f.y0 + 20, f.y1 - 20), s = rng.range(2.5, 7), n = rng() < 0.6 ? 2 : 3, t = rng() * Math.PI;
    for (let k = 0; k < n; k++) { const q = t + (k / n) * Math.PI; ink.seg(x - Math.cos(q) * s, y - Math.sin(q) * s, x + Math.cos(q) * s, y + Math.sin(q) * s, 1.1, 0.62); }
    if (s > 6) ink.circle(x, y, s * 1.9, 0.7, 0.4, 16);
  }
  // Phases of the moon along the head of the sheet.
  for (let i = -3; i <= 3; i++) {
    const x = W / 2 + i * 58, y = 40, r = i ? 10 : 14; leaf.circle(x, y, r, 1.3, 0.9, 24);
    for (let s = -r + 2; s < r; s += 2.6) { const h = Math.sqrt(r * r - s * s), k = i / 3; const l = k <= 0 ? -h : h - 2 * h * (1 - k), q = k <= 0 ? h - 2 * h * -k : h; if (q - l > 1) leaf.seg(x + l, y + s, x + q, y + s, 1.5, 0.8); }
  }
  if (title) labels.push({ text: title, x: W / 2, y: H - 34, h: 30, tone: 'leaf', a: 1 });
  return { ink: new Float32Array(ink.d), leaf: new Float32Array(leaf.d), labels };
}
