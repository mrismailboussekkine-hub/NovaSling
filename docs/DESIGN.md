# How NOVASLING works, and why

## The idea

One sentence decides most arguments: **you are a flame, and everything else is
paper, gold and ink.**

- Light comes from the spark, from stars and from hot gold. Nothing else glows.
- The world is a page. It has grain, an edge, a frame, and a desk under it. Changing scene turns the page.
- Gold is a reward. It appears where a ring closes, and only there.
- The interface is printed on the same sheet. The pointer, or the focused button, carries a candle.

The player has one verb: hold, then let go. Every mechanic has to be reachable
through it. Tight or wide circles, early or late release, a full charge or a
quick flick are all the same button.

## The map

```
src/
  main.js            starts the game, installs the service worker when hosted
  game.js            the director: stages, transitions, camera, scoring, flow
  core/              math, saves, input
  sim/               the rules. No DOM, no drawing, no sound
    world.js           flight, line, loops, stars, scoring
    ink.js             the spreading ink, a reaction-diffusion field
    foes.js            creatures and the two bosses
    bot.js             the autopilot: title screen, tests
  data/              plates, creatures, palettes, sparks, margin notes, Long Night
  render/            WebGL 2: page, gold, relief creatures, light, particles, labels
  audio/             every sound, synthesised; the music that follows play
  ui/                menus, HUD and their styles
tools/               build, dev server, icons, browser driver, test runner
tests/               rules and levels (Node), the finished build (Chrome, Edge)
```

`World.step(dt, input)` is the only way the rules advance, always at 1/120 s. It
reports what happened as a list of plain events. `game.js` turns events into
sound, particles, shake and text. The rules never call outwards, which is why
whole nights can be simulated in seconds.

## Decisions

**No engine and no dependencies.** The look rests on a handful of unusual
shaders, and the game is one mechanic deep. An engine would have added megabytes
and hidden the parts that matter. The cost is a browser driver and a bundler of
our own, both small.

**One HTML file.** The original was a file you double-click, and that is worth
keeping. ES modules do not load from `file://`, so `tools/build.mjs` packs them
in. The same file, hosted, becomes an installable app.

**The rules are deterministic per seed.** Each world owns its random numbers.
*Tonight's sky* depends on this, and so do the tests.

**The ink breathes.** A spilled bottle feeds ink out to a fixed distance, then
the ink draws back before it creeps out again. An earlier version only spread. A
bottle beside a star could hold it under for good, and a sky could become
impossible to finish. The night simulation in `tests/night.test.mjs` found it.

**The few strokes seal is measured, not guessed.** Each target was set against a
search for the shortest solution on that plate. Most need at least one wide
circle round two or more stars.

**Quality is a pixel budget.** Settings set how many pixels are drawn (0.42 to
4.6 million), not a scale factor, so a phone and a 4K monitor on *Medium* cost
about the same. *Auto* starts at *High* (*Medium* on touch screens) and steps
down when frames run late. If fewer pixels do not help, the browser itself is
capped (battery savers hold it to 30 frames), so the picture is given back.

**A PC without graphics acceleration is a real case.** Some browsers have it
switched off, and then the processor draws every pixel. The full picture ran at
2.5 frames a second there. The *lite* path paints the bare page and its grain
once per plate, lights it at half size, skips HDR and bloom, and applies the film
curve in the last pass. It draws at a whole fraction of the screen, because the
browser takes 24 ms to stretch a picture smoothly over a full HD window and almost
nothing to repeat pixels. On the same dual-core laptop it now runs at about 60.
Very weak graphics chips reach the same path through *Auto*.

**Costly textures are baked once.** Paper grain and crumpled leaf are rendered to
tiles at startup, in two passes. Doing it in one shader took over two seconds to
compile on an integrated GPU.

**Sound is synthesised.** Plucked strings, bowed pads, ink and paper are all
computed. Each star is a note of its constellation's melody, so finishing a plate
finishes the tune.

## Things that must stay true

- The first press always catches something. `World.safeStart` moves the start within reach of a star.
- No plate can become unwinnable. If you add something that hides or removes a star, prove it with the plate tests.
- A bottle must sit where a star's orbit can go round it.
- Nothing in `sim/` touches the DOM.
- Text on the page meets contrast on its own palette. Bone is a light page, and flips its text colour.
- `calm` replaces page turns with fades and holds the camera still. New camera movement has to respect it.

## Staying up

| What goes wrong | What happens |
|---|---|
| A frame throws | It is logged and skipped. Five close together return to the title with progress intact |
| The graphics context is lost | The game pauses, rebuilds every texture and shader, and carries on |
| No WebGL 2 | A plain page says so and what to do |
| No audio, or audio blocked | The game plays silent |
| Storage blocked or full | The game plays, and says progress will not be kept |
| A save is damaged | Two checksummed copies are written in turn. The older one is used, and the player is told |
| Both are damaged | A clean start. The damaged text is kept under `novasling.save.damaged` |
| A save holds nonsense | Every field is checked and clamped on load |
| The window loses focus or the tab is hidden | The game pauses and lets go of every button |

## Adding a plate

Add an entry to `src/data/plates.js` (creature, lesson, target, stars come from
the creature) and a creature to `src/data/creatures.js` (parts are tapered
strokes, stars sit on them). The tests check that the figure is connected, the
opening is within reach, and the autopilot can finish it from three seeds.

## Saves

`localStorage` keys `novasling.save.a` and `novasling.save.b`, each
`{ v, n, sum, body }`: format version, write counter, checksum, contents as text.
`sanitize()` in `src/core/save.js` is the only description of what is valid.
