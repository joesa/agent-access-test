/**
 * The 3D calculator scene, built with three.js.
 *
 * Everything is generated in code — no model files, no image assets: the shell
 * and the 35 key caps are bevelled extrusions of rounded rectangles, the LCD
 * is a canvas texture redrawn whenever the engine state changes, and the key
 * legends are small canvas textures floating a hair above each cap.
 *
 * This module owns visuals only. Input arrives through the returned API
 * (`pressKeyVisual`, `setHover`, `setPendingOperator`, `updateDisplay`), and
 * picking is done by the caller with a raycaster against `keyMeshes`.
 */

import * as THREE from '/vendor/three/build/three.module.js';
import { KEY_LAYOUT } from './keys.js';
import { keyColor } from './themes.js';

const FONT_STACK = 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

// Shell proportions (world units, roughly centimetres).
const BODY_WIDTH = 3.7;
const BODY_HEIGHT = 7.0;
const BODY_DEPTH = 0.62;
const BODY_RADIUS = 0.45;
const BODY_FRONT_Z = 0.4; // where the front face sits after centring

// Keypad geometry.
const KEY_WIDTH = 0.58;
const KEY_HEIGHT = 0.5;
const KEY_GAP_X = 0.09;
const KEY_GAP_Y = 0.12;
const KEY_ROWS = 7;
const GRID_TOP_Y = 1.02; // centre of the first row
const COLS = 5;

// Screen geometry.
const BEZEL_WIDTH = 3.2;
const BEZEL_HEIGHT = 1.7;
const BEZEL_Y = 2.35;
const SCREEN_WIDTH = 2.88;
const SCREEN_HEIGHT = 1.35;
const SCREEN_CANVAS_WIDTH = 1024;
const SCREEN_CANVAS_HEIGHT = 480;

const CAMERA_HOME = { radius: 11.2, phi: 1.32, theta: -0.3 };

function roundedRectShape(width, height, radius) {
  const w = width / 2;
  const h = height / 2;
  const r = Math.min(radius, w, h);
  const shape = new THREE.Shape();
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h);
  shape.absarc(w - r, -h + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(w, h - r);
  shape.absarc(w - r, h - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-w + r, h);
  shape.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-w, -h + r);
  shape.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5, false);
  return shape;
}

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function makeTexture(canvas, maxAnisotropy) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

function labelFontSize(text) {
  const length = text.length;
  if (length <= 1) return 128;
  if (length === 2) return 104;
  if (length === 3) return 82;
  return 62;
}

function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`…${out}`).width > maxWidth) {
    out = out.slice(1);
  }
  return `…${out}`;
}

