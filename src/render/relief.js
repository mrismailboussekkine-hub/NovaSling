// Turns flat silhouettes into height maps: each part is inflated from its own
// distance field, then stacked, so overlapping limbs read as carved relief.
// Output RGBA: height, engraved lines, silhouette, eye sockets.
import { TAU, spline } from '../core/math.js';

export const RELIEF_W = 768, RELIEF_H = 499;
const SX = RELIEF_W / 4, SY = RELIEF_H / 2.6;

function makeCanvas() {
  const c = document.createElement('canvas');
  c.width = RELIEF_W; c.height = RELIEF_H;
  const x = c.getContext('2d', { willReadFrequently: true });
  if (!x) throw new Error('2D canvas unavailable');
  return x;
}

/** Squared distance to the nearest empty pixel (Felzenszwalb), in place. */
function distances(mask, w, h) {
  const INF = 1e9, n = Math.max(w, h), f = new Float32Array(n), v = new Int32Array(n), z = new Float32Array(n + 1), out = new Float32Array(w * h);
  const pass = (len, get, set) => {
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 0; q < len; q++) f[q] = get(q);
    for (let q = 1; q < len; q++) {
      let s;
      do { const p = v[k]; s = (f[q] + q * q - f[p] - p * p) / (2 * q - 2 * p); } while (s <= z[k] && --k > -1);
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; const d = q - v[k]; set(q, d * d + f[v[k]]); }
  };
  for (let x = 0; x < w; x++) pass(h, y => (mask[y * w + x] ? 1e6 : 0), (y, d) => { out[y * w + x] = d; });
  for (let y = 0; y < h; y++) pass(w, x => out[y * w + x], (x, d) => { out[y * w + x] = d; });
  return out;
}

function stack(H, ctx, box, edge) {
  const x0 = Math.max(0, Math.floor(box[0])), y0 = Math.max(0, Math.floor(box[1])), x1 = Math.min(RELIEF_W, Math.ceil(box[2])), y1 = Math.min(RELIEF_H, Math.ceil(box[3]));
  const w = x1 - x0, h = y1 - y0;
  if (w < 2 || h < 2) return;
  const px = ctx.getImageData(x0, y0, w, h).data, mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = px[i * 4 + 3] > 127 ? 1 : 0;
  const d = distances(mask, w, h);
  let m = 1;
  for (let i = 0; i < d.length; i++) if (mask[i]) m = Math.max(m, d[i]);
  m = Math.sqrt(m);
  const tall = Math.min(1, 0.34 + m / 90);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!mask[i]) continue;
    const r = Math.sqrt(d[i]), t = Math.min(1, r / m), g = (y + y0) * RELIEF_W + x + x0;
    H[g] = H[g] * 0.42 + Math.sqrt(t * (2 - t)) * tall * 0.62 + 0.03;
    if (r < 2.1) edge[g] = Math.max(edge[g], 1 - Math.max(0, r - 1.1));
  }
}

function finish(H, edge, lines, sil, eyes) {
  const E = eyes?.getImageData(0, 0, RELIEF_W, RELIEF_H).data, out = new Uint8Array(RELIEF_W * RELIEF_H * 4), L = lines.getImageData(0, 0, RELIEF_W, RELIEF_H).data, S = sil.getImageData(0, 0, RELIEF_W, RELIEF_H).data;
  for (let i = 0; i < H.length; i++) {
    out[i * 4] = Math.min(255, H[i] * 255);
    out[i * 4 + 1] = Math.max(L[i * 4 + 3], Math.min(1, edge[i]) * 235);
    out[i * 4 + 2] = S[i * 4 + 3];
    out[i * 4 + 3] = E ? E[i * 4 + 3] : 0;
  }
  return out;
}

