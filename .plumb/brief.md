# OrbitCalc — brief

## What it is

OrbitCalc is a bespoke, feature-rich 3D calculator you can turn in your hands.
A three.js scene renders a glossy handheld calculator — shell, LCD and 35 key
caps, all generated in code — that the visitor drags to rotate on every angle
and zooms with the wheel or a pinch. Keys are pressed by clicking the 3D caps,
the mirrored HTML keypad, or the physical keyboard. It was built from this
repository's earlier life as a word-count CLI (issue #12 asked for the
conversion).

## Who it's for

Anyone who wants a calculator that feels like a physical object: students,
shoppers, tinkerers. No account, no sign-in, nothing shared — the page works
on load and remembers only inside the visitor's browser. It also works without
a mouse (full keyboard support) and without WebGL (the keypad keeps
calculating).

## Pages and data

One page (`index.html`):

- **3D stage** — the calculator; drag to rotate, wheel/pinch to zoom, click
  keys; top-bar controls for DEG/RAD, theme, sound, auto-rotate, reset view
  and help.
- **Side panel** — an HTML keypad mirroring all 35 keys, and a history tape of
  the last 100 calculations (click an entry to reuse its result, "Clear" to
  empty it).

Stored data, all client-side in `localStorage` (no server-side storage, no
database, no cookies):

- `orbitcalc.history.v1` — history entries `{expression, result}`, newest
  first, capped at 100. Calculator arithmetic only; nothing sensitive.
- `orbitcalc.settings.v1` — chosen theme id and sound on/off.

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
with WebAudio; icons and textures are drawn in code.

## Conventions

- Pure logic lives in DOM-free modules (`calculator.js`, `history.js`,
  `themes.js`, `keys.js`) and is unit-tested with `node --test` (`npm test`).
- `src/keys.js` is the single source of truth for keys; 3D scene, HTML keypad
  and engine dispatcher all read it.
- Themes are one definition (`themes.js`) driving both 3D materials and CSS
  custom properties.
- The server attaches a strict CSP and friends to every response; the page has
  no inline script or style.
- Acceptance checks live in `.plumb/checks/`, one file per requirement group,
  each naming its requirement id on the first line.
- Requirements live in `.plumb/prd.md` (ids are stable; removed ones stay,
  struck through); this brief and `.plumb/spec.md` describe the app as built.