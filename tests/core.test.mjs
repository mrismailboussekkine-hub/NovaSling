import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRng, hashString, segmentHit, polyArea, pointInPoly, triangulate, wrapAngle, spline, TAU } from '../src/core/math.js';
import { Save, sanitize, defaults } from '../src/core/save.js';
import { bundle, build } from '../tools/build.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('random numbers repeat for a seed and stay in range', () => {
  const a = makeRng(42), b = makeRng(42);
  for (let i = 0; i < 1000; i++) { const v = a(); assert.equal(v, b()); assert.ok(v >= 0 && v < 1); }
  assert.notEqual(makeRng(1)(), makeRng(2)()); assert.equal(hashString('abc'), hashString('abc')); assert.notEqual(hashString('abc'), hashString('abd'));
});
test('geometry', () => {
  assert.equal(segmentHit(0, 0, 10, 10, 0, 10, 10, 0), 0.5); assert.equal(segmentHit(0, 0, 1, 1, 5, 5, 6, 9), -1); assert.equal(segmentHit(0, 0, 1, 1, 2, 2, 3, 3), -1);
  const sq = [0, 0, 10, 0, 10, 10, 0, 10];
  assert.equal(Math.abs(polyArea(sq)), 100); assert.ok(pointInPoly(sq, 5, 5)); assert.ok(!pointInPoly(sq, 15, 5));
  for (let i = -40; i < 40; i++) { const w = wrapAngle(i); assert.ok(w >= -Math.PI && w <= Math.PI); assert.ok(Math.abs(Math.sin(w) - Math.sin(i)) < 1e-9); }
});
test('triangulation covers exactly the polygon, even a crooked one', () => {
  const rng = makeRng(7);
  for (let k = 0; k < 60; k++) {
    const n = 5 + rng.int(0, 60), p = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU, r = 60 + rng() * 200; p.push(Math.cos(a) * r, Math.sin(a) * r); }
    const t = triangulate(p); let sum = 0;
    for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [t[i], t[i + 1], t[i + 2]]; sum += Math.abs((p[b * 2] - p[a * 2]) * (p[c * 2 + 1] - p[a * 2 + 1]) - (p[c * 2] - p[a * 2]) * (p[b * 2 + 1] - p[a * 2 + 1])) / 2; }
    assert.ok(Math.abs(sum - Math.abs(polyArea(p))) < 1, `area ${sum} against ${polyArea(p)}`);
  }
  assert.ok(Array.isArray(triangulate([0, 0, 1, 1])) || triangulate([0, 0, 1, 1]).length === 0);
  assert.ok(spline([[0, 0], [1, 1], [2, 0]], false, 5).every(q => q.every(Number.isFinite)));
});

