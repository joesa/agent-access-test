# agent-access-test: product requirements

## Summary: what it is and why, in a short paragraph

OrbitCalc is a bespoke, feature-rich 3D calculator you can turn in your hands. It is a single web page: a three.js scene renders a glossy handheld calculator — shell, LCD screen and 35 physical-looking key caps, all generated in code — which the visitor drags to rotate on every angle, zooms with the wheel or a pinch, and presses by clicking the 3D keys, the mirrored HTML keypad, or the physical keyboard. It does classic-handheld arithmetic (immediate execution), scientific functions, a memory slot, DEG/RAD trigonometry, a persisted history tape, four themes and synthesised key sounds. It is served by the repository's own zero-dependency Node server; the only runtime dependency is three.js from npm. (Issue #12 converted this repository from a line/word/character-counting CLI into this application; the old CLI's requirements below are struck through.)

## Who it's for: the people who use it, and what they are trying to do

Anyone who wants a calculator that is pleasant to fiddle with: a student checking trigonometry, someone tallying a shopping list, a tinkerer who enjoys rotating a physical-looking object. No account, no sign-in, no sharing — the calculator works the moment the page loads and remembers its history and preferences only inside the visitor's own browser. It is also for people who need the calculator to be usable without a mouse or without WebGL: the keypad and keyboard paths work everywhere.

## The problem: what is hard for them today

- Flat calculator widgets are boring and offer no sense of a physical object; there is no way to "pick it up and turn it".
- Most web calculators hide their model: no expression line, no memory indicator, no angle-mode indicator, no tape of past results.
- Web calculators that do have history usually keep it only for the session; closing the tab loses it.
- Graphical web apps often break keyboard and screen-reader users; a 3D surface is especially easy to make unreachable.
- Loading three.js from a public CDN ties the app to a third party's uptime and CSP exceptions.

## Goals, and what this version leaves out

Goals for this version: the 3D object rotates on all angles and is comfortable to use; every key is reachable by mouse, touch and keyboard; the arithmetic is predictable and documented (immediate execution, like a classic handheld); errors are shown as clear messages, never wrong numbers; history and preferences persist locally; the page is served with strict security headers and no third-party requests; the engine is pure and unit-tested.

This version leaves out: operator precedence (algebraic) evaluation, a programming-style expression parser, user accounts or server-side storage of any kind, scientific notation input, unit conversion, graphing, multi-calculator tabs, offline service workers, and mobile-native packaging. The word-count CLI that this repository used to be is gone; its requirements remain below, struck through, for history.

## How people use it: the main journeys, step by step

1. Calculate. Open the page, see the calculator in 3D, click its keys (or type): `2 + 3 =` shows `5` on the LCD, and the expression and result are added to the History panel.
2. Inspect the object. Drag anywhere on the scene to spin the calculator; scroll or pinch to zoom; press "Reset view" to glide home; toggle "Auto-rotate" for a slow showcase spin.
3. Do science. Toggle DEG/RAD (top bar or the `D` key), then `30 sin` for 0.5 in degrees, or switch to radians; `9 √` for 3; `5 x!` for 120. Domain mistakes (`90 tan` in degrees, `0 ln`) show `Error` with a spoken announcement.
4. Keep a tape. Past calculations sit in the History panel; click one to drop its result back onto the display; "Clear" empties the tape. It survives a reload.
5. Make it yours and yours alone. Cycle the four themes, toggle the key sounds; both choices persist. Everything stays in the browser.

## Requirements: one list item per requirement, each starting with its id in bold

- **R1** ~~Given a text file, the command prints three labelled counts: lines, words and characters.~~ Removed on 2026-12-11: issue #12 converted the repository from the word-count CLI to a 3D calculator; superseded by R13–R25.
- **R2** ~~The command can be started in three equivalent ways so it works whether or not it is installed globally.~~ Removed on 2026-12-11: the CLI no longer exists; superseded by R13.
- **R3** ~~After one `npm link`, the tool is available as the command `wordcount`.~~ Removed on 2026-12-11: the `wordcount` bin entry was removed with the CLI; superseded by R13.
- **R4** ~~A missing file argument produces a usage message and a failure exit, not a crash trace.~~ Removed on 2026-12-11: no command-line interface remains; superseded by R13.
- **R5** ~~A path that cannot be read produces an error message and a failure exit.~~ Removed on 2026-12-11: no command-line interface remains; superseded by R13.
- **R6** ~~A trailing newline at the end of a file does not count as an extra line, and an empty file counts as zero lines.~~ Removed on 2026-12-11: counting rules no longer exist; superseded by R16.
- **R7** ~~A word is a run of non-whitespace characters, and any run of whitespace separates words.~~ Removed on 2026-12-11: counting rules no longer exist; superseded by R16.
- **R8** ~~Character count includes everything in the file, newlines included.~~ Removed on 2026-12-11: counting rules no longer exist; superseded by R16.
- **R9** ~~The counting logic lives in one reusable function that only accepts text, and refuses anything else.~~ Removed on 2026-12-11: replaced by the calculator engine requirement R16/R17, which keeps the same pure-logic idea.
- **R10** ~~The counting rules are covered by an automated test suite that runs without installing a test framework.~~ Removed on 2026-12-11: replaced by the engine/server/history/theme test suite of R24, same runner and same no-framework rule.
- **R11** ~~The tool runs on Node.js 18 or newer with no third-party packages.~~ Removed on 2026-12-11: the app now depends on three.js from npm (R13); the Node ≥ 18 part still holds.
- **R12** ~~The README matches what the code does.~~ Removed on 2026-12-11: the README now documents the calculator; superseded by R25.
- **R13** The app is a single web page served by the repository's own zero-dependency Node server, rendering the calculator with three.js installed from npm and served from `node_modules` under `/vendor/three` — no build step, no CDN.
  - `GET /` returns HTML containing a `<canvas>`; `/src/main.js` and `/vendor/three/build/three.module.js` are served with JavaScript content types.
  - `server.js` imports only Node built-ins; `package.json` lists `three` as its only runtime dependency.
