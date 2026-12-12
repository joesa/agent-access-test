/**
 * The Graph workspace UI — plots functions of x on a canvas.
 *
 * Built on the pure maths in `src/graph.js` and the expression engine in
 * `src/expression.js`: each function row is compiled to an AST once, sampled
 * across the window, split at asymptotes and drawn with theme colours. One
 * finger (or mouse) drags pans, wheel/pinch zooms, a tap traces the nearest
 * curve, and keyboard users get arrows/+/−/0 on the focused canvas.
 *
 * Everything is mobile-first: the canvas fills its box at device pixel ratio,
 * controls are 44 px targets, and the layout never overflows (see styles.css).
 * State persists in localStorage under `orbitcalc.graph.v1`.
 *
 * `plumb:plaintext-ok` graphs and windows are maths, not personal data.
 */

import { parse, evaluate, ExpressionError } from './expression.js';
import {
  standardWindow,
  isValidWindow,
  zoomWindow,
  shiftWindow,
  squareWindow,
  niceTicks,
  sampleFunction,
  buildSegments,
  findRoots,
  findIntersections,
  makeTable,
  roundForDisplay
} from './graph.js';
import { formatTick } from './charts.js';

const STORAGE_KEY = 'orbitcalc.graph.v1';
const MAX_FUNCTIONS = 8;
const MAX_EXPR_LENGTH = 200;
const SUBSCRIPTS = '₁₂₃₄₅₆₇₈';

/** Curve colours that stay legible on dark and light themes. */
const PALETTE_DARK = ['#ff6b6b', '#4dabf7', '#69db7c', '#ffd43b', '#da77f2', '#ff922b', '#3bc9db', '#a9e34b'];
const PALETTE_LIGHT = ['#c92a2a', '#1864ab', '#2b8a3e', '#e67700', '#862e9c', '#d9480f', '#0b7285', '#5c940d'];

const DEFAULT_STATE = {
  window: standardWindow(),
  functions: [
    { expr: 'sin(x)', enabled: true },
    { expr: '0.5x', enabled: true }
  ],
  table: { x0: -2, step: 1, count: 10 }
};

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** Defensive load: anything malformed falls back to the defaults. */
function loadState(storage) {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return structuredCloneSafe(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return structuredCloneSafe(DEFAULT_STATE);

    const state = structuredCloneSafe(DEFAULT_STATE);
    if (isValidWindow(parsed.window)) state.window = { ...parsed.window };
    if (Array.isArray(parsed.functions)) {
      const functions = parsed.functions
        .slice(0, MAX_FUNCTIONS)
        .map((f) => ({
          expr: typeof f?.expr === 'string' ? f.expr.slice(0, MAX_EXPR_LENGTH) : '',
          enabled: Boolean(f?.enabled)
        }));
      if (functions.length > 0) state.functions = functions;
    }
    if (parsed.table && typeof parsed.table === 'object') {
      state.table.x0 = clampNumber(parsed.table.x0, -1e9, 1e9, state.table.x0);
      const step = Number(parsed.table.step);
      state.table.step = Number.isFinite(step) && step !== 0 ? clampNumber(step, -1e6, 1e6, state.table.step) : 1;
      state.table.count = clampNumber(parsed.table.count, 5, 50, state.table.count);
    }
    return state;
  } catch {
    return structuredCloneSafe(DEFAULT_STATE);
  }
}

