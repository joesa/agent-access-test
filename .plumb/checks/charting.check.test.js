// plumb-requirement: R28
// Acceptance check: the Chart workspace turns typed rows into bar, line,
// scatter and pie charts with one-variable statistics and a least-squares
// fit — pure maths proven here, page wiring proven at source level.
// Run: node --test .plumb/checks/charting.check.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  normalizeRows,
  seriesValues,
  summarize,
  linearRegression,
  computeYDomain,
  barLayout,
  pieData,
  formatTick
} from '../../src/charts.js';

const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
const ui = await readFile(new URL('../../src/chartui.js', import.meta.url), 'utf8');

test('rows normalise: blank x counts from 1, junk stays out of y', () => {
  const rows = normalizeRows([
    { label: 'a', x: '', y: '3' },
    { label: 'b', x: '9', y: '' },
    { label: '', x: 'junk', y: '2' }
  ]);
  assert.deepEqual(rows.map((r) => r.x), [1, 9, 3]);
  assert.deepEqual(seriesValues({ rows }), [3, 2]);
});

test('summarize gives the one-variable statistics', () => {
  const s = summarize([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(s.n, 8);
  assert.equal(s.mean, 5);
  assert.equal(s.median, 4.5);
  assert.equal(s.min, 2);
  assert.equal(s.max, 9);
  assert.ok(Math.abs(s.sd - Math.sqrt(32 / 7)) < 1e-9);
  assert.equal(summarize([]).mean, null); // degrades, never throws
});

test('linear regression matches hand computation and refuses degenerate data', () => {
  const pairs = [1, 2, 3, 4, 5].map((x, i) => ({ x, y: [2, 4, 5, 4, 5][i] }));
  const reg = linearRegression(pairs);
  assert.ok(Math.abs(reg.slope - 0.6) < 1e-9);
  assert.ok(Math.abs(reg.intercept - 2.2) < 1e-9);
  assert.ok(Math.abs(reg.r2 - 0.6) < 1e-9);
  assert.equal(linearRegression([{ x: 2, y: 1 }, { x: 2, y: 5 }]), null); // vertical
  assert.equal(linearRegression([{ x: 1, y: 1 }]), null); // too few
});

test('bar grouping, pie fractions and domains behave', () => {
  const series = [
    { rows: [{ label: 'A', x: '', y: '12' }, { label: 'B', x: '', y: '5' }] },
    { rows: [{ label: 'B', x: '', y: '9' }, { label: 'C', x: '', y: '3' }] }
  ];
  const { categories, matrix } = barLayout(series);
  assert.deepEqual(categories.map((c) => c.name), ['A', 'B', 'C']);
  assert.equal(matrix[0].get('A'), 12);
  assert.equal(matrix[1].get('B'), 9);

  const pie = pieData({ rows: [{ label: 'A', x: '1', y: '30' }, { label: 'B', x: '2', y: '70' }] });
  assert.equal(pie.total, 100);
  assert.ok(Math.abs(pie.slices[0].fraction - 0.3) < 1e-9);
  assert.ok(pieData({ rows: [{ label: 'A', x: '1', y: '-1' }] }).error); // needs positive values

  const barDomain = computeYDomain(series, 'bar');
  assert.equal(barDomain.min, 0); // bars anchor at zero
});

test('the page hosts the chart workspace with type, data and stats', () => {
  assert.match(html, /id="workspace-chart"[^>]*role="tabpanel"/);
  assert.match(html, /id="chart-canvas"/);
  for (const type of ['bar', 'line', 'scatter', 'pie']) {
    assert.match(html, new RegExp(`name="chart-type" value="${type}"`));
  }
  assert.match(html, /id="chart-regression"/);
  assert.match(html, /id="chart-series"/);
  assert.match(html, /id="chart-add-series"/);
  assert.match(html, /id="chart-stats"/);
});

test('the UI draws every chart type, stats, the fit line and persists data', () => {
  assert.match(ui, /drawBars/);
  assert.match(ui, /drawLinesOrScatter/);
  assert.match(ui, /drawPie/);
  assert.match(ui, /linearRegression/);
  assert.match(ui, /setLineDash/); // the fit line is dashed
  assert.match(ui, /summarize/);
  assert.match(ui, /orbitcalc\.charts\.v1/);
  assert.match(ui, /MAX_SERIES = 6/);
  assert.match(ui, /MAX_ROWS = 60/);
  assert.match(ui, /addEventListener\('click'/); // tap to read values
  assert.match(formatTick(123456789), /e\+8/); // labels stay compact
});