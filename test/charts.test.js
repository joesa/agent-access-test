// Unit tests for the pure charting math (src/charts.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseNumberInput,
  normalizeRows,
  seriesValues,
  summarize,
  linearRegression,
  computeYDomain,
  barLayout,
  pieData,
  chartTicks,
  formatTick
} from '../src/charts.js';

// --- input parsing ---------------------------------------------------------------------------

test('parseNumberInput accepts numbers and refuses junk', () => {
  assert.equal(parseNumberInput('3.5'), 3.5);
  assert.equal(parseNumberInput(' 7 '), 7);
  assert.equal(parseNumberInput('-2'), -2);
  assert.equal(parseNumberInput(''), null);
  assert.equal(parseNumberInput('abc'), null);
  assert.equal(parseNumberInput(null), null);
  assert.equal(parseNumberInput('1e3'), 1000);
});

test('normalizeRows fills x from position and keeps blanks out of y', () => {
  const rows = normalizeRows([
    { label: 'a', x: '', y: '3' },
    { label: 'b', x: '10', y: '' },
    { label: '', x: 'junk', y: '2.5' }
  ]);
  assert.deepEqual(rows, [
    { label: 'a', x: 1, y: 3 },
    { label: 'b', x: 10, y: null },
    { label: '', x: 3, y: 2.5 }
  ]);
});

test('seriesValues keeps only the numeric y values', () => {
  const series = { rows: [{ label: 'a', x: '1', y: '2' }, { label: 'b', x: '2', y: '' }] };
  assert.deepEqual(seriesValues(series), [2]);
  assert.deepEqual(seriesValues(null), []);
});

// --- statistics ---------------------------------------------------------------------------------

test('summarize computes the one-variable statistics', () => {
  const s = summarize([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(s.n, 8);
  assert.equal(s.sum, 40);
  assert.equal(s.mean, 5);
  assert.equal(s.median, 4.5);
  assert.equal(s.min, 2);
  assert.equal(s.max, 9);
  assert.equal(s.range, 7);
  assert.ok(Math.abs(s.sd - Math.sqrt(32 / 7)) < 1e-9);
});

test('summarize degrades gracefully on odd inputs', () => {
  const empty = summarize([]);
  assert.equal(empty.n, 0);
  assert.equal(empty.mean, null);
  const single = summarize([5]);
  assert.equal(single.sd, 0);
  assert.equal(single.mean, 5);
  const withJunk = summarize([1, null, 3, 'x', 5]);
  assert.equal(withJunk.n, 3);
  assert.equal(withJunk.mean, 3);
});

// --- regression ------------------------------------------------------------------------------------

test('linearRegression nails a perfect line', () => {
  const pairs = [1, 2, 3, 4].map((x) => ({ x, y: 2 * x + 1 }));
  const reg = linearRegression(pairs);
  assert.ok(Math.abs(reg.slope - 2) < 1e-9);
  assert.ok(Math.abs(reg.intercept - 1) < 1e-9);
  assert.ok(Math.abs(reg.r - 1) < 1e-9);
  assert.ok(Math.abs(reg.r2 - 1) < 1e-9);
});

test('linearRegression on real data matches hand computation', () => {
  const pairs = [
    { x: 1, y: 2 },
    { x: 2, y: 4 },
    { x: 3, y: 5 },
    { x: 4, y: 4 },
    { x: 5, y: 5 }
  ];
  const reg = linearRegression(pairs);
  assert.ok(Math.abs(reg.slope - 0.6) < 1e-9);
  assert.ok(Math.abs(reg.intercept - 2.2) < 1e-9);
  assert.ok(Math.abs(reg.r2 - 0.6) < 1e-9);
});

test('linearRegression refuses degenerate data', () => {
  assert.equal(linearRegression([]), null);
  assert.equal(linearRegression([{ x: 1, y: 2 }]), null);
  assert.equal(linearRegression([{ x: 2, y: 1 }, { x: 2, y: 5 }]), null); // vertical
});

// --- chart geometry ----------------------------------------------------------------------------------

test('computeYDomain anchors bars at zero but pads line charts', () => {
  const series = [{ rows: [{ label: 'a', x: '1', y: '2' }, { label: 'b', x: '2', y: '6' }] }];
  const bar = computeYDomain(series, 'bar');
  assert.equal(bar.min, 0);
  assert.equal(bar.max, 6);
  const line = computeYDomain(series, 'line');
  assert.ok(line.min < 2 && line.max > 6);

  const negative = [{ rows: [{ label: 'a', x: '1', y: '-3' }, { label: 'b', x: '2', y: '-1' }] }];
  assert.equal(computeYDomain(negative, 'bar').min, -3);

  const flat = [{ rows: [{ label: 'a', x: '1', y: '5' }, { label: 'b', x: '2', y: '5' }] }];
  const flatBar = computeYDomain(flat, 'bar');
  assert.equal(flatBar.min, 0); // bars anchor at zero…
  assert.equal(flatBar.max, 5); // …and still reach the data
  const flatLine = computeYDomain(flat, 'line');
  assert.ok(flatLine.min < 5 && flatLine.max > 5); // line charts pad a flat range
});

test('barLayout groups series by category label in first-seen order', () => {
  const series = [
    { rows: [{ label: 'Apples', x: '', y: '12' }, { label: 'Pears', x: '', y: '5' }] },
    { rows: [{ label: 'Pears', x: '', y: '9' }, { label: 'Plums', x: '', y: '3' }] }
  ];
  const { categories, matrix } = barLayout(series);
  assert.deepEqual(categories.map((c) => c.name), ['Apples', 'Pears', 'Plums']);
  assert.equal(matrix[0].get('Apples'), 12);
  assert.equal(matrix[1].get('Pears'), 9);
  assert.equal(matrix[0].get('Plums'), undefined);
});

test('barLayout falls back to x values when labels are missing', () => {
  const series = [{ rows: [{ label: '', x: '3', y: '1' }, { label: '', x: '7', y: '2' }] }];
  const { categories } = barLayout(series);
  assert.deepEqual(categories.map((c) => c.name), ['3', '7']);
});

test('pieData turns positive rows into fractions and refuses the rest', () => {
  const series = { rows: [{ label: 'A', x: '1', y: '30' }, { label: 'B', x: '2', y: '70' }, { label: 'C', x: '3', y: '-5' }] };
  const pie = pieData(series);
  assert.equal(pie.error, null);
  assert.equal(pie.total, 100);
  assert.equal(pie.slices.length, 2);
  assert.ok(Math.abs(pie.slices[0].fraction - 0.3) < 1e-9);
  assert.ok(Math.abs(pie.slices[1].fraction - 0.7) < 1e-9);

  const bad = pieData({ rows: [{ label: 'A', x: '1', y: '-1' }] });
  assert.ok(bad.error);
  assert.equal(bad.slices.length, 0);
});

// --- formatting ----------------------------------------------------------------------------------------

test('chartTicks and formatTick stay readable', () => {
  const { ticks, step } = chartTicks(0, 10, 5);
  assert.ok(step > 0);
  assert.ok(ticks.includes(0));
  assert.equal(formatTick(-0), '0');
  assert.equal(formatTick(2.5), '2.5');
  assert.equal(formatTick(123456789), '1.2e+8');
  assert.equal(formatTick(0.00001), '1.0e-5');
  assert.equal(formatTick(1 / 3), '0.333333');
});