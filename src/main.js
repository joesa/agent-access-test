/**
 * OrbitCalc application shell.
 *
 * Wires the four surfaces together: the three.js scene (mouse/touch clicks on
 * the 3D keys), the HTML keypad panel, the physical keyboard, and the history
 * tape — all feeding the same pure engine in calculator.js. Owns themes,
 * sound, screen-reader announcements, resizing and the render loop.
 *
 * Browser-only module: it talks to the DOM and expects the static server to
 * serve three.js at /vendor/three.
 */

import * as THREE from '/vendor/three/build/three.module.js';
import { Calculator, formatNumber } from './calculator.js';
import { evaluateExpression, ExpressionError } from './expression.js';
import { KEY_LAYOUT } from './keys.js';
import { themeById, nextThemeId } from './themes.js';
import { createHistoryStore, memoryStorage } from './history.js';
import { createScene } from './scene.js';
import { createOrbitControls } from './controls.js';
import { createSound } from './audio.js';
import { createGraphWorkspace } from './graphui.js';
import { createChartWorkspace } from './chartui.js';
import { createProgramWorkspace } from './programui.js';

const SETTINGS_KEY = 'orbitcalc.settings.v1';

const KEYBOARD_MAP = {
  '0': '0', '1': '1', '2': '2', '3': '3', '4': '4',
  '5': '5', '6': '6', '7': '7', '8': '8', '9': '9',
  '.': '.', ',': '.',
  '+': '+', '-': '-', '*': '*', '/': '/', x: '*', X: '*',
  Enter: '=', '=': '=',
  Escape: 'clear', Delete: 'clear', c: 'clear', C: 'clear',
  Backspace: 'backspace',
  '%': 'percent'
};

// --- DOM ---------------------------------------------------------------------

const canvas = document.getElementById('scene');
const stage = document.querySelector('.stage');
const hint = document.getElementById('hint');
const keypadEl = document.getElementById('keypad');
const historyList = document.getElementById('history-list');
const historyEmpty = document.getElementById('history-empty');
const announcer = document.getElementById('announcer');

const angleBtn = document.getElementById('btn-angle');
const themeBtn = document.getElementById('btn-theme');
const soundBtn = document.getElementById('btn-sound');
const spinBtn = document.getElementById('btn-spin');
const resetViewBtn = document.getElementById('btn-reset-view');
const helpBtn = document.getElementById('btn-help');
const helpDialog = document.getElementById('help-dialog');
const helpCloseBtn = document.getElementById('help-close');
const clearHistoryBtn = document.getElementById('btn-clear-history');

const algebraInput = document.getElementById('algebra-input');
const algebraGoBtn = document.getElementById('algebra-go');
const algebraResult = document.getElementById('algebra-result');

const WORKSPACE_IDS = ['calc', 'graph', 'chart', 'program'];
const workspaceTabs = WORKSPACE_IDS.map((id) => document.getElementById(`tab-${id}`));
const workspaceSections = WORKSPACE_IDS.map((id) => document.getElementById(`workspace-${id}`));

// --- persistence (never let a privacy-mode throw break the app) ---------------

function safeStorage() {
  try {
    const probe = '__orbitcalc_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return memoryStorage();
  }
}

const storage = safeStorage();

function loadSettings() {
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

const settings = loadSettings();

function saveSettings() {
  try {
    storage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ themeId: currentTheme.id, soundOn: sound.isEnabled(), workspace: activeWorkspace })
    );
  } catch {
    // Preferences are a nicety; ignore write failures.
  }
}

// --- core objects ---------------------------------------------------------------

const calc = new Calculator();
const sound = createSound();
sound.setEnabled(settings.soundOn !== false);

let currentTheme = themeById(settings.themeId);
let sceneView = null;
let controls = null;
let autoRotateOn = false;
let lastEvent = null;

const history = createHistoryStore(storage);

calc.onEvent = (event) => {
  lastEvent = event;
};

// --- accessibility announcements ---------------------------------------------------

let announceTimer = 0;
function announce(text) {
  announcer.textContent = '';
  window.clearTimeout(announceTimer);
  announceTimer = window.setTimeout(() => {
    announcer.textContent = text;
  }, 80);
}

// --- themes ------------------------------------------------------------------------

