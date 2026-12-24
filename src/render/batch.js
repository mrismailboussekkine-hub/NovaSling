// One dynamic triangle batcher for everything that moves. Shapes are chosen
// per vertex by `kind`, so a whole layer is a single draw call.
import { TAU } from '../core/math.js';

const F = 12, MAX = 42000;
export const KIND = { SOLID: 0, GLOW: 1, DISC: 2, RING: 3, FLARE: 4, TEXT: 5, LINE: 6, LEAF: 7, BLOB: 8, FLAME: 9 };

export class Batch {
  constructor(gl, max = MAX) {
    this.gl = gl; this.max = max; this.data = new Float32Array(max * F); this.n = 0;
    this.vao = gl.createVertexArray(); this.vbo = gl.createBuffer();
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    [[0, 4, 0], [1, 4, 16], [2, 4, 32]].forEach(([loc, size, off]) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, F * 4, off); });
    gl.bindVertexArray(null);
    this.kind = 0; this.p = 0; this.add = 0; this.lit = 0;
    this.r = 1; this.g = 1; this.b = 1; this.a = 1;
  }
  reset() { this.n = 0; return this; }
  /** Set how following shapes look. `add` 0 is opaque paint, 1 is pure light. */
  style(c, a = 1, add = 0, lit = 0, k = 1) { this.r = c[0] * k; this.g = c[1] * k; this.b = c[2] * k; this.a = a; this.add = add; this.lit = lit; return this; }
  v(x, y, u, w, kind, p, shade = 1) {
    if (this.n >= this.max) return;
    const d = this.data; let i = this.n++ * F;
    d[i++] = x; d[i++] = y; d[i++] = u; d[i++] = w;
    d[i++] = this.r * shade; d[i++] = this.g * shade; d[i++] = this.b * shade; d[i++] = this.a;
    d[i++] = kind; d[i++] = p; d[i++] = this.add; d[i] = this.lit;
  }
  tri(x0, y0, x1, y1, x2, y2, shade = 1) { this.v(x0, y0, 0, 0, 0, 0, shade); this.v(x1, y1, 0, 0, 0, 0, shade); this.v(x2, y2, 0, 0, 0, 0, shade); }
  quad(kind, x, y, rx, ry = rx, rot = 0, p = 0) {
    const c = Math.cos(rot), s = Math.sin(rot), ax = c * rx, ay = s * rx, bx = -s * ry, by = c * ry;
    const x0 = x - ax - bx, y0 = y - ay - by, x1 = x + ax - bx, y1 = y + ay - by, x2 = x + ax + bx, y2 = y + ay + by, x3 = x - ax + bx, y3 = y - ay + by;
    this.v(x0, y0, -1, -1, kind, p); this.v(x1, y1, 1, -1, kind, p); this.v(x2, y2, 1, 1, kind, p);
    this.v(x0, y0, -1, -1, kind, p); this.v(x2, y2, 1, 1, kind, p); this.v(x3, y3, -1, 1, kind, p);
  }
  glow(x, y, r) { this.quad(KIND.GLOW, x, y, r); }
  disc(x, y, r) { this.quad(KIND.DISC, x, y, r + 1, r + 1, 0, r); }
  oval(x, y, rx, ry, rot = 0) { this.quad(KIND.DISC, x, y, rx, ry, rot, Math.min(rx, ry)); }
  ring(x, y, r, w) { this.quad(KIND.RING, x, y, r + w, r + w, 0, w / (r + w)); }
  /** Straight stroke with soft edges; w0/w1 are full widths in world units. */
  line(x0, y0, x1, y1, w0, w1 = w0) {
    const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, px = -dy / l, py = dx / l, pad = this.pad || 0.7;
    const a = w0 / 2 + pad, b = w1 / 2 + pad;
    this.v(x0 + px * a, y0 + py * a, 0, 1, 6, a); this.v(x0 - px * a, y0 - py * a, 0, -1, 6, a); this.v(x1 + px * b, y1 + py * b, 1, 1, 6, b);
    this.v(x1 + px * b, y1 + py * b, 1, 1, 6, b); this.v(x0 - px * a, y0 - py * a, 0, -1, 6, a); this.v(x1 - px * b, y1 - py * b, 1, -1, 6, b);
  }
  path(pts, w, closed = false) { for (let i = 1; i < pts.length; i++) this.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], w); if (closed && pts.length > 2) { const a = pts[pts.length - 1], b = pts[0]; this.line(a[0], a[1], b[0], b[1], w); } }
  fan(pts, shade = 1) { for (let i = 2; i < pts.length; i++) this.tri(pts[0][0], pts[0][1], pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], shade); }
  arc(x, y, r, a0, a1, w, n = 24) { let px = x + Math.cos(a0) * r, py = y + Math.sin(a0) * r; for (let i = 1; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n, qx = x + Math.cos(a) * r, qy = y + Math.sin(a) * r; this.line(px, py, qx, qy, w); px = qx; py = qy; } }
  /** Compass-rose star: every ray has a lit and a shaded facet. */
  star(x, y, n, r1, r2, rot, light = 1, dark = 0.55) {
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * TAU, l = a - Math.PI / n, r = a + Math.PI / n, long = i % 2 ? r1 * 0.62 : r1;
      const tx = x + Math.cos(a) * long, ty = y + Math.sin(a) * long;
      this.tri(x, y, x + Math.cos(l) * r2, y + Math.sin(l) * r2, tx, ty, light);
      this.tri(x, y, tx, ty, x + Math.cos(r) * r2, y + Math.sin(r) * r2, dark);
    }
  }
  text(t, x, y, h, align = 0, rot = 0) {
    if (!t) return;
    const w = (h * t.w) / t.h, c = Math.cos(rot), s = Math.sin(rot), ox = -w * align;
    const pt = (dx, dy, u, v) => this.v(x + c * dx - s * dy, y + s * dx + c * dy, u, v, KIND.TEXT, 0);
    const a = [ox, -h / 2, t.u0, t.v0], b = [ox + w, -h / 2, t.u1, t.v0], d = [ox + w, h / 2, t.u1, t.v1], e = [ox, h / 2, t.u0, t.v1];
    pt(...a); pt(...b); pt(...d); pt(...a); pt(...d); pt(...e);
  }
  draw() {
    if (!this.n) return;
    const gl = this.gl;
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data.subarray(0, this.n * F));
    gl.drawArrays(gl.TRIANGLES, 0, this.n);
    gl.bindVertexArray(null);
  }
}
