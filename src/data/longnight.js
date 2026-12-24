// The Long Night: twelve invented skies, one after another, until dawn.
import { TAU, makeRng, hashString, clamp } from '../core/math.js';
import { baseMods } from '../sim/world.js';
import { PLATE_W, PLATE_H } from './plates.js';

export const HOURS = ['Dusk', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Midnight', 'One', 'Two', 'Three', 'Four', 'Five'];
const PALETTE_BY_HOUR = ['indigo', 'indigo', 'indigo', 'verdigris', 'verdigris', 'verdigris', 'lampblack', 'lampblack', 'lampblack', 'cinnabar', 'cinnabar', 'dawn'];
const SCALES = [['dorian', 50], ['lydian', 55], ['phrygian', 48], ['major', 50]];

export const todaySeed = (d = new Date()) => hashString(`${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`);

export function newRun(seed, spark, gentle) {
  return { seed, spark: spark.id, gentle, hour: 0, score: 0, strokes: 0, gilded: 0, flecks: 0, bestStroke: 0, flames: spark.flames, maxFlames: spark.flames, mods: { ...baseMods(), ...spark.mods }, notes: {}, sky: null };
}

export function makeHour(run) {
  const h = run.hour, rng = makeRng(run.seed + h * 7717), W = PLATE_W, H = PLATE_H;
  const count = clamp(5 + Math.floor(h * 0.55), 5, 11), pts = [];
  let gap = 270;
  for (let tries = 0; pts.length < count && tries < 4000; tries++) {
    if (tries % 500 === 499) gap *= 0.85;
    // Points gather loosely around a leaning ellipse, so skies feel drawn.
    const a = rng() * TAU, r = Math.sqrt(rng());
    const p = { x: W / 2 + Math.cos(a) * r * (W / 2 - 260), y: H / 2 + Math.sin(a) * r * (H / 2 - 230), mag: rng.int(1, 3) };
    if (pts.every(q => Math.hypot(p.x - q.x, p.y - q.y) > gap)) pts.push(p);
  }
  // Minimum spanning tree plus one closing line.
  const edges = [], inTree = new Set([0]);
  while (inTree.size < pts.length) {
    let best = null;
    for (const a of inTree) pts.forEach((q, b) => {
      if (inTree.has(b)) return;
      const d = Math.hypot(pts[a].x - q.x, pts[a].y - q.y);
      if (!best || d < best[2]) best = [a, b, d];
    });
    edges.push([best[0], best[1]]); inTree.add(best[1]);
  }
  const deg = pts.map((_, i) => edges.filter(e => e.includes(i)).length);
  const ends = deg.map((d, i) => (d === 1 ? i : -1)).filter(i => i >= 0);
  if (ends.length > 2) edges.push([ends[0], ends[1]]);

  const clear = (p, d) => pts.every(q => Math.hypot(p.x - q.x, p.y - q.y) > d);
  const spot = d => { for (let i = 0; i < 80; i++) { const p = { x: rng.range(250, W - 250), y: rng.range(230, H - 230) }; if (clear(p, d)) return p; } return { x: 260, y: 240 }; };

  // A bottle must sit where some star's orbit can reach round it.
  const wellSpot = () => { for (let i = 0; i < 300; i++) { const p = { x: rng.range(240, W - 240), y: rng.range(220, H - 220) }; if (clear(p, 170) && !clear(p, 225) && foes.every(f => Math.hypot(p.x - f.x, p.y - f.y) > 560)) return p; } return null; };
  const addWell = (spawn, pool) => { const p = wellSpot(); if (p) foes.push({ kind: 'well', ...p, spawn, max: 2, pool, leash: 270 }); };

  // Each hour leans on one idea; later hours stack them.
  const k = h / 11, script = [], foes = [], holes = [];
  const themes = ['calm', 'moths', 'ink', 'fish', 'holes', 'dark', 'worm', 'wind', 'ink', 'lonely', 'holes', 'eclipse'];
  const theme = themes[h] || rng.pick(themes.slice(1, 11));
  if (h > 0) script.push({ foe: 'moth', lit: 1, delay: 2, every: 11 - k * 4, max: 1 + Math.round(k * 2) });
  if (h > 1) script.push({ foe: 'blot', lit: 2, delay: 3, every: 13 - k * 4, max: 1 + Math.round(k * 2) });
  if (theme === 'fish' || h > 6) script.push({ foe: 'fish', lit: 1, delay: 1, every: 10 - k * 2, max: theme === 'fish' ? 3 : 1 });
  // The first bottle of the night is a small one.
  if (theme === 'ink' || h === 10) h < 4 ? addWell(20, 90) : addWell(13 - k * 3, 120);
  if (theme === 'ink' && h > 6) addWell(0, 110);
  if (theme === 'holes') for (let i = 0; i < 2; i++) holes.push([spot(150), spot(150)]);
  if (theme === 'worm') foes.push({ kind: 'worm', x: W - 260, y: H - 240, segments: 9 });
  if (theme === 'eclipse') { foes.push({ kind: 'eclipse', x: W / 2, y: H / 2, hp: 5 }); script.length = 0; }
  if (h > 3) pts.forEach(p => { if (rng() < 0.12 + k * 0.2) p.roam = { cx: p.x, cy: p.y, rx: rng.range(50, 100), ry: rng.range(40, 80), phase: rng() * TAU, period: rng.range(10, 16) * (rng() < 0.5 ? -1 : 1) }; });

  const [scale, root] = SCALES[Math.min(3, Math.floor(h / 3))];
  let start = spot(130);
  for (let i = 0; i < 60; i++) { const p = spot(120); if (pts.some(q => Math.hypot(p.x - q.x, p.y - q.y) < 270) && foes.every(f => Math.hypot(p.x - f.x, p.y - f.y) > 360)) { start = p; break; } }
  return {
    id: 'hour' + h, night: true, index: h, number: '', name: nameSky(rng), latin: '', theme,
    palette: PALETTE_BY_HOUR[h] || 'dawn', w: W, h: H, seed: (run.seed + h * 131) >>> 0, scale, root,
    melody: pts.map((_, i) => [0, 2, 4, 7, 9, 11, 12, 14, 16, 7, 12][i]),
    stars: pts, edges, start: { ...start, a: rng() * TAU }, foes, holes, script, note: null,
    dark: theme === 'dark' ? 0.84 : 0, lonely: theme === 'lonely' ? 10 : 0, meteor: 26,
    wind: theme === 'wind' ? { strength: 560, period: 9, angle: rng() * TAU } : null, inkRate: 1 + k * 0.4,
    boss: theme === 'worm' ? 'The Bookworm' : theme === 'eclipse' ? 'The Blot' : null,
    lesson: { calm: 'Until dawn, then.', moths: 'Moths.', ink: 'Somebody knocked the bottle.', fish: 'Silverfish.', holes: 'Mind the holes.', dark: 'The lamps are out.', worm: 'It has been reading ahead.', wind: 'A window is open.', lonely: 'Keep them company.', eclipse: 'The last hour is the darkest.' }[theme],
  };
}

const FIRST = ['Drowned', 'Second', 'Borrowed', 'Sleepless', 'Crooked', 'Patient', 'Unfinished', 'Lesser', 'Quiet', 'Salted', 'Hollow', 'Northern', 'Forgotten', 'Lantern', 'Paper', 'Tilted', 'Winter', 'Left-Hand', 'Barefoot', 'Singing', 'Folded', 'Late'];
const THING = ['Kettle', 'Heron', 'Ladder', 'Oar', 'Key', 'Sparrow', 'Bell', 'Thimble', 'Harp', 'Lamb', 'Needle', 'Anchor', 'Teapot', 'Crow', 'Spoon', 'Comb', 'Umbrella', 'Goose', 'Scissors', 'Compass', 'Violin', 'Snail', 'Crown', 'Boot', 'Kite', 'Otter'];
export const nameSky = rng => `The ${rng.pick(FIRST)} ${rng.pick(THING)}`;
