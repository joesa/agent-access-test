// plumb-requirement: R26
// Acceptance check: the Algebra entry evaluates full expressions with real
// operator precedence, the whole function library, variables/ANS, the calculus
// forms, and clear errors — and the page wires it into the history tape.
// Run: node --test .plumb/checks/expression-algebra.check.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { evaluateExpression, parse, ExpressionError, FUNCTION_NAMES } from '../../src/expression.js';

const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
const main = await readFile(new URL('../../src/main.js', import.meta.url), 'utf8');

function ev(text, env = { angleMode: 'deg' }) {
  return evaluateExpression(text, env);
}

test('operator precedence beats the handheld left-to-right rule', () => {
  assert.equal(ev('2 + 3 × 4'), 14);
  assert.equal(ev('2 + 3 × 4 ^ 2'), 50);
  assert.equal(ev('(2 + 3) × 4'), 20);
  assert.equal(ev('10 - 4 - 3'), 3);
  assert.equal(ev('2 ^ 3 ^ 2'), 512); // right-associative
  assert.equal(ev('-2 ^ 2'), -4);
});

test('the function library covers a full scientific course', () => {
  assert.ok(Math.abs(ev('sin(30)') - 0.5) < 1e-12);
  assert.ok(Math.abs(ev('asin(0.5)') - 30) < 1e-12);
  assert.ok(Math.abs(ev('ln(e)') - 1) < 1e-12);
  assert.equal(ev('log(1000)'), 3);
  assert.equal(ev('√(16) + √16'), 8); // both parenthesised and bare radical
  assert.equal(ev('5! / (2 × 3!)'), 10);
  assert.equal(ev('gcd(12, 18)'), 6);
  assert.equal(ev('lcm(4, 6)'), 12);
  assert.equal(ev('nCr(5, 2)'), 10);
  assert.equal(ev('nPr(5, 2)'), 20);
  assert.equal(ev('mod(-7, 3)'), 2);
  assert.equal(ev('min(3, 1, 2)'), 1);
  assert.equal(ev('round(2.5)'), 3);
  assert.ok(FUNCTION_NAMES.length >= 25, 'the library should be broad');
});

test('implicit multiplication, ANS and variables work', () => {
  assert.ok(Math.abs(ev('2π') - 2 * Math.PI) < 1e-12);
  assert.equal(ev('3(4 + 1)'), 15);
  assert.ok(Math.abs(ev('2sin(x)', { angleMode: 'deg', vars: { x: 30 } }) - 1) < 1e-9);
  assert.equal(ev('2ans', { angleMode: 'deg', vars: { ans: 21 } }), 42);
});

test('d(…) and ∫(…) bring calculus to the entry line', () => {
  assert.ok(Math.abs(ev('d(x^2, x)', { angleMode: 'deg', vars: { x: 3 } }) - 6) < 1e-4);
  assert.ok(Math.abs(ev('∫(x^2, x, 0, 3)') - 9) < 1e-9);
});

test('domain and syntax errors are clear, typed and positioned', () => {
  assert.throws(() => ev('1/0'), /Division by zero/);
  assert.throws(() => ev('√(-4)'), /√ of a negative number/);
  assert.throws(() => ev('ln(0)'), /ln needs x > 0/);
  assert.throws(() => ev('tan(90)'), ExpressionError);
  assert.throws(() => ev('sin'), /needs parentheses/);
  try {
    parse('(2 + 3');
    assert.fail('unbalanced parenthesis should throw');
  } catch (err) {
    assert.ok(err instanceof ExpressionError);
    assert.equal(typeof err.position, 'number');
  }
});

test('the Calc workspace hosts the entry and files results into history', () => {
  assert.match(html, /id="algebra-input"/);
  assert.match(html, /id="algebra-go"/);
  assert.match(html, /id="algebra-result"/);
  assert.match(html, /Algebra entry/);
  assert.match(main, /import \{ evaluateExpression, ExpressionError \} from '\.\/expression\.js'/);
  assert.match(main, /function evaluateAlgebra\(\)/);
  assert.match(main, /evaluateExpression\(text, \{/);
  assert.match(main, /vars: \{ ans: algebraAns \}/);
  assert.match(main, /history\.add\(\{ expression: `\$\{text\} =`, result: display \}\)/);
  assert.match(main, /algebraInput\?\.addEventListener\('keydown'/); // Enter evaluates
});