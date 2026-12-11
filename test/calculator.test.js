import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Calculator, formatNumber } from '../src/calculator.js';
import { KEY_LAYOUT } from '../src/keys.js';

/** Press a sequence of keys and return the final state. */
function run(keys) {
  const calc = new Calculator();
  for (const key of keys) calc.press(key);
  return calc.getState();
}

/** Press keys on one calculator and return it. */
function machine(keys) {
  const calc = new Calculator();
  for (const key of keys) calc.press(key);
  return calc;
}

test('every key in the layout is understood by the engine', () => {
  for (const entry of KEY_LAYOUT) {
    assert.equal(Calculator.handles(entry.key), true, `key ${entry.key} should be handled`);
  }
  assert.equal(Calculator.handles('nope'), false);
  assert.equal(KEY_LAYOUT.length, 35);
});

test('starts at zero', () => {
  const state = new Calculator().getState();
  assert.equal(state.display, '0');
  assert.equal(state.error, null);
  assert.equal(state.angleMode, 'deg');
  assert.equal(state.memoryActive, false);
});

test('basic addition', () => {
  assert.equal(run(['2', '+', '3', '=']).display, '5');
});

test('subtraction, multiplication, division', () => {
  assert.equal(run(['9', '-', '4', '=']).display, '5');
  assert.equal(run(['6', '*', '7', '=']).display, '42');
  assert.equal(run(['8', '/', '2', '=']).display, '4');
});

test('immediate execution: no operator precedence (2 + 3 × 4 = 20)', () => {
  assert.equal(run(['2', '+', '3', '*', '4', '=']).display, '20');
});

test('decimal arithmetic is rounded cleanly (0.1 + 0.2 = 0.3)', () => {
  assert.equal(run(['0', '.', '1', '+', '0', '.', '2', '=']).display, '0.3');
});

test('chained operations accumulate left to right', () => {
  // 10 - 2 - 3 = 5
  assert.equal(run(['1', '0', '-', '2', '-', '3', '=']).display, '5');
});

test('pressing a second operator replaces the first', () => {
  assert.equal(run(['5', '+', '*', '3', '=']).display, '15');
});

test('repeated equals applies the last operation again', () => {
  const calc = machine(['2', '+', '3', '=']);
  assert.equal(calc.getState().display, '5');
  calc.press('=');
  assert.equal(calc.getState().display, '8');
  calc.press('=');
  assert.equal(calc.getState().display, '11');
});

test('repeated equals does not fire after new input', () => {
  const calc = machine(['2', '+', '3', '=']);
  calc.press('9'); // starts a fresh number, disarms repeat
  calc.press('=');
  assert.equal(calc.getState().display, '9');
});

test('division by zero is an error, not a crash', () => {
  const state = run(['5', '/', '0', '=']);
  assert.equal(state.display, 'Error');
  assert.equal(state.error, 'Division by zero');
});

test('a digit recovers from an error', () => {
  const calc = machine(['5', '/', '0', '=']);
  calc.press('7');
  assert.equal(calc.getState().display, '7');
  assert.equal(calc.getState().error, null);
});

test('clear resets everything but keeps the engine usable', () => {
  const calc = machine(['5', '+', '3', '=']);
  calc.press('clear');
  assert.equal(calc.getState().display, '0');
  calc.press('2');
  calc.press('+');
  calc.press('2');
  calc.press('=');
  assert.equal(calc.getState().display, '4');
});

test('C keeps memory and angle mode; MC clears memory', () => {
  const calc = machine(['7', 'memory-add']);
  calc.toggleAngleMode();
  calc.press('clear');
  const state = calc.getState();
  assert.equal(state.memory, 7);
  assert.equal(state.angleMode, 'rad');
  calc.press('memory-clear');
  assert.equal(calc.getState().memory, 0);
});

test('backspace removes the last typed digit', () => {
  assert.equal(run(['1', '2', '3', 'backspace']).display, '12');
  assert.equal(run(['1', '2', 'backspace', 'backspace', 'backspace']).display, '0');
});

test('backspace does nothing on a fresh result', () => {
  const calc = machine(['2', '+', '3', '=']); // display 5, fresh
  calc.press('backspace');
  assert.equal(calc.getState().display, '5');
});

test('negate flips the sign', () => {
  assert.equal(run(['5', 'negate']).display, '-5');
  assert.equal(run(['5', 'negate', 'negate']).display, '5');
  assert.equal(run(['0', 'negate']).display, '0');
});

test('percent of an addition: 200 + 10% = 220', () => {
  assert.equal(run(['2', '0', '0', '+', '1', '0', 'percent', '=']).display, '220');
});

test('percent of a multiplication: 200 × 10% = 20', () => {
  assert.equal(run(['2', '0', '0', '*', '1', '0', 'percent', '=']).display, '20');
});

test('standalone percent divides by 100', () => {
  assert.equal(run(['5', '0', 'percent']).display, '0.5');
});

