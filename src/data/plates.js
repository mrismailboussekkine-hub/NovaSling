import { CREATURES } from './creatures.js';
import { TAU, makeRng } from '../core/math.js';

export const PLATE_W = 2100, PLATE_H = 1360, UNIT = 465;
const X = x => PLATE_W / 2 + x * UNIT, Y = y => PLATE_H / 2 + y * UNIT;
const at = (x, y) => ({ x: X(x), y: Y(y) });

export const BOOKS = [
  { id: 'indigo', title: 'Indigo', plates: [0, 1, 2] },
  { id: 'verdigris', title: 'Verdigris', plates: [3, 4, 5] },
  { id: 'cinnabar', title: 'Cinnabar', plates: [6, 7, 8] },
  { id: 'bone', title: 'Bone', plates: [9, 10, 11] },
];

// `lesson` is what the plate teaches. `note` is written in lemon juice: it
// only shows when the flame comes near.
const RAW = [
  { creature: 'hare', lesson: 'Circle a star to light it.', par: 5,
    start: [0.1, 0.62, -0.7], note: [-1.55, -0.85], text: 'Wren would not sleep. So I drew the dark a hare, and told her it was only running.',
    script: [{ foe: 'blot', lit: 3, delay: 3, every: 16, max: 1 }] },
  { creature: 'heron', lesson: 'Moths love a flame. Circle them too.', par: 6, meteor: 30,
    start: [-0.8, -0.55, 0.4], note: [1.45, 0.8], text: 'She asks how I know where each star goes. I tell her I wait, like the heron, and they come.',
    script: [{ foe: 'moth', lit: 1, delay: 2, every: 9, max: 2 }, { foe: 'blot', lit: 4, delay: 4, every: 14, max: 1 }] },
  { creature: 'whale', lesson: 'Ink drowns stars. Circle the bottle to burn it dry.', par: 6, meteor: 34,
    start: [0.1, -0.9, 0.5], note: [1.6, -0.95], text: 'I spilled a little ink today. I said it was a whale. She believed me. I nearly did.',
    foes: [{ kind: 'well', p: [-0.12, 0.2], spawn: 11, max: 2, pool: 150 }],
    script: [{ foe: 'moth', lit: 3, delay: 4, every: 12, max: 2 }] },

  { creature: 'serpent', lesson: 'Some stars will not sit still.', par: 6, meteor: 32, roam: [1, 2, 4, 5, 7],
    start: [0.75, 0.6, -0.9], note: [-1.6, -0.9], text: 'The lines have begun to wander. I blame the pen.',
    script: [{ foe: 'moth', lit: 2, delay: 3, every: 9, max: 2 }, { foe: 'blot', lit: 3, delay: 2, every: 11, max: 2 }] },
  { creature: 'owl', lesson: 'You are the only light here.', par: 9, dark: 0.86, meteor: 28,
    start: [0, 0.5, -1.2], note: [1.65, 0.95], text: 'The doctor lit a candle and asked me how many. I said, one. He did not write it down.',
    script: [{ foe: 'moth', lit: 1, delay: 3, every: 7, max: 3 }] },
  { creature: 'stag', lesson: 'Silverfish eat the line you draw.', par: 8, meteor: 32, roam: [0, 5],
    start: [-0.2, 0.55, 0.2], note: [-1.6, 0.9], text: 'The dark comes in from the edges. I draw the middle of things now.',
    foes: [{ kind: 'well', p: [-1.62, -0.72], spawn: 12, max: 2, pool: 110 }],
    script: [{ foe: 'fish', lit: 1, delay: 1, every: 8, max: 3 }, { foe: 'blot', lit: 4, delay: 3, every: 12, max: 2 }] },

  { creature: 'carp', lesson: 'Something has eaten through the page. Fly in.', par: 8, meteor: 32,
    start: [-0.1, -0.2, 0.3], note: [1.7, -0.95], text: 'There are holes in the page where I was sure I had drawn a sky.',
    holes: [[[1.62, 0.62], [-1.75, 0.28]], [[-0.98, -0.92], [0.5, 0.98]]],
    script: [{ foe: 'moth', lit: 1, delay: 3, every: 8, max: 2 }, { foe: 'fish', lit: 3, delay: 2, every: 10, max: 2 }, { foe: 'blot', lit: 4, every: 12, max: 2 }] },
  { creature: 'ship', lesson: 'Mind the wind.', par: 9, meteor: 30, wind: { strength: 620, period: 9, angle: 0.15 },
    start: [-0.2, 0.45, -0.8], note: [-1.7, -0.95], text: 'Wren has gone to sea with my best chart. I could not tell her I no longer see it.',
    foes: [{ kind: 'well', p: [-1.72, 0.92], spawn: 0, pool: 130 }, { kind: 'well', p: [1.75, 0.9], spawn: 12, max: 2, pool: 130 }],
    script: [{ foe: 'moth', lit: 2, delay: 2, every: 7, max: 3 }] },
  { creature: 'moth', lesson: 'Something has been reading this book.', par: 8, meteor: 26, boss: 'The Bookworm',
    start: [0, 0.3, -1.57], note: [-1.75, 0.95], text: 'If you are reading this, you held a flame to it. Lemon juice, little moth. You remembered.',
    foes: [{ kind: 'worm', p: [1.4, 0.95], segments: 12 }],
    script: [{ foe: 'moth', after: 14, every: 13, max: 2 }] },

  { creature: 'fox', lesson: 'A star alone burns out. Light its neighbour.', par: 7, lonely: 9, meteor: 26,
    start: [0.05, 0.45, -0.5], note: [1.7, 0.95], text: 'A star on its own goes out. I have checked this carefully.',
    script: [{ foe: 'moth', lit: 2, delay: 3, every: 8, max: 2 }, { foe: 'blot', lit: 3, delay: 3, every: 10, max: 2 }] },
  { creature: 'elephant', lesson: 'It remembers everything you have learned.', par: 10, meteor: 26, roam: [6, 5],
    start: [-0.1, 0.55, -0.6], note: [-1.72, -0.95], text: 'I cannot see the page. I know every animal on it by heart.',
    foes: [{ kind: 'well', p: [-1.72, 0.8], spawn: 13, max: 2, pool: 130 }, { kind: 'well', p: [1.7, -0.62], spawn: 0, pool: 130 }],
    holes: [[[-1.5, -0.45], [0.95, 0.42]]],
    script: [{ foe: 'fish', lit: 2, delay: 2, every: 9, max: 2 }, { foe: 'moth', lit: 1, delay: 4, every: 9, max: 3 }] },
  { creature: 'hand', lesson: 'It opens its eye. Catch it, and go all the way round.', par: 9, meteor: 24, boss: 'The Blot',
    start: [-1.3, 0.2, -1.2], note: [1.7, -0.95], text: 'Somebody is turning the pages. Somebody brought a light. Draw with me, Wren.',
    foes: [{ kind: 'eclipse', p: [0.02, -0.12], hp: 6 }], script: [] },
];

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
export const roman = n => ROMAN[n - 1] || String(n);

