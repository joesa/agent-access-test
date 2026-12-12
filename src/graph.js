/**
 * OrbitCalc graphing math — pure functions behind the Graph workspace.
 *
 * Sampling, discontinuity (asymptote) detection, numerical roots and
 * intersections, value tables and "nice" axis ticks. Everything here is
 * DOM-free and unit-testable; the UI (`src/graphui.js`) turns the results into
 * canvas drawing. `plumb:plaintext-ok` pure maths, nothing sensitive.
 */

/** The default window: −10…10 on both axes, like a TI's ZStandard. */
export function standardWindow() {
  return { xmin: -10, xmax: 10, ymin: -10, ymax: 10 };
}

/** A window is usable when all four bounds are finite and ordered. */
export function isValidWindow(w) {
  if (!w) return false;
  const { xmin, xmax, ymin, ymax } = w;
  if (![xmin, xmax, ymin, ymax].every((v) => typeof v === 'number' && Number.isFinite(v))) return false;
  if (xmin >= xmax || ymin >= ymax) return false;
  // Absurd spans would lose all float precision; keep the window sane.
  return xmax - xmin <= 1e12 && ymax - ymin <= 1e12;
}

/** Scale a window by `factor` (>1 zooms out), keeping `focus` fixed if given. */
export function zoomWindow(w, factor, focus = null) {
  const xSpan = (w.xmax - w.xmin) * factor;
  const ySpan = (w.ymax - w.ymin) * factor;
  if (focus) {
    const fx = (focus.x - w.xmin) / (w.xmax - w.xmin);
    const fy = (focus.y - w.ymin) / (w.ymax - w.ymin);
    return {
      xmin: focus.x - fx * xSpan,
      xmax: focus.x + (1 - fx) * xSpan,
      ymin: focus.y - fy * ySpan,
      ymax: focus.y + (1 - fy) * ySpan
    };
  }
  const cx = (w.xmin + w.xmax) / 2;
  const cy = (w.ymin + w.ymax) / 2;
  return { xmin: cx - xSpan / 2, xmax: cx + xSpan / 2, ymin: cy - ySpan / 2, ymax: cy + ySpan / 2 };
}

/** Move a window by math-unit offsets. */
export function shiftWindow(w, dx, dy) {
  return {
    xmin: w.xmin + dx,
    xmax: w.xmax + dx,
    ymin: w.ymin + dy,
    ymax: w.ymax + dy
  };
}

/**
 * Make the units-per-pixel equal on both axes (a ZoomSqr), so circles look
 * round. `aspect` is canvas width / height; the y span adapts around its centre.
 */
export function squareWindow(w, aspect) {
  if (!Number.isFinite(aspect) || aspect <= 0) return w;
  const cy = (w.ymin + w.ymax) / 2;
  const ySpan = (w.xmax - w.xmin) / aspect;
  return { xmin: w.xmin, xmax: w.xmax, ymin: cy - ySpan / 2, ymax: cy + ySpan / 2 };
}

/** A pleasing step (1, 2 or 5 × a power of ten) covering `range` in ~`target` steps. */
export function niceStep(range, target = 8) {
  if (!(range > 0) || !Number.isFinite(range)) return 1;
  const raw = range / Math.max(1, target);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / pow;
  const factor = norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10;
  return factor * pow;
}

/** Tick positions from `niceStep`, starting at the first step ≥ min. */
export function niceTicks(min, max, target = 8) {
  const step = niceStep(max - min, target);
  const ticks = [];
  const start = Math.ceil(min / step) * step;
  // Guard against runaway loops on pathological ranges.
  const limit = Math.ceil((max - start) / step) + 1;
  for (let i = 0; i <= limit && i < 1000; i += 1) {
    const value = start + i * step;
    if (value > max + step * 1e-9) break;
    // Kill −0 so labels never read "-0".
    ticks.push(Object.is(value, -0) ? 0 : value);
  }
  return { step, ticks };
}

/**
 * Sample `fn` across the window's x range. Returns `{x, y}` points; `y` is
 * NaN where the function is undefined. Errors thrown by `fn` become NaN.
 */
export function sampleFunction(fn, w, count = 600) {
  const points = [];
  const dx = (w.xmax - w.xmin) / count;
  for (let i = 0; i <= count; i += 1) {
    const x = w.xmin + i * dx;
    let y;
    try {
      y = fn(x);
    } catch {
      y = NaN;
    }
    points.push({ x, y: typeof y === 'number' ? y : NaN });
  }
  return points;
}

