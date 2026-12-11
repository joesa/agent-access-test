// plumb-requirement: R18
// Acceptance check: the single memory slot works and survives C.
// Run: node --test .plumb/checks/engine-memory.check.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Calculator } from '../../src/calculator.js';

test('M+ and M− adjust the slot, MR recalls, MC clears', () => {
  const calc = new Calculator();
  calc.press('5');
  calc.press('memory-add');
  calc.press('3');
  calc.press('memory-add');
  assert.equal(calc.getState().memory, 8);
  assert.equal(calc.getState().memoryActive, true);
  calc.press('memory-recall');
  assert.equal(calc.getState().display, '8');
  calc.press('memory-sub');
  assert.equal(calc.getState().memory, 0);
  assert.equal(calc.getState().memoryActive, false);
  calc.press('9');
  calc.press('memory-add');
  calc.press('memory-clear');
  assert.equal(calc.getState().memory, 0);
});

test('C keeps memory and angle mode; only MC empties memory', () => {
  const calc = new Calculator();
  calc.press('7');
  calc.press('memory-add');
  calc.toggleAngleMode();
  calc.press('clear');
  assert.equal(calc.getState().memory, 7);
  assert.equal(calc.getState().angleMode, 'rad');
  assert.equal(calc.getState().display, '0');
  calc.press('memory-clear');
  assert.equal(calc.getState().memory, 0);
});