function structuredCloneSafe(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Build the Graph workspace inside `root`.
 * `options`: `{storage, announce, getAngleMode}`.
 * Returns `{refresh, redraw, workspaceId}`; main.js calls refresh() on angle
 * changes and redraw() on theme changes.
 */
export function createGraphWorkspace(root, options = {}) {
  const storage = options.storage ?? null;
  const announce = typeof options.announce === 'function' ? options.announce : () => {};
  const getAngleMode = typeof options.getAngleMode === 'function' ? options.getAngleMode : () => 'deg';

  const canvas = root.querySelector('#graph-canvas');
  const plot = root.querySelector('.graph-plot');
  const traceLabel = root.querySelector('#graph-trace');
  const funcsEl = root.querySelector('#graph-funcs');
  const addFnBtn = root.querySelector('#graph-add-fn');
  const zoomInBtn = root.querySelector('#graph-zoom-in');
  const zoomOutBtn = root.querySelector('#graph-zoom-out');
  const squareBtn = root.querySelector('#graph-square');
  const resetBtn = root.querySelector('#graph-reset');
  const winInputs = {
    xmin: root.querySelector('#graph-xmin'),
    xmax: root.querySelector('#graph-xmax'),
    ymin: root.querySelector('#graph-ymin'),
    ymax: root.querySelector('#graph-ymax')
  };
  const tableX0 = root.querySelector('#graph-table-x0');
  const tableStep = root.querySelector('#graph-table-step');
  const tableCount = root.querySelector('#graph-table-count');
  const tableEl = root.querySelector('#graph-table');
  const analysisEl = root.querySelector('#graph-analysis');

  if (!canvas || !plot || !funcsEl) {
    // The skeleton is missing; do nothing rather than throw at boot.
    return { refresh() {}, redraw() {}, workspaceId: 'graph' };
  }

  const ctx = canvas.getContext('2d');
  const state = loadState(storage);
  let compiled = []; // [{fn, error}] per function row, refreshed on refresh()
  let rowErrorEls = []; // per-row error <p> elements (kept out of `state` so it stays serialisable)
  let trace = null; // {index, x, y}
  let cssWidth = 0;
  let cssHeight = 0;

  // --- persistence -------------------------------------------------------------------------

  let saveTimer = 0;
  function saveState() {
    if (!storage) return;
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // Storage full or blocked: the session still works.
      }
    }, 250);
  }

  // --- compiling -------------------------------------------------------------------------------

  function palette() {
    const light = document.documentElement.style.colorScheme === 'light';
    return light ? PALETTE_LIGHT : PALETTE_DARK;
  }

  function compile() {
    const angleMode = getAngleMode();
    compiled = state.functions.map((entry) => {
      const expr = entry.expr.trim();
      if (expr === '') return { fn: null, error: null };
      try {
        const ast = parse(expr);
        const fn = (x) => evaluate(ast, { vars: { x }, angleMode });
        // Probe once so mistakes like `y + 1` (no y in a graph of x) show a
        // message under the field instead of an silently empty curve. Only
        // undefined-variable errors are surfaced: domain errors are legitimate
        // for part of the curve (√(x − 2) is fine for x ≥ 2).
        let error = null;
        try {
          fn(1);
        } catch (err) {
          const message = err instanceof ExpressionError ? err.message : '';
          if (message.startsWith('Undefined variable')) error = message;
        }
        return { fn, error };
      } catch (err) {
        const message = err instanceof ExpressionError ? err.message : 'Cannot read this expression';
        return { fn: null, error: message };
      }
    });
  }

  function enabledIndexes() {
    return state.functions.map((entry, i) => (entry.enabled && compiled[i]?.fn ? i : -1)).filter((i) => i >= 0);
  }

  // --- canvas plumbing --------------------------------------------------------------------------

  function resizeCanvas() {
    const rect = plot.getBoundingClientRect();
    cssWidth = Math.max(1, Math.round(rect.width));
    cssHeight = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  let redrawQueued = false;
  function queueRedraw() {
    if (redrawQueued) return;
    redrawQueued = true;
    window.requestAnimationFrame(() => {
      redrawQueued = false;
      redraw();
    });
  }

  const toPx = (x, y) => {
    const w = state.window;
    return {
      px: ((x - w.xmin) / (w.xmax - w.xmin)) * cssWidth,
      py: ((w.ymax - y) / (w.ymax - w.ymin)) * cssHeight
    };
  };

  const toMath = (px, py) => {
    const w = state.window;
    return {
      x: w.xmin + (px / cssWidth) * (w.xmax - w.xmin),
      y: w.ymax - (py / cssHeight) * (w.ymax - w.ymin)
    };
  };

  function themeColors() {
    const styles = getComputedStyle(document.documentElement);
    const read = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
    return {
      text: read('--text', '#e9ecf3'),
      soft: read('--text-soft', '#9aa3b2'),
      screen: read('--screen', '#0e1418'),
      accent: read('--accent', '#e0873c')
    };
  }

  // --- drawing -------------------------------------------------------------------------------------

  function redraw() {
    if (cssWidth === 0 || cssHeight === 0) resizeCanvas();
    const w = state.window;
    const colors = themeColors();
    const colorsList = palette();

    ctx.clearRect(0, 0, cssWidth, cssHeight);

    // Grid + ticks.
    const xTicks = niceTicks(w.xmin, w.xmax, Math.max(3, Math.round(cssWidth / 80)));
    const yTicks = niceTicks(w.ymin, w.ymax, Math.max(3, Math.round(cssHeight / 60)));

    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.text;
    ctx.globalAlpha = 0.14;
    ctx.beginPath();
    for (const t of xTicks.ticks) {
      const { px } = toPx(t, 0);
      ctx.moveTo(Math.round(px) + 0.5, 0);
      ctx.lineTo(Math.round(px) + 0.5, cssHeight);
    }
    for (const t of yTicks.ticks) {
      const { py } = toPx(0, t);
      ctx.moveTo(0, Math.round(py) + 0.5);
      ctx.lineTo(cssWidth, Math.round(py) + 0.5);
    }
    ctx.stroke();

    // Axes.
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    const yAxisX = toPx(0, 0).px;
    const xAxisY = toPx(0, 0).py;
    if (yAxisX >= 0 && yAxisX <= cssWidth) {
      ctx.moveTo(yAxisX, 0);
      ctx.lineTo(yAxisX, cssHeight);
    }
    if (xAxisY >= 0 && xAxisY <= cssHeight) {
      ctx.moveTo(0, xAxisY);
      ctx.lineTo(cssWidth, xAxisY);
    }
    ctx.stroke();
    ctx.restore();

    // Tick labels, kept inside the canvas whatever the window does.
    ctx.save();
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = colors.soft;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const labelY = Math.min(Math.max(xAxisY + 5, 4), cssHeight - 14);
    for (const t of xTicks.ticks) {
      if (t === 0) continue;
      const { px } = toPx(t, 0);
      if (px < 14 || px > cssWidth - 14) continue;
      ctx.fillText(formatTick(t), px, labelY);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const labelX = Math.min(Math.max(yAxisX - 6, 30), cssWidth - 6);
    for (const t of yTicks.ticks) {
      if (t === 0) continue;
      const { py } = toPx(0, t);
      if (py < 8 || py > cssHeight - 8) continue;
      ctx.fillText(formatTick(t), labelX, py);
    }
    ctx.restore();

    // Curves.
    const indexes = enabledIndexes();
    const samples = Math.max(300, Math.min(900, Math.round(cssWidth)));
    for (const index of indexes) {
      const points = sampleFunction(compiled[index].fn, w, samples);
      const segments = buildSegments(points, w);
      ctx.save();
      ctx.strokeStyle = colorsList[index % colorsList.length];
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const segment of segments) {
        ctx.beginPath();
        segment.forEach((p, i) => {
          const { px, py } = toPx(p.x, p.y);
          const clampedY = Math.min(1e5, Math.max(-1e5, py));
          if (i === 0) ctx.moveTo(px, clampedY);
          else ctx.lineTo(px, clampedY);
        });
        ctx.stroke();
      }
      ctx.restore();
    }

    // Trace marker.
    if (trace) {
      const { px, py } = toPx(trace.x, trace.y);
      if (px >= -10 && px <= cssWidth + 10 && py >= -10 && py <= cssHeight + 10) {
        ctx.save();
        ctx.fillStyle = colorsList[trace.index % colorsList.length];
        ctx.strokeStyle = colors.screen;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        showTraceLabel(trace, px, py);
      } else {
        hideTraceLabel();
      }
    } else {
      hideTraceLabel();
    }
  }

  function fnName(index) {
    return `f${SUBSCRIPTS[index] ?? index + 1}`;
  }

  function showTraceLabel(point, px, py) {
    if (!traceLabel) return;
    const value = roundForDisplay(point.y, 6);
    traceLabel.textContent = `${fnName(point.index)}(${formatTick(roundForDisplay(point.x, 6))}) = ${formatTick(value)}`;
    traceLabel.hidden = false;
    const left = Math.min(Math.max(px + 10, 6), Math.max(6, cssWidth - traceLabel.offsetWidth - 6));
    const top = Math.min(Math.max(py - 34, 6), Math.max(6, cssHeight - 34));
    traceLabel.style.left = `${left}px`;
    traceLabel.style.top = `${top}px`;
  }

  function hideTraceLabel() {
    if (traceLabel) traceLabel.hidden = true;
  }

  // --- window controls --------------------------------------------------------------------------------

  function syncWindowInputs() {
    if (!winInputs.xmin) return;
    winInputs.xmin.value = String(roundForDisplay(state.window.xmin, 6));
    winInputs.xmax.value = String(roundForDisplay(state.window.xmax, 6));
    winInputs.ymin.value = String(roundForDisplay(state.window.ymin, 6));
    winInputs.ymax.value = String(roundForDisplay(state.window.ymax, 6));
  }

  function applyWindow(next, message) {
    if (!isValidWindow(next)) {
      announce('That window is not valid — xmin must be below xmax and ymin below ymax.');
      syncWindowInputs();
      return;
    }
    state.window = next;
    trace = null;
    saveState();
    queueRedraw();
    syncWindowInputs();
    if (message) announce(message);
  }

  function readWindowInputs() {
    return {
      xmin: Number(winInputs.xmin.value),
      xmax: Number(winInputs.xmax.value),
      ymin: Number(winInputs.ymin.value),
      ymax: Number(winInputs.ymax.value)
    };
  }

  zoomInBtn?.addEventListener('click', () => applyWindow(zoomWindow(state.window, 0.8)));
  zoomOutBtn?.addEventListener('click', () => applyWindow(zoomWindow(state.window, 1.25)));
  squareBtn?.addEventListener('click', () => applyWindow(squareWindow(state.window, cssWidth / cssHeight)));
  resetBtn?.addEventListener('click', () => applyWindow(standardWindow(), 'Window reset to −10 … 10.'));

  for (const input of Object.values(winInputs)) {
    input?.addEventListener('change', () => applyWindow(readWindowInputs()));
    input?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        applyWindow(readWindowInputs());
      }
    });
  }

  // --- pointer interaction: pan, pinch, tap-to-trace --------------------------------------------------

  const pointers = new Map();
  let dragInfo = null;
  let pinchInfo = null;

  function localPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    const point = localPoint(event);
    pointers.set(event.pointerId, point);
    if (pointers.size === 1) {
      dragInfo = { start: point, last: point, moved: 0 };
    } else if (pointers.size === 2) {
      dragInfo = null;
      const [a, b] = [...pointers.values()];
      pinchInfo = { dist: Math.hypot(a.x - b.x, a.y - b.y) };
    }
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) return;
    const point = localPoint(event);
    pointers.set(event.pointerId, point);

    if (pinchInfo && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchInfo.dist > 0 && dist > 0) {
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const focus = toMath(mid.x, mid.y);
        applyWindowQuiet(zoomWindow(state.window, pinchInfo.dist / dist, focus));
      }
      pinchInfo.dist = dist;
      return;
    }

    if (dragInfo) {
      const dx = point.x - dragInfo.last.x;
      const dy = point.y - dragInfo.last.y;
      dragInfo.moved += Math.hypot(dx, dy);
      dragInfo.last = point;
      const w = state.window;
      const mathDX = (-dx / cssWidth) * (w.xmax - w.xmin);
      const mathDY = (dy / cssHeight) * (w.ymax - w.ymin);
      applyWindowQuiet(shiftWindow(w, mathDX, mathDY));
    }
  });

  function endPointer(event) {
    if (!pointers.has(event.pointerId)) return;
    const point = pointers.get(event.pointerId);
    pointers.delete(event.pointerId);
    const wasPinching = pinchInfo !== null;
    if (pointers.size < 2) pinchInfo = null;

    if (dragInfo && pointers.size === 0) {
      const moved = dragInfo.moved;
      dragInfo = null;
      if (moved < 6) handleTap(point);
      else saveState(); // a pan moved the window; keep it
    } else if (wasPinching && pointers.size === 0) {
      saveState(); // a pinch moved the window; keep it
    }
  }

  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', (event) => {
    pointers.delete(event.pointerId);
    dragInfo = null;
    pinchInfo = null;
  });

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const point = localPoint(event);
      const focus = toMath(point.x, point.y);
      const factor = event.deltaY > 0 ? 1.15 : 1 / 1.15;
      applyWindowQuiet(zoomWindow(state.window, factor, focus));
      syncWindowInputs();
      saveState();
    },
    { passive: false }
  );

  /** Apply a window without the announce/sync churn of drag updates. */
  function applyWindowQuiet(next) {
    if (!isValidWindow(next)) return;
    state.window = next;
    trace = null;
    queueRedraw();
  }

  function handleTap(point) {
    const math = toMath(point.x, point.y);
    let best = null;
    for (const index of enabledIndexes()) {
      let y;
      try {
        y = compiled[index].fn(math.x);
      } catch {
        continue;
      }
      if (!Number.isFinite(y)) continue;
      const at = toPx(math.x, y);
      const dist = Math.hypot(at.px - point.x, at.py - point.y);
      if (dist < 30 && (!best || dist < best.dist)) best = { index, x: math.x, y, dist };
    }
    if (best) {
      trace = { index: best.index, x: best.x, y: best.y };
      const value = roundForDisplay(best.y, 6);
      announce(`${fnName(best.index)} at x = ${formatTick(roundForDisplay(best.x, 6))}, y = ${formatTick(value)}`);
    } else {
      trace = null;
    }
    redraw();
  }

  // Keyboard: arrows pan, +/− zoom, 0 resets (the canvas is focusable).
  canvas.addEventListener('keydown', (event) => {
    const w = state.window;
    const stepX = (w.xmax - w.xmin) * 0.1;
    const stepY = (w.ymax - w.ymin) * 0.1;
    let next = null;
    switch (event.key) {
      case 'ArrowLeft':
        next = shiftWindow(w, -stepX, 0);
        break;
      case 'ArrowRight':
        next = shiftWindow(w, stepX, 0);
        break;
      case 'ArrowUp':
        next = shiftWindow(w, 0, stepY);
        break;
      case 'ArrowDown':
        next = shiftWindow(w, 0, -stepY);
        break;
      case '+':
      case '=':
        next = zoomWindow(w, 0.8);
        break;
      case '-':
      case '_':
        next = zoomWindow(w, 1.25);
        break;
      case '0':
        next = standardWindow();
        break;
      default:
        return;
    }
    event.preventDefault();
    applyWindow(next);
  });

  // --- function rows ----------------------------------------------------------------------------------

  function renderFunctionRows() {
    funcsEl.replaceChildren();
    rowErrorEls = [];
    state.functions.forEach((entry, index) => {
      const row = document.createElement('div');
      row.className = 'fn-row';

      const toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.checked = entry.enabled;
      toggle.className = 'fn-toggle';
      toggle.setAttribute('aria-label', `Show ${fnName(index)} on the graph`);
      toggle.addEventListener('change', () => {
        entry.enabled = toggle.checked;
        if (!entry.enabled && trace?.index === index) trace = null;
        saveState();
        refresh();
      });

      const name = document.createElement('span');
      name.className = 'fn-name';
      name.textContent = `${fnName(index)}(x) =`;

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'fn-input';
      input.value = entry.expr;
      input.placeholder = 'e.g. sin(x) or x^2 - 4';
      input.maxLength = MAX_EXPR_LENGTH;
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.setAttribute('aria-label', `Function ${fnName(index)} expression`);
      input.addEventListener('input', () => {
        entry.expr = input.value;
        scheduleRecompile();
      });

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'fn-remove';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `Remove ${fnName(index)}`);
      remove.addEventListener('click', () => {
        state.functions.splice(index, 1);
        trace = null;
        saveState();
        renderFunctionRows();
        refresh();
      });

      const error = document.createElement('p');
      error.className = 'fn-error';
      error.hidden = true;

      const body = document.createElement('div');
      body.className = 'fn-body';
      body.append(toggle, name, input, remove);
      row.append(body, error);
      funcsEl.appendChild(row);
      rowErrorEls[index] = error;
    });

    if (addFnBtn) addFnBtn.disabled = state.functions.length >= MAX_FUNCTIONS;
    applyCompileErrors();
  }

  let recompileTimer = 0;
  function scheduleRecompile() {
    window.clearTimeout(recompileTimer);
    recompileTimer = window.setTimeout(() => {
      saveState();
      refresh();
    }, 250);
  }

  function applyCompileErrors() {
    state.functions.forEach((entry, index) => {
      const errorEl = rowErrorEls[index];
      if (!errorEl) return;
      const message = compiled[index]?.error ?? null;
      errorEl.textContent = message ?? '';
      errorEl.hidden = !message;
    });
  }

  addFnBtn?.addEventListener('click', () => {
    if (state.functions.length >= MAX_FUNCTIONS) return;
    state.functions.push({ expr: '', enabled: true });
    saveState();
    renderFunctionRows();
    refresh();
    const inputs = funcsEl.querySelectorAll('.fn-input');
    inputs[inputs.length - 1]?.focus();
  });

  // --- table -------------------------------------------------------------------------------------------

  function renderTable() {
    if (!tableEl) return;
    tableEl.replaceChildren();
    const indexes = enabledIndexes();
    if (indexes.length === 0) {
      const note = document.createElement('p');
      note.className = 'table-note';
      note.textContent = 'Enable a function to fill the table.';
      tableEl.appendChild(note);
      return;
    }

    const scroll = document.createElement('div');
    scroll.className = 'table-scroll';
    const table = document.createElement('table');
    table.className = 'data-table';

    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    const xHead = document.createElement('th');
    xHead.scope = 'col';
    xHead.textContent = 'x';
    headRow.appendChild(xHead);
    for (const index of indexes) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = fnName(index);
      headRow.appendChild(th);
    }
    head.appendChild(headRow);
    table.appendChild(head);

    const body = document.createElement('tbody');
    const perFunction = indexes.map((index) => makeTable(compiled[index].fn, state.table.x0, state.table.step, state.table.count));
    for (let row = 0; row < perFunction[0].length; row += 1) {
      const tr = document.createElement('tr');
      const xCell = document.createElement('th');
      xCell.scope = 'row';
      xCell.textContent = formatTick(roundForDisplay(perFunction[0][row].x, 6));
      tr.appendChild(xCell);
      perFunction.forEach((rows, column) => {
        const td = document.createElement('td');
        const value = rows[row]?.y;
        if (value === null || value === undefined) {
          td.textContent = 'ERR';
          td.className = 'table-err';
        } else {
          td.textContent = formatTick(roundForDisplay(value, 6));
        }
        tr.appendChild(td);
      });
      body.appendChild(tr);
    }
    table.appendChild(body);
    scroll.appendChild(table);
    tableEl.appendChild(scroll);
  }

  function readTableInputs() {
    if (!tableX0 || !tableStep || !tableCount) return;
    const x0 = Number(tableX0.value);
    const step = Number(tableStep.value);
    const count = Number(tableCount.value);
    let changed = false;
    if (Number.isFinite(x0)) {
      state.table.x0 = clampNumber(x0, -1e9, 1e9, state.table.x0);
      changed = true;
    }
    if (Number.isFinite(step) && step !== 0) {
      state.table.step = clampNumber(step, -1e6, 1e6, state.table.step);
      changed = true;
    }
    if (Number.isFinite(count)) {
      state.table.count = clampNumber(count, 5, 50, state.table.count);
      changed = true;
    }
    if (changed) {
      saveState();
      renderTable();
    }
  }

  for (const input of [tableX0, tableStep, tableCount]) {
    input?.addEventListener('change', readTableInputs);
  }

  // --- analysis (roots and intersections) -----------------------------------------------------------------

  function renderAnalysis() {
    if (!analysisEl) return;
    analysisEl.replaceChildren();
    const indexes = enabledIndexes().slice(0, 4); // keep heavy scans bounded
    const list = document.createElement('ul');
    list.className = 'analysis-list';
    const w = state.window;
    let any = false;

    const addItem = (text) => {
      const li = document.createElement('li');
      li.textContent = text;
      list.appendChild(li);
      any = true;
    };

    for (const index of indexes) {
      const roots = findRoots(compiled[index].fn, w, { samples: 400, cap: 12 });
      if (roots.length > 0) {
        addItem(`${fnName(index)} = 0 at x ≈ ${roots.map((r) => formatTick(roundForDisplay(r, 4))).join(', ')}`);
      }
    }
    for (let a = 0; a < indexes.length; a += 1) {
      for (let b = a + 1; b < indexes.length; b += 1) {
        const hits = findIntersections(compiled[indexes[a]].fn, compiled[indexes[b]].fn, w, { samples: 400, cap: 8 });
        for (const hit of hits) {
          addItem(`${fnName(indexes[a])} ∩ ${fnName(indexes[b])} at (${formatTick(roundForDisplay(hit.x, 4))}, ${formatTick(roundForDisplay(hit.y, 4))})`);
        }
      }
    }

    if (!any) {
      const li = document.createElement('li');
      li.textContent = 'No roots or intersections in the current window.';
      list.appendChild(li);
    }
    analysisEl.appendChild(list);
  }

  // --- lifecycle ------------------------------------------------------------------------------------------

  let analysisTimer = 0;
  function refresh() {
    compile();
    applyCompileErrors();
    trace = null;
    queueRedraw();
    window.clearTimeout(analysisTimer);
    analysisTimer = window.setTimeout(() => {
      renderTable();
      renderAnalysis();
    }, 150);
  }

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      resizeCanvas();
      queueRedraw();
    }).observe(plot);
  } else {
    window.addEventListener('resize', () => {
      resizeCanvas();
      queueRedraw();
    });
  }

  // Initial paint.
  resizeCanvas();
  renderFunctionRows();
  syncWindowInputs();
  if (tableX0) tableX0.value = String(state.table.x0);
  if (tableStep) tableStep.value = String(state.table.step);
  if (tableCount) tableCount.value = String(state.table.count);
  refresh();

  return {
    workspaceId: 'graph',
    /** Full refresh: recompile (angle mode may have changed) and redraw. */
    refresh,
    /** Cheap redraw for theme changes — colours are read at draw time. */
    redraw: () => {
      resizeCanvas();
      queueRedraw();
    }
  };
}

export default createGraphWorkspace;