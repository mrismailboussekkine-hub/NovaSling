// Whole nights, dusk to dawn, with every spark and a different set of notes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { Bot } from '../src/sim/bot.js';
import { SPARKS } from '../src/data/sparks.js';
import { makeHour, newRun, HOURS } from '../src/data/longnight.js';
import { offerNotes, takeNote } from '../src/data/marginalia.js';
import { makeRng } from '../src/core/math.js';

const H = 1 / 120, [part, parts] = (process.env.PART || '0/1').split('/').map(Number);
for (const spark of SPARKS.filter((_, i) => i % parts === part)) test(`a gentle night as the ${spark.name}`, () => {
  for (const seed of [5, 982]) {
    const run = newRun(seed * 7, spark, true), rng = makeRng(seed);
    for (; run.hour < 12; run.hour++) {
      const w = new World(makeHour(run), { mods: run.mods, flames: run.flames, maxFlames: run.maxFlames, flecks: run.flecks, gentle: true }), b = new Bot(1);
      for (let n = 0; n < 200 / H && w.state !== 'won'; n++) { w.step(H, b.drive(w, H)); w.events.length = 0; }
      assert.equal(w.state, 'won', `seed ${seed}, ${HOURS[run.hour]}: ${w.litCount} of ${w.realStars.length} lit`); assert.ok(Number.isFinite(w.score) && w.score > 0);
      run.score += w.score; takeNote(run, rng.pick(offerNotes(run, rng)));
    }
  }
});
