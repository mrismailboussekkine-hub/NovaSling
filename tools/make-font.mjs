// Generates "Novasling Capitals": a flared, broad-nib capital face with small
// caps, built from pen strokes. Output is a TrueType font wrapped as WOFF.
// Run: node tools/make-font.mjs   (writes assets/novasling-capitals.woff)
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { spline } from '../src/core/math.js';

const CAP = 700, THICK = 92, THIN = 20, NIB = (18 * Math.PI) / 180;

// ── Stroke expansion ────────────────────────────────────────────────────────
const arc = (cx, cy, rx, ry, a0, a1, n = 26) => Array.from({ length: n + 1 }, (_, i) => { const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
const line = (x0, y0, x1, y1, n = 14) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
const curve = (...pts) => spline(pts, false, 7);

function expand(s, weight) {
  const { pts, k = 1, flare = 1, closed = false, taper } = s, n = pts.length;
  const len = [0];
  for (let i = 1; i < n; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = len[n - 1], L = [], R = [];
  for (let i = 0; i < n; i++) {
    const a = closed ? pts[(i - 1 + n - 1) % (n - 1)] : pts[Math.max(0, i - 1)], b = closed ? pts[(i + 1) % (n - 1)] : pts[Math.min(n - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, th = Math.atan2(dy, dx);
    let w = (THIN + (THICK - THIN) * Math.abs(Math.sin(th - NIB)) ** 1.25) * k * weight;
    if (!closed) { const end = Math.min(len[i], total - len[i]); w += flare * (13 + (THICK * weight - w) * 0.16) * Math.exp(-end / 46); }
    if (taper) w *= taper(len[i] / total);
    const h = w / 2;
    L.push([pts[i][0] - (dy / d) * h, pts[i][1] + (dx / d) * h]);
    R.push([pts[i][0] + (dy / d) * h, pts[i][1] - (dx / d) * h]);
  }
  return closed ? [wind(L.slice(0, -1), area(L) >= area(R)), wind(R.slice(0, -1), area(R) > area(L))] : [wind(L.concat(R.reverse()), true)];
}
const signed = p => p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0) / 2;
const area = p => Math.abs(signed(p));
/** TrueType fills clockwise outer contours; holes run the other way. */
function wind(p, outer) { return (signed(p) < 0) === outer ? p : p.slice().reverse(); }
function clipY(p, lim, keepBelow) {
  const out = [];
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length], ia = keepBelow ? a[1] <= lim : a[1] >= lim, ib = keepBelow ? b[1] <= lim : b[1] >= lim;
    if (ia) out.push(a);
    if (ia !== ib) out.push([a[0] + ((b[0] - a[0]) * (lim - a[1])) / (b[1] - a[1]), lim]);
  });
  return out;
}

// ── Skeletons ───────────────────────────────────────────────────────────────
const S = (pts, o = {}) => ({ pts, ...o });
const V = (x, y0 = 0, y1 = CAP, o) => S(line(x, y0, x, y1), o);
const H = (x0, x1, y, o) => S(line(x0, y, x1, y), { flare: 1.6, ...o });
const dot = (x, y, r = 50) => S(arc(x, y, r / 2, r / 2, 0, 360, 14), { solid: r });
const T = CAP - 14, B = 14;
const G = {
  A: [660, [S(line(28, -40, 344, 740), { k: 0.42 }), S(line(308, 740, 632, -40)), H(150, 490, 232, { flare: 0 })], 1],
  B: [570, [V(116), S([...line(116, T, 250, T, 4), ...arc(250, 530, 176, 156, 90, -90), ...line(240, 374, 116, 374, 4)], { flare: 0 }), S([...line(116, 374, 270, 374, 4), ...arc(270, 194, 212, 180, 90, -90), ...line(262, B, 116, B, 4)], { flare: 0 })]],
  C: [660, [S(arc(372, 350, 312, 340, 44, 318, 40))]],
  D: [700, [V(116), S([...line(116, T, 268, T, 4), ...arc(268, 350, 352, 336, 90, -90, 34), ...line(260, B, 116, B, 4)], { flare: 0 })]],
  E: [530, [V(116), H(116, 468, T), H(116, 412, 366), H(116, 488, B)]],
  F: [500, [V(116), H(116, 466, T), H(116, 404, 352)]],
  G: [720, [S(arc(372, 350, 312, 340, 44, 322, 40), { flare: 0.7 }), V(606, 70, 322), H(486, 676, 322, { flare: 0.6 })]],
  H: [720, [V(116), V(604), H(116, 604, 362, { flare: 0 })]],
  I: [250, [V(125)]],
  J: [330, [S(curve([196, 700], [196, 420], [194, 140], [168, -20], [88, -116], [10, -142]))]],
  K: [640, [V(116), S(line(560, 740, 150, 318), { k: 0.55 }), S(line(244, 424, 640, -40))]],
  L: [500, [V(116), H(116, 478, B)]],
  M: [840, [S(line(118, -20, 150, 740), { k: 0.46 }), S(line(136, 740, 424, 60)), S(line(410, 60, 700, 740), { k: 0.5 }), S(line(686, 740, 722, -20))], 1],
  N: [730, [V(116, 0, CAP, { k: 0.5 }), S(line(100, 740, 628, -40)), V(614, 0, CAP, { k: 0.5 })], 1],
  O: [760, [S(arc(380, 350, 320, 340, 0, 360, 48), { closed: true })]],
  P: [540, [V(116), S([...line(116, T, 252, T, 4), ...arc(252, 512, 200, 174, 90, -90), ...line(244, 338, 116, 338, 4)], { flare: 0 })]],
  Q: [760, [S(arc(380, 350, 320, 340, 0, 360, 48), { closed: true }), S(curve([400, 60], [520, -40], [660, -130], [790, -142]))]],
  R: [610, [V(116), S([...line(116, T, 250, T, 4), ...arc(250, 520, 188, 166, 90, -90), ...line(244, 354, 116, 354, 4)], { flare: 0 }), S(line(270, 380, 606, -40))]],
  S: [520, [S(curve([446, 588], [384, 664], [274, 686], [148, 646], [104, 534], [164, 428], [272, 360], [390, 286], [434, 180], [388, 60], [262, 14], [134, 42], [66, 128]))]],
  T: [600, [V(300), H(26, 574, T)]],
  U: [700, [S([...line(112, 700, 112, 236, 10), ...arc(350, 236, 238, 222, 180, 360, 24), ...line(588, 236, 588, 700, 10)], {})]],
  V: [650, [S(line(22, 740, 344, -44)), S(line(312, -44, 628, 740), { k: 0.44 })], 1],
  W: [940, [S(line(22, 740, 284, -44)), S(line(256, -44, 484, 740), { k: 0.44 }), S(line(452, 740, 714, -44)), S(line(686, -44, 920, 740), { k: 0.44 })], 1],
  X: [640, [S(line(28, 740, 612, -40)), S(line(604, 740, 34, -40), { k: 0.5 })], 1],
  Y: [620, [S(line(18, 740, 324, 322)), S(line(602, 740, 310, 322), { k: 0.5 }), V(312, 0, 350)], 1],
  Z: [610, [H(52, 560, T), S(line(566, 740, 44, -40), { k: 1.35 }), H(48, 578, B)], 1],
  0: [560, [S(arc(280, 350, 220, 340, 0, 360, 44), { closed: true })]],
  1: [340, [V(200), S(line(200, 690, 74, 604), { k: 0.8 })]],
  2: [520, [S(curve([80, 556], [138, 658], [250, 686], [372, 640], [416, 520], [370, 390], [240, 220], [66, 20])), H(66, 474, B)]],
  3: [510, [S(curve([82, 622], [168, 680], [290, 680], [388, 616], [394, 500], [320, 406], [204, 378]), { flare: 0.6 }), S(curve([204, 378], [340, 356], [430, 256], [414, 112], [300, 20], [170, 12], [58, 72]), { flare: 0.6 })]],
  4: [560, [S(line(374, 740, 30, 210), { k: 0.5 }), H(34, 534, 212, { flare: 0.7 }), V(388, 0, 560)], 1],
  5: [510, [H(136, 446, T), V(140, 390, 690, { k: 0.5, flare: 0 }), S(curve([136, 392], [260, 426], [382, 372], [430, 240], [382, 90], [260, 14], [150, 18], [54, 74]))]],
  6: [550, [S(arc(284, 222, 212, 212, 0, 360, 36), { closed: true }), S(curve([74, 230], [96, 410], [190, 570], [320, 660], [440, 696]), { flare: 0.8 })]],
  7: [500, [H(36, 466, T), S(line(462, 720, 168, -40), { k: 1.25 })], 1],
  8: [540, [S(arc(270, 520, 164, 168, 0, 360, 32), { closed: true }), S(arc(270, 186, 204, 176, 0, 360, 34), { closed: true })]],
  9: [550, [S(arc(266, 478, 212, 212, 0, 360, 36), { closed: true }), S(curve([476, 470], [454, 290], [360, 130], [230, 40], [110, 4]), { flare: 0.8 })]],
  '.': [210, [dot(105, 46, 92)]], ',': [220, [dot(112, 50, 92), S(curve([148, 40], [130, -50], [70, -120]), { k: 0.4, flare: 0 })]],
  ':': [220, [dot(110, 46, 92), dot(110, 430, 92)]], ';': [220, [dot(112, 430, 92), dot(112, 50, 92), S(curve([148, 40], [130, -50], [70, -120]), { k: 0.4, flare: 0 })]],
  '!': [240, [S(line(120, 700, 120, 190), { taper: t => 1.1 - t * 0.72 }), dot(120, 46, 92)]],
  '?': [450, [S(curve([62, 590], [128, 672], [240, 686], [352, 626], [370, 510], [300, 410], [218, 330], [208, 200])), dot(208, 46, 92)]],
  "'": [170, [S(line(85, 712, 85, 500), { k: 0.8, taper: t => 1.15 - t * 0.8 })]], '\u2019': [190, [dot(94, 654, 88), S(curve([130, 648], [116, 570], [62, 510]), { k: 0.4, flare: 0 })]],
  '\u2018': [190, [dot(96, 560, 88), S(curve([58, 566], [74, 648], [128, 704]), { k: 0.4, flare: 0 })]],
  '-': [330, [H(50, 280, 300, { k: 1.4 })]], '\u2013': [520, [H(30, 490, 300, { k: 1.2 })]], '\u2014': [820, [H(30, 790, 300, { k: 1.2 })]],
  '\u00b7': [230, [dot(115, 330, 90)]], '/': [420, [S(line(360, 760, 60, -80), { k: 0.7 })]], '+': [520, [H(60, 460, 330), V(260, 130, 530, { k: 0.5 })]],
  '(': [280, [S(curve([230, 780], [110, 600], [84, 330], [110, 80], [230, -100]), { k: 0.8 })]], ')': [280, [S(curve([50, 780], [170, 600], [196, 330], [170, 80], [50, -100]), { k: 0.8 })]],
  '%': [760, [S(arc(170, 520, 120, 160, 0, 360, 26), { closed: true, k: 0.62 }), S(arc(590, 180, 120, 160, 0, 360, 26), { closed: true, k: 0.62 }), S(line(590, 720, 170, -20), { k: 0.8 })]],
  '&': [720, [S(curve([690, 372], [610, 190], [480, 60], [300, 14], [140, 50], [76, 170], [130, 300], [290, 400], [406, 510], [392, 640], [286, 690], [180, 630], [178, 510], [270, 370], [450, 170], [700, -10]))]],
  '\u00d7': [500, [S(line(90, 520, 410, 150)), S(line(410, 520, 90, 150), { k: 0.6 })]],
  '\u2192': [760, [H(50, 690, 330), S(curve([520, 520], [600, 420], [710, 330]), { k: 0.7 }), S(curve([710, 330], [600, 240], [520, 140]), { k: 0.7 })]],
  '\u2190': [760, [H(70, 710, 330), S(curve([240, 520], [160, 420], [50, 330]), { k: 0.7 }), S(curve([50, 330], [160, 240], [240, 140]), { k: 0.7 })]],
};

function outline(def, scale, weight) {
  const [, strokes, clip] = def, out = [];
  for (const s of strokes) {
    const pts = s.pts.map(([x, y]) => [x * scale, y * scale]);
    if (s.solid) { out.push(wind(pts.slice(0, -1), true)); continue; }
    for (let c of expand({ ...s, pts }, weight)) {
      if (clip) { c = clipY(clipY(c, CAP * scale, true), 0, false); if (c.length < 3) continue; c = wind(c, true); }
      out.push(c);
    }
  }
  return out.map(c => c.map(([x, y]) => [Math.round(x), Math.round(y)]).filter((p, i, a) => { const q = a[(i + 1) % a.length]; return p[0] !== q[0] || p[1] !== q[1]; })).filter(c => c.length > 2);
}

// ── TrueType writer ─────────────────────────────────────────────────────────
const glyphs = [{ adv: 500, cs: [[[60, 0], [60, 700], [440, 700], [440, 0]]] }, { adv: 270, cs: [], code: [32, 160] }];
for (const [ch, def] of Object.entries(G)) glyphs.push({ adv: def[0], cs: outline(def, 1, 1), code: [ch.codePointAt(0)] });
const SC = 0.77;
for (let c = 65; c <= 90; c++) { const def = G[String.fromCharCode(c)]; glyphs.push({ adv: Math.round(def[0] * SC + 14), cs: outline(def, SC, 0.87).map(k => k.map(([x, y]) => [x + 7, y])), code: [c + 32] }); }

class W { constructor() { this.b = []; } u8(v) { this.b.push(v & 255); return this; } u16(v) { return this.u8(v >> 8).u8(v); } u32(v) { return this.u16(v >>> 16).u16(v & 65535); } str(s) { for (const c of s) this.u8(c.charCodeAt(0)); return this; } pad() { while (this.b.length % 4) this.b.push(0); return this; } get buf() { return Buffer.from(this.b); } }

const glyf = new W(), loca = new W(), hmtx = new W();
let maxP = 0, maxC = 0, X0 = 0, X1 = 0, Y0 = 0, Y1 = 0, maxAdv = 0;
for (const g of glyphs) {
  loca.u32(glyf.b.length);
  const all = g.cs.flat();
  let x0 = 0;
  if (all.length) {
    const xs = all.map(p => p[0]), ys = all.map(p => p[1]), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
    x0 = Math.min(...xs);
    X0 = Math.min(X0, x0); X1 = Math.max(X1, x1); Y0 = Math.min(Y0, y0); Y1 = Math.max(Y1, y1);
    maxP = Math.max(maxP, all.length); maxC = Math.max(maxC, g.cs.length);
    glyf.u16(g.cs.length).u16(x0).u16(y0).u16(x1).u16(y1);
    let e = -1;
    for (const c of g.cs) glyf.u16((e += c.length));
    glyf.u16(0);
    all.forEach(() => glyf.u8(1));
    let p = 0; for (const q of all) { glyf.u16(q[0] - p); p = q[0]; }
    p = 0; for (const q of all) { glyf.u16(q[1] - p); p = q[1]; }
    glyf.pad();
  }
  maxAdv = Math.max(maxAdv, g.adv); hmtx.u16(g.adv).u16(x0);
}
loca.u32(glyf.b.length);

const map = [];
glyphs.forEach((g, i) => (g.code || []).forEach(c => map.push([c, i])));
map.sort((a, b) => a[0] - b[0]);
const segs = [];
for (const [c, g] of map) { const s = segs[segs.length - 1]; if (s && c === s.end + 1 && g - c === s.delta) s.end = c; else segs.push({ start: c, end: c, delta: g - c }); }
segs.push({ start: 65535, end: 65535, delta: 1 });
const n = segs.length, sr = 2 * 2 ** Math.floor(Math.log2(n)), cmap = new W();
cmap.u16(0).u16(1).u16(3).u16(1).u32(12).u16(4).u16(16 + n * 8).u16(0).u16(n * 2).u16(sr).u16(Math.log2(sr / 2)).u16(n * 2 - sr);
segs.forEach(s => cmap.u16(s.end)); cmap.u16(0); segs.forEach(s => cmap.u16(s.start)); segs.forEach(s => cmap.u16(s.delta)); segs.forEach(() => cmap.u16(0));

const head = new W().u32(0x10000).u32(0x10000).u32(0).u32(0x5f0f3cf5).u16(11).u16(1000).u32(0).u32(0xe0000000).u32(0).u32(0xe0000000).u16(X0).u16(Y0).u16(X1).u16(Y1).u16(0).u16(8).u16(2).u16(1).u16(0);
const hhea = new W().u32(0x10000).u16(780).u16(-200).u16(60).u16(maxAdv).u16(X0).u16(0).u16(X1).u16(1).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(glyphs.length);
const maxp = new W().u32(0x10000).u16(glyphs.length).u16(maxP).u16(maxC).u16(0).u16(0).u16(2).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0);
const names = [[1, 'Novasling Capitals'], [2, 'Regular'], [3, 'Novasling Capitals 1.0'], [4, 'Novasling Capitals'], [5, 'Version 1.0'], [6, 'NovaslingCapitals']];
const name = new W().u16(0).u16(names.length).u16(6 + names.length * 12); let off = 0;
names.forEach(([id, s]) => { name.u16(3).u16(1).u16(0x409).u16(id).u16(s.length * 2).u16(off); off += s.length * 2; });
names.forEach(([, s]) => { for (const c of s) name.u16(c.charCodeAt(0)); });
const os2 = new W().u16(4).u16(560).u16(400).u16(5).u16(0).u16(650).u16(600).u16(0).u16(75).u16(650).u16(600).u16(0).u16(350).u16(50).u16(300).u16(0);
for (let i = 0; i < 10; i++) os2.u8(0);
os2.u32(3).u32(0).u32(0).u32(0).str('NOVA').u16(0x40).u16(32).u16(0x2192).u16(780).u16(-200).u16(60).u16(820).u16(220).u32(1).u32(0).u16(540).u16(700).u16(0).u16(32).u16(1);
const post = new W().u32(0x30000).u32(0).u16(-100).u16(50).u32(0).u32(0).u32(0).u32(0).u32(0);
const tables = { 'OS/2': os2, cmap, glyf, head, hhea, hmtx, loca, maxp, name, post };

