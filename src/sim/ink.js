// Living ink. A coarse reaction-diffusion field that the rules read and the
// renderer turns into crisp, bleeding edges. One cell is CELL plate units.
import { clamp } from '../core/math.js';

export const CELL = 14;
const STEP = 1 / 30;

export class Ink {
  constructor(w, h, rng) {
    this.w = w; this.h = h;
    this.gw = Math.ceil(w / CELL) + 1;
    this.gh = Math.ceil(h / CELL) + 1;
    const n = this.gw * this.gh;
    this.a = new Float32Array(n);
    this.next = new Float32Array(n);
    this.heat = new Float32Array(n);
    this.burnAt = new Float32Array(n);
    this.soil = new Float32Array(n);
    /** RGBA texture mirror: ink, heat, unused, unused. */
    this.pixels = new Uint8Array(n * 4);
    this.time = 0;
    this.acc = 0;
    this.version = 0;
    this.active = false;
    this.wells = [];
    this.seedSoil(rng);
  }

  /** Paper is uneven: ink runs along some fibres and stalls at others. */
  seedSoil(rng) {
    const { gw, gh, soil } = this, size = 9;
    const cols = Math.ceil(gw / size) + 2, rows = Math.ceil(gh / size) + 2;
    const g = Array.from({ length: cols * rows }, () => rng());
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const fx = x / size, fy = y / size, ix = Math.floor(fx), iy = Math.floor(fy);
      let u = fx - ix, v = fy - iy;
      u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      const q = iy * cols + ix;
      soil[y * gw + x] = 0.35 + 1.3 * ((g[q] * (1 - u) + g[q + 1] * u) * (1 - v) + (g[q + cols] * (1 - u) + g[q + cols + 1] * u) * v);
    }
  }

  /** A well feeds ink only within its leash, and the ink breathes: it creeps out
      to the leash, then draws back to the pool. A drowned star always surfaces
      again, so no plate can be lost to flooding. */
  addWell(x, y, r, pool, leash = 330) {
    const far = new Float32Array(this.a.length);
    for (let j = 0, i = 0; j < this.gh; j++) for (let k = 0; k < this.gw; k++, i++) far[i] = Math.hypot(k * CELL - x, j * CELL - y) - (this.soil[i] - 1) * 130;
    const w = { x, y, r, flow: 1, far, pool, reach: pool, leash, dir: 1 };
    this.wells.push(w);
    this.spill(x, y, pool, 1);
    return w;
  }

  at(x, y) {
    const fx = clamp(x / CELL, 0, this.gw - 1.001), fy = clamp(y / CELL, 0, this.gh - 1.001);
    const ix = fx | 0, iy = fy | 0, u = fx - ix, v = fy - iy, i = iy * this.gw + ix, a = this.a;
    return (a[i] * (1 - u) + a[i + 1] * u) * (1 - v) + (a[i + this.gw] * (1 - u) + a[i + this.gw + 1] * u) * v;
  }

  each(x, y, r, fn) {
    const x0 = Math.max(0, Math.floor((x - r) / CELL)), x1 = Math.min(this.gw - 1, Math.ceil((x + r) / CELL));
    const y0 = Math.max(0, Math.floor((y - r) / CELL)), y1 = Math.min(this.gh - 1, Math.ceil((y + r) / CELL));
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const d = Math.hypot(i * CELL - x, j * CELL - y);
      if (d <= r) fn(j * this.gw + i, d / r);
    }
  }

  /** Lay ink down. `amount` near 1 is a real spill; small amounts dry up. */
  spill(x, y, r, amount = 1) {
    this.active = true;
    this.each(x, y, r, (i, d) => { this.a[i] = Math.max(this.a[i], amount * clamp(1.6 - 1.6 * d, 0, 1)); });
  }

  burnDisc(x, y, r) {
    let burned = 0;
    this.each(x, y, r, (i, d) => {
      if (this.a[i] > 0.3) { burned++; this.heat[i] = 1; }
      this.a[i] *= d < 0.75 ? 0 : 0.35;
      this.burnAt[i] = 0;
    });
    return burned;
  }

  /** Burn everything inside a loop, sweeping outwards from where it closed. */
  burnPoly(poly, ox, oy, speed = 1900) {
    let y0 = Infinity, y1 = -Infinity, inked = 0, cells = 0;
    for (let i = 1; i < poly.length; i += 2) { y0 = Math.min(y0, poly[i]); y1 = Math.max(y1, poly[i]); }
    const j0 = Math.max(0, Math.ceil(y0 / CELL)), j1 = Math.min(this.gh - 1, Math.floor(y1 / CELL)), xs = [];
    for (let j = j0; j <= j1; j++) {
      const y = j * CELL;
      xs.length = 0;
      for (let i = 0, n = poly.length, k = n - 2; i < n; k = i, i += 2) {
        const a = poly[i + 1], b = poly[k + 1];
        if (a > y !== b > y) xs.push(((poly[k] - poly[i]) * (y - a)) / (b - a) + poly[i]);
      }
      xs.sort((a, b) => a - b);
      for (let s = 0; s + 1 < xs.length; s += 2) {
        const i0 = Math.max(0, Math.ceil(xs[s] / CELL)), i1 = Math.min(this.gw - 1, Math.floor(xs[s + 1] / CELL));
        for (let i = i0; i <= i1; i++) {
          const q = j * this.gw + i;
          cells++;
          if (this.a[q] > 0.3) inked++;
          this.burnAt[q] = this.time + 0.02 + Math.hypot(i * CELL - ox, y - oy) / speed;
        }
      }
    }
    return cells ? inked / cells : 0;
  }

  step(dt, rate = 1) {
    this.acc = Math.min(this.acc + dt, STEP * 4);
    while (this.acc >= STEP) { this.acc -= STEP; this.tick(STEP, rate); }
  }

  tick(dt, rate) {
    this.time += dt;
    const { gw, gh, a, next, heat, burnAt, soil, pixels, wells, time } = this;
    for (const w of wells) if (w.flow > 0) this.each(w.x, w.y, w.r, i => { if (!burnAt[i]) a[i] = Math.min(1, a[i] + dt * 4 * w.flow); });
    const open = wells.filter(w => w.flow > 0), fed = open.length > 0;
    let ebb = false;
    for (const w of open) { w.reach += (w.dir > 0 ? 11 * rate : -30) * dt; if (w.reach >= w.leash) w.dir = -1; else if (w.reach <= w.pool) w.dir = 1; if (w.dir < 0) ebb = true; }
    const dry = ebb ? 0.82 : 0.62;
    // Near an open well ink creeps outwards. Cut off from one, it dries.
    const D = 2.6 * dt * rate, k = 7 * dt * rate, cool = Math.exp(-2.1 * dt);
    let live = fed;
    for (let y = 0; y < gh; y++) {
      const up = y ? -gw : 0, dn = y < gh - 1 ? gw : 0;
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x, v = a[i];
        let n = v;
        const l = x ? a[i - 1] : v, r = x < gw - 1 ? a[i + 1] : v, lap = l + r + a[i + up] + a[i + dn] - 4 * v;
        if (v > 0.002 || lap > 0.002) {
          let theta = dry;
          for (const w of open) if (w.far[i] < w.reach) { theta = 0.3; break; }
          n = v + D * soil[i] * lap + k * soil[i] * v * (1 - v) * (v - theta);
          n = n < 0.002 ? 0 : n > 1 ? 1 : n;
          live = true;
        }
        if (heat[i] > 0) { heat[i] = heat[i] < 0.01 ? 0 : heat[i] * cool; live = true; }
        if (burnAt[i] > 0) {
          live = true;
          if (time >= burnAt[i]) { heat[i] = Math.max(heat[i], n > 0.3 ? 1 : 0.22); n = 0; burnAt[i] = 0; }
        }
        next[i] = n;
        const p = i * 4;
        pixels[p] = n * 255; pixels[p + 1] = heat[i] * 255;
      }
    }
    this.a = next; this.next = a;
    if (live || this.active) this.version++;
    this.active = live;
  }

  coverage() {
    let s = 0;
    for (let i = 0; i < this.a.length; i++) if (this.a[i] > 0.5) s++;
    return s / this.a.length;
  }
}
