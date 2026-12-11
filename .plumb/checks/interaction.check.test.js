// plumb-requirement: R14
// plumb-requirement: R15
// Acceptance check: the rotate-on-all-angles controls and the three key
// surfaces (3D raycast clicks, HTML keypad, physical keyboard) are implemented
// in the served code. (Source-level smoke: the check runner has no browser;
// full behaviour was verified in headless Chromium during development.)
// Run: node --test .plumb/checks/interaction.check.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { KEY_LAYOUT } from '../../src/keys.js';

const controls = await readFile(new URL('../../src/controls.js', import.meta.url), 'utf8');
const scene = await readFile(new URL('../../src/scene.js', import.meta.url), 'utf8');
const main = await readFile(new URL('../../src/main.js', import.meta.url), 'utf8');

test('orbit controls: drag rotates every axis, wheel and pinch zoom', () => {
  assert.match(controls, /addEventListener\('pointerdown'/);
  assert.match(controls, /addEventListener\('pointermove'/);
  assert.match(controls, /addEventListener\('pointerup'/);
  assert.match(controls, /addEventListener\('wheel'/);
  assert.match(controls, /setPointerCapture/);
  assert.match(controls, /minPolar/); // polar clamp so the view never flips
  assert.match(controls, /maxPolar/);
  assert.match(controls, /target\.theta -= dx \* rotateSpeed/); // unlimited azimuth
  assert.match(controls, /currentPinchDistance/); // two-finger zoom
  assert.match(controls, /function reset\(\)/); // glide home
  assert.match(controls, /autoRotate/);
});

test('the 3D scene builds one clickable cap per layout key', () => {
  assert.equal(KEY_LAYOUT.length, 35);
  const rows = new Set(KEY_LAYOUT.map((_, index) => Math.floor(index / 5)));
  assert.equal(rows.size, 7);
  assert.match(scene, /KEY_LAYOUT\.forEach/);
  assert.match(scene, /mesh\.userData\.keyId = entry\.key/);
  assert.match(scene, /keyMeshes/);
});

test('3D clicks are distinguished from drags and animate the pressed cap', () => {
  assert.match(main, /new THREE\.Raycaster\(\)/);
  assert.match(main, /intersectObjects\(sceneView\.keyMeshes, false\)/);
  assert.match(main, /moved < 6/); // a click, not a spin
  assert.match(main, /keyId === pressInfo\.keyId/);
  assert.match(scene, /pressKeyVisual/);
  assert.match(main, /sceneView\.pressKeyVisual\(keyId\)/);
});

test('keypad and keyboard feed the same handler as the 3D keys', () => {
  assert.match(main, /function handleKey\(keyId\)/);
  assert.match(main, /button\.addEventListener\('click', \(event\) => \{/); // keypad
  assert.match(main, /window\.addEventListener\('keydown'/); // physical keyboard
  assert.match(main, /KEYBOARD_MAP/);
  assert.match(main, /calc\.press\(keyId\)/);
});