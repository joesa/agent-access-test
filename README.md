# OrbitCalc

A bespoke, feature-rich **3D calculator you can turn in your hands**, built
with [three.js](https://threejs.org). Drag the calculator to rotate it on
every angle, scroll or pinch to zoom, and press its keys — on the 3D object,
on the mirrored keypad panel, or on your keyboard.

It does classic-handheld arithmetic (immediate execution), scientific
functions, a memory slot, DEG/RAD trigonometry, a history tape that survives
reload, four themes and synthesised key sounds — all served by a tiny
zero-dependency Node server, with three.js installed from npm and served
locally (no CDN, no build step).

## Requirements

Node.js 18 or newer. One runtime dependency (`three`), installed with npm.

```sh
npm install     # installs three
npm start       # serves the app on http://localhost:3000 (or $PORT)
```

Then open the printed URL. For development:

```sh
npm test        # unit tests (engine, history, themes, server) — no framework
node --test .plumb/checks/*.check.test.js   # acceptance checks
```

## Using it

- **Rotate**: drag anywhere on the scene (mouse or one finger). The calculator
  turns on every axis; the view never flips inside out.
- **Zoom**: scroll wheel, or a two-finger pinch.
- **Press keys**: click a 3D cap, a keypad button in the side panel, or type.
- **Reset view** glides back to the default angle; **Auto-rotate** adds a slow
  showcase spin; **Help** lists everything.

### Keyboard

| Key | Action |
| --- | --- |
| `0`–`9`, `.`, `,` | digits and decimal point |
| `+` `-` `*` `/` or `x` | add, subtract, multiply, divide |
| `Enter` or `=` | equals (press again to repeat the last operation) |
| `Esc`, `C`, `Delete` | clear the calculation (memory and angle mode survive) |
| `Backspace` | delete the last digit |
| `%` | percent |
| `D` | toggle degrees / radians |

### What it calculates

- **Arithmetic**, immediate-execution like a classic handheld: `2 + 3 × 4 = 20`.
  Chaining, repeat-equals, `±`, `%` (`200 + 10% = 220`), backspace, clear.
- **Scientific**: `sin cos tan` (DEG/RAD aware), `π`, `e`, `ln`, `log`, `√`,
  `x²`, `1/x`, `x!` — applied to the displayed value, with clear errors for
  out-of-domain input (`90 tan` in degrees, `0 ln`, `√` of a negative, …).
- **Memory**: `M+` `M−` `MR` `MC`, with an `M` indicator on the screen.
- **History**: every `=` lands in the tape (last 100, stored in your browser);
  click an entry to reuse its result.

## How it is built

- `server.js` — static server (Node built-ins only): serves `/`, `/src/*`,
  `/vendor/three/*` (three.js from `node_modules`), with a strict CSP and no
  traversal. One port, one origin, no third-party requests.
- `src/calculator.js` — the pure engine: key ids in, state snapshots out.
- `src/keys.js` — the 35-key layout, shared by the 3D scene, the HTML keypad
  and the engine.
- `src/scene.js` — three.js scene: bevelled shell, LCD canvas texture, key
  caps with canvas legends, press/hover animations, themes.
- `src/controls.js` — orbit controls written on pointer events (drag, wheel,
  pinch, damping, reset, auto-rotate).
- `src/main.js` — wiring: picking, keyboard, keypad, history, themes, sound,
  announcements, render loop.
- `src/history.js`, `src/themes.js`, `src/audio.js` — store, theme data,
  WebAudio sounds.
- `test/` and `.plumb/checks/` — unit tests and acceptance checks; see
  `.plumb/spec.md` for the full map and `.plumb/prd.md` for requirements.

## Notes

- Version 2.0.0 replaced the repository's original word-count CLI
  (`wordcount`); the old code is gone, and the PRD keeps its requirements
  struck through for history.
- Everything you type stays in your browser (`localStorage`); the server
  stores nothing.