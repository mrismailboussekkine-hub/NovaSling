import test from 'node:test';
import assert from 'node:assert/strict';
import { World, RULES } from '../src/sim/world.js';
import { KINDS } from '../src/sim/foes.js';
import { PLATES, PLATE_W, PLATE_H, BOOKS } from '../src/data/plates.js';
import { CREATURES } from '../src/data/creatures.js';
import { PALETTES } from '../src/data/palettes.js';
import { HOURS, makeHour, newRun } from '../src/data/longnight.js';
import { MARGINALIA, offerNotes, takeNote } from '../src/data/marginalia.js';
import { SPARKS } from '../src/data/sparks.js';
import { makeRng } from '../src/core/math.js';

const H = 1 / 120, off = { hold: false, aim: null, lean: null }, on = { hold: true, aim: null, lean: null };
const room = (stars, extra = {}) => ({ id: 't', w: 2100, h: 1360, seed: 1, stars: stars.map(([x, y]) => ({ x, y, mag: 1 })), edges: [], start: { x: stars[0][0] + 150, y: stars[0][1], a: Math.PI / 2 }, script: [], foes: [], holes: [], ...extra });
const run = (w, input, secs, each) => { const seen = []; for (let i = 0; i < secs / H; i++) { w.step(H, input); seen.push(...w.events); w.events = []; if (each?.(w)) break; } return seen; };
const sound = w => { const e = w.ember; assert.ok([e.x, e.y, e.vx, e.vy, e.speed, e.charge, w.time, w.score].every(Number.isFinite), 'the flame has real numbers'); assert.ok(e.x > -50 && e.x < w.w + 50 && e.y > -50 && e.y < w.h + 50, `the flame is on the page (${e.x}, ${e.y})`); };

test('hold catches a star, one turn lights it, and that wins a one-star sky', () => {
  const w = new World(room([[1000, 680]])), ev = run(w, on, 6, k => k.state === 'won');
  assert.ok(ev.some(e => e.type === 'hook')); assert.ok(ev.some(e => e.type === 'loop' && e.stars.length === 1)); assert.equal(w.state, 'won'); assert.equal(w.strokes, 1);
});
test('nothing moves until the first press', () => { const w = new World(room([[1000, 680]])); const x = w.ember.x; run(w, off, 3); assert.equal(w.state, 'ready'); assert.equal(w.ember.x, x); });
test('letting go flies on at speed, and the frame bounces it', () => {
  const w = new World(room([[1000, 680], [300, 300]])); run(w, on, 0.4); const ev = run(w, off, 6, k => { sound(k); return false; });
  assert.ok(ev.some(e => e.type === 'release')); assert.ok(ev.some(e => e.type === 'bounce')); assert.ok(Math.hypot(w.ember.vx, w.ember.vy) > 200);
});
test('a full charge lets go as a nova, and a nova cannot be hurt', () => {
  const w = new World(room([[1000, 680], [300, 300]])); let ev = run(w, on, RULES.chargeTime + 0.3); assert.ok(ev.some(e => e.type === 'charged')); ev = run(w, off, H * 2); assert.ok(ev.some(e => e.type === 'nova')); assert.ok(w.ember.nova > 0);
  const f = w.ember.flames; w.addFoe('moth', w.ember.x, w.ember.y); ev = run(w, off, 0.2); assert.equal(w.ember.flames, f); assert.ok(ev.some(e => e.type === 'gild'));
});
test('foes put the flame out, unless the light is gentle', () => {
  for (const gentle of [false, true]) {
    const w = new World(room([[1000, 680], [300, 300]]), { gentle }); run(w, on, 0.2); w.needRelease = false;
    const ev = []; for (let i = 0; i < 14 && w.state === 'play'; i++) { w.ember.nova = 0; w.ember.safe = 0; w.addFoe('blot', w.ember.x, w.ember.y); ev.push(...run(w, off, 0.3)); }
    assert.ok(ev.some(e => e.type === 'hurt')); assert.equal(w.state, gentle ? 'play' : 'lost'); assert.equal(w.hits > 0, true);
  }
});
test('one stroke may take in several stars', () => { const w = new World(room([[1000, 680], [1040, 700], [980, 640]])); run(w, on, 6, k => k.state === 'won'); assert.equal(w.state, 'won'); assert.ok(w.strokes <= 2, `took ${w.strokes}`); assert.ok(w.bestStroke >= 2); });
test('bad input and bad time steps do no harm', () => {
  const w = new World(PLATES[11], { seed: 3 }), rng = makeRng(9);
  for (let i = 0; i < 6000; i++) { w.step([H, 0, -1, NaN, 5, 1e-9][rng.int(0, 5)], { hold: rng() < 0.6, aim: rng() < 0.3 ? { x: rng() * 1e6 - 5e5, y: NaN } : null, lean: rng() < 0.2 ? { x: 0, y: 0 } : null }); w.events = []; if (w.state === 'lost') break; }
  sound(w);
});

