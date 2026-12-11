// plumb-requirement: R22
// Acceptance check: the accessibility affordances ship in the served page —
// live announcements, labelled keys and canvas, skip link, focus styles, and
// reduced-motion handling. (Source-level: the check runner has no browser.)
// Run: node --test .plumb/checks/accessibility.check.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { KEY_LAYOUT } from '../../src/keys.js';

const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../../src/styles.css', import.meta.url), 'utf8');
const main = await readFile(new URL('../../src/main.js', import.meta.url), 'utf8');
const scene = await readFile(new URL('../../src/scene.js', import.meta.url), 'utf8');

test('the page announces state changes to screen readers', () => {
  assert.match(html, /id="announcer"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(main, /function announce\(/);
  assert.match(main, /announcer\.textContent/);
});

test('the canvas and the keys are labelled', () => {
  assert.match(html, /<canvas id="scene" aria-label="/);
  for (const entry of KEY_LAYOUT) {
    assert.ok(entry.label, `key ${entry.key} needs a label`);
    if (!/^[0-9.+x²!√πe−]+$/.test(entry.label)) {
      assert.ok(entry.aria, `key ${entry.key} with symbol label "${entry.label}" needs an aria name`);
    }
  }
  assert.match(main, /setAttribute\('aria-label', entry\.aria \?\? entry\.label\)/);
});

test('keyboard users get a skip link, focus styles and dialog semantics', () => {
  assert.match(html, /class="skip-link" href="#panel"/);
  assert.match(css, /:focus-visible/);
  assert.match(html, /<dialog id="help-dialog"/);
  assert.match(main, /helpDialog\.showModal\(\)/);
});

test('reduced motion is respected in CSS and JS', () => {
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(scene, /prefers-reduced-motion/);
});

test('the layout adapts to narrow screens', () => {
  assert.match(css, /@media \(max-width: 900px\)/);
});

test('a missing WebGL degrades to a readable notice, keypad still works', () => {
  assert.match(main, /webgl-fallback/);
  assert.match(css, /\.webgl-fallback/);
});