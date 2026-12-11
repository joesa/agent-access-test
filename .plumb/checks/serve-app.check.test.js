// plumb-requirement: R13
// Acceptance check: the app is a single web page served by the repo's own
// zero-dependency Node server, with three.js coming from node_modules.
//
// Run: node --test .plumb/checks/serve-app.check.js
// (or plain `node` on this file). Prefers a live app via PLUMB_APP_URL /
// APP_URL / BASE_URL / PORT; otherwise boots the server in-process.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createAppServer } from '../../server.js';

let app;

async function getApp() {
  const candidates = [
    process.env.PLUMB_APP_URL,
    process.env.APP_URL,
    process.env.BASE_URL,
    process.env.PORT ? `http://127.0.0.1:${process.env.PORT}` : null
  ].filter(Boolean);
  for (const base of candidates) {
    try {
      const res = await fetch(`${base}/`, { signal: AbortSignal.timeout(2500) });
      if (res.ok) return { base, close: async () => {} };
    } catch {
      // try the next candidate
    }
  }
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) };
}

test('setup', async () => {
  app = await getApp();
});

after(async () => {
  if (app) await app.close();
});

test('GET / serves the app shell containing the 3D canvas', async () => {
  const res = await fetch(`${app.base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const html = await res.text();
  assert.match(html, /<canvas id="scene"/);
  assert.match(html, /<title>OrbitCalc/);
  assert.match(html, /type="module" src="\/src\/main\.js"/);
});

test('the app modules are served as JavaScript', async () => {
  for (const path of ['/src/main.js', '/src/scene.js', '/src/controls.js', '/src/calculator.js']) {
    const res = await fetch(`${app.base}${path}`);
    assert.equal(res.status, 200, `${path} should be served`);
    assert.match(res.headers.get('content-type'), /javascript/);
  }
});

test('three.js is served from node_modules under /vendor/three', async () => {
  const res = await fetch(`${app.base}/vendor/three/build/three.module.js`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /javascript/);
  const body = await res.text();
  assert.ok(body.length > 100000, 'three.js module should be the real library');
  assert.match(body, /WebGLRenderer/);
  const installed = JSON.parse(await readFile(new URL('../../node_modules/three/package.json', import.meta.url), 'utf8'));
  assert.ok(installed.version, 'three should be a real npm package with a version');
});

test('the stylesheet is served', async () => {
  const res = await fetch(`${app.base}/src/styles.css`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/css/);
});

test('the server sends strict security headers', async () => {
  const res = await fetch(`${app.base}/`);
  const csp = res.headers.get('content-security-policy');
  assert.ok(csp, 'CSP must be present');
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
});