test('every plate is sound', () => {
  assert.equal(PLATES.length, 12); assert.deepEqual(BOOKS.flatMap(b => b.plates), PLATES.map((_, i) => i));
  for (const p of PLATES) {
    assert.ok(PALETTES[p.palette], p.name); assert.ok(CREATURES[p.creature]); assert.ok(p.par > 1 && p.par <= p.stars.length, `${p.name} par ${p.par} of ${p.stars.length}`); assert.ok(p.note.text && p.lesson);
    for (const s of p.stars) assert.ok(s.x > 130 && s.x < PLATE_W - 130 && s.y > 120 && s.y < PLATE_H - 120, `${p.name} star at ${s.x}, ${s.y}`);
    for (const [a, b] of p.edges) assert.ok(p.stars[a] && p.stars[b] && a !== b);
    const seen = new Set([0]); for (let i = 0; i < p.stars.length; i++) for (const [a, b] of p.edges) if (seen.has(a) || seen.has(b)) { seen.add(a); seen.add(b); } assert.equal(seen.size, p.stars.length, `${p.name} is one connected figure`);
    assert.equal(p.melody.length >= p.stars.length, true, `${p.name} has a note for each star`);
    const n = Math.min(...p.stars.map(s => Math.hypot(s.x - p.note.x, s.y - p.note.y))); assert.ok(n < 900, `${p.name} wren is ${n | 0} from a star`);
    for (const s of p.script) assert.ok(KINDS[s.foe], s.foe); for (const f of p.foes) assert.ok(KINDS[f.kind], f.kind);
    const w = new World(p), d = Math.min(...w.stars.map(s => Math.hypot(s.x - w.ember.x, s.y - w.ember.y))); assert.ok(d < RULES.reach, `${p.name} opens within reach of a star`); assert.ok(w.target);
  }
});
test('every hour of many nights is sound, and a seed always gives the same sky', () => {
  for (let seed = 1; seed < 60; seed++) for (let h = 0; h < 12; h++) {
    const mk = () => { const r = newRun(seed * 7919, SPARKS[seed % 4], false); r.hour = h; return makeHour(r); }, p = mk(); assert.deepEqual(p, mk());
    assert.ok(p.stars.length >= 4 && PALETTES[p.palette] && p.name && p.lesson, `seed ${seed} hour ${h}`); for (const s of p.stars) assert.ok(s.x > 130 && s.x < p.w - 130 && s.y > 120 && s.y < p.h - 120);
    for (let i = 0; i < p.stars.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(p.stars[i].x - p.stars[j].x, p.stars[i].y - p.stars[j].y) > 110);
    const w = new World(p); assert.ok(w.target, 'opens within reach of a star');
    for (const f of p.foes.filter(f => f.kind === 'well')) assert.ok(p.stars.some(s => Math.hypot(s.x - f.x, s.y - f.y) < 230), 'a bottle can be circled');
  }
  assert.equal(HOURS.length, 12);
});
test('margin notes never exceed their limit and always change something', () => {
  for (let k = 0; k < 60; k++) { const r = newRun(k, SPARKS[k % 4]), rng = makeRng(k); for (let i = 0; i < 11; i++) { const o = offerNotes(r, rng); assert.equal(o.length, 3); assert.equal(new Set(o.map(n => n.id)).size, 3); const was = JSON.stringify([r.mods, r.flames, r.maxFlames]); takeNote(r, o[0]); assert.notEqual(JSON.stringify([r.mods, r.flames, r.maxFlames]), was); } for (const m of MARGINALIA) assert.ok((r.notes[m.id] || 0) <= m.max); }
});
