import { test } from 'node:test';
import assert from 'node:assert/strict';

import { THEMES, THEME_IDS, themeById, nextThemeId, keyColor } from '../src/themes.js';

const REQUIRED_FIELDS = [
  'id',
  'name',
  'pageFrom',
  'pageTo',
  'body',
  'bodyEdge',
  'keyDigit',
  'keyFunction',
  'keyOperator',
  'keyEquals',
  'keyMemory',
  'keyControl',
  'keyLabel',
  'screen',
  'screenText',
  'screenDim',
  'screenIndicator',
  'accent',
  'panel',
  'text',
  'textSoft'
];

const HEX = /^#[0-9a-f]{6}$/i;

test('there are four themes with stable ids', () => {
  assert.equal(THEME_IDS.length, 4);
  assert.deepEqual(Object.keys(THEMES).sort(), [...THEME_IDS].sort());
  for (const id of THEME_IDS) {
    assert.equal(THEMES[id].id, id);
  }
});

test('every theme has all required fields and valid hex colors', () => {
  for (const id of THEME_IDS) {
    const theme = THEMES[id];
    for (const field of REQUIRED_FIELDS) {
      assert.ok(field in theme, `${id} missing ${field}`);
    }
    for (const field of REQUIRED_FIELDS) {
      if (field === 'id' || field === 'name' || field === 'panel') continue;
      assert.match(theme[field], HEX, `${id}.${field} should be #rrggbb`);
    }
    assert.match(theme.panel, /^rgba\(/);
  }
});

test('themeById falls back to graphite for unknown ids', () => {
  assert.equal(themeById('ocean').id, 'ocean');
  assert.equal(themeById('does-not-exist').id, 'graphite');
  assert.equal(themeById(undefined).id, 'graphite');
});

test('nextThemeId cycles through all themes and wraps', () => {
  const order = THEME_IDS.map((id) => nextThemeId(id));
  // starting after each id in sequence should visit every theme exactly once
  const seen = [];
  let current = 'graphite';
  for (let i = 0; i < THEME_IDS.length; i += 1) {
    seen.push(current);
    current = nextThemeId(current);
  }
  assert.deepEqual(seen.sort(), [...THEME_IDS].sort());
  assert.equal(current, 'graphite'); // wrapped around
  assert.ok(order.includes('ivory'));
});

test('keyColor maps every category to a theme color', () => {
  const theme = THEMES.graphite;
  const categories = ['digit', 'operator', 'function', 'memory', 'control', 'equals'];
  for (const category of categories) {
    assert.equal(keyColor(theme, category), theme[`key${category[0].toUpperCase()}${category.slice(1)}`]);
  }
  assert.equal(keyColor(theme, 'unknown'), theme.keyFunction); // safe fallback
});