/**
 * Split sampled points into drawable polyline segments, breaking the curve at
 * undefined values and at asymptotes (a jump that leaps clean across the
 * window, like 1/x at 0 or tan at 90°).
 */
export function buildSegments(points, w, options = {}) {
  const span = w.ymax - w.ymin;
  const jumpLimit = options.jumpLimit ?? 4 * span;
  const farOutside = options.farOutside ?? 1.5 * span;
  const segments = [];
  let current = [];

  const flush = () => {
    if (current.length > 1) segments.push(current);
    current = [];
  };

  let prev = null;
  for (const p of points) {
    const y = p.y;
    if (!Number.isFinite(y)) {
      flush();
      prev = null;
      continue;
    }
    if (prev !== null) {
      const jumped = Math.abs(y - prev.y) > jumpLimit;
      const straddles = (prev.y > w.ymax && y < w.ymin) || (prev.y < w.ymin && y > w.ymax);
      // An asymptote leaps clean across the window: either a huge jump or two
      // points far outside on opposite sides (as 1/x does near zero).
      const bothFar = Math.min(Math.abs(prev.y), Math.abs(y)) > farOutside;
      if (straddles && (jumped || bothFar)) {
        flush();
      }
    }
    current.push({ x: p.x, y });
    prev = p;
  }
  flush();
  return segments;
}

function bisect(fn, a, b, iterations = 60) {
  let fa = fn(a);
  for (let i = 0; i < iterations; i += 1) {
    const m = (a + b) / 2;
    const fm = fn(m);
    if (!Number.isFinite(fm)) return null;
    if (fm === 0) return m;
    if (fa * fm < 0) {
      b = m;
    } else {
      a = m;
      fa = fm;
    }
  }
  return (a + b) / 2;
}

/**
 * Numerical roots of `fn` inside the window: scan for sign changes, refine by
 * bisection, reject asymptote fakes (|f| still huge at the "root") and merge
 * duplicates. Capped so a pathological function can never hang the UI.
 */
export function findRoots(fn, w, options = {}) {
  const samples = options.samples ?? 800;
  const cap = options.cap ?? 40;
  const tol = options.tol ?? 1e-9;
  const roots = [];
  const dx = (w.xmax - w.xmin) / samples;

  const safe = (x) => {
    try {
      const y = fn(x);
      return Number.isFinite(y) ? y : NaN;
    } catch {
      return NaN;
    }
  };

  let prevX = w.xmin;
  let prevY = safe(prevX);
  if (prevY === 0) roots.push(prevX);

  for (let i = 1; i <= samples && roots.length < cap; i += 1) {
    const x = prevX + dx;
    const y = safe(x);
    if (Number.isFinite(prevY) && Number.isFinite(y)) {
      if (y === 0) {
        roots.push(x);
      } else if (prevY * y < 0) {
        const r = bisect(safe, prevX, x);
        if (r !== null) {
          // An asymptote also sign-changes, but |f| stays enormous there.
          const scale = 1 + Math.abs(prevY) + Math.abs(y);
          if (Math.abs(safe(r)) < 1e-4 * scale) {
            const tooClose = roots.some((other) => Math.abs(other - r) < tol * (w.xmax - w.xmin));
            if (!tooClose) roots.push(r);
          }
        }
      }
    }
    prevX = x;
    prevY = y;
  }
  return roots.sort((a, b) => a - b);
}

/** Intersections of two functions inside the window, as `{x, y}` points. */
export function findIntersections(fnA, fnB, w, options = {}) {
  const gap = (x) => {
    const a = fnA(x);
    const b = fnB(x);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
    return a - b;
  };
  return findRoots(gap, w, options).map((x) => ({ x, y: fnA(x) }));
}

/**
 * A table of values: `count` rows starting at `x0`, spaced `step` apart.
 * Rows whose evaluation fails carry `y: null` so the UI can print an error.
 */
export function makeTable(fn, x0, step, count) {
  const rows = [];
  if (!(Number.isFinite(x0) && Number.isFinite(step) && step !== 0)) return rows;
  const n = Math.max(1, Math.min(200, Math.floor(count) || 10));
  for (let i = 0; i < n; i += 1) {
    const x = x0 + i * step;
    let y = null;
    try {
      const value = fn(x);
      if (Number.isFinite(value)) y = value;
    } catch {
      y = null;
    }
    rows.push({ x, y });
  }
  return rows;
}

/** Round a coordinate for display: kills −0 and float dust like 1e-17. */
export function roundForDisplay(value, digits = 6) {
  if (!Number.isFinite(value)) return null;
  if (Math.abs(value) < 1e-12) return 0;
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}