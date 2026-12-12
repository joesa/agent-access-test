// Unit tests for the pure graphing math (src/graph.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  standardWindow,
  isValidWindow,
  zoomWindow,
  shiftWindow,
  squareWindow,
  niceStep,
  niceTicks,
  sampleFunction,
  buildSegments,
  findRoots,
  findIntersections,
  makeTable,
  roundForDisplay
} from '../src/graph.js';

const W = standardWindow(); // −10…10 on both axes

// --- windows ----------------------------------------------------------------------------

test('the standard window and validity checks', () => {
  assert.deepEqual(W, { xmin: -10, xmax: 10, ymin: -10, ymax: 10 });
  assert.ok(isValidWindow(W));
  assert.ok(!isValidWindow({ xmin: 10, xmax: -10, ymin: 0, ymax: 1 }));
  assert.ok(!isValidWindow({ xmin: 0, xmax: NaN, ymin: 0, ymax: 1 }));
  assert.ok(!isValidWindow(null));
});

test('zoom keeps the centre (or a focus point) fixed', () => {
  const zoomed = zoomWindow(W, 2);
  assert.equal((zoomed.xmin + zoomed.xmax) / 2, 0);
  assert.equal(zoomed.xmax - zoomed.xmin, 40);
  // Zooming out ×2 around (5, 5): that point stays at 75% across, 75% up.
  const focused = zoomWindow(W, 0.5, { x: 5, y: 5 });
  assert.ok(Math.abs(focused.xmin - -2.5) < 1e-9);
  assert.ok(Math.abs(focused.xmax - 7.5) < 1e-9);
  assert.ok(Math.abs(focused.ymin - -2.5) < 1e-9);
  assert.ok(Math.abs(focused.ymax - 7.5) < 1e-9);
});

test('shift moves the window without changing its size', () => {
  const moved = shiftWindow(W, 3, -2);
  assert.equal(moved.xmin, -7);
  assert.equal(moved.xmax, 13);
  assert.equal(moved.ymin, -12);
  assert.equal(moved.ymax, 8);
});

test('squareWindow equalises the pixel scale', () => {
  // A 2:1 canvas: the y span must halve so units are square.
  const sq = squareWindow(W, 2);
  assert.equal(sq.xmax - sq.xmin, 20);
  assert.ok(Math.abs(sq.ymax - sq.ymin - 10) < 1e-9);
  assert.equal((sq.ymin + sq.ymax) / 2, 0);
});

// --- ticks ----------------------------------------------------------------------------------

test('niceStep picks 1/2/5 × powers of ten', () => {
  assert.equal(niceStep(10, 10), 1);
  assert.equal(niceStep(10, 5), 2);
  assert.equal(niceStep(10, 2), 5);
  assert.equal(niceStep(100, 10), 10);
  assert.ok(niceStep(0) === 1); // degenerate ranges stay sane
});

test('niceTicks covers the range with even steps and no −0', () => {
  const { step, ticks } = niceTicks(-3.2, 3.2, 8);
  assert.ok(step > 0);
  assert.ok(ticks.length >= 3);
  assert.ok(ticks.every((t) => Number.isFinite(t)));
  assert.ok(!ticks.some((t) => Object.is(t, -0)));
  assert.ok(ticks[0] >= -3.2 - 1e-9 && ticks[ticks.length - 1] <= 3.2 + 1e-9);
});

// --- sampling and segments ---------------------------------------------------------------------

test('sampleFunction maps the window and tolerates throwing functions', () => {
  const points = sampleFunction((x) => x * 2, W, 10);
  assert.equal(points.length, 11);
  assert.equal(points[0].x, -10);
  assert.equal(points[points.length - 1].x, 10);
  assert.equal(points[5].y, 0);

  const bad = sampleFunction(() => {
    throw new Error('nope');
  }, W, 4);
  assert.ok(bad.every((p) => Number.isNaN(p.y)));
});

test('buildSegments keeps continuous curves whole', () => {
  const points = sampleFunction((x) => x, W, 50);
  const segments = buildSegments(points, W);
  assert.equal(segments.length, 1);
  assert.equal(segments[0].length, 51);
});

test('buildSegments breaks at undefined values', () => {
  const points = [
    { x: 0, y: 1 },
    { x: 1, y: 2 },
    { x: 2, y: NaN },
    { x: 3, y: 4 },
    { x: 4, y: 5 }
  ];
  const segments = buildSegments(points, W);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].length, 2);
  assert.equal(segments[1].length, 2);
});

test('buildSegments breaks at asymptotes (1/x at zero)', () => {
  const points = sampleFunction((x) => 1 / x, W, 400);
  const segments = buildSegments(points, W);
  // The curve must not draw a vertical line through x = 0.
  assert.ok(segments.length >= 2, `expected a break at the asymptote, got ${segments.length}`);
  for (const segment of segments) {
    const xs = segment.map((p) => p.x);
    assert.ok(!(xs.some((x) => x < 0) && xs.some((x) => x > 0)), 'segment crosses x = 0');
  }
});

// --- roots and intersections ----------------------------------------------------------------------

test('findRoots locates simple roots and rejects asymptote fakes', () => {
  const roots = findRoots((x) => x * x - 4, W);
  assert.equal(roots.length, 2);
  assert.ok(Math.abs(roots[0] + 2) < 1e-6);
  assert.ok(Math.abs(roots[1] - 2) < 1e-6);

  // 1/x sign-changes at 0 but is not a root there.
  const fake = findRoots((x) => 1 / x, W);
  assert.equal(fake.length, 0);

  // sin has many roots; they should all be near multiples of π.
  const sineRoots = findRoots((x) => Math.sin(x), W, { samples: 1200 });
  assert.ok(sineRoots.length >= 5);
  for (const r of sineRoots) {
    assert.ok(Math.abs(r / Math.PI - Math.round(r / Math.PI)) < 1e-4);
  }
});

test('findRoots caps its output so pathological functions stay fast', () => {
  const roots = findRoots((x) => Math.sin(50 * x), W, { samples: 2000, cap: 10 });
  assert.ok(roots.length <= 10);
});

test('findIntersections finds where two curves meet', () => {
  // x = x² − 2 meets at x = −1 and x = 2.
  const points = findIntersections((x) => x, (x) => x * x - 2, W);
  const xs = points.map((p) => p.x).sort((a, b) => a - b);
  assert.equal(xs.length, 2);
  assert.ok(Math.abs(xs[0] + 1) < 1e-6);
  assert.ok(Math.abs(xs[1] - 2) < 1e-6);
  for (const p of points) assert.ok(Math.abs(p.y - p.x) < 1e-6);
  // Parallel curves never meet.
  assert.equal(findIntersections((x) => x, (x) => x + 1, W).length, 0);
});

// --- tables and display rounding --------------------------------------------------------------------

test('makeTable spaces rows and marks failures null', () => {
  const rows = makeTable((x) => x * x, -1, 1, 4);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map((r) => r.x), [-1, 0, 1, 2]);
  assert.deepEqual(rows.map((r) => r.y), [1, 0, 1, 4]);

  const bad = makeTable(() => {
    throw new Error('nope');
  }, 0, 1, 3);
  assert.ok(bad.every((r) => r.y === null));

  assert.deepEqual(makeTable((x) => x, 0, 0, 5), []); // zero step is refused
});

test('roundForDisplay kills float dust and −0', () => {
  assert.equal(roundForDisplay(1e-17), 0);
  assert.equal(roundForDisplay(-0.0000001), 0);
  assert.equal(roundForDisplay(1 / 3), 0.333333);
  assert.equal(roundForDisplay(Infinity), null);
});