function drawPart(x, p) {
  const pts = spline(p.pts, !!p.blob, 9);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const grow = (q, r) => { x0 = Math.min(x0, q[0] - r); y0 = Math.min(y0, q[1] - r); x1 = Math.max(x1, q[0] + r); y1 = Math.max(y1, q[1] + r); };
  x.fillStyle = '#fff';
  if (p.blob) { x.beginPath(); pts.forEach(q => { x.lineTo(q[0], q[1]); grow(q, 0); }); x.fill(); }
  else {
    // Tapered limb: overlapping discs joined by quads.
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay, ar] = pts[i], r = Math.max(0.004, ar);
      x.beginPath(); x.arc(ax, ay, r, 0, TAU); x.fill(); grow(pts[i], r);
      if (!i) continue;
      const [bx, by, br] = pts[i - 1], l = Math.hypot(ax - bx, ay - by) || 1, nx = -(ay - by) / l, ny = (ax - bx) / l, s = Math.max(0.004, br);
      x.beginPath(); x.moveTo(ax + nx * r, ay + ny * r); x.lineTo(bx + nx * s, by + ny * s); x.lineTo(bx - nx * s, by - ny * s); x.lineTo(ax - nx * r, ay - ny * r); x.fill();
    }
  }
  return [(x0 + 2) * SX - 2, (y0 + 1.3) * SY - 2, (x1 + 2) * SX + 2, (y1 + 1.3) * SY + 2];
}
const space = x => { x.setTransform(SX, 0, 0, SY, RELIEF_W / 2, RELIEF_H / 2); };
const clear = x => { x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, RELIEF_W, RELIEF_H); };

let pads = null;
const getPads = () => (pads ||= [makeCanvas(), makeCanvas(), makeCanvas(), makeCanvas()]);

export function bakeCreature(c) {
  const [part, lines, sil, eyes] = getPads(), H = new Float32Array(RELIEF_W * RELIEF_H), edge = new Float32Array(H.length);
  clear(lines); clear(sil); clear(eyes); space(lines); space(sil); space(eyes); eyes.fillStyle = '#fff';
  for (const p of c.parts) { clear(part); space(part); const box = drawPart(part, p); drawPart(sil, p); stack(H, part, box, edge); }
  lines.strokeStyle = lines.fillStyle = '#fff'; lines.lineWidth = 0.013; lines.lineCap = lines.lineJoin = 'round';
  for (const l of c.lines) { lines.beginPath(); spline(l, false, 8).forEach(q => lines.lineTo(q[0], q[1])); lines.stroke(); }
  for (const [ex, ey, r0] of c.eyes) {
    const r = Math.max(r0, 0.03);
    eyes.beginPath(); eyes.arc(ex, ey, r * 1.12, 0, TAU); eyes.fill();
    lines.beginPath(); lines.arc(ex, ey, r * 1.2, 0, TAU); lines.stroke();
    lines.beginPath(); lines.arc(ex + r * 0.2, ey - r * 0.22, r * 0.42, 0, TAU); lines.fill();
  }
  return finish(H, edge, lines, sil, eyes);
}

/** The wordmark, cut letter by letter. `rows` lets it stack on tall screens. */
export function bakeWordmark(rows, family) {
  const [part, lines, sil] = getPads(), H = new Float32Array(RELIEF_W * RELIEF_H), edge = new Float32Array(H.length);
  clear(lines); clear(sil);
  const probe = part; probe.setTransform(1, 0, 0, 1, 0, 0); probe.font = `100px ${family}`;
  const track = 9, wide = Math.max(...rows.map(r => [...r].reduce((s, ch) => s + probe.measureText(ch).width + track, -track)));
  const size = Math.min((RELIEF_W * 0.96) / wide, (RELIEF_H * 0.92) / (rows.length * 92)) * 100, k = size / 100;
  rows.forEach((row, r) => {
    const total = [...row].reduce((s, ch) => s + probe.measureText(ch).width + track, -track) * k;
    let x = (RELIEF_W - total) / 2;
    const y = RELIEF_H / 2 + (r - (rows.length - 1) / 2) * 92 * k + 35 * k;
    for (const ch of row) {
      clear(part); part.font = sil.font = `${size}px ${family}`; part.fillStyle = sil.fillStyle = '#fff';
      const w = part.measureText(ch).width;
      part.fillText(ch, x, y); sil.fillText(ch, x, y);
      stack(H, part, [x - 6 * k, y - 80 * k, x + w + 6 * k, y + 24 * k], edge);
      part.font = `100px ${family}`;
      x += w + track * k;
    }
  });
  return { data: finish(H, edge, lines, sil), aspect: RELIEF_W / (rows.length * 92 * k) };
}
