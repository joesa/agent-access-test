// plumb-requirement: R27
// Acceptance check: the Graph workspace plots functions of x — sampling with
// asymptote breaks, numerical roots and intersections, value tables, nice
// ticks — and the page provides pan/zoom/trace controls, the function list,
// window fields, table and analysis, persisted locally.
// Run: node --test .plumb/checks/graphing.check.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  standardWindow,
  zoomWindow,
  squareWindow,
  niceTicks,
  sampleFunction,
  buildSegments,
  findRoots,
  findIntersections,
  makeTable
} from '../../src/graph.js';

const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
const ui = await readFile(new URL('../../src/graphui.js', import.meta.url), 'utf8');

const W = standardWindow();

test('curves are sampled and split at asymptotes and undefined points', () => {
  const line = buildSegments(sampleFunction((x) => x, W, 50), W);
  assert.equal(line.length, 1);

  // 1/x must never draw a vertical connector through x = 0.
  const hyperbola = buildSegments(sampleFunction((x) => 1 / x, W, 401), W);
  assert.ok(hyperbola.length >= 2);
  for (const segment of hyperbola) {
    const xs = segment.map((p) => p.x);
    assert.ok(!(xs.some((x) => x < 0) && xs.some((x) => x > 0)));
  }

  // tan breaks at every pole in view.
  const tan = buildSegments(sampleFunction((x) => Math.tan(x), W, 800), W);
  assert.ok(tan.length >= 3, `tan should split into branches, got ${tan.length}`);
});

test('roots and intersections are found numerically, asymptote fakes rejected', () => {
  const roots = findRoots((x) => x * x - 4, W);
  assert.equal(roots.length, 2);
  assert.ok(Math.abs(roots[0] + 2) < 1e-6 && Math.abs(roots[1] - 2) < 1e-6);
  assert.equal(findRoots((x) => 1 / x, W).length, 0); // sign change, not a root

  const hits = findIntersections((x) => x, (x) => x * x - 2, W);
  assert.equal(hits.length, 2);
});

test('tables and axis ticks are sane', () => {
  const rows = makeTable((x) => x * x, -1, 1, 4);
  assert.deepEqual(rows.map((r) => r.y), [1, 0, 1, 4]);
  const { ticks, step } = niceTicks(-3.2, 3.2, 8);
  assert.ok(step > 0 && ticks.length >= 3);
  assert.ok(!ticks.some((t) => Object.is(t, -0)));
});

test('windows zoom and square correctly', () => {
  const zoomed = zoomWindow(W, 2);
  assert.equal(zoomed.xmax - zoomed.xmin, 40);
  const squared = squareWindow(W, 2);
  assert.ok(Math.abs(squared.ymax - squared.ymin - 10) < 1e-9);
});

test('the page hosts the graph workspace with its controls', () => {
  assert.match(html, /id="workspace-graph"[^>]*role="tabpanel"/);
  assert.match(html, /id="graph-canvas"/);
  assert.match(html, /id="graph-funcs"/);
  assert.match(html, /id="graph-add-fn"/);
  assert.match(html, /id="graph-zoom-in"/);
  assert.match(html, /id="graph-zoom-out"/);
  assert.match(html, /id="graph-square"/);
  assert.match(html, /id="graph-reset"/);
  for (const id of ['graph-xmin', 'graph-xmax', 'graph-ymin', 'graph-ymax']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /id="graph-table"/);
  assert.match(html, /id="graph-analysis"/);
});

test('the UI implements pan, pinch, zoom, trace, table, analysis and persistence', () => {
  assert.match(ui, /pointerdown/);
  assert.match(ui, /setPointerCapture/);
  assert.match(ui, /shiftWindow/); // drag pans
  assert.match(ui, /zoomWindow\(state\.window, pinchInfo\.dist \/ dist/); // pinch zooms
  assert.match(ui, /'wheel'/);
  assert.match(ui, /moved < 6/); // a tap, not a drag
  assert.match(ui, /findRoots/);
  assert.match(ui, /findIntersections/);
  assert.match(ui, /makeTable/);
  assert.match(ui, /orbitcalc\.graph\.v1/);
  assert.match(ui, /MAX_FUNCTIONS = 8/);
  assert.match(ui, /sampleFunction/);
  assert.match(ui, /buildSegments/);
  assert.match(html, /id="graph-canvas" tabindex="0"/); // canvas is focusable…
  assert.match(ui, /addEventListener\('keydown'/); // …and keyboard-drivable
});