const sum = b => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + (((b[i] << 24) | ((b[i + 1] || 0) << 16) | ((b[i + 2] || 0) << 8) | (b[i + 3] || 0)) >>> 0)) >>> 0; return s; };
const tags = Object.keys(tables).sort((a, b) => (a < b ? -1 : 1)), T0 = 12 + tags.length * 16;
const nt = tags.length, esr = 16 * 2 ** Math.floor(Math.log2(nt)), sfnt = new W().u32(0x10000).u16(nt).u16(esr).u16(Math.log2(esr / 16)).u16(nt * 16 - esr);
let at = T0; const parts = [];
for (const t of tags) { const b = tables[t].buf, padded = Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]); sfnt.str(t).u32(sum(padded)).u32(at).u32(b.length); parts.push(padded); at += padded.length; }
const ttf = Buffer.concat([sfnt.buf, ...parts]);
const headAt = T0 + tags.slice(0, tags.indexOf('head')).reduce((s, t) => s + Math.ceil(tables[t].b.length / 4) * 4, 0);
ttf.writeUInt32BE((0xb1b0afba - sum(ttf)) >>> 0, headAt + 8);

// WOFF 1.0 wrapper: the same tables, deflated.
const dir = new W(), blobs = []; let woffAt = 44 + nt * 20;
tags.forEach((t, i) => {
  const e = 12 + i * 16, o = ttf.readUInt32BE(e + 8), l = ttf.readUInt32BE(e + 12), raw = ttf.subarray(o, o + l), z = deflateSync(raw, { level: 9 }), body = z.length < raw.length ? z : raw;
  dir.str(t).u32(woffAt).u32(body.length).u32(l).u32(ttf.readUInt32BE(e + 4));
  const p = Buffer.concat([body, Buffer.alloc((4 - (body.length % 4)) % 4)]); blobs.push(p); woffAt += p.length;
});
const woff = Buffer.concat([new W().str('wOFF').u32(0x10000).u32(woffAt).u16(nt).u16(0).u32(ttf.length).u16(1).u16(0).u32(0).u32(0).u32(0).u32(0).u32(0).buf, dir.buf, ...blobs]);
mkdirSync(new URL('../assets/', import.meta.url), { recursive: true });
writeFileSync(new URL('../assets/novasling-capitals.woff', import.meta.url), woff);
console.log(`Novasling Capitals: ${glyphs.length} glyphs, ${(woff.length / 1024).toFixed(1)} KB`);