function applyTheme(theme) {
  currentTheme = theme;
  document.body.dataset.theme = theme.id;
  const rootStyle = document.documentElement.style;
  for (const [field, value] of Object.entries(theme)) {
    if (field === 'id' || field === 'name') continue;
    const cssName = `--${field.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
    rootStyle.setProperty(cssName, value);
  }
  rootStyle.colorScheme = theme.id === 'ivory' ? 'light' : 'dark';
  if (sceneView) sceneView.setTheme(theme);
  // The plot canvases read their colours at draw time; a nudge repaints them.
  workspaceViews.graph?.redraw();
  workspaceViews.chart?.redraw();
  themeBtn.textContent = `Theme: ${theme.name}`;
}

// --- 3D scene ------------------------------------------------------------------------

try {
  sceneView = createScene(canvas, currentTheme);
} catch (err) {
  sceneView = null;
  if (stage) {
    const notice = document.createElement('p');
    notice.className = 'webgl-fallback';
    notice.textContent =
      'The 3D view could not start here (WebGL is unavailable). The keypad and keyboard still calculate fully.';
    stage.appendChild(notice);
  }
}

if (sceneView) {
  controls = createOrbitControls(sceneView.camera, canvas, {
    minDistance: 6.5,
    maxDistance: 18,
    autoRotateSpeed: 0.28
  });
}

// --- workspaces (the tab bar) ------------------------------------------------------------------

const workspaceViews = { graph: null, chart: null, program: null };
let activeWorkspace = 'calc';

/** Create a workspace's UI the first time it is shown (canvases need a visible box). */
function ensureWorkspaceView(id) {
  if (workspaceViews[id]) return workspaceViews[id];
  const root = document.getElementById(`workspace-${id}`);
  if (!root) return null;
  const options = { storage, announce, getAngleMode: () => calc.getState().angleMode };
  if (id === 'graph') workspaceViews.graph = createGraphWorkspace(root, options);
  else if (id === 'chart') workspaceViews.chart = createChartWorkspace(root, options);
  else if (id === 'program') workspaceViews.program = createProgramWorkspace(root, options);
  return workspaceViews[id];
}

const WORKSPACE_NAMES = {
  calc: 'Calculator',
  graph: 'Graphing',
  chart: 'Charting',
  program: 'Programming'
};

function setWorkspace(id, { announceSwitch = true } = {}) {
  if (!WORKSPACE_IDS.includes(id)) id = 'calc';
  activeWorkspace = id;
  WORKSPACE_IDS.forEach((workspaceId, index) => {
    const section = workspaceSections[index];
    const tab = workspaceTabs[index];
    const active = workspaceId === id;
    if (section) section.hidden = !active;
    if (tab) {
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    }
  });
  ensureWorkspaceView(id);
  if (id === 'calc') handleResize();
  settings.workspace = id;
  saveSettings();
  if (announceSwitch) announce(`${WORKSPACE_NAMES[id]} workspace`);
}

workspaceTabs.forEach((tab, index) => {
  tab?.addEventListener('click', () => setWorkspace(WORKSPACE_IDS[index]));
  tab?.addEventListener('keydown', (event) => {
    const last = WORKSPACE_IDS.length - 1;
    let next = null;
    if (event.key === 'ArrowRight') next = index === last ? 0 : index + 1;
    else if (event.key === 'ArrowLeft') next = index === 0 ? last : index - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    if (next === null) return;
    event.preventDefault();
    workspaceTabs[next]?.focus();
    setWorkspace(WORKSPACE_IDS[next]);
  });
});

// The skip link targets the keypad, which lives in the Calc workspace.
document.querySelector('.skip-link')?.addEventListener('click', () => {
  if (activeWorkspace !== 'calc') setWorkspace('calc', { announceSwitch: false });
});

// --- algebra entry (textbook expressions with precedence) ------------------------------------------

let algebraAns = 0;

function evaluateAlgebra() {
  const text = algebraInput.value.trim();
  if (text === '') return;
  sound.unlock();
  try {
    const value = evaluateExpression(text, {
      vars: { ans: algebraAns },
      angleMode: calc.getState().angleMode
    });
    algebraAns = value;
    const display = formatNumber(value);
    algebraResult.textContent = `= ${display}`;
    algebraResult.classList.remove('error');
    history.add({ expression: `${text} =`, result: display });
    renderHistory();
    sound.equals();
    announce(`${text} equals ${display}. Stored as ans.`);
  } catch (err) {
    const message = err instanceof ExpressionError ? err.message : 'Cannot evaluate that expression';
    algebraResult.textContent = message;
    algebraResult.classList.add('error');
    sound.error();
    announce(`Error. ${message}`);
  }
}

algebraGoBtn?.addEventListener('click', evaluateAlgebra);
algebraInput?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    evaluateAlgebra();
  }
});

// --- the one path every key press takes ------------------------------------------------

function handleKey(keyId) {
  sound.unlock();
  hideHint();
  lastEvent = null;
  const changed = calc.press(keyId);
  if (!changed) return;

  if (sceneView) sceneView.pressKeyVisual(keyId);

  if (lastEvent && lastEvent.type === 'computed') {
    history.add({ expression: lastEvent.expression, result: lastEvent.result });
    renderHistory();
    sound.equals();
    announce(`${lastEvent.expression} ${lastEvent.result}`);
  } else if (lastEvent && lastEvent.type === 'error') {
    sound.error();
    announce(`Error. ${lastEvent.message}`);
  } else {
    sound.keyClick();
    announce(calc.getState().display);
  }
  refreshUI();
}

function refreshUI() {
  const state = calc.getState();
  if (sceneView) {
    sceneView.updateDisplay(state);
    sceneView.setPendingOperator(state.pendingOp);
  }
  const isDeg = state.angleMode === 'deg';
  angleBtn.textContent = isDeg ? 'DEG' : 'RAD';
  angleBtn.setAttribute('aria-label', `Angle mode: ${isDeg ? 'degrees' : 'radians'}. Activate to switch.`);
  for (const [keyId, button] of keypadButtons) {
    button.classList.toggle('active', keyId === state.pendingOp);
  }
}

function toggleAngle() {
  calc.toggleAngleMode();
  sound.unlock();
  sound.keyClick();
  hideHint();
  announce(`Angle mode: ${calc.getState().angleMode === 'deg' ? 'degrees' : 'radians'}`);
  // Graph curves and programs honour the mode; recompile what is on screen.
  workspaceViews.graph?.refresh();
  refreshUI();
}

// --- HTML keypad ------------------------------------------------------------------------

const keypadButtons = new Map();
for (const entry of KEY_LAYOUT) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `key key-${entry.category}`;
  button.dataset.key = entry.key;
  button.textContent = entry.label;
  button.setAttribute('aria-label', entry.aria ?? entry.label);
  button.addEventListener('click', (event) => {
    // A mouse click hands the keyboard back to the global handler, so Enter
    // still means "equals" afterwards. Keyboard activation (detail === 0)
    // keeps focus where the user put it.
    if (event.detail > 0) button.blur();
    handleKey(entry.key);
  });
  keypadEl.appendChild(button);
  keypadButtons.set(entry.key, button);
}

// --- history tape -------------------------------------------------------------------------

function renderHistory() {
  const entries = history.list();
  historyList.replaceChildren();
  for (const entry of entries) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'history-item';
    const expression = document.createElement('span');
    expression.className = 'history-expression';
    expression.textContent = entry.expression;
    const result = document.createElement('span');
    result.className = 'history-result';
    result.textContent = entry.result;
    button.append(expression, result);
    button.addEventListener('click', (event) => {
      if (event.detail > 0) button.blur();
      reuseResult(entry.result);
    });
    item.appendChild(button);
    historyList.appendChild(item);
  }
  historyEmpty.hidden = entries.length > 0;
}

function reuseResult(resultText) {
  if (calc.insertValue(resultText)) {
    sound.unlock();
    sound.keyClick();
    hideHint();
    announce(`Inserted ${resultText}`);
    refreshUI();
  }
}

clearHistoryBtn.addEventListener('click', () => {
  history.clear();
  renderHistory();
  announce('History cleared');
});

// --- top bar ---------------------------------------------------------------------------------

angleBtn.addEventListener('click', toggleAngle);

themeBtn.addEventListener('click', () => {
  applyTheme(themeById(nextThemeId(currentTheme.id)));
  saveSettings();
});

soundBtn.addEventListener('click', () => {
  const next = !sound.isEnabled();
  sound.setEnabled(next);
  soundBtn.setAttribute('aria-pressed', String(next));
  soundBtn.textContent = `Sound: ${next ? 'on' : 'off'}`;
  if (next) {
    sound.unlock();
    sound.keyClick();
  }
  saveSettings();
});

spinBtn.addEventListener('click', () => {
  autoRotateOn = !autoRotateOn;
  if (controls) controls.setAutoRotate(autoRotateOn);
  spinBtn.setAttribute('aria-pressed', String(autoRotateOn));
  spinBtn.textContent = `Auto-rotate: ${autoRotateOn ? 'on' : 'off'}`;
});

resetViewBtn.addEventListener('click', () => {
  if (controls) controls.reset();
});

helpBtn.addEventListener('click', () => {
  if (!helpDialog.open) helpDialog.showModal();
});
helpCloseBtn.addEventListener('click', () => helpDialog.close());

// --- physical keyboard -------------------------------------------------------------------------

window.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const target = event.target;
  if (target instanceof HTMLElement) {
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
    // Let a focused button handle its own Enter/Space activation.
    if (tag === 'BUTTON' && (event.key === 'Enter' || event.key === ' ')) return;
    // The graph canvas has its own keys (arrows pan, +/− zoom, 0 resets).
    if (target.id === 'graph-canvas') return;
  }
  if (event.key === 'd' || event.key === 'D') {
    event.preventDefault();
    toggleAngle();
    return;
  }
  const mapped = KEYBOARD_MAP[event.key];
  if (mapped !== undefined) {
    event.preventDefault();
    handleKey(mapped);
  }
});

// --- pointer interaction with the 3D keys ----------------------------------------------------------

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let pressInfo = null;

function pickKey(event) {
  if (!sceneView) return null;
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  ndc.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1
  );
  raycaster.setFromCamera(ndc, sceneView.camera);
  const hits = raycaster.intersectObjects(sceneView.keyMeshes, false);
  return hits.length > 0 ? hits[0].object.userData.keyId : null;
}

function updateCursor(hoveredKey) {
  canvas.style.cursor = controls && controls.isDragging() ? 'grabbing' : hoveredKey ? 'pointer' : 'grab';
}

canvas.addEventListener('pointerdown', (event) => {
  hideHint();
  pressInfo = { x: event.clientX, y: event.clientY, keyId: pickKey(event) };
});

canvas.addEventListener('pointermove', (event) => {
  if (!sceneView) return;
  if (controls && controls.isDragging()) {
    // While spinning the calculator, keys do not light up under the pointer.
    sceneView.setHover(null);
    updateCursor(null);
    return;
  }
  const keyId = pickKey(event);
  sceneView.setHover(keyId);
  updateCursor(keyId);
});

canvas.addEventListener('pointerup', (event) => {
  if (!pressInfo) return;
  const moved = Math.hypot(event.clientX - pressInfo.x, event.clientY - pressInfo.y);
  const keyId = pickKey(event);
  // A press, not a drag: the pointer barely moved and stayed on the same key.
  if (moved < 6 && keyId !== null && keyId === pressInfo.keyId) handleKey(keyId);
  pressInfo = null;
  updateCursor(null);
});

canvas.addEventListener('pointercancel', () => {
  pressInfo = null;
});

canvas.addEventListener('pointerleave', () => {
  if (sceneView) sceneView.setHover(null);
  pressInfo = null;
  updateCursor(null);
});

// --- hint, resize, render loop ------------------------------------------------------------------------

let hintHidden = false;
function hideHint() {
  if (hintHidden || !hint) return;
  hintHidden = true;
  hint.classList.add('gone');
}

function handleResize() {
  if (!sceneView || !stage) return;
  sceneView.resize(stage.clientWidth, stage.clientHeight);
}

if (typeof ResizeObserver === 'function' && stage) {
  new ResizeObserver(handleResize).observe(stage);
}
window.addEventListener('resize', handleResize);
handleResize();

let lastTime = performance.now();
function frame(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;
  // The 3D scene only runs while the Calc workspace is on screen.
  if (activeWorkspace === 'calc') {
    if (controls) controls.update(dt);
    if (sceneView) {
      sceneView.animate(dt);
      sceneView.renderer.render(sceneView.scene, sceneView.camera);
    }
  }
  requestAnimationFrame(frame);
}

// --- boot --------------------------------------------------------------------------------------------

applyTheme(currentTheme);
soundBtn.setAttribute('aria-pressed', String(sound.isEnabled()));
soundBtn.textContent = `Sound: ${sound.isEnabled() ? 'on' : 'off'}`;
renderHistory();
refreshUI();
setWorkspace(WORKSPACE_IDS.includes(settings.workspace) ? settings.workspace : 'calc', { announceSwitch: false });
requestAnimationFrame(frame);

// Debug/test hook: lets automated browser checks (and curious consoles) reach
// the live objects. Nothing sensitive is exposed — the page is single-player.
window.__orbitcalc = {
  calc,
  getScene: () => sceneView,
  getControls: () => controls,
  getTheme: () => currentTheme,
  handleKey,
  pickClientPoint: (clientX, clientY) => pickKey({ clientX, clientY }),
  setWorkspace,
  getWorkspace: () => activeWorkspace,
  getViews: () => workspaceViews,
  evaluateAlgebra
};