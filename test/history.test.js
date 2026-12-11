import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createHistoryStore,
  memoryStorage,
  STORAGE_KEY,
  MAX_ENTRIES
} from '../src/history.js';

test('starts empty', () => {
  const store = createHistoryStore(memoryStorage());
  assert.deepEqual(store.list(), []);
});

test('add prepends and returns the newest-first list', () => {
  const store = createHistoryStore(memoryStorage());
  store.add({ expression: '1 + 1 =', result: '2' });
  store.add({ expression: '2 + 2 =', result: '4' });
  assert.deepEqual(store.list(), [
    { expression: '2 + 2 =', result: '4' },
    { expression: '1 + 1 =', result: '2' }
  ]);
});

test('persists across a new store over the same backend', () => {
  const backend = memoryStorage();
  createHistoryStore(backend).add({ expression: '3 * 3 =', result: '9' });
  const reopened = createHistoryStore(backend);
  assert.deepEqual(reopened.list(), [{ expression: '3 * 3 =', result: '9' }]);
  assert.ok(backend.getItem(STORAGE_KEY).includes('3 * 3 ='));
});

test('clear empties and persists the empty list', () => {
  const backend = memoryStorage();
  const store = createHistoryStore(backend);
  store.add({ expression: '5 - 1 =', result: '4' });
  store.clear();
  assert.deepEqual(store.list(), []);
  assert.deepEqual(createHistoryStore(backend).list(), []);
});

test('caps the tape at MAX_ENTRIES, keeping the newest', () => {
  const store = createHistoryStore(memoryStorage());
  for (let i = 0; i < MAX_ENTRIES + 25; i += 1) {
    store.add({ expression: `${i} + 0 =`, result: String(i) });
  }
  const list = store.list();
  assert.equal(list.length, MAX_ENTRIES);
  assert.equal(list[0].result, String(MAX_ENTRIES + 24)); // newest kept
  assert.equal(list[MAX_ENTRIES - 1].result, '25'); // oldest trimmed away
});

test('ignores malformed entries and corrupt storage', () => {
  const backend = memoryStorage();
  backend.setItem(STORAGE_KEY, '{not json');
  assert.deepEqual(createHistoryStore(backend).list(), []);

  backend.setItem(STORAGE_KEY, JSON.stringify([{ bad: true }, null, { expression: 'ok', result: '1' }]));
  assert.deepEqual(createHistoryStore(backend).list(), [{ expression: 'ok', result: '1' }]);

  const store = createHistoryStore(memoryStorage());
  store.add({ expression: 1, result: 2 }); // non-string fields are rejected
  assert.deepEqual(store.list(), []);
});

test('survives a backend that throws on write', () => {
  const broken = {
    getItem: () => null,
    setItem() {
      throw new Error('quota');
    }
  };
  const store = createHistoryStore(broken);
  store.add({ expression: '1 + 1 =', result: '2' });
  assert.deepEqual(store.list(), [{ expression: '1 + 1 =', result: '2' }]); // still in memory
});