// plumb-requirement: R19
// Acceptance check: the history tape records completed calculations, caps and
// persists them, survives corruption, and its entries can be reused.
// Run: node --test .plumb/checks/history-store.check.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createHistoryStore,
  memoryStorage,
  STORAGE_KEY,
  MAX_ENTRIES
} from '../../src/history.js';
import { Calculator } from '../../src/calculator.js';

test('entries are added newest-first and persist across a reopen', () => {
  const backend = memoryStorage();
  const store = createHistoryStore(backend);
  store.add({ expression: '1 + 1 =', result: '2' });
  store.add({ expression: '2 + 2 =', result: '4' });
  assert.deepEqual(store.list().map((e) => e.result), ['4', '2']);
  assert.deepEqual(createHistoryStore(backend).list().map((e) => e.result), ['4', '2']);
  assert.ok(backend.getItem(STORAGE_KEY).includes('2 + 2 ='));
});

test('the tape is capped and keeps the newest entries', () => {
  const store = createHistoryStore(memoryStorage());
  for (let i = 0; i < MAX_ENTRIES + 10; i += 1) {
    store.add({ expression: `${i} + 0 =`, result: String(i) });
  }
  const list = store.list();
  assert.equal(list.length, MAX_ENTRIES);
  assert.equal(list[0].result, String(MAX_ENTRIES + 9));
});

test('clear empties the tape and corrupt storage degrades to empty', () => {
  const backend = memoryStorage();
  const store = createHistoryStore(backend);
  store.add({ expression: '5 - 1 =', result: '4' });
  store.clear();
  assert.deepEqual(store.list(), []);

  backend.setItem(STORAGE_KEY, '{broken');
  assert.deepEqual(createHistoryStore(backend).list(), []);
});

test('the engine feeds the tape on every equals, and entries are reusable', () => {
  const store = createHistoryStore(memoryStorage());
  const calc = new Calculator();
  calc.onEvent = (event) => {
    if (event.type === 'computed') store.add({ expression: event.expression, result: event.result });
  };
  for (const key of ['6', '*', '7', '=']) calc.press(key);
  assert.deepEqual(store.list(), [{ expression: '6 × 7 =', result: '42' }]);

  // A second calculation lands on top; reusing the older entry loads it back.
  for (const key of ['1', '+', '1', '=']) calc.press(key);
  assert.equal(store.list()[0].result, '2');
  const older = store.list()[1];
  assert.equal(calc.insertValue(older.result), true);
  assert.equal(calc.getState().display, '42');
  for (const key of ['+', '8', '=']) calc.press(key);
  assert.equal(calc.getState().display, '50'); // 42 + 8
});