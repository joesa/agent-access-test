/**
 * The Program workspace UI — a small editor, a run button and an output
 * console around the pure interpreter in `src/program.js`.
 *
 * Programs are TI-Basic-flavoured (see program.js for the full grammar) and
 * run synchronously under hard guards, so an endless loop stops with a
 * message instead of freezing the page. `Input` asks through window.prompt;
 * nothing else touches the outside world. Saved programs and the current
 * source persist in localStorage (`orbitcalc.programs.v1`,
 * `orbitcalc.program.current.v1`) — maths and code, nothing sensitive.
 *
 * `plumb:plaintext-ok` program text typed by the user.
 */

import { runProgram, MAX_LIBRARY, MAX_NAME_LENGTH } from './program.js';

const LIBRARY_KEY = 'orbitcalc.programs.v1';
const CURRENT_KEY = 'orbitcalc.program.current.v1';
const MAX_SOURCE_LENGTH = 20_000;

/** Ready-made programs, shown from the Examples menu. */
export const EXAMPLES = [
  {
    id: 'sum',
    name: 'Sum 1 to N',
    source: `' Adds every whole number from 1 to N.
N = 10
s = 0
For i = 1 To N
  s = s + i
End For
Disp "Sum 1 to", N, "is", s
`
  },
  {
    id: 'fibonacci',
    name: 'Fibonacci numbers',
    source: `' Prints the first 12 Fibonacci numbers.
a = 0
b = 1
For i = 1 To 12
  Disp a
  t = a + b
  a = b
  b = t
End For
`
  },
  {
    id: 'times-table',
    name: 'Times table',
    source: `' The 7 times table, printed like a TI would.
For i = 1 To 10
  Disp i, "× 7 =", 7 * i
End For
`
  },
  {
    id: 'prime',
    name: 'Prime check',
    source: `' Type a number; the program checks whether it is prime.
Input "Number: ", n
If n < 2 Then
  Disp n, "is not prime"
Else
  prime = 1
  For d = 2 To n - 1
    If n mod d = 0 Then
      prime = 0
    End If
  End For
  If prime Then
    Disp n, "is prime"
  Else
    Disp n, "is not prime"
  End If
End If
`
  },
  {
    id: 'quadratic',
    name: 'Quadratic formula',
    source: `' Solves a·x² + b·x + c = 0 (real solutions).
Input "a: ", a
Input "b: ", b
Input "c: ", c
If a = 0 Then
  Disp "That is not a quadratic (a = 0)"
Else
  d = b^2 - 4*a*c
  If d < 0 Then
    Disp "No real solutions"
  Else
    If d = 0 Then
      Disp "One solution: x =", -b / (2*a)
    Else
      r = √(d)
      Disp "x =", (-b + r) / (2*a), "or", (-b - r) / (2*a)
    End If
  End If
End If
`
  },
  {
    id: 'calculus',
    name: 'Calculus demo (d and ∫)',
    source: `' A taste of the calculus built into expressions.
x = 2
Disp "d(x^3) at x = 2:", d(x^3, x)
Disp "integral of x^2 from 0 to 3:", ∫(x^2, x, 0, 3)
`
  }
];

function clampText(value, max, fallback = '') {
  return typeof value === 'string' ? value.slice(0, max) : fallback;
}

