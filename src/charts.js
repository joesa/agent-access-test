/**
 * OrbitCalc charting math — pure functions behind the Chart workspace.
 *
 * Data normalisation (label / x / y rows), summary statistics, linear
 * regression, chart domains and pie slices. DOM-free and unit-testable; the
 * UI (`src/chartui.js`) draws whatever comes out of here.
 *
 * `plumb:plaintext-ok` chart maths typed by the user, nothing sensitive.
 */

import { niceTicks } from './graph.js';

/** Parse a data-cell string to a number; '' / junk → null. */
export function parseNumberInput(text) {
  if (text === null || text === undefined) return null;
  const trimmed = String(text).trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/**
 * Normalise a series' rows to `{label, x, y}` numbers:
 * - `y` is the value column (null when blank/junk);
 * - `x` falls back to the row's position (1-based) when blank, so line and
 *   scatter charts still plot something sensible.
 */
export function normalizeRows(rows) {
  return (rows ?? []).map((row, index) => ({
    label: typeof row.label === 'string' ? row.label : '',
    x: parseNumberInput(row.x) ?? index + 1,
    y: parseNumberInput(row.y)
  }));
}

/** The numeric y values of a series, skipping blanks. */
export function seriesValues(series) {
  return normalizeRows(series?.rows)
    .map((row) => row.y)
    .filter((y) => y !== null);
}

function median(sorted) {
  const n = sorted.length;
  if (n === 0) return null;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Summary statistics for a list of numbers: n, sum, mean, median, min, max,
 * range and the sample standard deviation (0 when there is a single value).
 */
export function summarize(values) {
  const nums = (values ?? []).filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (nums.length === 0) {
    return { n: 0, sum: 0, mean: null, median: null, min: null, max: null, range: null, sd: null };
  }
  const sorted = [...nums].sort((a, b) => a - b);
  const sum = nums.reduce((acc, v) => acc + v, 0);
  const mean = sum / nums.length;
  const variance =
    nums.length > 1
      ? nums.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (nums.length - 1)
      : 0;
  return {
    n: nums.length,
    sum,
    mean,
    median: median(sorted),
    min: sorted[0],
    max: sorted[sorted.length - 1],
    range: sorted[sorted.length - 1] - sorted[0],
    sd: Math.sqrt(variance)
  };
}

/**
 * Least-squares linear regression y = intercept + slope·x over numeric pairs.
 * Returns null when there are fewer than two points or x never varies.
 */
export function linearRegression(pairs) {
  const pts = (pairs ?? []).filter(
    (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)
  );
  if (pts.length < 2) return null;
  const n = pts.length;
  const sumX = pts.reduce((acc, p) => acc + p.x, 0);
  const sumY = pts.reduce((acc, p) => acc + p.y, 0);
  const sumXY = pts.reduce((acc, p) => acc + p.x * p.y, 0);
  const sumX2 = pts.reduce((acc, p) => acc + p.x * p.x, 0);
  const denom = n * sumX2 - sumX * sumX;
  if (denom === 0) return null; // all x equal: no slope
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;

  // Pearson r.
  const meanX = sumX / n;
  const meanY = sumY / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    sxx += (p.x - meanX) ** 2;
    syy += (p.y - meanY) ** 2;
    sxy += (p.x - meanX) * (p.y - meanY);
  }
  const r = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
  return { n, slope, intercept, r, r2: r * r };
}

/**
 * The y domain for a chart type: bar charts always include zero (bars grow
 * from the axis); line/scatter span the data with a little padding.
 */
export function computeYDomain(seriesList, type) {
  const values = seriesList.flatMap((s) => seriesValues(s));
  if (values.length === 0) return type === 'bar' ? { min: 0, max: 1 } : { min: -1, max: 1 };
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (type === 'bar') min = Math.min(0, min);
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    return { min: min - pad, max: max + pad };
  }
  if (type === 'line' || type === 'scatter') {
    const pad = (max - min) * 0.08;
    return { min: min - pad, max: max + pad };
  }
  return { min, max };
}

/**
 * Categories and a value matrix for a (grouped) bar chart. Categories come
 * from the row labels in order of first appearance; a series missing a
 * category contributes no bar for it.
 */
export function barLayout(seriesList) {
  const categories = [];
  const seen = new Set();
  for (const series of seriesList) {
    const rows = normalizeRows(series.rows);
    rows.forEach((row, index) => {
      const name = row.label !== '' ? row.label : String(row.x);
      if (!seen.has(name)) {
        seen.add(name);
        categories.push({ name, index });
      }
    });
  }
  const matrix = seriesList.map((series) => {
    const byCategory = new Map();
    normalizeRows(series.rows).forEach((row) => {
      const name = row.label !== '' ? row.label : String(row.x);
      if (row.y !== null) byCategory.set(name, row.y);
    });
    return byCategory;
  });
  return { categories, matrix };
}

/**
 * Pie slices from one series: positive values only, with fractions of the
 * total. Returns an error string when there is nothing plottable.
 */
export function pieData(series) {
  const rows = normalizeRows(series?.rows).filter((row) => row.y !== null && row.y > 0);
  if (rows.length === 0) return { slices: [], total: 0, error: 'Pie charts need positive values.' };
  const total = rows.reduce((acc, row) => acc + row.y, 0);
  return {
    total,
    error: null,
    slices: rows.map((row, index) => ({
      label: row.label !== '' ? row.label : String(row.x),
      value: row.y,
      fraction: row.y / total,
      index
    }))
  };
}

/** Axis ticks for a chart domain, reusing the graph module's nice steps. */
export function chartTicks(min, max, target = 6) {
  return niceTicks(min, max, target);
}

/** Format a value for a chart label: compact, no float dust. */
export function formatTick(value) {
  if (!Number.isFinite(value)) return '';
  if (Object.is(value, -0)) return '0';
  const abs = Math.abs(value);
  if (abs !== 0 && (abs >= 1e7 || abs < 1e-4)) return value.toExponential(1);
  const rounded = Math.round(value * 1e6) / 1e6;
  return String(rounded);
}