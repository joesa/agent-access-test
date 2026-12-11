# agent-access-test: technical spec

## Overview: the app, and how it is put together

OrbitCalc is a single-page web application. A zero-dependency Node HTTP server (`server.js`) serves one HTML document, the app's ES modules under `/src`, and three.js from `node_modules` under `/vendor/three` — one origin, one port, no build step, no CDN. The browser loads the modules directly (`<script type="module">`), and three.js is imported by absolute URL (`/vendor/three/build/three.module.js`), which is why no import map is needed and the CSP can stay at plain `script-src 'self'`.

The code is split so that all arithmetic lives apart from everything visual:

- `src/calculator.js` is a pure state machine (the engine): key ids in, a plain state snapshot out, plus an optional `onEvent` hook that reports completed calculations and domain errors. No DOM, no three.js, no timers — fully unit-testable.
- `src/keys.js` is the single source of truth for the 35 keys: id, drawn label, spoken name, colour category. The 3D scene, the HTML keypad and the engine's dispatcher all read from it, so the three input surfaces cannot drift apart.
- `src/scene.js` owns the 3D: renderer, lights, the bevelled-extrusion shell, the LCD canvas texture, per-key canvas legends, press/hover/glow animations and theme switching. It is visual-only; picking is done by the caller.
- `src/controls.js` implements orbit behaviour from scratch on pointer events (drag rotates, wheel/pinch zoom, damping, polar clamp, reset, auto-rotate) so the app needs nothing from three's `examples/jsm`.
- `src/main.js` is the shell: it wires engine ↔ scene ↔ keypad ↔ keyboard ↔ history ↔ themes ↔ sound, owns the render loop and resizing, and exposes a small `window.__orbitcalc` hook for automated browser checks.
- `src/history.js` and `src/themes.js` are pure data/store modules with injectable backends (localStorage in the browser, in-memory in tests).
- `src/audio.js` synthesises key sounds with WebAudio on demand.

The engine's model is immediate execution, like a classic handheld: binary operators evaluate as they are entered (`2 + 3 × 4` is `(2 + 3) × 4`), unary functions apply to the displayed value, `=` repeats its last operation when pressed again, and domain violations produce an explicit error state. Number formatting rounds to 12 significant digits and switches to exponential notation outside `1e-9 … 1e12`, so `0.1 + 0.2` reads `0.3`.

## Files and folders: what goes where

