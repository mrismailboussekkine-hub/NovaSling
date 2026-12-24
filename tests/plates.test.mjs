// The autopilot plays every plate to the end. If a change makes one impossible
// or lets the ink swallow the page, this is where it shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { Bot } from '../src/sim/bot.js';
import { PLATES } from '../src/data/plates.js';

const H = 1 / 120, [part, parts] = (process.env.PART || '0/1').split('/').map(Number);
for (const p of PLATES.filter((_, i) => i % parts === part)) test(`plate ${p.number}, ${p.name}`, () => {
  for (const seed of [11, 29, 53]) {
    const w = new World(p, { gentle: true, seed }), b = new Bot(1); let most = 0, entities = 0;
    for (let n = 0; n < 240 / H && w.state !== 'won'; n++) { w.step(H, b.drive(w, H)); w.events.length = 0; if (n % 240 === 0) { most = Math.max(most, w.ink.coverage()); entities = Math.max(entities, w.foes.length + w.motes.length + w.trail.length); } }
    assert.equal(w.state, 'won', `seed ${seed}: ${w.litCount} of ${w.realStars.length} lit after ${w.time.toFixed(0)}s`); assert.ok(most < 0.5, `ink covered ${(most * 100) | 0}%`); assert.ok(entities < 1500, `${entities} things alive`);
  }
});