- **R14** The calculator can be rotated on all angles and zoomed: dragging (mouse or one finger) spins it freely around the vertical axis and tilts it within a clamp near the poles so the view never flips inside out; the wheel or a two-finger pinch zooms within bounds; motion is damped and frame-rate independent; "Reset view" glides back along the shortest path; "Auto-rotate" adds a slow spin that pauses while dragging.
- **R15** All 35 keys work from three surfaces that stay in sync: raycast clicks on the 3D key caps (hover glow, press animation, and a click-vs-drag distinction so spinning never presses a key), the HTML keypad that mirrors the layout key for key, and the physical keyboard; pressing a key anywhere animates the matching 3D cap.
- **R16** Arithmetic behaves like a classic handheld (immediate execution, left to right): digits with a 15-digit cap, one decimal point per number, `+ − × ÷` chaining as entered (`2 + 3 × 4 = 20`), `=` evaluates and a second `=` repeats the last operation, `C` clears the calculation, `⌫` deletes one digit, `±` flips the sign, `%` follows calculator convention (`200 + 10% = 220`), and dividing by zero shows an error rather than a wrong number.
- **R17** Scientific functions apply to the displayed value and refuse out-of-domain input with a clear error: `sin`, `cos`, `tan` honour the DEG/RAD mode (tan at 90° + 180°k in degrees is a domain error; sin(180°) reads as 0), `π` and `e` insert constants, `ln`/`log` require x > 0, `√` requires x ≥ 0, `1/x` requires x ≠ 0, `x²` squares, and `x!` requires a non-negative integer ≤ 170.
- **R18** One memory slot: `M+`/`M−` adjust it by the displayed value, `MR` recalls it onto the display, `MC` zeroes it; the screen shows an `M` indicator while memory is non-zero; `C` preserves memory and the angle mode.
- **R19** A history tape records every completed calculation (the `=` expression and its result), newest first, capped at 100 entries, persisted in the browser's `localStorage`; clicking an entry puts its result back on the display as an operand; "Clear" empties it; a missing or corrupt store degrades to an empty in-memory tape instead of breaking the page.
- **R20** Four themes (Graphite, Ivory, Ocean, Coral) restyle the 3D shell, key caps, legends, LCD and page chrome from one definition; the chosen theme and the sound setting persist in `localStorage`.
- **R21** Key sounds are synthesised with WebAudio — distinct click, equals and error tones — toggleable from the top bar, with no audio files, no network requests and no failure when audio is unavailable.
- **R22** The app is accessible and responsive: fully keyboard-operable, screen-reader announcements of the display and of each result via an `aria-live` region, spoken names for symbol keys, a skip link, visible focus styles, `prefers-reduced-motion` respected, the panel stacking under the scene on narrow screens, and a readable fallback notice (keypad still functional) when WebGL cannot start.
- **R23** The server is safe by construction: a strict Content-Security-Policy with no `unsafe-inline`/`unsafe-eval` for scripts, `nosniff`, `no-referrer`, `frame-ancestors 'none'` and a restrictive Permissions-Policy on every response; path traversal refused raw and percent-encoded; only allow-listed extensions under known routes are served; only GET/HEAD are answered.
- **R24** `npm test` runs the automated suite — engine rules, history store, themes and server behaviour — with Node's built-in runner and passes with no test framework installed; acceptance checks under `.plumb/checks/` prove the requirements against the running app.
- **R25** `README.md`, `.plumb/brief.md` and `.plumb/spec.md` describe the calculator as built: how to run it, what it does, how it is put together, and what it stores.

## What it keeps: the things it stores and who can see them

Only the visitor's own browser keeps anything, in `localStorage` under two keys: `orbitcalc.history.v1` (the last 100 calculations as `{expression, result}` strings) and `orbitcalc.settings.v1` (theme id and sound on/off). Nothing is sent anywhere: there is no server-side storage, no database, no cookies, no analytics. The server is static-file only and keeps no state between requests. Calculator history is arithmetic the user can see on screen anyway — it carries no personal or sensitive data, which is why it is stored in the clear.

## Safety and privacy: the panel's conditions, and anything about sign-in, payments or personal data

There is no sign-in, no sign-up, no payment and no personal data. The page makes no network requests beyond its own origin (three.js is served locally), and the server sends a CSP that forbids inline and eval'd script, framing, and plugins. Visitor input never becomes code: key ids are matched against a fixed list, history strings are rendered as text, and SQL, HTML injection and shell execution are all out of scope because there is no database and no dynamic HTML. Errors are modelled, not guessed: domain violations show `Error` with a spoken message instead of a misleading number.

## Later: what a next version could add

- Algebraic (precedence) evaluation mode as a toggle, for people who expect `2 + 3 × 4 = 14`.
- More themes or a theme editor, and a light/dark switch for the page chrome independent of the calculator theme.
- A copy-result button and keyboard shortcut; scientific-notation entry (`E` key) for very large or small numbers.
- Optional server-side history for people who want the tape across devices — which would need accounts and row-level security first.
- Service-worker offline support so the page works without a network once loaded.