- `server.js` — static server. Routes: `/` and `/index.html` (the shell), `/favicon.svg`, `/robots.txt`, `/src/*` from `src/`, `/vendor/three/*` from `node_modules/three/`. Resolves every request inside its allowed root (traversal → 403), allow-lists extensions, answers GET/HEAD only (else 405), and attaches the security headers to every response. Exports `createAppServer()`; listens on `0.0.0.0:$PORT` only when run directly.
- `index.html` — the shell: top bar (angle mode, theme, sound, auto-rotate, reset view, help), the 3D stage with its `<canvas>`, the side panel (keypad grid + history tape), an `aria-live` announcer, and the help `<dialog>`. No inline script or style anywhere, so the CSP needs no exceptions.
- `src/main.js` — application shell and the single `handleKey(keyId)` path every input surface funnels through. Keyboard map, raycast picking with a 6 px click-vs-drag threshold, focus handling (mouse clicks release focus so `Enter` still means equals), theme CSS-variable painting, settings persistence, render loop, `ResizeObserver`.
- `src/scene.js` — see overview. Key caps and shell are `ExtrudeGeometry` of rounded-rectangle shapes with bevels; the LCD and legends are `CanvasTexture`s redrawn on state/theme change; the shell uses a two-material array (face colour + edge colour).
- `src/controls.js` — orbit controls (see overview). Polar angle clamped to `[0.22, π − 0.22]`, azimuth unlimited; radius clamped to `[6.5, 18]`.
- `src/calculator.js`, `src/keys.js`, `src/history.js`, `src/themes.js`, `src/audio.js` — pure or near-pure modules (see overview).
- `src/styles.css` — page chrome. Every colour is a CSS custom property that `main.js` sets from the active theme; includes the narrow-screen layout, focus styles and the reduced-motion block.
- `favicon.svg` — the app icon, served at `/favicon.svg`.
- `test/*.test.js` — unit tests for engine, history, themes and server (Node's built-in runner; `npm test`).
- `.plumb/checks/*.check.test.js` — acceptance checks, one file per requirement group; each names its requirement on its first line (`// plumb-requirement: R13`). HTTP checks prefer a live app via `PLUMB_APP_URL`/`APP_URL`/`BASE_URL`/`PORT` and otherwise boot `createAppServer()` in-process on an ephemeral port; engine checks import the pure modules directly.
- `.plumb/preview.json` — `{"command": ["npm", "run", "start"], "install": ["npm", "ci"]}` so the preview installs dependencies and starts the server on `$PORT`.
- `package.json` — `"type": "module"`, `engines.node >= 18`, scripts `start` (`node server.js`) and `test` (`node --test`), one dependency: `three`.

## Security: sign-in, who may read and change what, input checks

There is no sign-in, no user, no session and no stored server-side data, so there is nothing to authorise: every visitor gets the same static app and their own localStorage. The security surface is therefore the server and the page:

- **CSP**: `default-src 'self'; script-src 'self'; style-src 'self'; … object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. No `unsafe-inline`, no `unsafe-eval`; the page contains no inline script or style, so nothing needs an exception.
- **Headers on every response**: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, a restrictive `Permissions-Policy`, and `Cache-Control: no-cache`.
- **Traversal**: request paths are decoded once, then resolved inside the route's root; anything escaping it gets 403, unknown routes 404, null bytes 400.
- **Surface**: only GET/HEAD (405 otherwise); only allow-listed extensions; no directory listings; `/package.json`, `/server.js` and test files are not routes.
- **Input checks in the app**: key ids are matched against the fixed `KEY_LAYOUT` set (unknown ids are ignored); history and announcement strings are inserted with `textContent`, never HTML; the engine validates every operation and refuses non-numeric inserts; localStorage access is wrapped so privacy-mode throws degrade to an in-memory store.
- **No secrets**: nothing in the repository or in localStorage is sensitive; the app holds no keys and reads no environment values beyond `PORT`.

## Accessibility and phones: labels, keyboard use, contrast, and the narrow layout

- Keyboard: digits, `. , + - * / x`, `Enter`/`=` (repeat on second press), `Esc`/`C`/`Delete` (clear), `Backspace`, `%`, and `D` for DEG/RAD. A focused button keeps its native Enter/Space activation; mouse clicks release focus so the global handler keeps working.
- Screen readers: the canvas carries a descriptive `aria-label`; every key button has a spoken name (`src/keys.js` `aria` field); an `aria-live="polite"` region announces each display change and each completed calculation or error; the help dialog is a native `<dialog>`; a skip link jumps to the keypad.
- Motion: `prefers-reduced-motion` disables CSS transitions and the slow star drift; auto-rotate is opt-in.
- Narrow screens (`max-width: 900px`): the panel stacks under the stage, the page scrolls, and the camera widens its field of view in portrait so the whole shell stays framed.
- Contrast: themes pair light legends on dark caps (and dark legends on ivory caps); focus rings use the theme accent; the LCD text/background pairs are chosen for legibility.
- No WebGL: `createScene` failure shows a readable notice and the keypad/keyboard path keeps calculating.

## Checks: how to tell each requirement works

Automated, no framework installed:

- `npm test` (Node built-in runner) — 59 unit tests: `test/calculator.test.js` (38: arithmetic chaining, repeat equals, percent, memory, trig in both modes, domain errors, formatting, input caps, event hook), `test/history.test.js` (7: ordering, cap, persistence, corruption, broken storage), `test/themes.test.js` (5: shape, cycling, colour mapping), `test/server.test.js` (9: routing, headers, traversal, methods, 404s).
- `.plumb/checks/` — acceptance checks run against the live app (or an in-process server): `serve-app.check.test.js` (R13), `serve-security.check.test.js` (R23), `engine-arithmetic.check.test.js` (R16), `engine-scientific.check.test.js` (R17), `engine-memory.check.test.js` (R18), `history-store.check.test.js` (R19), `themes.check.test.js` (R20), `sound.check.test.js` (R21), `accessibility.check.test.js` (R22), `interaction.check.test.js` (R14/R15). Run them with `node --test .plumb/checks/*.check.test.js`.

Steps in a browser (the visual requirements R14/R15/R20–R22 were verified this way during development, in headless Chromium with software WebGL):

- Load the page: the 3D calculator appears with shell, LCD and 35 caps; no console errors; no failed requests.
- Drag: the calculator spins on every axis; a drag never presses a key; a click under 6 px does.
- Click a projected 3D key: the engine state changes and the cap animates.
- Wheel/pinch changes the camera distance; "Reset view" glides home; "Auto-rotate" moves the camera on its own.
- Keypad, keyboard and 3D clicks all produce identical engine states; `D` toggles DEG/RAD; `5 ÷ 0 =` shows `Error`; typing recovers.
- History fills, persists across a reload, and clicking an entry reloads its result; themes and the sound toggle survive a reload.

## Build order: the steps, smallest working version first

1. `package.json` with `three` as the only dependency and `start`/`test` scripts; `server.js` serving `/` and `/src/*` with the security headers; a minimal `index.html` proving the pipeline end to end.
2. `src/calculator.js` plus `test/calculator.test.js`, grown test-first until immediate-execution arithmetic, errors and formatting are proven.
3. `src/keys.js` as the shared key list; `src/scene.js` rendering shell, LCD and caps from it; `src/controls.js` for rotation and zoom; `src/main.js` wiring clicks, the render loop and the LCD updates.
4. `src/history.js` + the history panel; `src/themes.js` + theme switching; `src/audio.js` + the sound toggle.
5. The HTML keypad mirror, keyboard map, announcements, help dialog and narrow-screen layout.
6. `test/history.test.js`, `test/themes.test.js`, `test/server.test.js`; then `.plumb/checks/` per requirement; then README, brief and spec.