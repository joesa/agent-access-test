# agent-access-test: technical spec

## Overview: the app, and how it is put together

OrbitCalc is a single-page web application with four workspaces behind a tab bar: **Calc** (the 3D handheld + Algebra entry + keypad + history), **Graph** (function plotting), **Chart** (data charts + statistics) and **Program** (a TI-Basic-style interpreter). A zero-dependency Node HTTP server (`server.js`) serves one HTML document, the app's ES modules under `/src`, and three.js from `node_modules` under `/vendor/three` — one origin, one port, no build step, no CDN. The browser loads the modules directly (`<script type="module">`), and three.js is imported by absolute URL (`/vendor/three/build/three.module.js`), which is why no import map is needed and the CSP can stay at plain `script-src 'self'`.

The code is split so that all logic lives apart from everything visual:

- `src/calculator.js` is the classic-handheld state machine (the 3D keypad's engine): key ids in, a plain state snapshot out, immediate execution, memory, DEG/RAD. Pure and synchronous, unit-tested.
- `src/expression.js` is the *textbook* engine shared by the Algebra entry, the Graph workspace and the Program workspace: a tokenizer + Pratt parser + evaluator with real operator precedence (right-associative `^`, unary minus looser than `^`, postfix `!`/`%` tightest), implicit multiplication (`2π`, `3(4+1)`, `2sin(x)`), ~30 functions, variables/`ans`, comparisons and short-circuit `and/or/xor/not`, the numerical derivative `d(f, x)` (central difference) and Simpson's-rule `∫(f, x, a, b)`. `parseExpressionAt(tokens, pos)` is cursor-based so the program parser builds statements on top of the same tokenizer (program mode adds `:` separators, `'` comments and newline tokens).
- `src/graph.js` is pure graphing math: window helpers (`zoomWindow`, `shiftWindow`, `squareWindow`), `niceStep`/`niceTicks`, `sampleFunction`, `buildSegments` (breaks curves at undefined values and asymptotes — a huge jump that straddles the window, or two points far outside on opposite sides), `findRoots`/`findIntersections` (scan + bisection with asymptote-fake rejection), `makeTable`.
- `src/charts.js` is pure charting math: row normalisation, `summarize` (n/sum/mean/median/min/max/range/sample σ), `linearRegression` (slope, intercept, Pearson r, r²), `computeYDomain` (bars anchor at zero), `barLayout` (grouped categories), `pieData`, `chartTicks`, `formatTick`.
- `src/program.js` is the interpreter: it compiles a flat statement list with jump targets (so `Goto` works anywhere) and runs it with a program counter. Language: `Lbl/Goto/Return/Stop`, `If/Then/Else/End If` (block or one-line), `For … To … Step … End For` (bounds tested before the first pass; `End`/`Next` closers), `While … End While`, `Disp/Print/Echo`, `Input` (host-provided `io.input`), `Cls`, assignment via `=`, `→` or `Let`, `'` comments, `:` chaining. Hard guards: 200,000 steps, 500 output lines, 24 nesting levels, 20,000 source characters; errors carry line numbers. Never `eval` — expressions go through `src/expression.js`.
- `src/keys.js` is the single source of truth for the 35 keys: id, drawn label, spoken name, colour category. The 3D scene, the HTML keypad and the engine's dispatcher all read from it.
- `src/scene.js` owns the 3D: renderer, lights, the bevelled-extrusion shell, the LCD canvas texture, per-key canvas legends, press/hover/glow animations and theme switching. Visual-only; picking is done by the caller.
- `src/controls.js` implements orbit behaviour from scratch on pointer events (drag rotates, wheel/pinch zoom, damping, polar clamp, reset, auto-rotate).
- `src/graphui.js`, `src/chartui.js`, `src/programui.js` are the workspace UIs (lazy-initialised the first time their tab is shown): canvases sized at device pixel ratio with `ResizeObserver`, theme colours read from CSS custom properties at draw time, curve palettes chosen from `color-scheme`. Graph: pan/pinch/wheel/keyboard, tap-to-trace, function rows with inline errors, window fields, value table, roots/intersections analysis. Chart: series editor (label/x/y grid), bar/line/scatter/pie drawing, tap-to-read, statistics + optional dashed regression line. Program: editor (Tab indents, Ctrl/Cmd+Enter runs), output console, six examples, a 24-slot library and current-source autosave.
- `src/main.js` is the shell: it wires engine ↔ scene ↔ keypad ↔ keyboard ↔ history ↔ themes ↔ sound ↔ workspaces ↔ Algebra entry, owns the render loop (only while the Calc tab is active) and resizing, and exposes a small `window.__orbitcalc` hook for automated browser checks.
- `src/history.js` and `src/themes.js` are pure data/store modules with injectable backends (localStorage in the browser, in-memory in tests).
- `src/audio.js` synthesises key sounds with WebAudio on demand.

The Calc workspace keeps the classic-handheld model — binary operators evaluate as they are entered (`2 + 3 × 4` is `(2 + 3) × 4`), unary functions apply to the displayed value, `=` repeats its last operation. The Algebra entry uses the textbook model (`2 + 3 × 4 ^ 2` is `50`). Number formatting (`formatNumber`) rounds to 12 significant digits and switches to exponential notation outside `1e-9 … 1e12`, so `0.1 + 0.2` reads `0.3` in both.

## Files and folders: what goes where

- `server.js` — static server. Routes: `/` and `/index.html` (the shell), `/favicon.svg`, `/robots.txt`, `/src/*` from `src/`, `/vendor/three/*` from `node_modules/three/`. Resolves every request inside its allowed root (traversal → 403), allow-lists extensions, answers GET/HEAD only (else 405), and attaches the security headers to every response. Exports `createAppServer()`; listens on `0.0.0.0:$PORT` only when run directly. Unchanged by the workspace work.
- `index.html` — the shell: top bar (angle mode, theme, sound, auto-rotate, reset view, help), the `role="tablist"` workspace bar, four `role="tabpanel"` sections (Calc: stage + panel with Algebra entry, keypad and history; Graph; Chart; Program), an `aria-live` announcer, and the help `<dialog>`. No inline script or style anywhere, so the CSP needs no exceptions.
- `src/main.js` — application shell: the single `handleKey(keyId)` path for the 3D keys/keypad/keyboard, `setWorkspace(id)` tab switching (persisted, arrow-key navigable, lazy view creation), the Algebra entry (`evaluateAlgebra`, feeding `ans` and the history tape), keyboard map (ignoring text fields and the focused graph canvas), raycast picking with a 6 px click-vs-drag threshold, theme CSS-variable painting, settings persistence, the render loop gated on the Calc tab, and `ResizeObserver`.
- `src/scene.js`, `src/controls.js`, `src/keys.js`, `src/themes.js`, `src/audio.js`, `src/history.js` — as before (unchanged).
- `src/expression.js`, `src/graph.js`, `src/charts.js`, `src/program.js` — pure engines (see overview).
- `src/graphui.js`, `src/chartui.js`, `src/programui.js` — workspace UIs (see overview). Each exports `create*Workspace(root, {storage, announce, getAngleMode})` returning `{refresh, redraw, workspaceId}`; main.js calls `refresh()` on angle changes and `redraw()` on theme changes.
- `src/styles.css` — page chrome and layout. Every colour is a CSS custom property that `main.js` sets from the active theme. Mobile-first: `100dvh` full-viewport column, per-workspace internal scrolling, sticky plots on narrow screens, 16 px inputs, `pointer: coarse` target bumps, safe-area padding; includes the narrow-screen block, focus styles and the reduced-motion block.
- `favicon.svg` — the app icon, served at `/favicon.svg`.
- `test/*.test.js` — unit tests for both engines, graphing, charting, programming, history, themes and server (Node's built-in runner; `npm test`).
- `.plumb/checks/*.check.test.js` — acceptance checks, one file per requirement group; each names its requirement on its first line (`// plumb-requirement: R26`). HTTP checks prefer a live app via `PLUMB_APP_URL`/`APP_URL`/`BASE_URL`/`PORT` and otherwise boot `createAppServer()` in-process on an ephemeral port; engine checks import the pure modules directly; UI checks grep the served sources.
- `.plumb/preview.json` — `{"command": ["npm", "run", "start"], "install": ["npm", "ci"]}` so the preview installs dependencies and starts the server on `$PORT`.
- `package.json` — `"type": "module"`, `engines.node >= 18`, scripts `start` (`node server.js`) and `test` (`node --test`), one dependency: `three`.

## Security: sign-in, who may read and change what, input checks

There is no sign-in, no user, no session and no stored server-side data, so there is nothing to authorise: every visitor gets the same static app and their own localStorage. The security surface is therefore the server and the page:

- **CSP**: `default-src 'self'; script-src 'self'; style-src 'self'; … object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. No `unsafe-inline`, no `unsafe-eval`; the page contains no inline script or style, and no code path uses `eval`/`new Function` — programs run on the pure interpreter.
- **Headers on every response**: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, a restrictive `Permissions-Policy`, and `Cache-Control: no-cache`.
- **Traversal**: request paths are decoded once, then resolved inside the route's root; anything escaping it gets 403, unknown routes 404, null bytes 400.
- **Surface**: only GET/HEAD (405 otherwise); only allow-listed extensions; no directory listings; `/package.json`, `/server.js` and test files are not routes.
- **Input checks in the app**: key ids are matched against the fixed `KEY_LAYOUT` set (unknown ids are ignored); history, announcement, console and error strings are inserted with `textContent`, never HTML; stored workspace state is validated and capped on load (function count, expression length, series/row counts, program names and sources); expression and program parsers refuse non-finite literals and oversized input; program runs are bounded by step, output, nesting and source-length limits; `Input` is the only host bridge (`window.prompt`), and a cancelled prompt is an error, not a crash; localStorage access is wrapped so privacy-mode throws degrade to an in-memory store.
- **No secrets**: nothing in the repository or in localStorage is sensitive; the app holds no keys and reads no environment values beyond `PORT`.

## Accessibility and phones: labels, keyboard use, contrast, and the narrow layout

- Workspaces: `role="tablist"` bar with `role="tab"`/`role="tabpanel"` wiring (`aria-controls`, `aria-selected`, `aria-labelledby`), roving tabindex and Arrow/Home/End navigation; the chosen tab persists and is restored on load.
- Keyboard: digits, `. , + - * / x`, `Enter`/`=`, `Esc`/`C`/`Delete`, `Backspace`, `%`, `D` for DEG/RAD (global handler; it defers to text fields and to the focused graph canvas). The graph canvas is focusable and answers arrows (pan), `+`/`−` (zoom) and `0` (reset). The program editor indents with Tab and runs with Ctrl/Cmd+Enter. A focused button keeps its native Enter/Space activation.
- Screen readers: the scene and plot canvases carry descriptive `aria-label`s; every key button has a spoken name (`src/keys.js` `aria` field); an `aria-live="polite"` region announces display changes, results, errors and workspace switches; the program console is `role="log"` with `aria-live="off"` (the status line announces completion instead, so long outputs never spam); the help dialog is a native `<dialog>`; a skip link jumps to the keypad (and returns to the Calc tab first).
- Motion: `prefers-reduced-motion` disables CSS transitions and the slow star drift; auto-rotate is opt-in.
- Phones (≤900 px): the body is a `100dvh` column with safe-area padding; the Calc workspace stacks (stage 52 vh over the panel) and scrolls internally; Graph/Chart put a sticky plot (44/40 vh) at the top while their controls scroll beneath; Program stacks editor over console. All text inputs are 16 px (no iOS focus-zoom), targets are ≥44 px (`pointer: coarse` bumps), `touch-action` is declared per canvas (graph: none — one finger pans; chart: pan-y — the page still scrolls), and wide tables scroll inside their own box so the page never scrolls sideways.
- Contrast: themes pair light legends on dark caps (and dark legends on ivory caps); focus rings use the theme accent; curve palettes have light- and dark-background variants chosen from `color-scheme`.
- No WebGL: `createScene` failure shows a readable notice and the keypad/keyboard path keeps calculating; the other three workspaces never need WebGL.

## Checks: how to tell each requirement works

Automated, no framework installed:

- `npm test` (Node built-in runner) — 136 unit tests: `test/calculator.test.js` (38: handheld arithmetic, memory, trig, domain errors, formatting), `test/expression.test.js` (22: precedence, associativity, implicit multiplication, functions, logic, calculus, tokenizer, errors), `test/graph.test.js` (15: windows, ticks, sampling, asymptote segments, roots, intersections, tables), `test/charts.test.js` (13: normalisation, statistics, regression, domains, bar/pie layout, formatting), `test/program.test.js` (27: language statements, loop semantics, input, guards, line-numbered errors, parser surface), `test/history.test.js` (7), `test/themes.test.js` (5), `test/server.test.js` (9).
- `.plumb/checks/` — 82 acceptance checks run against the live app (or an in-process server): the original ten files for R13–R25 plus `expression-algebra.check.test.js` (R26), `graphing.check.test.js` (R27), `charting.check.test.js` (R28), `programming.check.test.js` (R29) and `mobile-layout.check.test.js` (R30). Run them with `node --test .plumb/checks/*.check.test.js`.

Steps in a browser (the visual requirements were verified during development; the workspace UIs were additionally smoke-tested against the real `index.html` in jsdom — id contracts, editor/run/library flows, table/analysis rendering and persistence):

- Load the page: the 3D calculator appears with shell, LCD and 35 caps; no console errors; no failed requests.
- Drag: the calculator spins on every axis; a drag never presses a key; a click under 6 px does.
- Keypad, keyboard and 3D clicks all produce identical engine states; `D` toggles DEG/RAD; `5 ÷ 0 =` shows `Error`; typing recovers.
- Algebra entry: `2 + 3 × 4 ^ 2` → `50`; `2ans` chains; a domain error shows its message; the result lands in the History tape.
- Graph tab: curves draw; pan/zoom/trace work with mouse and touch; `1/x` shows two branches; the table and analysis fill; a broken expression shows its error under the field.
- Chart tab: typing a value updates the chart and the stats; type switching redraws; tapping reads values.
- Program tab: Run prints output; an error names its line; examples load; saving, loading and deleting library entries work; the editor content survives a reload.
- History, graphs, chart data, programs, themes and the sound toggle survive a reload.

## Build order: the steps, smallest working version first

1. `package.json` with `three` as the only dependency and `start`/`test` scripts; `server.js` serving `/` and `/src/*` with the security headers; a minimal `index.html` proving the pipeline end to end.
2. `src/calculator.js` plus `test/calculator.test.js`, grown test-first until immediate-execution arithmetic, errors and formatting are proven.
3. `src/keys.js` as the shared key list; `src/scene.js` rendering shell, LCD and caps from it; `src/controls.js` for rotation and zoom; `src/main.js` wiring clicks, the render loop and the LCD updates.
4. `src/history.js` + the history panel; `src/themes.js` + theme switching; `src/audio.js` + the sound toggle.
5. The HTML keypad mirror, keyboard map, announcements, help dialog and narrow-screen layout.
6. `test/history.test.js`, `test/themes.test.js`, `test/server.test.js`; then `.plumb/checks/` per requirement; then README, brief and spec.
7. `src/expression.js` (tokenizer → parser → evaluator, grown test-first with precedence, functions, calculus and error cases) — the shared brain for everything algebraic.
8. `src/graph.js`, `src/charts.js`, `src/program.js` with their test files; then `src/graphui.js`, `src/chartui.js`, `src/programui.js`; the tab bar, workspace wiring and Algebra entry in `index.html`/`src/main.js`/`src/styles.css`; then the R26–R30 checks and the docs.