// ── Saves ───────────────────────────────────────────────────────────────────
class Store { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
const filled = store => { const s = new Save(store); s.data.plates.hare = { woken: true, unsinged: true, few: false, note: true, best: 5, time: 31 }; s.data.spark = 'comet'; s.data.settings.music = 0.25; s.now(); return s; };
const A = 'novasling.save.a', B = 'novasling.save.b';

test('a save survives a round trip', () => {
  const st = new Store(); filled(st); const s = new Save(st);
  assert.deepEqual(s.data.plates.hare, { woken: true, unsinged: true, few: false, note: true, best: 5, time: 31 });
  assert.equal(s.data.spark, 'comet'); assert.equal(s.data.settings.music, 0.25); assert.equal(s.seals(), 2); assert.equal(s.notes(), 1); assert.ok(s.unlocked(1)); assert.ok(!s.unlocked(2)); assert.ok(!s.recovered);
});
test('one damaged slot falls back to the other', () => {
  for (const cut of [t => t.slice(0, t.length >> 1), t => t.replace('comet', 'c0met'), () => '', () => '{}', () => 'null']) {
    const st = new Store(), s = filled(st); s.data.settings.sfx = 0.5; s.now();
    const newest = JSON.parse(st.getItem(A)).n > JSON.parse(st.getItem(B)).n ? A : B; st.setItem(newest, cut(st.getItem(newest)));
    const r = new Save(st); assert.ok(r.recovered); assert.equal(r.seals(), 2); assert.equal(r.data.settings.sfx, 0.85);
  }
});
test('two damaged slots start clean, keep the wreck, and still save', () => {
  const st = new Store(), s = filled(st); s.now(); st.setItem(A, 'junk'); st.setItem(B, '{"v":1}');
  const r = new Save(st); assert.ok(r.lost); assert.ok(!r.recovered); assert.equal(r.seals(), 0); assert.ok(st.getItem('novasling.save.damaged')); r.data.spark = 'phoenix'; assert.ok(r.now()); assert.equal(new Save(st).data.spark, 'phoenix');
});
test('nonsense in every field is replaced by something safe', () => {
  const junk = [null, undefined, 5, 'x', [], {}, NaN, Infinity, -1e99, true, { a: { b: [] } }, '<img onerror=1>'], rng = makeRng(3);
  const ruin = o => { for (const k of Object.keys(o)) { if (rng() < 0.45) o[k] = junk[rng.int(0, junk.length - 1)]; else if (o[k] && typeof o[k] === 'object') ruin(o[k]); } return o; };
  for (let i = 0; i < 400; i++) {
    const d = defaults(); d.plates = { hare: { woken: true, best: 3 }, dragon: { woken: true } }; d.night.skies = [{ name: 'The <b>Kettle', stars: [[0, 0, 1], [1, 1, 2]], edges: [[0, 1], [0, 99]], score: 4 }]; d.night.run = { seed: 4, spark: 'candle', hour: 3, picks: ['wick', 7], flames: 99 };
    const s = sanitize(ruin(d));
    assert.ok(['auto', 'low', 'medium', 'high', 'ultra'].includes(s.settings.quality)); for (const k of ['master', 'music', 'sfx', 'shake']) assert.ok(s.settings[k] >= 0 && s.settings[k] <= 1);
    assert.ok(!s.plates.dragon); assert.ok(Array.isArray(s.night.skies)); for (const k of s.night.skies) { assert.ok(!/[<>]/.test(k.name)); for (const [a, b] of k.edges) assert.ok(a < k.stars.length && b < k.stars.length); }
    if (s.night.run) { assert.ok(s.night.run.flames <= 12); assert.ok(s.night.run.picks.every(p => typeof p === 'string')); }
    assert.deepEqual(sanitize(JSON.parse(JSON.stringify(s))), s, 'cleaning twice changes nothing');
  }
  for (const j of junk) assert.deepEqual(sanitize(j), defaults());
});
test('no storage, full storage and throwing storage are all survivable', () => {
  const none = new Save(null); assert.ok(!none.persistent); assert.equal(none.now(), false);
  const full = new Store(); full.setItem = () => { throw new Error('QuotaExceededError'); }; const s = new Save(full); const w = console.warn; console.warn = () => {}; assert.equal(s.now(), false); console.warn = w; assert.ok(!s.persistent);
  const angry = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } }; assert.deepEqual(new Save(angry).data, defaults());
});
test('erasing progress keeps settings and clears both slots', () => { const st = new Store(), s = filled(st); s.now(); s.wipe(); const r = new Save(st); assert.equal(r.seals(), 0); assert.equal(r.data.settings.music, 0.25); st.setItem(A, 'x'); assert.equal(new Save(st).seals(), 0); });

// ── Build ───────────────────────────────────────────────────────────────────
test('the build is one self-contained file', () => {
  const out = mkdtempSync(join(tmpdir(), 'novasling-build-'));
  try {
    const { html } = build({ out, quiet: true });
    assert.ok(html.length > 100000); assert.ok(!/^\s*(import|export)\s/m.test(html)); assert.ok(!html.includes('/*SCRIPT*/') && !html.includes('/*STYLE*/'));
    const urls = [...html.matchAll(/https?:\/\/[^\s'"`)]+/g)].map(m => m[0]).filter(u => !u.startsWith('http://www.w3.org/')); assert.deepEqual(urls, []);
    assert.equal((html.match(/<\/script>/g) || []).length, 1);
  } finally { rmSync(out, { recursive: true, force: true }); }
  assert.ok(typeof bundle === 'function');
});
