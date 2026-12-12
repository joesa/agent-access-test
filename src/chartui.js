/**
 * The Chart workspace UI — turns typed data into bar, line, scatter and pie
 * charts on a canvas, with one-variable statistics and a least-squares fit.
 *
 * The maths lives in the pure `src/charts.js`; this module is presentation
 * and data entry only. Mobile-first: the data grid uses narrow flexible
 * columns that fit a 360 px phone, the chart redraws at device pixel ratio,
 * and tapping a chart points announces its value. State persists in
 * localStorage under `orbitcalc.charts.v1`.
 *
 * `plumb:plaintext-ok` chart data typed by the user; nothing sensitive.
 */

import {
  normalizeRows,
  seriesValues,
  summarize,
  linearRegression,
  computeYDomain,
  barLayout,
  pieData,
  chartTicks,
  formatTick
} from './charts.js';

const STORAGE_KEY = 'orbitcalc.charts.v1';
const MAX_SERIES = 6;
const MAX_ROWS = 60;
const MAX_NAME_LENGTH = 24;
const MAX_LABEL_LENGTH = 24;

const PALETTE_DARK = ['#ff6b6b', '#4dabf7', '#69db7c', '#ffd43b', '#da77f2', '#ff922b', '#3bc9db', '#a9e34b'];
const PALETTE_LIGHT = ['#c92a2a', '#1864ab', '#2b8a3e', '#e67700', '#862e9c', '#d9480f', '#0b7285', '#5c940d'];

const CHART_TYPES = ['bar', 'line', 'scatter', 'pie'];

const DEFAULT_STATE = {
  type: 'bar',
  regression: false,
  series: [
    {
      name: 'Fruit sales',
      rows: [
        { label: 'Apples', x: '', y: '12' },
        { label: 'Oranges', x: '', y: '8' },
        { label: 'Pears', x: '', y: '5' }
      ]
    }
  ]
};

function clampText(value, max, fallback = '') {
  return typeof value === 'string' ? value.slice(0, max) : fallback;
}

function loadState(storage) {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    if (!raw) return JSON.parse(JSON.stringify(DEFAULT_STATE));
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return JSON.parse(JSON.stringify(DEFAULT_STATE));

    const state = {
      type: CHART_TYPES.includes(parsed.type) ? parsed.type : 'bar',
      regression: Boolean(parsed.regression),
      series: []
    };
    if (Array.isArray(parsed.series)) {
      for (const raw of parsed.series.slice(0, MAX_SERIES)) {
        if (!raw || typeof raw !== 'object') continue;
        const rows = Array.isArray(raw.rows)
          ? raw.rows.slice(0, MAX_ROWS).map((row) => ({
              label: clampText(row?.label, MAX_LABEL_LENGTH),
              x: clampText(row?.x, 16),
              y: clampText(row?.y, 16)
            }))
          : [];
        state.series.push({ name: clampText(raw.name, MAX_NAME_LENGTH, 'Series'), rows });
      }
    }
    if (state.series.length === 0) return JSON.parse(JSON.stringify(DEFAULT_STATE));
    return state;
  } catch {
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }
}

/**
 * Build the Chart workspace inside `root`.
 * `options`: `{storage, announce}`. Returns `{refresh, redraw, workspaceId}`.
 */
