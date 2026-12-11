/**
 * Orbit controls for OrbitCalc, written directly on pointer events so the app
 * needs nothing beyond three.js itself (no examples/jsm add-ons, no import
 * maps — which keeps the page's strict CSP simple).
 *
 * Feel:
 *  - Drag with a mouse, or one finger on touch, spins the calculator on every
 *    axis. The polar angle is clamped just short of the poles so the view
 *    never flips inside out; the azimuth is unlimited, so it turns all the
 *    way around.
 *  - The wheel, or a two-finger pinch, zooms within comfortable bounds.
 *  - Motion is damped and frame-rate independent: the camera eases toward the
 *    target angles instead of snapping.
 *  - `reset()` glides home along the shortest angular path.
 *  - Optional slow `autoRotate` showcase spin, paused while dragging.
 */

import * as THREE from '/vendor/three/build/three.module.js';

const TWO_PI = Math.PI * 2;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function createOrbitControls(camera, dom, options = {}) {
  const center = options.center ?? new THREE.Vector3(0, 0, 0);
  const minDistance = options.minDistance ?? 6.5;
  const maxDistance = options.maxDistance ?? 18;
  const minPolar = options.minPolar ?? 0.22;
  const maxPolar = options.maxPolar ?? Math.PI - 0.22;
  const rotateSpeed = options.rotateSpeed ?? 0.0055;
  const damping = options.damping ?? 9; // easing rate per second
  const autoRotateSpeed = options.autoRotateSpeed ?? 0.28; // radians per second

  const home = new THREE.Spherical().setFromVector3(camera.position.clone().sub(center));
  const current = home.clone();
  const target = { theta: home.theta, phi: home.phi, radius: home.radius };

  let dragging = false;
  let autoRotate = false;
  let lastX = 0;
  let lastY = 0;
  let pinchDistance = 0;
  const pointers = new Map();

  function onPointerDown(event) {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
      try {
        dom.setPointerCapture(event.pointerId);
      } catch {
        // Capture is a nicety; dragging still works without it.
      }
    } else if (pointers.size === 2) {
      dragging = false;
      pinchDistance = currentPinchDistance();
    }
  }

  function currentPinchDistance() {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function onPointerMove(event) {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size === 2) {
      const distance = currentPinchDistance();
      if (pinchDistance > 0 && distance > 0) {
        target.radius = clamp((target.radius * pinchDistance) / distance, minDistance, maxDistance);
      }
      pinchDistance = distance;
      return;
    }

    if (!dragging) return;
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
    target.theta -= dx * rotateSpeed;
    target.phi = clamp(target.phi - dy * rotateSpeed, minPolar, maxPolar);
  }

  function onPointerUp(event) {
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinchDistance = 0;
    if (pointers.size === 0) {
      dragging = false;
    } else if (pointers.size === 1) {
      // Lifted one finger of a pinch: keep spinning from the remaining one.
      const [remaining] = pointers.values();
      lastX = remaining.x;
      lastY = remaining.y;
      dragging = true;
    }
  }

  function onWheel(event) {
    event.preventDefault();
    const factor = Math.exp(clamp(event.deltaY, -240, 240) * 0.0012);
    target.radius = clamp(target.radius * factor, minDistance, maxDistance);
  }

  dom.addEventListener('pointerdown', onPointerDown);
  dom.addEventListener('pointermove', onPointerMove);
  dom.addEventListener('pointerup', onPointerUp);
  dom.addEventListener('pointercancel', onPointerUp);
  dom.addEventListener('wheel', onWheel, { passive: false });

  /** Advance damping and place the camera. Call once per animation frame. */
  function update(dt) {
    if (autoRotate && !dragging && pointers.size === 0) {
      target.theta += autoRotateSpeed * dt;
    }
    const k = 1 - Math.exp(-damping * dt);
    current.theta += (target.theta - current.theta) * k;
    current.phi += (target.phi - current.phi) * k;
    current.radius += (target.radius - current.radius) * k;
    camera.position.setFromSphericalCoords(current.radius, current.phi, current.theta).add(center);
    camera.lookAt(center);
  }

  /** Glide back to the default view along the shortest path. */
  function reset() {
    let theta = home.theta;
    while (theta - current.theta > Math.PI) theta -= TWO_PI;
    while (theta - current.theta < -Math.PI) theta += TWO_PI;
    target.theta = theta;
    target.phi = home.phi;
    target.radius = home.radius;
  }

  function setAutoRotate(enabled) {
    autoRotate = !!enabled;
  }

  function dispose() {
    dom.removeEventListener('pointerdown', onPointerDown);
    dom.removeEventListener('pointermove', onPointerMove);
    dom.removeEventListener('pointerup', onPointerUp);
    dom.removeEventListener('pointercancel', onPointerUp);
    dom.removeEventListener('wheel', onWheel);
    pointers.clear();
  }

  return {
    update,
    reset,
    setAutoRotate,
    dispose,
    isDragging: () => dragging
  };
}

export default createOrbitControls;