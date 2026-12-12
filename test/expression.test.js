// Unit tests for the algebraic expression engine (src/expression.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parse,
  evaluate,
  evaluateExpression,
  tokenize,
  ExpressionError,
  FUNCTION_NAMES,
  RESERVED_WORDS
} from '../src/expression.js';

const DEG = { angleMode: 'deg' };
const RAD = { angleMode: 'rad' };

function ev(text, env = DEG) {
  return evaluateExpression(text, env);
}

function approx(actual, expected, epsilon = 1e-9) {
  assert.ok(Math.abs(actual - expected) < epsilon, `expected ~${expected}, got ${actual}`);
}

// --- precedence -----------------------------------------------------------------

test('operator precedence: multiplication and powers before addition', () => {
  assert.equal(ev('2 + 3 × 4'), 14); // unlike the handheld: precedence applies
  assert.equal(ev('(2 + 3) × 4'), 20);
  assert.equal(ev('2 + 3 × 4 ^ 2'), 50);
  assert.equal(ev('10 - 4 - 3'), 3); // subtraction is left-associative
  assert.equal(ev('100 / 10 / 2'), 5);
});

test('powers are right-associative and bind tighter than unary minus', () => {
  assert.equal(ev('2 ^ 3 ^ 2'), 512);
  assert.equal(ev('-2 ^ 2'), -4);
  assert.equal(ev('(-2) ^ 2'), 4);
  assert.equal(ev('2 ^ -2'), 0.25);
  assert.equal(ev('2³'), 8);
});

test('postfix factorial and percent bind tightest', () => {
  assert.equal(ev('5!'), 120);
  assert.equal(ev('3! + 1'), 7);
  assert.equal(ev('2 ^ 3!'), 64); // 2^(3!)
  assert.equal(ev('50%'), 0.5);
  assert.equal(ev('200 + 10%'), 200.1); // plain /100 in algebraic entry
  assert.equal(ev('0!'), 1);
});

test('unary minus and plus', () => {
  assert.equal(ev('-5 + 3'), -2);
  assert.equal(ev('--5'), 5);
  assert.equal(ev('+-5'), -5);
  assert.equal(ev('-(2 + 3)'), -5);
});

// --- implicit multiplication --------------------------------------------------------

test('implicit multiplication: numbers, constants and parentheses', () => {
  approx(ev('2π'), 2 * Math.PI);
  assert.equal(ev('3(4 + 1)'), 15);
  assert.equal(ev('(1 + 2)(3 + 4)'), 21);
  approx(ev('2e'), 2 * Math.E);
  approx(ev('π²'), Math.PI ** 2);
});

test('implicit multiplication with variables and functions', () => {
  approx(ev('2x', { angleMode: 'deg', vars: { x: 3 } }), 6);
  approx(ev('x y', { angleMode: 'deg', vars: { x: 2, y: 5 } }), 10);
  approx(ev('2sin(x)', { ...DEG, vars: { x: 30 } }), 1);
});

// --- functions ----------------------------------------------------------------------

test('trig honours the angle mode', () => {
  approx(ev('sin(30)'), 0.5);
  approx(ev('sin(180)'), 0); // snapped, like the handheld engine
  approx(ev('cos(60)'), 0.5);
  assert.equal(ev('sin(30)', RAD).toFixed(6), Math.sin(30).toFixed(6));
  approx(ev('asin(0.5)'), 30);
  approx(ev('asin(0.5)', RAD), Math.PI / 6);
  approx(ev('atan2(1, 1)'), 45);
});

test('tan refuses its undefined angles', () => {
  assert.throws(() => ev('tan(90)'), ExpressionError);
  approx(ev('tan(45)'), 1);
});

test('logs, roots and domains report clear errors', () => {
  approx(ev('ln(e)'), 1);
  approx(ev('log(1000)'), 3);
  approx(ev('logBase(2, 8)'), 3);
  approx(ev('√(16)'), 4);
  approx(ev('√16'), 4);
  approx(ev('cbrt(-27)'), -3);
  assert.throws(() => ev('ln(0)'), /ln needs x > 0/);
  assert.throws(() => ev('√(-4)'), /√ of a negative number/);
  assert.throws(() => ev('log(-1)'), ExpressionError);
  assert.throws(() => ev('asin(2)'), ExpressionError);
  assert.throws(() => ev('logBase(1, 5)'), ExpressionError);
});

test('integer helpers: mod, gcd, lcm, nPr, nCr, round, int', () => {
  assert.equal(ev('mod(7, 3)'), 1);
  assert.equal(ev('mod(-7, 3)'), 2); // TI convention: sign follows the divisor
  assert.equal(ev('-7 mod 3'), 2);
  assert.equal(ev('gcd(12, 18)'), 6);
  assert.equal(ev('lcm(4, 6)'), 12);
  assert.equal(ev('nPr(5, 2)'), 20);
  assert.equal(ev('nCr(5, 2)'), 10);
  assert.equal(ev('nCr(1000, 500)') > 0, true);
  assert.equal(ev('round(2.5)'), 3);
  assert.equal(ev('round(-2.5)'), -3);
  assert.equal(ev('int(-1.5)'), -2); // floor, like TI's int()
  assert.equal(ev('floor(2.9)'), 2);
  assert.equal(ev('ceil(2.1)'), 3);
  assert.equal(ev('abs(-7)'), 7);
  assert.equal(ev('sign(-7)'), -1);
  assert.throws(() => ev('gcd(1.5, 2)'), /whole numbers/);
  assert.throws(() => ev('mod(1, 0)'), /zero/);
});

