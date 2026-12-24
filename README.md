# NOVASLING

*The night sky was a drawing. Someone spilled the ink.*

You are the last spark on a living star atlas, gold leaf on dyed vellum. Hold to
swing round a star, let go to fly. Your path burns as a gold line, and when it
closes a ring, everything inside is caught: stars light, ink burns away, the
things living in the ink turn to gold. Finish a constellation and the creature
in it wakes, climbs off the page and runs.

![The title page](docs/title.jpg)

| | |
|---|---|
| ![Flying plate III](docs/play.jpg) | ![The Stag wakes](docs/wake.jpg) |

## Play

Play it at **[novasling.ismaiiso.live](https://novasling.ismaiiso.live)**, or open
`index.html` in a current Chrome or Edge. That one file is the whole game:
no installation, no server, no network, no downloads.

To install it as an app and play offline, serve the folder over `https://` (or
`http://localhost`) and use the browser's install command. See
[Platforms](#platforms).

## Controls

Everything is one button.

| Device | Hold and let go | Choose a star | Menus | Pause |
|---|---|---|---|---|
| Mouse | Left button | Point near it | Click | Esc, P or the pause mark |
| Touch | Press anywhere | Press near it | Tap | The pause mark |
| Keyboard | Space, Enter, Z, X, J or Shift | Lean with the arrows or WASD | Arrows, Enter, Esc | Esc or P |
| Controller | Any face button or trigger | Lean with the left stick or D-pad | Stick, A, B | Start |

- **Swing** all the way round a star to light it.
- **Catch it from further away** and the ring is wider. One ring can hold several stars.
- **Hold until the ring round the spark fills**, then let go: a nova. It burns through ink and creatures, and nothing can hurt you while it lasts.
- **Linger near a blank patch** and your heat may bring up lemon juice ink. Close a ring round it to keep the letter.

Settings offer tap to hold (no holding down), gentle light (flames never go
out), less motion, separate volumes, camera shake, vibration and picture quality.

## What is in it

- **The Atlas**: 12 hand-placed plates in 4 books, each with its own idea, 3 seals to earn and a hidden letter.
- **The Long Night**: 12 invented skies in a row, one note in the margin between each. *Tonight's sky* is the same for everyone on a given date. However it ends, your stars become a named constellation you keep.
- **Four sparks** to carry the light, unlocked with seals.

## Work on it

There are no dependencies to install. Node 20 or newer runs the tools.

| Command | What it does |
|---|---|
| `npm run dev` | Serves the source at `http://localhost:8080/dev.html` |
| `npm run build` | Packs `src/` into `index.html`, and writes `manifest.webmanifest` and `sw.js` |
| `npm run icons` | Draws the app icons with the game's own renderer |
| `npm test` | Runs everything |
| `npm run test:rules` | The rules, saves and all levels, without a browser (about 40 s) |
| `npm run test:browser` | The finished build in Chrome and Edge (about 4 min). Add `-- chrome` or `-- edge` for one |

`index.html`, `manifest.webmanifest` and `sw.js` are generated. Edit `src/` and
build again. The browser tests look for Chrome and Edge in their usual places;
set `BROWSER_PATH` to use another Chromium browser.

How it is put together, and why: [docs/DESIGN.md](docs/DESIGN.md).

## Platforms

Only the first two rows below have been run. The rest should work, because the
game uses nothing beyond WebGL 2, Web Audio and Pointer Events, but nobody has
tried it there yet.

| Platform | Status | How to run or install |
|---|---|---|
| Windows 10, Chrome 159 | **Tested** | Open `index.html`, or serve it and choose *Install page as app* |
| Windows 10, Edge 159 | **Tested** | The same, under *Apps* |
| Phone and tablet screens, touch | Tested by emulation in desktop Chrome only, never on a device | |
| Controllers | Tested with a simulated controller only | Plug it in and press a button |
| macOS, Linux (Chrome, Edge) | Not tested | Open `index.html` |
| Safari 15.4 or newer (macOS, iOS, iPadOS) | Not tested | Serve over `https://`, then *Share*, *Add to Home Screen* or *Add to Dock* |
| Firefox | Not tested | Open `index.html` |
| Android, Chrome | Not tested | Serve over `https://`, then *Install app* |

There is no App Store, Play Store or desktop installer build. To make one, wrap
the built folder in a web shell such as Capacitor (Android, iOS) or Electron
(Windows, macOS, Linux). None of that is set up here.

**Hosting.** `node tools/build.mjs dist` writes the complete site to `dist/`,
ready for any static host. On Vercel, `vercel.json` does this on every push to
`main`. Offline play and installing need `https://`.

## If something goes wrong

- **"The page will not open"** means the browser has no WebGL 2. Turn on hardware acceleration, or update the browser.
- **It runs slowly, or looks blocky, on a PC**: the browser is probably not using the graphics chip. In Chrome
  or Edge open the settings, search for *graphics acceleration*, turn it on and restart the browser. The game
  spots this, says so, and switches to a lighter way of drawing that stays smooth until then.
- **It still runs slowly**: *Settings*, *Picture*. *Auto* lowers the resolution by itself when frames run late.
- **Progress** is kept in this browser, in two copies, so one damaged copy costs nothing. Clearing site data erases it. A page opened from disk and a page opened from a server keep separate progress.

## The original

This began as *Astral Tether: Odyssey*, which is kept as it was in
[legacy/astral-tether.html](legacy/astral-tether.html) and under the Git tag `original`.
