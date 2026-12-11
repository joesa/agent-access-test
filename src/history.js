/**
 * History tape for OrbitCalc.
 *
 * A small store over an injectable key/value backend: the browser passes
 * `localStorage`, tests pass `memoryStorage()`. Entries are plain
 * `{ expression, result }` strings captured when '=' is pressed; newest first,
 * capped so the list can never grow without bound.
 *
 * Nothing here is sensitive — it is calculator arithmetic the user can already
 * see on screen — so it is stored in the clear. `plumb:plaintext-ok` calculator
 * history, not personal data.
 */

export const STORAGE_KEY = 'orbitcalc.history.v1';
export const MAX_ENTRIES = 100;

/** An in-memory Storage-compatible object, for tests and SSR. */
export function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      map.set(key, String(value));
    },
    removeItem: (key) => {
      map.delete(key);
    }
  };
}

function isValidEntry(entry) {
  return (
    entry !== null &&
    typeof entry === 'object' &&
    typeof entry.expression === 'string' &&
    typeof entry.result === 'string'
  );
}

export function createHistoryStore(storage) {
  function read() {
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch {
      return [];
    }
    if (!raw) return [];
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidEntry).slice(0, MAX_ENTRIES);
  }

  function write(entries) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // Storage full or unavailable: the in-memory list still works this session.
    }
  }

  let entries = read();

  return {
    /** A copy of the entries, newest first. */
    list() {
      return entries.slice();
    },
    /** Prepend one entry, enforce the cap, persist, and return the new list. */
    add(entry) {
      if (!isValidEntry(entry)) return entries.slice();
      entries = [{ expression: entry.expression, result: entry.result }, ...entries].slice(0, MAX_ENTRIES);
      write(entries);
      return entries.slice();
    },
    /** Empty the tape and persist the empty list. */
    clear() {
      entries = [];
      write(entries);
      return entries.slice();
    }
  };
}

export default createHistoryStore;