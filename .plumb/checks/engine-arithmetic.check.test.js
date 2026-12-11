// plumb-requirement: R16
// Acceptance check: the arithmetic behaves like a classic handheld calculator.
// Run: node --test .plumb/checks/engine-arithmetic.check.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Calculator } from '../../src/calculator.js';

function run(keys) {
  const calc = new Calculator();
  for (const key of keys) calc.press(key);
  return calc.getState();
}

test('2 + 3 = 5 and the expression line shows the work', () => {
  const state = run(['2', '+', '3', '=']);
  assert.equal(state.display, '5');
  assert.equal(state.expression, '2 + 3 =');
});

test('immediate execution: 2 + 3 × 4 = 20, left to right', () => {
  assert.equal(run(['2', '+', '3', '*', '4', '=']).display, '20');
});

test('decimal noise is rounded: 0.1 + 0.2 = 0.3', () => {
  assert.equal(run(['0', '.', '1', '+', '0', '.', '2', '=']).display, '0.3');
});

test('second = repeats the last operation', () => {
  const calc = new Calculator();
  for (const key of ['2', '+', '3', '=']) calc.press(key);
  calc.press('=');
  assert.equal(calc.getState().display, '8');
});

test('division by zero shows an error instead of a wrong number', () => {
  const state = run(['5', '/', '0', '=']);
  assert.equal(state.display, 'Error');
  assert.equal(state.error, 'Division by zero');
});

test('percent follows calculator convention: 200 + 10% = 220', () => {
  assert.equal(run(['2', '0', '0', '+', '1', '0', 'percent', '=']).display, '220');
});

test('backspace deletes one digit and C clears the calculation', () => {
  assert.equal(run(['1', '2', '3', 'backspace']).display, '12');
  assert.equal(run(['9', '9', 'clear']).display, '0');
});

test('negate flips the sign of the entry', () => {
  assert.equal(run(['5', 'negate']).display, '-5');
});

test('only one decimal point per number and digits cap at 15', () => {
  assert.equal(run(['1', '.', '2', '.', '3']).display, '1.23');
  const calc = new Calculator();
  for (let i = 0; i < 30; i += 1) calc.press('7');
  assert.equal(calc.getState().display.replace(/[^7]/g, '').length, 15);
});