test('min and max take several values', () => {
  assert.equal(ev('min(3, 1, 2)'), 1);
  assert.equal(ev('max(3, 1, 2)'), 3);
  assert.equal(ev('min(4)'), 4);
});

test('degree/radian conversion helpers', () => {
  approx(ev('deg(π/2)'), 90);
  approx(ev('rad(180)'), Math.PI);
});

// --- variables and ANS ----------------------------------------------------------------

test('variables resolve from the scope, ANS included', () => {
  approx(ev('x + 1', { ...DEG, vars: { x: 41 } }), 42);
  approx(ev('2ans', { ...DEG, vars: { ans: 21 } }), 42);
  const map = new Map([['θ', 45]]);
  approx(ev('sin(θ)', { ...DEG, vars: map }), Math.SQRT1_2);
});

test('undefined variables and unknown functions are clear errors', () => {
  assert.throws(() => ev('x + 1'), /Undefined variable: x/);
  assert.throws(() => ev('foo(2)'), /Undefined variable: foo/); // unknown name × 2
  assert.throws(() => ev('sin'), /sin needs parentheses/);
  assert.throws(() => ev('min(1, 2, 3, 4, 5, 6, 7, 8, 9)'), /min takes 1 to 8/);
});

// --- comparisons and logic ---------------------------------------------------------------

test('comparisons and logic return 1/0 and short-circuit', () => {
  assert.equal(ev('1 + 1 = 2'), 1);
  assert.equal(ev('2 < 3'), 1);
  assert.equal(ev('3 ≤ 3'), 1);
  assert.equal(ev('4 ≠ 5'), 1);
  assert.equal(ev('not 1'), 0);
  assert.equal(ev('not 0'), 1);
  assert.equal(ev('1 and 1'), 1);
  assert.equal(ev('1 or 0'), 1);
  assert.equal(ev('1 xor 1'), 0);
  // Short-circuit: the right side is never evaluated when the left decides.
  assert.equal(ev('0 and 1/0 = 0'), 0);
  assert.equal(ev('1 or 1/0 = 1'), 1);
  assert.throws(() => ev('1 and 1/0'), /Division by zero/);
});

// --- calculus forms ---------------------------------------------------------------------

test('d(…) differentiates numerically', () => {
  approx(ev('d(x^2, x)', { ...DEG, vars: { x: 3 } }), 6, 1e-4);
  approx(ev('d(sin(x), x)', { ...RAD, vars: { x: 0 } }), 1, 1e-6);
  approx(ev('d(x^3 - 2x, x)', { ...DEG, vars: { x: 2 } }), 10, 1e-4);
  // In degree mode the chain-rule factor shows up, as it must.
  approx(ev('d(sin(x), x)', { ...DEG, vars: { x: 0 } }), Math.PI / 180, 1e-6);
});

test('∫(…) integrates numerically (Simpson)', () => {
  approx(ev('∫(x^2, x, 0, 3)'), 9, 1e-9);
  approx(ev('∫(sin(x), x, 0, π)', RAD), 2, 1e-9);
  approx(ev('integral(x, x, 1, 4)'), 7.5, 1e-9);
  approx(ev('∫(x, x, 3, 0)'), -4.5, 1e-9); // reversed limits
});

// --- tokenizer ----------------------------------------------------------------------------

test('the tokenizer maps calculator-style unicode and exponents', () => {
  const tokens = tokenize('6.02E23 + √(2) × 10^−3');
  const types = tokens.map((t) => t.type);
  assert.equal(types[0], 'num');
  assert.equal(tokens[0].value, 6.02e23);
  assert.ok(types.includes('lparen') && types.includes('rparen'));

  // `2e3` is scientific notation, `2e` is 2 × Euler.
  assert.equal(tokenize('2e3')[0].value, 2000);
  const twoE = tokenize('2e');
  assert.equal(twoE[0].value, 2);
  assert.equal(twoE[1].type, 'ident');
});

test('every token carries a position and a line', () => {
  const tokens = tokenize('1 +\n2');
  assert.equal(tokens[0].line, 1);
  assert.equal(tokens[1].line, 1);
  assert.equal(tokens[2].line, 2);
  assert.equal(tokens[0].pos, 0);
});

// --- error handling ------------------------------------------------------------------------

test('syntax errors carry messages and positions', () => {
  assert.throws(() => parse('2 +'), /ends too early/);
  assert.throws(() => parse('(2 + 3'), /expected \)/);
  assert.throws(() => parse('2 +) 3'), /Unexpected \)/);
  assert.throws(() => parse(''), /ends too early/);
  assert.throws(() => parse('"text"'), /Text is not allowed/);
  assert.throws(() => parse('2 to 3'), /Unexpected 'to'/);
  try {
    parse('2 + $ 3');
    assert.fail('should have thrown');
  } catch (err) {
    assert.ok(err instanceof ExpressionError);
    assert.equal(typeof err.position, 'number');
  }
});

test('runtime errors are typed and finite-guarded', () => {
  assert.throws(() => ev('1/0'), /Division by zero/);
  assert.throws(() => ev('10^400'), /Overflow/);
  assert.throws(() => ev('171!'), /0 to 170/);
  assert.throws(() => ev('(-1)^0.5'), /Math error/);
});

test('the function list is export-friendly for help screens', () => {
  assert.ok(FUNCTION_NAMES.includes('sin'));
  assert.ok(FUNCTION_NAMES.includes('nCr'));
  assert.ok(!FUNCTION_NAMES.includes('d')); // special forms stay out of the list
  assert.ok(RESERVED_WORDS.has('then'));
});