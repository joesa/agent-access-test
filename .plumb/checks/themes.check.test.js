// plumb-requirement: R20
// Acceptance check: four complete themes exist, cycle correctly, and map every
// key category to a color.
// Run: node --test .plumb/checks/themes.check.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THEMES, THEME_IDS, themeById, nextThemeId, keyColor } from '../../src/themes.js';

test('exactly four themes with stable ids and complete color sets', () => {
  assert.equal(THEME_IDS.length, 4);
  assert.deepEqual([...THEME_IDS].sort(), Object.keys(THEMES).sort());
  const required = [
    'pageFrom', 'pageTo', 'body', 'bodyEdge', 'keyDigit', 'keyFunction', 'keyOperator',
    'keyEquals', 'keyMemory', 'keyControl', 'keyLabel', 'screen', 'screenText',
    'screenDim', 'screenIndicator', 'accent', 'text', 'textSoft'
  ];
  for (const id of THEME_IDS) {
    for (const field of required) {
      assert.match(THEMES[id][field], /^#[0-9a-f]{6}$/i, `${id}.${field} must be #rrggbb`);
    }
  }
});

test('themes cycle in order and wrap; unknown ids fall back', () => {
  let current = 'graphite';
  const seen = [];
  for (let i = 0; i < THEME_IDS.length; i += 1) {
    seen.push(current);
    current = nextThemeId(current);
  }
  assert.deepEqual([...seen].sort(), [...THEME_IDS].sort());
  assert.equal(current, 'graphite');
  assert.equal(themeById('ocean').id, 'ocean');
  assert.equal(themeById('nonsense').id, 'graphite');
});

test('every key category resolves to a theme color', () => {
  const theme = THEMES.ocean;
  for (const category of ['digit', 'operator', 'function', 'memory', 'control', 'equals']) {
    assert.match(keyColor(theme, category), /^#[0-9a-f]{6}$/i);
  }
  assert.equal(keyColor(theme, 'unknown'), theme.keyFunction);
});