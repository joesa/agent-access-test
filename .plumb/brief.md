# OrbitCalc — brief

## What it is

OrbitCalc is a full scientific-calculator suite for students — a TI-Nspire-class
toolkit in one mobile-first web page, with a 3D soul. Its heart is a bespoke
calculator you turn in your hands: a three.js scene renders a glossy handheld —
shell, LCD and 35 key caps, all generated in code — that the visitor drags to
rotate on every angle and zooms with the wheel or a pinch. Alongside it, three
more workspaces cover graphing, charting and programming, and an Algebra entry
brings textbook expressions (real operator precedence, `ans`, even numerical
derivatives `d(f, x)` and integrals `∫(f, x, a, b)`) to the calculator page.
It was built from this repository's earlier life as a word-count CLI (issue
#12 asked for the conversion).

## Who it's for

Students and teachers doing school/college math and science: everyday
arithmetic on a physical-feeling calculator, homework-style expressions,
function graphs for algebra and calculus, charts with statistics for data
work, and a small TI-Basic-style language for programming assignments — on a
phone, at a desk, or anywhere between. No account, no sign-in, nothing shared —
the page works on load and remembers only inside the visitor's browser. It also
works without a mouse (full keyboard support) and without WebGL (the keypad and
the other workspaces keep going).

## Pages and data

One page (`index.html`) with a four-tab workspace bar (Calc · Graph · Chart ·
Program; arrow-key navigable, last tab remembered):

- **Calc** — the 3D stage (drag to rotate, wheel/pinch to zoom, click keys),
  an Algebra entry line (precedence expressions; results join the tape), the
  HTML keypad mirroring all 35 keys, and a history tape of the last 100
  calculations (click an entry to reuse its result).
- **Graph** — up to eight functions of x plotted on a canvas: pan/pinch/zoom,
  tap-to-trace, Square (equal axes) and Reset window, editable window bounds,
  a value table, and Analysis listing roots and intersections in view. Curves
  break at asymptotes (1/x, tan) instead of faking vertical lines.
- **Chart** — typed label/x/y rows in up to six series, drawn as bar, line,
  scatter or pie charts with nice-scaled axes and tap-to-read values, plus
  per-series statistics (n, sum, mean, median, min, max, σ) and a
  least-squares fit line (slope, intercept, r²).
- **Program** — a TI-Basic-style editor and output console: `Disp`, `Input`,
  `If/Then/Else`, `For/To/Step`, `While`, `Lbl/Goto/Return/Stop`, `Cls`,
  `=`/`→` assignment, `'` comments. Six examples ship; runs are guarded (step,
  output, nesting and length caps) and errors report their line. A 24-slot
  library keeps saved programs.

Stored data, all client-side in `localStorage` (no server-side storage, no
database, no cookies) under `orbitcalc.*` keys:

- `orbitcalc.history.v1` — history entries `{expression, result}`, newest
  first, capped at 100. Calculator arithmetic only; nothing sensitive.
- `orbitcalc.settings.v1` — theme id, sound on/off, last workspace.
- `orbitcalc.graph.v1` — window, up to eight function expressions, table
  settings.
- `orbitcalc.charts.v1` — chart type, fit toggle, series and rows.
- `orbitcalc.programs.v1` / `orbitcalc.program.current.v1` — saved programs
  (max 24) and the editor's last source.

Everything stored is maths the user can see on screen; none of it is personal
or sensitive data.

## Endpoints

Served by `server.js` (Node built-ins only, one port):

- `GET /` — the app shell.
- `GET /src/*` — the app's ES modules and stylesheet.
- `GET /vendor/three/*` — three.js from `node_modules`.
- `GET /favicon.svg`, `GET /robots.txt`.
- Anything else: 404; non-GET/HEAD: 405. Traversal is refused.

No API, no uploads, no third-party requests.

## Outside services

None. Three.js comes from npm and is served locally; sounds are synthesised
with WebAudio; icons, textures and chart glyphs are drawn in code; program
`Input` asks through the browser's own `prompt`.

## Conventions

- Pure logic lives in DOM-free modules (`calculator.js`, `expression.js`,
  `graph.js`, `charts.js`, `program.js`, `history.js`, `themes.js`, `keys.js`)
  and is unit-tested with `node --test` (`npm test`).
- `src/keys.js` is the single source of truth for the 3D keypad's keys; the
  scene, the HTML keypad and the engine dispatcher all read it.
- `src/expression.js` is the one expression brain: the Algebra entry, the
  Graph workspace and the Program workspace all parse and evaluate through it,
  so `^`, `√` and friends mean the same thing everywhere.
- Workspace UIs (`graphui.js`, `chartui.js`, `programui.js`) are factories
  created lazily when their tab first shows; canvases size at device pixel
  ratio and read theme colours from CSS custom properties at draw time.
- Themes are one definition (`themes.js`) driving both 3D materials and CSS
  custom properties; plot palettes switch on `color-scheme`.
- The server attaches a strict CSP and friends to every response; the page has
  no inline script or style, and nothing ever `eval`s — program text runs on
  the pure interpreter.
- Acceptance checks live in `.plumb/checks/`, one file per requirement group,
  each naming its requirement id on the first line.
- Requirements live in `.plumb/prd.md` (ids are stable; removed ones stay,
  struck through); this brief and `.plumb/spec.md` describe the app as built.