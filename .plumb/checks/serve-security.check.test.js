// plumb-requirement: R23
// Acceptance check: the static server is safe by construction — traversal is
// refused (raw and percent-encoded), only whitelisted files under known routes
// are served, only GET/HEAD are answered, and the CSP allows no inline or
// eval'd script.
//
// Run: node --test .plumb/checks/serve-security.check.js
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../../server.js';

let app;
let server;

test('setup: boot the server on an ephemeral port', async () => {
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  app = { base: `http://127.0.0.1:${port}` };
});

after(async () => {
  if (server) await new Promise((r) => server.close(r));
});

test('percent-encoded traversal is refused', async () => {
  const nasty = [
    '/src/%2e%2e%2fpackage.json',
    '/src/%2E%2E/package.json',
    '/src/..%2f..%2fpackage.json',
    '/vendor/three/%2e%2e/%2e%2e/package.json',
    '/vendor/three/build/..%2f..%2f..%2fpackage.json'
  ];
  for (const path of nasty) {
    const res = await fetch(`${app.base}${path}`);
    assert.ok([403, 404].includes(res.status), `${path} should be refused, got ${res.status}`);
    const body = await res.text();
    assert.doesNotMatch(body, /"name": "agent-access-test"/, `${path} must not leak package.json`);
  }
});

test('double-encoded traversal stays a literal filename and 404s', async () => {
  const res = await fetch(`${app.base}/src/%252e%252e%252fpackage.json`);
  assert.equal(res.status, 404);
});

test('files outside the whitelisted routes are not served', async () => {
  for (const path of ['/package.json', '/server.js', '/test/calculator.test.js', '/.plumb/prd.md', '/nope']) {
    const res = await fetch(`${app.base}${path}`);
    assert.equal(res.status, 404, `${path} should 404`);
  }
});

test('extensions outside the allowlist are not served', async () => {
  const res = await fetch(`${app.base}/src/calculator.js%00.png`);
  assert.ok([400, 403, 404].includes(res.status));
});

test('only GET and HEAD are answered', async () => {
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const res = await fetch(`${app.base}/`, { method });
    assert.equal(res.status, 405, `${method} should be refused`);
    assert.equal(res.headers.get('allow'), 'GET, HEAD');
  }
  const head = await fetch(`${app.base}/`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('the CSP forbids inline and eval’d script', async () => {
  const res = await fetch(`${app.base}/src/keys.js`);
  const csp = res.headers.get('content-security-policy') ?? '';
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});