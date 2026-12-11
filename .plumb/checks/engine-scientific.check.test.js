// plumb-requirement: R17
// Acceptance check: scientific functions apply to the displayed value and fail
// with clear errors on domain violations.
// Run: node --test .plumb/checks/engine-scientific.check.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Calculator } from '../../src/calculator.js';

function run(keys) {
  const calc = new Calculator();
  for (const key of keys) calc.press(key);
  return calc.getState();
}

test('trig honours the degree mode by default: sin(30) = 0.5', () => {
  assert.equal(run(['3', '0', 'sin']).display, '0.5');
});

test('the angle mode toggle changes trig interpretation', () => {
  const calc = new Calculator();
  calc.toggleAngleMode();
  for (const key of ['3', '0', 'sin']) calc.press(key);
  assert.equal(calc.getState().angleMode, 'rad');
  assert.notEqual(calc.getState().display, '0.5');
  assert.ok(Math.abs(Number(calc.getState().display) - Math.sin(30)) < 1e-9);
});

test('tan(90°) is a domain error, sin(180°) reads as zero', () => {
  assert.equal(run(['9', '0', 'tan']).display, 'Error');
  assert.equal(run(['1', '8', '0', 'sin']).display, '0');
});

test('roots and logs refuse out-of-domain input', () => {
  assert.equal(run(['9', 'sqrt']).display, '3');
  assert.equal(run(['1', 'negate', 'sqrt']).display, 'Error');
  assert.equal(run(['0', 'ln']).display, 'Error');
  assert.equal(run(['0', 'log']).display, 'Error');
  assert.equal(run(['1', '0', '0', 'log']).display, '2');
});

test('square, reciprocal and factorial behave', () => {
  assert.equal(run(['5', 'sqr']).display, '25');
  assert.equal(run(['4', 'recip']).display, '0.25');
  assert.equal(run(['0', 'recip']).display, 'Error');
  assert.equal(run(['5', 'fact']).display, '120');
  assert.equal(run(['2', '.', '5', 'fact']).display, 'Error');
  assert.equal(run(['1', '7', '1', 'fact']).display, 'Error');
});

test('constants insert their values', () => {
  assert.equal(run(['pi']).display, '3.1415926536');
  assert.equal(run(['e']).display, '2.7182818285');
});