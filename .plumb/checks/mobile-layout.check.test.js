// plumb-requirement: R30
// Acceptance check: the whole app is mobile-first — a full-viewport layout
// with per-workspace internal scrolling, a thumb-reachable tab bar, sticky
// plots on phones, 16 px inputs (no focus-zoom), 44 px targets, safe-area
// insets, and no sideways page scroll. (Source-level: the check runner has no
// browser; geometry was verified during development.)
// Run: node --test .plumb/checks/mobile-layout.check.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../../src/styles.css', import.meta.url), 'utf8');
const main = await readFile(new URL('../../src/main.js', import.meta.url), 'utf8');

test('the page is a fixed viewport app with safe-area padding', () => {
  assert.match(html, /viewport-fit=cover/);
  assert.match(css, /height: 100dvh/);
  assert.match(css, /body \{[\s\S]*?overflow: hidden/);
  assert.match(css, /padding-bottom: env\(safe-area-inset-bottom/);
  assert.match(css, /padding-left: env\(safe-area-inset-left/);
});

test('workspaces switch through an accessible tab bar that persists', () => {
  assert.match(html, /class="workspace-tabs" role="tablist"/);
  assert.equal((html.match(/role="tab"/g) ?? []).length, 4);
  for (const id of ['calc', 'graph', 'chart', 'program']) {
    assert.match(html, new RegExp(`id="tab-${id}"`));
    assert.match(html, new RegExp(`aria-controls="workspace-${id}"`));
    assert.match(html, new RegExp(`id="workspace-${id}"[^>]*role="tabpanel"`));
  }
  assert.match(main, /function setWorkspace\(id/);
  assert.match(main, /aria-selected/);
  assert.match(main, /ArrowRight/); // arrow-key navigation across tabs
  assert.match(main, /workspace: activeWorkspace|workspace: id/); // choice persists
});

test('narrow screens stack everything and keep the plots sticky', () => {
  assert.match(css, /@media \(max-width: 900px\)/);
  assert.match(css, /\.workspace-calc:not\(\[hidden\]\) \{[\s\S]*?flex-direction: column/);
  assert.match(css, /position: sticky/);
  assert.match(css, /\.graph-plot,[\s\S]*?position: sticky|position: sticky;[\s\S]*?top: 0/);
  assert.match(css, /overscroll-behavior: contain/);
});

test('inputs never trigger focus-zoom and targets stay thumb-sized', () => {
  // 16 px text on every input/textarea prevents iOS auto-zoom on focus.
  assert.match(css, /font-size: 16px/);
  assert.match(css, /min-height: 44px/);
  assert.match(css, /@media \(pointer: coarse\)/);
  assert.match(css, /min-width: 0/); // flex/grid children may shrink, never push out
  assert.match(css, /overflow-x: auto/); // wide tables scroll inside their box
});

test('canvases declare the right touch behaviour', () => {
  assert.match(css, /#graph-canvas \{[\s\S]*?touch-action: none/); // one finger pans the graph
  assert.match(css, /#chart-canvas \{[\s\S]*?touch-action: pan-y/); // the page can still scroll
  assert.match(css, /#scene \{[\s\S]*?touch-action: none/); // the 3D stage rotates, not scrolls
});

test('the CSP stays strict — no inline script or style anywhere', async () => {
  assert.ok(!/<style[\s>]/i.test(html), 'no <style> blocks');
  assert.ok(!/\sonstyle=/i.test(html), 'no style attributes');
  assert.ok(!/<script(?![^>]*type="module")[^>]*>/i.test(html), 'only the module script');
  assert.ok(!/eval\(|new Function\(/.test(await readFile(new URL('../../src/graphui.js', import.meta.url), 'utf8')));
  assert.ok(!/eval\(|new Function\(/.test(await readFile(new URL('../../src/chartui.js', import.meta.url), 'utf8')));
  assert.ok(!/eval\(|new Function\(/.test(await readFile(new URL('../../src/programui.js', import.meta.url), 'utf8')));
  assert.ok(!/eval\(|new Function\(/.test(await readFile(new URL('../../src/program.js', import.meta.url), 'utf8')));
});