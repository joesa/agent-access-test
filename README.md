# OrbitCalc

A full **scientific-calculator suite for students**, in one mobile-first web
page — with a 3D soul. Its heart is a bespoke calculator you can turn in your
hands, built with [three.js](https://threejs.org): drag it to rotate on every
angle, scroll or pinch to zoom, and press its keys on the 3D object, the
mirrored keypad, or your keyboard. Alongside it sit three more workspaces —
**Graph** (function plotting), **Chart** (bar/line/scatter/pie with
statistics) and **Program** (a TI-Basic-style interpreter) — plus an
**Algebra entry** that evaluates textbook expressions with real operator
precedence. Think of it as a pocket TI-Nspire you can pick up and turn.

It does classic-handheld arithmetic (immediate execution), scientific
functions, DEG/RAD trigonometry, a memory slot, a history tape that survives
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
npm test        # unit tests (engines, graphing, charting, programs, server)
node --test .plumb/checks/*.check.test.js   # acceptance checks
```

## Using it

Four tabs switch workspaces (arrow keys navigate; your last tab is
remembered). Everything stays in your browser.

### Calc — the 3D calculator

- **Rotate**: drag anywhere on the scene (mouse or one finger); the view never
  flips inside out. **Zoom**: scroll wheel or two-finger pinch.
- **Press keys**: click a 3D cap, a keypad button, or type. *Reset view* glides
  home; *Auto-rotate* adds a slow spin; *Help* lists everything.
- Keys work like a classic handheld — immediate execution: `2 + 3 × 4 = 20`.
- **Algebra entry** (side panel): full expressions with real precedence —
  `2 + 3 × 4 ^ 2 = 50`. Supports `sin cos tan` (+ inverses, hyperbolics) in
  DEG/RAD, `ln log exp √ cbrt abs int round min max mod gcd lcm nPr nCr`,
  postfix `!` and `%`, `π e ans`, implicit multiplication (`2π`, `3x`,
  `2sin(x)`), unicode operators (`× ÷ − √ ² ³`), scientific literals
  (`6.02E23`), and calculus: `d(x^3, x)` differentiates, `∫(x^2, x, 0, 3)`
  integrates. Results join the history tape.
- **History**: every `=` lands in the tape (last 100, stored in your browser);
  click an entry to reuse its result.

### Graph — plot functions of x

- Type up to eight functions (`sin(x)`, `x^2 - 4`, `0.5x`, `√(x)`, even
  `d(x^3, x)`); tick one to plot it. Parse errors show under the field.
- **Drag** to pan, **scroll/pinch** to zoom, **tap a curve** to trace its
  value. The toolbar has zoom, *Square* (equal axes) and *Reset*. Keyboard on
  the focused canvas: arrows pan, `+`/`−` zoom, `0` resets.
- **Table** lists x and f(x) (start, step, 5–50 rows); **Analysis** finds
  roots and intersections in view.
- Curves break at asymptotes — `1/x` and `tan(x)` never draw a fake vertical
  line through a pole.

### Chart — data in, charts out

- Type rows of **label / x / y** values into up to six named series.
- Draw **bar**, **line**, **scatter** or **pie** charts; tap anything to read
  its value.
- **Statistics**: n, sum, mean, median, min, max and sample σ per series, plus
  a least-squares fit (`y = a + bx`, r²) you can draw as a dashed line.

### Program — TI-Basic-style code

- Write programs with `Disp`, `Input`, `If/Then/Else`, `For … To … Step`,
  `While`, `Lbl/Goto/Return/Stop`, `Cls`, assignment with `=` or `→`, `'`
  comments and `:` chaining — the in-page *Command reference* lists it all.
- Six examples ship (sum, Fibonacci, times table, prime check, quadratic
  formula, calculus demo); save up to 24 programs in the browser library.
- Runs are guarded: endless loops stop after 200,000 steps, output is capped,
  and errors report their line number. `Ctrl/Cmd+Enter` runs; `Tab` indents.

### Keyboard (Calc workspace)

| Key | Action |
| --- | --- |
| `0`–`9`, `.`, `,` | digits and decimal point |
| `+` `-` `*` `/` or `x` | add, subtract, multiply, divide |
| `Enter` or `=` | equals (press again to repeat the last operation) |
| `Esc`, `C`, `Delete` | clear the calculation (memory and angle mode survive) |
| `Backspace` | delete the last digit |
| `%` | percent |
| `D` | toggle degrees / radians (applies to graphs and programs too) |

### What it calculates

- **Arithmetic**, immediate-execution like a classic handheld: `2 + 3 × 4 = 20`.
  Chaining, repeat-equals, `±`, `%` (`200 + 10% = 220`), backspace, clear.
- **Scientific**: `sin cos tan` (DEG/RAD aware), `π`, `e`, `ln`, `log`, `√`,
  `x²`, `1/x`, `x!` — applied to the displayed value, with clear errors for
  out-of-domain input (`90 tan` in degrees, `0 ln`, `√` of a negative, …).
- **Memory**: `M+` `M−` `MR` `MC`, with an `M` indicator on the screen.
- **Algebraic**: textbook precedence, functions, variables, `ans`, `d(`, `∫(`.

## How it is built

- `server.js` — static server (Node built-ins only): serves `/`, `/src/*`,
  `/vendor/three/*` (three.js from `node_modules`), with a strict CSP and no
  traversal. One port, one origin, no third-party requests.
- `src/calculator.js` — the handheld engine: key ids in, state snapshots out.
- `src/expression.js` — the textbook engine (tokenizer → parser → evaluator)
  shared by the Algebra entry, Graph and Program workspaces.
- `src/graph.js`, `src/charts.js` — pure graphing and charting maths
  (sampling, asymptote breaks, roots, intersections, statistics, regression).
- `src/program.js` — the pure, guarded program interpreter.
- `src/keys.js` — the 35-key layout, shared by the 3D scene, the HTML keypad
  and the engine.
- `src/scene.js` — three.js scene: bevelled shell, LCD canvas texture, key
  caps with canvas legends, press/hover animations, themes.
- `src/controls.js` — orbit controls written on pointer events (drag, wheel,
  pinch, damping, reset, auto-rotate).
- `src/graphui.js`, `src/chartui.js`, `src/programui.js` — the workspace UIs
  (canvases at device pixel ratio, theme colours read from CSS variables).
- `src/main.js` — wiring: workspace tabs, picking, keyboard, keypad, Algebra
  entry, history, themes, sound, announcements, render loop.
- `src/history.js`, `src/themes.js`, `src/audio.js` — store, theme data,
  WebAudio sounds.
- `test/` and `.plumb/checks/` — unit tests and acceptance checks; see
  `.plumb/spec.md` for the full map and `.plumb/prd.md` for requirements.

## Notes

- Version 2.0.0 replaced the repository's original word-count CLI
  (`wordcount`); the old code is gone, and the PRD keeps its requirements
  struck through for history.
- Everything you type stays in your browser (`localStorage`: history,
  settings, graphs, chart data, programs); the server stores nothing.
- Mobile-first: the app fits the viewport with per-workspace scrolling, 16 px
  inputs (no focus-zoom), thumb-sized targets and safe-area padding — no
  sideways scrolling, no overlaps, from 320 px phones up.