function loadLibrary(storage) {
  try {
    const raw = storage?.getItem(LIBRARY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .slice(0, MAX_LIBRARY)
      .filter((item) => item && typeof item.name === 'string' && typeof item.source === 'string')
      .map((item) => ({ name: clampText(item.name, MAX_NAME_LENGTH, 'Program'), source: clampText(item.source, MAX_SOURCE_LENGTH) }));
  } catch {
    return [];
  }
}

/**
 * Build the Program workspace inside `root`.
 * `options`: `{storage, announce, getAngleMode}`.
 * Returns `{refresh, redraw, workspaceId}` for main.js (refresh is a no-op
 * here — the workspace has no canvas — but the interface stays uniform).
 */
export function createProgramWorkspace(root, options = {}) {
  const storage = options.storage ?? null;
  const announce = typeof options.announce === 'function' ? options.announce : () => {};
  const getAngleMode = typeof options.getAngleMode === 'function' ? options.getAngleMode : () => 'deg';

  const sourceEl = root.querySelector('#program-source');
  const runBtn = root.querySelector('#program-run');
  const clearBtn = root.querySelector('#program-clear');
  const consoleEl = root.querySelector('#program-console');
  const statusEl = root.querySelector('#program-status');
  const examplesSelect = root.querySelector('#program-examples');
  const librarySelect = root.querySelector('#program-library');
  const nameInput = root.querySelector('#program-name');
  const saveBtn = root.querySelector('#program-save');
  const newBtn = root.querySelector('#program-new');
  const deleteBtn = root.querySelector('#program-delete');

  if (!sourceEl || !runBtn || !consoleEl) {
    return { refresh() {}, redraw() {}, workspaceId: 'program' };
  }

  let library = loadLibrary(storage);
  let snapshot = ''; // the editor content as of the last run/save/load/new
  let selectedLibrary = ''; // the library name the user picked (Delete targets it)

  // --- persistence ---------------------------------------------------------------------------

  function persistLibrary() {
    if (!storage) return;
    try {
      storage.setItem(LIBRARY_KEY, JSON.stringify(library));
    } catch {
      // Storage full or blocked: the session still works.
    }
  }

  let currentTimer = 0;
  function persistCurrent() {
    if (!storage) return;
    window.clearTimeout(currentTimer);
    currentTimer = window.setTimeout(() => {
      try {
        storage.setItem(CURRENT_KEY, sourceEl.value.slice(0, MAX_SOURCE_LENGTH));
      } catch {
        // ignore
      }
    }, 400);
  }

  function restoreCurrent() {
    if (!storage) return;
    try {
      const raw = storage.getItem(CURRENT_KEY);
      if (typeof raw === 'string' && raw !== '') sourceEl.value = raw.slice(0, MAX_SOURCE_LENGTH);
    } catch {
      // ignore
    }
  }

  // --- status + console -------------------------------------------------------------------------

  function setStatus(text, isError = false) {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.classList.toggle('error', isError);
  }

  function renderOutput(result) {
    consoleEl.replaceChildren();
    for (const line of result.output) {
      const div = document.createElement('div');
      div.className = 'console-line';
      div.textContent = line;
      consoleEl.appendChild(div);
    }
    if (result.truncated) {
      const div = document.createElement('div');
      div.className = 'console-line console-truncated';
      div.textContent = '…output truncated (limit reached)';
      consoleEl.appendChild(div);
    }
    if (result.error) {
      const div = document.createElement('div');
      div.className = 'console-line console-error';
      div.textContent = result.error.line
        ? `Error (line ${result.error.line}): ${result.error.message}`
        : `Error: ${result.error.message}`;
      consoleEl.appendChild(div);
    }
    if (!result.error && result.output.length === 0 && !result.truncated) {
      const div = document.createElement('div');
      div.className = 'console-line console-dim';
      div.textContent = '(the program ran without printing anything)';
      consoleEl.appendChild(div);
    }
  }

  // --- running -----------------------------------------------------------------------------------

  function run() {
    const source = sourceEl.value.slice(0, MAX_SOURCE_LENGTH);
    snapshot = source;
    persistCurrent();
    const result = runProgram(source, {
      angleMode: getAngleMode(),
      io: {
        input: (prompt) => window.prompt(prompt ?? 'Value:', '')
      }
    });
    renderOutput(result);
    if (result.error) {
      const where = result.error.line ? ` (line ${result.error.line})` : '';
      setStatus(`Stopped: ${result.error.message}${where}`, true);
      announce(`Program error: ${result.error.message}`);
    } else if (result.stopped) {
      setStatus('Stopped by the program.');
      announce('Program stopped.');
    } else {
      const lines = result.output.length;
      setStatus(`Done — ${lines} line${lines === 1 ? '' : 's'} of output, ${result.steps.toLocaleString('en-US')} steps.`);
      announce(`Program finished with ${lines} line${lines === 1 ? '' : 's'} of output.`);
    }
  }

  runBtn.addEventListener('click', run);

  // The editor also runs with Ctrl/Cmd+Enter.
  sourceEl.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      run();
      return;
    }
    // Tab indents instead of leaving the editor.
    if (event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault();
      const start = sourceEl.selectionStart;
      const end = sourceEl.selectionEnd;
      const value = sourceEl.value;
      sourceEl.value = `${value.slice(0, start)}  ${value.slice(end)}`;
      sourceEl.selectionStart = sourceEl.selectionEnd = start + 2;
      persistCurrent();
    }
  });

  sourceEl.addEventListener('input', persistCurrent);

  clearBtn?.addEventListener('click', () => {
    consoleEl.replaceChildren();
    setStatus('Output cleared.');
  });

  // --- confirm-before-replace ---------------------------------------------------------------------

  function isDirty() {
    return sourceEl.value !== snapshot && sourceEl.value.trim() !== '';
  }

  function confirmReplace(action) {
    if (!isDirty()) {
      action();
      return;
    }
    const ok = window.confirm('Replace the program in the editor? Unsaved changes are lost.');
    if (ok) action();
  }

  // --- library + examples ---------------------------------------------------------------------------

  function refreshLibrarySelect(keepValue = '') {
    if (!librarySelect) return;
    librarySelect.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = library.length === 0 ? 'No saved programs yet' : 'Load a saved program…';
    librarySelect.appendChild(placeholder);
    for (const item of library) {
      const option = document.createElement('option');
      option.value = item.name;
      option.textContent = item.name;
      librarySelect.appendChild(option);
    }
    if (keepValue) librarySelect.value = keepValue;
  }

  function refreshExamplesSelect() {
    if (!examplesSelect) return;
    examplesSelect.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Load an example…';
    examplesSelect.appendChild(placeholder);
    for (const example of EXAMPLES) {
      const option = document.createElement('option');
      option.value = example.id;
      option.textContent = example.name;
      examplesSelect.appendChild(option);
    }
  }

  examplesSelect?.addEventListener('change', () => {
    const id = examplesSelect.value;
    examplesSelect.value = '';
    if (!id) return;
    const example = EXAMPLES.find((item) => item.id === id);
    if (!example) return;
    confirmReplace(() => {
      sourceEl.value = example.source;
      snapshot = example.source;
      if (nameInput) nameInput.value = example.name;
      persistCurrent();
      setStatus(`Loaded the “${example.name}” example. Press Run.`);
      announce(`Example ${example.name} loaded.`);
    });
  });

  librarySelect?.addEventListener('change', () => {
    selectedLibrary = librarySelect.value;
    refreshLibrarySelect('');
    if (!selectedLibrary) return;
    const name = selectedLibrary;
    const item = library.find((entry) => entry.name === name);
    if (!item) return;
    confirmReplace(() => {
      sourceEl.value = item.source;
      snapshot = item.source;
      if (nameInput) nameInput.value = item.name;
      persistCurrent();
      setStatus(`Loaded “${item.name}”. Press Run.`);
      announce(`Program ${item.name} loaded.`);
    });
  });

  saveBtn?.addEventListener('click', () => {
    const name = clampText(nameInput?.value?.trim() ?? '', MAX_NAME_LENGTH);
    const source = sourceEl.value.slice(0, MAX_SOURCE_LENGTH);
    if (name === '') {
      setStatus('Give the program a name before saving.', true);
      announce('Name required before saving.');
      return;
    }
    if (source.trim() === '') {
      setStatus('The editor is empty — nothing to save.', true);
      return;
    }
    const existing = library.findIndex((entry) => entry.name.toLowerCase() === name.toLowerCase());
    if (existing >= 0) library[existing] = { name, source };
    else {
      if (library.length >= MAX_LIBRARY) {
        setStatus(`The library holds ${MAX_LIBRARY} programs — delete one first.`, true);
        return;
      }
      library.push({ name, source });
    }
    persistLibrary();
    refreshLibrarySelect(name);
    selectedLibrary = name;
    snapshot = source;
    setStatus(`Saved “${name}” to this browser.`);
    announce(`Saved program ${name}.`);
  });

  newBtn?.addEventListener('click', () => {
    confirmReplace(() => {
      sourceEl.value = '';
      snapshot = '';
      if (nameInput) nameInput.value = '';
      persistCurrent();
      consoleEl.replaceChildren();
      setStatus('New program — start typing, then press Run.');
    });
  });

  deleteBtn?.addEventListener('click', () => {
    const name = selectedLibrary;
    if (!name) {
      setStatus('Pick a saved program to delete.', true);
      return;
    }
    const before = library.length;
    library = library.filter((entry) => entry.name !== name);
    if (library.length === before) return;
    persistLibrary();
    refreshLibrarySelect('');
    selectedLibrary = '';
    setStatus(`Deleted “${name}”.`);
    announce(`Deleted program ${name}.`);
  });

  // --- boot ---------------------------------------------------------------------------------------------

  restoreCurrent();
  snapshot = sourceEl.value;
  refreshExamplesSelect();
  refreshLibrarySelect('');

  return {
    workspaceId: 'program',
    refresh() {},
    redraw() {}
  };
}

export default createProgramWorkspace;