export const PLATES = RAW.map((r, i) => {
  const c = CREATURES[r.creature], rng = makeRng(500 + i), roam = new Set(r.roam || []);
  return {
    ...r, id: r.creature, index: i, number: roman(i + 1), name: c.name, latin: c.latin,
    palette: BOOKS[Math.floor(i / 3)].id, w: PLATE_W, h: PLATE_H, seed: 1000 + i, dark: r.dark || 0,
    melody: c.melody, scale: ['dorian', 'lydian', 'phrygian', 'major'][Math.floor(i / 3)], root: [50, 55, 48, 50][Math.floor(i / 3)],
    stars: c.stars.map(([x, y, mag], k) => {
      const s = { ...at(x, y), mag };
      if (roam.has(k)) {
        const phase = rng() * TAU, rx = 70 + rng() * 45, ry = 45 + rng() * 40;
        s.roam = { cx: s.x, cy: s.y, rx, ry, phase, period: (11 + rng() * 5) * (rng() < 0.5 ? -1 : 1) };
      }
      return s;
    }),
    edges: c.edges, start: { ...at(r.start[0], r.start[1]), a: r.start[2] },
    foes: (r.foes || []).map(f => ({ ...f, ...at(f.p[0], f.p[1]) })),
    holes: (r.holes || []).map(([a, b]) => [at(...a), at(...b)]),
    note: { ...at(...r.note), text: r.text },
  };
});