export function createChartWorkspace(root, options = {}) {
  const storage = options.storage ?? null;
  const announce = typeof options.announce === 'function' ? options.announce : () => {};

  const canvas = root.querySelector('#chart-canvas');
  const plot = root.querySelector('.chart-plot');
  const traceLabel = root.querySelector('#chart-trace');
  const seriesEl = root.querySelector('#chart-series');
  const addSeriesBtn = root.querySelector('#chart-add-series');
  const statsEl = root.querySelector('#chart-stats');
  const typeInputs = [...root.querySelectorAll('input[name="chart-type"]')];
  const regressionInput = root.querySelector('#chart-regression');

  if (!canvas || !plot || !seriesEl) {
    return { refresh() {}, redraw() {}, workspaceId: 'chart' };
  }

  const ctx = canvas.getContext('2d');
  const state = loadState(storage);
  let cssWidth = 0;
  let cssHeight = 0;
  let trace = null; // {text, px, py}

  // --- persistence ------------------------------------------------------------------------------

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

  function palette() {
    const light = document.documentElement.style.colorScheme === 'light';
    return light ? PALETTE_LIGHT : PALETTE_DARK;
  }

  function themeColors() {
    const styles = getComputedStyle(document.documentElement);
    const read = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
    return {
      text: read('--text', '#e9ecf3'),
      soft: read('--text-soft', '#9aa3b2'),
      screen: read('--screen', '#0e1418')
    };
  }

  // --- canvas plumbing -------------------------------------------------------------------------------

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

  // --- drawing -------------------------------------------------------------------------------------------

  function hasData() {
    return state.series.some((series) => seriesValues(series).length > 0);
  }

  function redraw() {
    if (cssWidth === 0 || cssHeight === 0) resizeCanvas();
    const colors = themeColors();
    const colorsList = palette();

    ctx.clearRect(0, 0, cssWidth, cssHeight);

    if (!hasData()) {
      ctx.save();
      ctx.fillStyle = colors.soft;
      ctx.font = '14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Type data below and your chart appears here.', cssWidth / 2, cssHeight / 2);
      ctx.restore();
      return;
    }

    if (state.type === 'pie') drawPie(colors, colorsList);
    else drawCartesian(colors, colorsList);
  }

  function drawEmptyNote(text, colors) {
    ctx.save();
    ctx.fillStyle = colors.soft;
    ctx.font = '13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cssWidth / 2, cssHeight / 2);
    ctx.restore();
  }

  function truncateToWidth(text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let out = text;
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
    return `${out}…`;
  }

  function drawLegend(entries, colors, top = 10) {
    if (entries.length < 2) return;
    ctx.save();
    ctx.font = '11px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    let widest = 0;
    const rows = entries.map((entry) => {
      const label = truncateToWidth(entry.name, Math.min(120, cssWidth * 0.4));
      widest = Math.max(widest, ctx.measureText(label).width);
      return label;
    });
    const boxW = widest + 26;
    const boxH = entries.length * 16 + 8;
    const left = cssWidth - boxW - 8;
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = colors.screen;
    ctx.fillRect(left, top, boxW, boxH);
    ctx.globalAlpha = 1;
    entries.forEach((entry, i) => {
      const y = top + 12 + i * 16;
      ctx.fillStyle = entry.color;
      ctx.fillRect(left + 6, y - 4, 8, 8);
      ctx.fillStyle = colors.text;
      ctx.textAlign = 'left';
      ctx.fillText(rows[i], left + 18, y);
    });
    ctx.restore();
  }

  function drawCartesian(colors, colorsList) {
    const type = state.type;
    const margin = { top: 14, right: 12, bottom: type === 'bar' ? 34 : 30, left: 46 };
    const plotW = cssWidth - margin.left - margin.right;
    const plotH = cssHeight - margin.top - margin.bottom;
    if (plotW < 40 || plotH < 40) return;

    const activeSeries = state.series.filter((s) => seriesValues(s).length > 0);
    const yDomain = computeYDomain(activeSeries.length > 0 ? activeSeries : state.series, type);
    const { ticks: yTicks } = chartTicks(yDomain.min, yDomain.max, Math.max(3, Math.round(plotH / 46)));
    const yMin = Math.min(yDomain.min, yTicks[0] ?? yDomain.min);
    const yMax = Math.max(yDomain.max, yTicks[yTicks.length - 1] ?? yDomain.max);

    const yToPx = (y) => margin.top + ((yMax - y) / (yMax - yMin)) * plotH;

    let xMin;
    let xMax;
    let xTicks = [];
    if (type === 'bar') {
      const { categories } = barLayout(state.series);
      xMin = -0.5;
      xMax = categories.length - 0.5;
    } else {
      const xs = activeSeries.flatMap((s) => normalizeRows(s.rows).filter((r) => r.y !== null).map((r) => r.x));
      xMin = xs.length ? Math.min(...xs) : 0;
      xMax = xs.length ? Math.max(...xs) : 1;
      if (xMin === xMax) {
        xMin -= 1;
        xMax += 1;
      } else {
        const pad = (xMax - xMin) * 0.06;
        xMin -= pad;
        xMax += pad;
      }
      xTicks = chartTicks(xMin, xMax, Math.max(3, Math.round(plotW / 70))).ticks;
    }

    const xToPx = (x) => margin.left + ((x - xMin) / (xMax - xMin)) * plotW;

    // Grid + y axis labels.
    ctx.save();
    ctx.strokeStyle = colors.text;
    ctx.globalAlpha = 0.14;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const t of yTicks) {
      const py = Math.round(yToPx(t)) + 0.5;
      ctx.moveTo(margin.left, py);
      ctx.lineTo(margin.left + plotW, py);
    }
    if (type !== 'bar') {
      for (const t of xTicks) {
        const px = Math.round(xToPx(t)) + 0.5;
        ctx.moveTo(px, margin.top);
        ctx.lineTo(px, margin.top + plotH);
      }
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = colors.soft;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const t of yTicks) {
      ctx.fillText(formatTick(t), margin.left - 6, yToPx(t));
    }
    ctx.restore();

    // Zero line for bar charts when the data goes negative.
    if (type === 'bar' && yMin < 0) {
      ctx.save();
      ctx.strokeStyle = colors.text;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(margin.left, yToPx(0));
      ctx.lineTo(margin.left + plotW, yToPx(0));
      ctx.stroke();
      ctx.restore();
    }

    if (type === 'bar') drawBars(colors, colorsList, { margin, plotW, plotH, yMin, yMax, yToPx });
    else drawLinesOrScatter(colors, colorsList, activeSeries, { margin, plotW, plotH, xMin, xMax, xToPx, yToPx, xTicks });

    // Legend when more than one series has data (it no-ops otherwise).
    const legendEntries = [];
    state.series.forEach((series, si) => {
      if (seriesValues(series).length === 0) return;
      legendEntries.push({ name: series.name || `Series ${si + 1}`, color: colorsList[si % colorsList.length] });
    });
    drawLegend(legendEntries, colors);
  }

  function drawBars(colors, colorsList, geo) {
    const { margin, plotW, plotH, yToPx } = geo;
    const { categories, matrix } = barLayout(state.series);
    if (categories.length === 0) return;

    const slot = plotW / categories.length;
    const groupW = slot * 0.72;
    const barW = groupW / Math.max(1, matrix.length);
    const zeroY = yToPx(Math.max(geo.yMin, Math.min(0, geo.yMax)));

    // Bars.
    categories.forEach((category, ci) => {
      matrix.forEach((byCategory, si) => {
        const value = byCategory.get(category.name);
        if (value === undefined) return;
        const x = margin.left + ci * slot + (slot - groupW) / 2 + si * barW;
        const y = yToPx(value);
        const top = Math.min(y, zeroY);
        const height = Math.abs(zeroY - y);
        ctx.save();
        ctx.fillStyle = colorsList[si % colorsList.length];
        ctx.globalAlpha = 0.92;
        ctx.fillRect(x + 0.5, top, Math.max(1, barW - 1), Math.max(1, height));
        ctx.restore();
      });
    });

    // Category labels — thin them out when they cannot all fit.
    ctx.save();
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = colors.soft;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const step = Math.max(1, Math.ceil(ctx.measureText('WWWWW').width / Math.max(24, slot)) );
    categories.forEach((category, ci) => {
      if (ci % step !== 0 && ci !== categories.length - 1) return;
      const cx = margin.left + ci * slot + slot / 2;
      ctx.fillText(truncateToWidth(category.name, slot - 4), cx, margin.top + plotH + 6);
    });
    ctx.restore();
  }

  function drawLinesOrScatter(colors, colorsList, activeSeries, geo) {
    const { margin, plotW, plotH, xMin, xMax, xToPx, yToPx } = geo;

    // Regression line first, under the data.
    if (state.regression) {
      for (const series of activeSeries) {
        const pairs = normalizeRows(series.rows).filter((r) => r.y !== null).map((r) => ({ x: r.x, y: r.y }));
        const reg = linearRegression(pairs);
        if (reg) {
          const color = colorsList[state.series.indexOf(series) % colorsList.length];
          ctx.save();
          ctx.strokeStyle = color;
          ctx.globalAlpha = 0.65;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(xToPx(xMin), yToPx(reg.intercept + reg.slope * xMin));
          ctx.lineTo(xToPx(xMax), yToPx(reg.intercept + reg.slope * xMax));
          ctx.stroke();
          ctx.restore();
          break; // one fit is enough on the chart; the stats list covers all
        }
      }
    }

    state.series.forEach((series, si) => {
      const rows = normalizeRows(series.rows).filter((r) => r.y !== null);
      if (rows.length === 0) return;
      const color = colorsList[si % colorsList.length];
      const sorted = [...rows].sort((a, b) => a.x - b.x);

      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';

      if (state.type === 'line') {
        ctx.beginPath();
        sorted.forEach((row, i) => {
          const px = xToPx(row.x);
          const py = yToPx(row.y);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
      }
      // Points (scatter always; line gets small markers too).
      for (const row of sorted) {
        ctx.beginPath();
        ctx.arc(xToPx(row.x), yToPx(row.y), state.type === 'scatter' ? 4.5 : 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    // x tick labels.
    ctx.save();
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = colors.soft;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const t of geo.xTicks) {
      const px = xToPx(t);
      if (px < margin.left + 8 || px > margin.left + plotW - 8) continue;
      ctx.fillText(formatTick(t), px, margin.top + plotH + 6);
    }
    ctx.restore();
  }

  function drawPie(colors, colorsList) {
    const series = state.series.find((s) => seriesValues(s).length > 0) ?? state.series[0];
    const pie = pieData(series);
    if (pie.error) {
      drawEmptyNote(pie.error, colors);
      return;
    }

    const legendRows = Math.min(pie.slices.length, 6);
    const legendH = legendRows * 18 + (pie.slices.length > 6 ? 18 : 0) + 8;
    const areaH = cssHeight - legendH - 12;
    const radius = Math.max(20, Math.min(cssWidth - 40, areaH) / 2 - 6);
    const cx = cssWidth / 2;
    const cy = 12 + areaH / 2;

    let angle = -Math.PI / 2;
    pie.slices.forEach((slice, i) => {
      const sweep = slice.fraction * Math.PI * 2;
      ctx.save();
      ctx.fillStyle = colorsList[i % colorsList.length];
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, angle, angle + sweep);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = colors.screen;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      if (slice.fraction >= 0.06) {
        const mid = angle + sweep / 2;
        const lx = cx + Math.cos(mid) * radius * 0.62;
        const ly = cy + Math.sin(mid) * radius * 0.62;
        ctx.save();
        ctx.font = '700 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = luminance(colorsList[i % colorsList.length]) > 0.55 ? '#14161c' : '#ffffff';
        ctx.fillText(`${Math.round(slice.fraction * 100)}%`, lx, ly);
        ctx.restore();
      }
      angle += sweep;
    });

    // Legend.
    ctx.save();
    ctx.font = '11px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const legendTop = cssHeight - legendH + 4;
    pie.slices.slice(0, 6).forEach((slice, i) => {
      const y = legendTop + i * 18 + 8;
      ctx.fillStyle = colorsList[i % colorsList.length];
      ctx.fillRect(10, y - 4, 8, 8);
      ctx.fillStyle = colors.text;
      ctx.textAlign = 'left';
      ctx.fillText(truncateToWidth(`${slice.label}: ${formatTick(slice.value)}`, cssWidth - 40), 24, y);
    });
    if (pie.slices.length > 6) {
      ctx.fillStyle = colors.soft;
      ctx.textAlign = 'left';
      ctx.fillText(`+${pie.slices.length - 6} more`, 24, legendTop + 6 * 18 + 8);
    }
    ctx.restore();
  }

  function luminance(hex) {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  // --- tap to trace ---------------------------------------------------------------------------------------

  canvas.addEventListener('click', (event) => {
    const rect = canvas.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    const hit = findNearestDataPoint(px, py);
    if (hit) {
      trace = hit;
      announce(hit.text);
    } else {
      trace = null;
    }
    redraw();
    if (trace && traceLabel) {
      traceLabel.textContent = trace.text;
      traceLabel.hidden = false;
      const left = Math.min(Math.max(trace.px + 10, 6), Math.max(6, cssWidth - traceLabel.offsetWidth - 6));
      const top = Math.min(Math.max(trace.py - 34, 6), Math.max(6, cssHeight - 34));
      traceLabel.style.left = `${left}px`;
      traceLabel.style.top = `${top}px`;
    } else if (traceLabel) {
      traceLabel.hidden = true;
    }
  });

  function findNearestDataPoint(px, py) {
    const colorsList = palette();
    if (state.type === 'pie') {
      const series = state.series.find((s) => seriesValues(s).length > 0) ?? state.series[0];
      const pie = pieData(series);
      if (pie.error) return null;
      const legendRows = Math.min(pie.slices.length, 6);
      const legendH = legendRows * 18 + (pie.slices.length > 6 ? 18 : 0) + 8;
      const areaH = cssHeight - legendH - 12;
      const radius = Math.max(20, Math.min(cssWidth - 40, areaH) / 2 - 6);
      const cx = cssWidth / 2;
      const cy = 12 + areaH / 2;
      const dx = px - cx;
      const dy = py - cy;
      if (Math.hypot(dx, dy) > radius) return null;
      let angle = Math.atan2(dy, dx);
      if (angle < -Math.PI / 2) angle += Math.PI * 2;
      let start = -Math.PI / 2;
      for (const slice of pie.slices) {
        const sweep = slice.fraction * Math.PI * 2;
        if (angle >= start && angle < start + sweep) {
          return { text: `${slice.label}: ${formatTick(slice.value)} (${Math.round(slice.fraction * 100)}%)`, px, py };
        }
        start += sweep;
      }
      return null;
    }

    // Bar / line / scatter: nearest plotted value.
    let best = null;
    const margin = { top: 14, right: 12, bottom: state.type === 'bar' ? 34 : 30, left: 46 };
    const plotW = cssWidth - margin.left - margin.right;
    const plotH = cssHeight - margin.top - margin.bottom;
    if (plotW < 40 || plotH < 40) return null;
    const activeSeries = state.series.filter((s) => seriesValues(s).length > 0);

    if (state.type === 'bar') {
      const { categories, matrix } = barLayout(state.series);
      const yDomain = computeYDomain(activeSeries.length ? activeSeries : state.series, 'bar');
      const { ticks } = chartTicks(yDomain.min, yDomain.max, Math.max(3, Math.round(plotH / 46)));
      const yMin = Math.min(yDomain.min, ticks[0] ?? yDomain.min);
      const yMax = Math.max(yDomain.max, ticks[ticks.length - 1] ?? yDomain.max);
      const slot = plotW / Math.max(1, categories.length);
      categories.forEach((category, ci) => {
        matrix.forEach((byCategory, si) => {
          const value = byCategory.get(category.name);
          if (value === undefined) return;
          const x = margin.left + ci * slot + slot / 2;
          const y = margin.top + ((yMax - value) / (yMax - yMin)) * plotH;
          const dist = Math.hypot(x - px, y - py);
          if (dist < 34 && (!best || dist < best.dist)) {
            best = { dist, text: `${state.series[si].name} — ${category.name}: ${formatTick(value)}` };
          }
        });
      });
      return best;
    }

    const xs = activeSeries.flatMap((s) => normalizeRows(s.rows).filter((r) => r.y !== null).map((r) => r.x));
    let xMin = xs.length ? Math.min(...xs) : 0;
    let xMax = xs.length ? Math.max(...xs) : 1;
    if (xMin === xMax) {
      xMin -= 1;
      xMax += 1;
    } else {
      const pad = (xMax - xMin) * 0.06;
      xMin -= pad;
      xMax += pad;
    }
    const yDomain = computeYDomain(activeSeries.length ? activeSeries : state.series, state.type);
    const { ticks } = chartTicks(yDomain.min, yDomain.max, Math.max(3, Math.round(plotH / 46)));
    const yMin = Math.min(yDomain.min, ticks[0] ?? yDomain.min);
    const yMax = Math.max(yDomain.max, ticks[ticks.length - 1] ?? yDomain.max);

    state.series.forEach((series, si) => {
      for (const row of normalizeRows(series.rows)) {
        if (row.y === null) continue;
        const x = margin.left + ((row.x - xMin) / (xMax - xMin)) * plotW;
        const y = margin.top + ((yMax - row.y) / (yMax - yMin)) * plotH;
        const dist = Math.hypot(x - px, y - py);
        if (dist < 30 && (!best || dist < best.dist)) {
          const label = row.label !== '' ? row.label : formatTick(row.x);
          best = { dist, text: `${series.name} — ${label}: ${formatTick(row.y)}` };
        }
      }
    });
    return best;
  }

  // --- type + regression controls ----------------------------------------------------------------------------

  for (const input of typeInputs) {
    input.checked = input.value === state.type;
    input.addEventListener('change', () => {
      if (!input.checked) return;
      state.type = input.value;
      trace = null;
      if (traceLabel) traceLabel.hidden = true;
      saveState();
      queueRedraw();
      announce(`${state.type} chart`);
    });
  }

  if (regressionInput) {
    regressionInput.checked = state.regression;
    regressionInput.addEventListener('change', () => {
      state.regression = regressionInput.checked;
      saveState();
      queueRedraw();
    });
  }

  // --- series editor -------------------------------------------------------------------------------------------

  let renderTimer = 0;
  function scheduleRender() {
    saveState();
    window.clearTimeout(renderTimer);
    renderTimer = window.setTimeout(() => {
      queueRedraw();
      renderStats();
    }, 250);
  }

  function renderSeriesEditor() {
    seriesEl.replaceChildren();

    state.series.forEach((series, si) => {
      const card = document.createElement('section');
      card.className = 'series-card';
      card.setAttribute('aria-label', `Series ${si + 1}`);

      const head = document.createElement('div');
      head.className = 'series-head';

      const dot = document.createElement('span');
      dot.className = 'series-dot';
      dot.style.background = palette()[si % palette().length];

      const label = document.createElement('label');
      label.className = 'series-label';
      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.value = series.name;
      nameInput.maxLength = MAX_NAME_LENGTH;
      nameInput.spellcheck = false;
      nameInput.setAttribute('aria-label', `Name of series ${si + 1}`);
      nameInput.addEventListener('input', () => {
        series.name = nameInput.value;
        scheduleRender();
      });
      label.append('Name', nameInput);

      const removeSeries = document.createElement('button');
      removeSeries.type = 'button';
      removeSeries.className = 'series-remove';
      removeSeries.textContent = 'Remove series';
      removeSeries.setAttribute('aria-label', `Remove series ${si + 1}`);
      removeSeries.addEventListener('click', () => {
        state.series.splice(si, 1);
        trace = null;
        saveState();
        renderSeriesEditor();
        queueRedraw();
        renderStats();
      });

      head.append(dot, label, removeSeries);
      card.appendChild(head);

      // Data grid: header + rows + add button.
      const grid = document.createElement('div');
      grid.className = 'data-grid';

      const header = document.createElement('div');
      header.className = 'data-row data-header';
      for (const text of ['Label', 'x', 'y', '']) {
        const cell = document.createElement('span');
        cell.textContent = text;
        header.appendChild(cell);
      }
      grid.appendChild(header);

      series.rows.forEach((row, ri) => {
        const rowEl = document.createElement('div');
        rowEl.className = 'data-row';

        const makeInput = (field, placeholder, ariaLabel) => {
          const input = document.createElement('input');
          input.type = 'text';
          input.inputMode = field === 'label' ? 'text' : 'decimal';
          input.value = row[field];
          input.placeholder = placeholder;
          input.maxLength = field === 'label' ? MAX_LABEL_LENGTH : 16;
          input.spellcheck = false;
          input.setAttribute('aria-label', ariaLabel);
          input.addEventListener('input', () => {
            row[field] = input.value;
            scheduleRender();
          });
          return input;
        };

        rowEl.appendChild(makeInput('label', 'label', `Series ${si + 1} row ${ri + 1} label`));
        rowEl.appendChild(makeInput('x', 'x', `Series ${si + 1} row ${ri + 1} x value`));
        rowEl.appendChild(makeInput('y', 'y', `Series ${si + 1} row ${ri + 1} y value`));

        const removeRow = document.createElement('button');
        removeRow.type = 'button';
        removeRow.className = 'row-remove';
        removeRow.textContent = '×';
        removeRow.setAttribute('aria-label', `Remove row ${ri + 1} of series ${si + 1}`);
        removeRow.addEventListener('click', () => {
          series.rows.splice(ri, 1);
          scheduleRender();
          renderSeriesEditor();
        });
        rowEl.appendChild(removeRow);

        grid.appendChild(rowEl);
      });

      const addRow = document.createElement('button');
      addRow.type = 'button';
      addRow.className = 'add-row';
      addRow.textContent = '+ Add row';
      addRow.disabled = series.rows.length >= MAX_ROWS;
      addRow.addEventListener('click', () => {
        series.rows.push({ label: '', x: '', y: '' });
        scheduleRender();
        renderSeriesEditor();
      });

      card.append(grid, addRow);
      seriesEl.appendChild(card);
    });

    if (addSeriesBtn) addSeriesBtn.disabled = state.series.length >= MAX_SERIES;
  }

  addSeriesBtn?.addEventListener('click', () => {
    if (state.series.length >= MAX_SERIES) return;
    state.series.push({ name: `Series ${state.series.length + 1}`, rows: [{ label: '', x: '', y: '' }] });
    saveState();
    renderSeriesEditor();
    queueRedraw();
    renderStats();
  });

  // --- statistics ---------------------------------------------------------------------------------------------

  function renderStats() {
    if (!statsEl) return;
    statsEl.replaceChildren();

    if (state.type === 'pie') {
      const series = state.series.find((s) => seriesValues(s).length > 0) ?? state.series[0];
      const pie = pieData(series);
      if (pie.error) {
        const note = document.createElement('p');
        note.className = 'stats-note';
        note.textContent = pie.error;
        statsEl.appendChild(note);
        return;
      }
      const card = document.createElement('section');
      card.className = 'stat-card';
      const title = document.createElement('h3');
      title.textContent = `${series.name} — pie`;
      const dl = document.createElement('dl');
      dl.className = 'stat-list';
      appendStat(dl, 'Total', formatTick(pie.total));
      appendStat(dl, 'Slices', String(pie.slices.length));
      card.append(title, dl);
      statsEl.appendChild(card);
      return;
    }

    for (const series of state.series) {
      const values = seriesValues(series);
      if (values.length === 0) continue;
      const stats = summarize(values);

      const card = document.createElement('section');
      card.className = 'stat-card';
      const title = document.createElement('h3');
      title.textContent = series.name || 'Series';
      const dl = document.createElement('dl');
      dl.className = 'stat-list';
      appendStat(dl, 'n', String(stats.n));
      appendStat(dl, 'Sum', formatTick(stats.sum));
      appendStat(dl, 'Mean', formatTick(stats.mean));
      appendStat(dl, 'Median', formatTick(stats.median));
      appendStat(dl, 'Min', formatTick(stats.min));
      appendStat(dl, 'Max', formatTick(stats.max));
      appendStat(dl, 'σ (sample)', formatTick(stats.sd));

      if (state.type === 'line' || state.type === 'scatter') {
        const pairs = normalizeRows(series.rows).filter((r) => r.y !== null).map((r) => ({ x: r.x, y: r.y }));
        const reg = linearRegression(pairs);
        if (reg) {
          appendStat(dl, 'Fit', `y = ${formatTick(round2(reg.slope))}x + ${formatTick(round2(reg.intercept))}`);
          appendStat(dl, 'r²', formatTick(round2(reg.r2)));
        }
      }

      card.append(title, dl);
      statsEl.appendChild(card);
    }

    if (statsEl.children.length === 0) {
      const note = document.createElement('p');
      note.className = 'stats-note';
      note.textContent = 'Statistics appear once a series has y values.';
      statsEl.appendChild(note);
    }
  }

  function round2(value) {
    return value === null ? null : Math.round(value * 100) / 100;
  }

  function appendStat(container, name, value) {
    const wrap = document.createElement('div');
    wrap.className = 'stat-pair';
    const dt = document.createElement('dt');
    dt.textContent = name;
    const dd = document.createElement('dd');
    dd.textContent = value;
    wrap.append(dt, dd);
    container.appendChild(wrap);
  }

  // --- lifecycle ------------------------------------------------------------------------------------------------

  function refresh() {
    resizeCanvas();
    queueRedraw();
    renderStats();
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

  resizeCanvas();
  renderSeriesEditor();
  refresh();

  return {
    workspaceId: 'chart',
    refresh,
    redraw: () => {
      resizeCanvas();
      queueRedraw();
    }
  };
}

export default createChartWorkspace;