test('memory add, recall and clear', () => {
  const calc = machine(['5', 'memory-add']);
  assert.equal(calc.getState().memory, 5);
  assert.equal(calc.getState().memoryActive, true);
  calc.press('3');
  calc.press('memory-add');
  assert.equal(calc.getState().memory, 8);
  calc.press('memory-recall');
  assert.equal(calc.getState().display, '8');
  calc.press('memory-sub'); // 8 - 8 = 0
  assert.equal(calc.getState().memory, 0);
  calc.press('9');
  calc.press('memory-add');
  calc.press('memory-clear');
  assert.equal(calc.getState().memory, 0);
  assert.equal(calc.getState().memoryActive, false);
});

test('memory recall shows the stored value', () => {
  const calc = machine(['2', '5', 'memory-add', 'clear', 'memory-recall']);
  assert.equal(calc.getState().display, '25');
});

test('trigonometry in degrees: sin(30) = 0.5', () => {
  assert.equal(run(['3', '0', 'sin']).display, '0.5');
  assert.equal(run(['6', '0', 'cos']).display, '0.5');
});

test('sin(180°) snaps to zero', () => {
  assert.equal(run(['1', '8', '0', 'sin']).display, '0');
});

test('tan(90°) is a math error', () => {
  const state = run(['9', '0', 'tan']);
  assert.equal(state.display, 'Error');
  assert.equal(state.error, 'Math error');
});

test('angle mode toggle switches trig interpretation', () => {
  const calc = new Calculator();
  assert.equal(calc.getState().angleMode, 'deg');
  calc.toggleAngleMode();
  assert.equal(calc.getState().angleMode, 'rad');
  calc.press('3');
  calc.press('0');
  calc.press('sin');
  // sin(30 radians) ≈ -0.988, definitely not the degree answer 0.5
  const value = Number(calc.getState().display);
  assert.ok(Math.abs(value - Math.sin(30)) < 1e-9);
  assert.notEqual(calc.getState().display, '0.5');
});

test('square root and its domain error', () => {
  assert.equal(run(['9', 'sqrt']).display, '3');
  const state = run(['1', 'negate', 'sqrt']);
  assert.equal(state.display, 'Error');
});

test('natural log and base-10 log', () => {
  assert.equal(run(['1', 'ln']).display, '0');
  assert.equal(run(['1', '0', '0', 'log']).display, '2');
  assert.equal(run(['0', 'ln']).display, 'Error');
  assert.equal(run(['0', 'log']).display, 'Error');
});

test('square and reciprocal', () => {
  assert.equal(run(['5', 'sqr']).display, '25');
  assert.equal(run(['4', 'recip']).display, '0.25');
  assert.equal(run(['0', 'recip']).display, 'Error');
});

test('factorial', () => {
  assert.equal(run(['5', 'fact']).display, '120');
  assert.equal(run(['0', 'fact']).display, '1');
  assert.equal(run(['2', '.', '5', 'fact']).display, 'Error'); // non-integer
  assert.equal(run(['1', '7', '1', 'fact']).display, 'Error'); // too large
});

test('constants pi and e', () => {
  assert.equal(run(['pi']).display, '3.1415926536');
  assert.equal(run(['e']).display, '2.7182818285');
});

test('operators continue from a result', () => {
  // (2 + 3) = 5, then + 10 = 15
  assert.equal(run(['2', '+', '3', '=', '+', '1', '0', '=']).display, '15');
});

test('typing a digit after a result starts a new number', () => {
  assert.equal(run(['2', '+', '3', '=', '7']).display, '7');
});

test('input digit cap stops at 15 digits', () => {
  const calc = new Calculator();
  for (let i = 0; i < 25; i += 1) calc.press('1');
  assert.equal(calc.getState().display.replace(/[^1]/g, '').length, 15);
});

test('only one decimal point per number', () => {
  assert.equal(run(['1', '.', '2', '.', '3']).display, '1.23');
});

test('formatNumber handles magnitudes and cleanup', () => {
  assert.equal(formatNumber(0), '0');
  assert.equal(formatNumber(-0), '0');
  assert.equal(formatNumber(0.1 + 0.2), '0.3');
  assert.equal(formatNumber(1 / 3), '0.3333333333');
  assert.equal(formatNumber(1e15), '1e+15');
  assert.equal(formatNumber(1.5e12), '1.5e+12');
  assert.equal(formatNumber(1e-12), '1e-12');
  assert.equal(formatNumber(123456789012), '123456789012');
  assert.equal(formatNumber(Infinity), 'Error');
  assert.equal(formatNumber(-12.5), '-12.5');
});

test('unknown keys are ignored', () => {
  const calc = new Calculator();
  assert.equal(calc.press('bogus'), false);
  assert.equal(calc.getState().display, '0');
});

test('expression line tracks the pending operation', () => {
  const calc = machine(['2', '+']);
  assert.equal(calc.getState().expression, '2 +');
  calc.press('3');
  calc.press('=');
  assert.equal(calc.getState().expression, '2 + 3 =');
});