export function createScene(canvas, theme) {
  const reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);
  camera.position.setFromSphericalCoords(CAMERA_HOME.radius, CAMERA_HOME.phi, CAMERA_HOME.theta);
  camera.lookAt(0, 0, 0);

  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

  // --- lighting -----------------------------------------------------------
  const hemisphere = new THREE.HemisphereLight(0xcfe0ff, 0x2a2118, 0.85);
  scene.add(hemisphere);
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.1);
  keyLight.position.set(5, 7, 9);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x91a8ff, 0.9);
  rimLight.position.set(-7, -3, -6);
  scene.add(rimLight);
  const fillLight = new THREE.DirectionalLight(0xffffff, 0.45);
  fillLight.position.set(-6, 2, 6);
  scene.add(fillLight);

  // --- backdrop stars (depth cue; they drift very slowly) ------------------
  const starCount = 300;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i += 1) {
    const radius = 14 + Math.random() * 12;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    starPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = radius * Math.cos(phi);
    starPositions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starMaterial = new THREE.PointsMaterial({
    color: 0x9fb4d8,
    size: 0.06,
    transparent: true,
    opacity: 0.5,
    depthWrite: false
  });
  const stars = new THREE.Points(starGeometry, starMaterial);
  scene.add(stars);

  // --- calculator shell ----------------------------------------------------
  const calculator = new THREE.Group();
  scene.add(calculator);

  const bodyGeometry = new THREE.ExtrudeGeometry(
    roundedRectShape(BODY_WIDTH, BODY_HEIGHT, BODY_RADIUS),
    {
      depth: BODY_DEPTH,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.09,
      bevelSegments: 4,
      curveSegments: 12
    }
  );
  bodyGeometry.center();

  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    color: theme.body,
    roughness: 0.38,
    metalness: 0.12,
    clearcoat: 0.55,
    clearcoatRoughness: 0.3
  });
  const bodyEdgeMaterial = new THREE.MeshPhysicalMaterial({
    color: theme.bodyEdge,
    roughness: 0.5,
    metalness: 0.1
  });
  const body = new THREE.Mesh(bodyGeometry, [bodyMaterial, bodyEdgeMaterial]);
  calculator.add(body);

  // --- screen bezel + LCD ---------------------------------------------------
  const bezelGeometry = new THREE.ExtrudeGeometry(
    roundedRectShape(BEZEL_WIDTH, BEZEL_HEIGHT, 0.16),
    { depth: 0.04, bevelEnabled: false, curveSegments: 10 }
  );
  bezelGeometry.center();
  const bezel = new THREE.Mesh(
    bezelGeometry,
    new THREE.MeshStandardMaterial({ color: 0x0a0c10, roughness: 0.6, metalness: 0.2 })
  );
  bezel.position.set(0, BEZEL_Y, BODY_FRONT_Z + 0.01);
  calculator.add(bezel);

  const screenCanvas = makeCanvas(SCREEN_CANVAS_WIDTH, SCREEN_CANVAS_HEIGHT);
  const screenTexture = makeTexture(screenCanvas, maxAnisotropy);
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(SCREEN_WIDTH, SCREEN_HEIGHT),
    new THREE.MeshBasicMaterial({ map: screenTexture, toneMapped: false })
  );
  screen.position.set(0, BEZEL_Y, BODY_FRONT_Z + 0.045);
  calculator.add(screen);

  // --- brand plate -----------------------------------------------------------
  const brandCanvas = makeCanvas(512, 64);
  const brandTexture = makeTexture(brandCanvas, maxAnisotropy);
  const brand = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 0.21),
    new THREE.MeshBasicMaterial({
      map: brandTexture,
      transparent: true,
      toneMapped: false,
      opacity: 0.85,
      depthWrite: false
    })
  );
  brand.position.set(0, -3.16, BODY_FRONT_Z + 0.02);
  calculator.add(brand);

  function drawBrand() {
    const ctx = brandCanvas.getContext('2d');
    ctx.clearRect(0, 0, brandCanvas.width, brandCanvas.height);
    ctx.font = `700 34px ${FONT_STACK}`;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = theme.keyLabelSoft;
    const text = 'ORBITCALC';
    const spacing = 10;
    let total = 0;
    for (const ch of text) total += ctx.measureText(ch).width + spacing;
    total -= spacing;
    let x = (brandCanvas.width - total) / 2;
    for (const ch of text) {
      ctx.fillText(ch, x, brandCanvas.height / 2 + 2);
      x += ctx.measureText(ch).width + spacing;
    }
    brandTexture.needsUpdate = true;
  }

  // --- keys -------------------------------------------------------------------
  const keyGeometry = new THREE.ExtrudeGeometry(
    roundedRectShape(KEY_WIDTH, KEY_HEIGHT, 0.11),
    {
      depth: 0.1,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 3,
      curveSegments: 8
    }
  );
  keyGeometry.center();
  const KEY_BASE_Z = BODY_FRONT_Z + 0.045; // sunk slightly into the shell

  const colPitch = KEY_WIDTH + KEY_GAP_X;
  const rowPitch = KEY_HEIGHT + KEY_GAP_Y;
  const gridWidth = (COLS - 1) * colPitch;

  const keys = [];
  const keyMeshes = [];

  KEY_LAYOUT.forEach((entry, index) => {
    const row = Math.floor(index / COLS);
    const col = index % COLS;
    const x = col * colPitch - gridWidth / 2;
    const y = GRID_TOP_Y - row * rowPitch;

    const material = new THREE.MeshStandardMaterial({
      color: keyColor(theme, entry.category),
      roughness: 0.42,
      metalness: 0.06
    });
    const mesh = new THREE.Mesh(keyGeometry, material);
    mesh.position.set(x, y, KEY_BASE_Z);
    mesh.userData.keyId = entry.key;
    calculator.add(mesh);
    keyMeshes.push(mesh);

    // Legend floating just above the cap; travels with the cap when pressed.
    const labelCanvas = makeCanvas(256, 220);
    const labelTexture = makeTexture(labelCanvas, maxAnisotropy);
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(KEY_WIDTH * 0.92, KEY_HEIGHT * 0.92),
      new THREE.MeshBasicMaterial({
        map: labelTexture,
        transparent: true,
        toneMapped: false,
        depthWrite: false
      })
    );
    label.position.set(0, 0, 0.082);
    mesh.add(label);

    keys.push({
      id: entry.key,
      category: entry.category,
      label: entry.label,
      mesh,
      material,
      labelCanvas,
      labelTexture,
      baseZ: KEY_BASE_Z,
      pressT: null
    });
  });

  function drawLabel(key) {
    const ctx = key.labelCanvas.getContext('2d');
    ctx.clearRect(0, 0, key.labelCanvas.width, key.labelCanvas.height);
    const size = labelFontSize(key.label);
    ctx.font = `600 ${size}px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = theme.keyLabel;
    ctx.fillText(key.label, key.labelCanvas.width / 2, key.labelCanvas.height / 2 + 6);
    key.labelTexture.needsUpdate = true;
  }

  // --- LCD rendering -----------------------------------------------------------
  let state = {
    display: '0',
    expression: '',
    angleMode: 'deg',
    memoryActive: false,
    error: null
  };

  function drawScreen() {
    const ctx = screenCanvas.getContext('2d');
    const w = SCREEN_CANVAS_WIDTH;
    const h = SCREEN_CANVAS_HEIGHT;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = theme.screen;
    ctx.fillRect(0, 0, w, h);

    // A soft sheen across the glass so the LCD reads as physical.
    const sheen = ctx.createLinearGradient(0, 0, 0, h);
    sheen.addColorStop(0, 'rgba(255,255,255,0.07)');
    sheen.addColorStop(0.45, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.14)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);

    ctx.textBaseline = 'alphabetic';

    // Indicators: memory (left), angle mode (right).
    ctx.font = `700 34px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    if (state.memoryActive) {
      ctx.fillStyle = theme.screenIndicator;
      ctx.fillText('M', 34, 62);
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = theme.screenDim;
    ctx.fillText(state.angleMode === 'deg' ? 'DEG' : 'RAD', w - 34, 62);

    // Expression line.
    ctx.font = `500 46px ${FONT_STACK}`;
    ctx.fillStyle = theme.screenDim;
    const expression = fitText(ctx, state.expression || '', w - 80);
    ctx.fillText(expression, w - 40, 195);

    // Main display, shrinking until it fits.
    let size = 150;
    ctx.textAlign = 'right';
    for (; size > 60; size -= 8) {
      ctx.font = `700 ${size}px ${FONT_STACK}`;
      if (ctx.measureText(state.display).width <= w - 80) break;
    }
    ctx.fillStyle = state.error ? '#ff8a7a' : theme.screenText;
    ctx.fillText(state.display, w - 40, 385);

    screenTexture.needsUpdate = true;
  }

  // --- public visual API --------------------------------------------------------
  let hoveredKey = null;
  let pendingOperator = null;

  function refreshKeyGlow(key) {
    let glow = 0;
    if (key === hoveredKey) glow = 0.28;
    else if (pendingOperator !== null && key.id === pendingOperator) glow = 0.16;
    if (glow === 0) {
      key.material.emissive.setScalar(0);
    } else {
      key.material.emissive.copy(key.material.color).multiplyScalar(glow);
    }
  }

  function setHover(keyId) {
    const next = keyId ? keys.find((key) => key.id === keyId) ?? null : null;
    if (next === hoveredKey) return;
    const previous = hoveredKey;
    hoveredKey = next;
    if (previous) refreshKeyGlow(previous);
    if (hoveredKey) refreshKeyGlow(hoveredKey);
  }

  function setPendingOperator(op) {
    const next = op === '+' || op === '-' || op === '*' || op === '/' ? op : null;
    if (next === pendingOperator) return;
    pendingOperator = next;
    for (const key of keys) refreshKeyGlow(key);
  }

  function pressKeyVisual(keyId) {
    const key = keys.find((candidate) => candidate.id === keyId);
    if (key) key.pressT = 0;
  }

  function updateDisplay(nextState) {
    state = nextState;
    drawScreen();
  }

  function setTheme(nextTheme) {
    theme = nextTheme;
    bodyMaterial.color.set(theme.body);
    bodyEdgeMaterial.color.set(theme.bodyEdge);
    for (const key of keys) {
      key.material.color.set(keyColor(theme, key.category));
      drawLabel(key);
      refreshKeyGlow(key);
    }
    drawBrand();
    drawScreen();
  }

  function animate(dt) {
    if (!reducedMotion) stars.rotation.y += dt * 0.012;
    for (const key of keys) {
      if (key.pressT === null) continue;
      key.pressT += dt * 7;
      const t = Math.min(key.pressT, 1);
      key.mesh.position.z = key.baseZ - 0.06 * Math.sin(Math.PI * t);
      if (key.pressT >= 1) {
        key.pressT = null;
        key.mesh.position.z = key.baseZ;
      }
    }
  }

  function resize(width, height) {
    if (width <= 0 || height <= 0) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Portrait stages get a wider lens so the whole shell stays in frame.
    camera.fov = camera.aspect < 0.9 ? 46 : 38;
    camera.updateProjectionMatrix();
  }

  // Initial paint.
  for (const key of keys) drawLabel(key);
  drawBrand();
  drawScreen();

  return {
    renderer,
    scene,
    camera,
    keyMeshes,
    cameraHome: CAMERA_HOME,
    updateDisplay,
    setTheme,
    pressKeyVisual,
    setHover,
    setPendingOperator,
    animate,
    resize
  };
}

export default createScene;