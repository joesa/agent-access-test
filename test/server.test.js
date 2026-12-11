import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { createAppServer } from '../server.js';

let server;
let baseUrl;

before(async () => {
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(() => {
  server.close();
});

test('GET / serves the app shell with security headers', async () => {
  const res = await fetch(`${baseUrl}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const html = await res.text();
  assert.match(html, /<canvas id="scene"/);
  assert.match(html, /<title>OrbitCalc/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  const csp = res.headers.get('content-security-policy');
  assert.ok(csp, 'CSP header must be present');
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.match(csp, /frame-ancestors 'none'/);
});

test('GET /src/main.js serves the app module', async () => {
  const res = await fetch(`${baseUrl}/src/main.js`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /javascript/);
  const body = await res.text();
  assert.match(body, /createScene/);
});

test('three.js is served from node_modules under /vendor/three', async () => {
  const res = await fetch(`${baseUrl}/vendor/three/build/three.module.js`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /javascript/);
  const body = await res.text();
  assert.match(body, /WebGLRenderer/);
});

test('the stylesheet is served', async () => {
  const res = await fetch(`${baseUrl}/src/styles.css`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/css/);
});

test('the favicon is served', async () => {
  const res = await fetch(`${baseUrl}/favicon.svg`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /svg/);
});

test('path traversal is refused, encoded or not', async () => {
  // Percent-encoded dot segments survive the URL parser and reach the handler.
  for (const nasty of [
    '/src/%2e%2e%2fpackage.json',
    '/src/..%2f..%2fpackage.json',
    '/vendor/three/%2e%2e/%2e%2e/package.json',
    '/src/%2E%2E/package.json'
  ]) {
    const res = await fetch(`${baseUrl}${nasty}`);
    assert.ok(res.status === 403 || res.status === 404, `${nasty} should be refused, got ${res.status}`);
    const body = await res.text();
    assert.doesNotMatch(body, /"name": "agent-access-test"/, 'must not leak package.json');
  }
});

test('unknown routes and non-whitelisted files 404', async () => {
  for (const path of ['/nope', '/package.json', '/server.js', '/test/calculator.test.js']) {
    const res = await fetch(`${baseUrl}${path}`);
    assert.equal(res.status, 404, `${path} should 404`);
  }
});

test('only GET and HEAD are allowed', async () => {
  const post = await fetch(`${baseUrl}/`, { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');

  const head = await fetch(`${baseUrl}/`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('every response carries the security headers', async () => {
  const res = await fetch(`${baseUrl}/src/keys.js`);
  const csp = res.headers.get('content-security-policy');
  assert.ok(csp);
  assert.match(csp, /object-src 'none'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});