// Small, allocation-light maths shared by the simulation and the renderer.

export const TAU = Math.PI * 2;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Frame-rate independent approach: moves `a` towards `b`, `rate` is per second. */
export const damp = (a, b, rate, dt) => b + (a - b) * Math.exp(-rate * dt);
export const wrapAngle = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
export const finite = (v, fallback) => (Number.isFinite(v) ? v : fallback);

export const ease = {
  outCubic: t => 1 - (1 - t) ** 3,
  inCubic: t => t * t * t,
  inOut: t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outBack: t => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
  outExpo: t => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
};

/** Mulberry32. One seed gives one sequence on every platform. */
export function makeRng(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (a, b) => a + next() * (b - a);
  next.int = (a, b) => Math.floor(a + next() * (b - a + 1));
  next.pick = list => list[Math.floor(next() * list.length)];
  next.shuffle = list => {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  };
  return next;
}

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Parameter t along AB where it crosses CD, or -1. */
export function segmentHit(ax, ay, bx, by, cx, cy, dx, dy) {
  const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return -1;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
}

export function pointSegDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1) : 0;
  const x = ax + dx * t - px, y = ay + dy * t - py;
  return x * x + y * y;
}

/** Signed area of a flat [x,y,x,y…] polygon. */
export function polyArea(p) {
  let a = 0;
  for (let i = 0, n = p.length, j = n - 2; i < n; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
  return a / 2;
}

export function pointInPoly(p, x, y) {
  let inside = false;
  for (let i = 0, n = p.length, j = n - 2; i < n; j = i, i += 2) {
    const yi = p[i + 1], yj = p[j + 1];
    if (yi > y !== yj > y && x < ((p[j] - p[i]) * (y - yi)) / (yj - yi) + p[i]) inside = !inside;
  }
  return inside;
}

/** Ear clipping for simple polygons. Always terminates, even on degenerate input. */
export function triangulate(p) {
  const n = p.length / 2, out = [];
  if (n < 3) return out;
  const idx = [];
  if (polyArea(p) > 0) for (let i = 0; i < n; i++) idx.push(i);
  else for (let i = n - 1; i >= 0; i--) idx.push(i);
  let guard = n * 2, i = 0;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const m = idx.length, a = idx[(i + k + m - 1) % m], b = idx[(i + k) % m], c = idx[(i + k + 1) % m];
      const ax = p[a * 2], ay = p[a * 2 + 1], bx = p[b * 2], by = p[b * 2 + 1], cx = p[c * 2], cy = p[c * 2 + 1];
      const cross = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (cross < 0) continue;
      let ear = true;
      if (cross > 1e-9) {
        for (let q = 0; q < m; q++) {
          const v = idx[q];
          if (v === a || v === b || v === c) continue;
          const x = p[v * 2], y = p[v * 2 + 1];
          if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) > 0 && (cx - bx) * (y - by) - (cy - by) * (x - bx) > 0 && (ax - cx) * (y - cy) - (ay - cy) * (x - cx) > 0) { ear = false; break; }
        }
      }
      if (!ear) continue;
      out.push(a, b, c);
      const at = (i + k) % m;
      idx.splice(at, 1);
      i = at % idx.length;
      clipped = true;
      break;
    }
    if (!clipped) { out.push(idx[0], idx[1], idx[2]); idx.splice(1, 1); i = 0; }
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}

/** Catmull-Rom through [x, y, …extra] points. */
export function spline(pts, closed = false, steps = 8) {
  const n = pts.length, out = [];
  if (n < 3) return pts.map(p => p.slice());
  const at = i => (closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)]);
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      out.push(b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3)));
    }
  }
  if (!closed) out.push(pts[n - 1].slice());
  return out;
}
