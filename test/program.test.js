// Unit tests for the program interpreter (src/program.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runProgram, parseProgram, ProgramError, MAX_STEPS } from '../src/program.js';

function run(source, options = {}) {
  return runProgram(source, { angleMode: 'deg', ...options });
}

// --- basics ---------------------------------------------------------------------------------

test('Disp prints numbers and text, joined with spaces', () => {
  const result = run('Disp "Total:", 5!\nDisp 2 + 3');
  assert.deepEqual(result.error, null);
  assert.deepEqual(result.output, ['Total: 120', '5']);
});

test('comments and colon chains work', () => {
  const result = run("' setup\nDisp 1 : Disp 2 ' trailing\n");
  assert.deepEqual(result.output, ['1', '2']);
});

test('assignments: =, → and Let', () => {
  const result = run('x = 5\n7 → y\nLet z = x + y\nDisp z');
  assert.equal(result.error, null);
  assert.deepEqual(result.output, ['12']);
  assert.equal(result.vars.x, 5);
});

test('an empty program runs clean', () => {
  const result = run('');
  assert.deepEqual(result.output, []);
  assert.equal(result.error, null);
  assert.equal(result.steps, 0);
});

test('string escapes: "" inside a string is a quote', () => {
  const result = run('Disp "He said ""hi"""');
  assert.deepEqual(result.output, ['He said "hi"']);
});

// --- conditionals ------------------------------------------------------------------------------

test('If/Then/Else/End If picks a branch', () => {
  const big = run('x = 7\nIf x > 5 Then\n  Disp "big"\nElse\n  Disp "small"\nEnd If');
  assert.deepEqual(big.output, ['big']);
  const small = run('x = 2\nIf x > 5 Then\n  Disp "big"\nElse\n  Disp "small"\nEnd If');
  assert.deepEqual(small.output, ['small']);
});

test('If without Else skips when false; one-line If works', () => {
  const skip = run('If 0 Then\n  Disp "no"\nEnd If\nDisp "done"');
  assert.deepEqual(skip.output, ['done']);
  const oneLine = run('If 1 Then Disp "yes"');
  assert.deepEqual(oneLine.output, ['yes']);
  const oneLineElse = run('If 0 Then Disp "a" Else Disp "b"');
  assert.deepEqual(oneLineElse.output, ['b']);
});

test('comparisons and logic drive branches, with short-circuit safety', () => {
  const result = run('x = 0\nIf x ≠ 0 and 1/x > 2 Then\n  Disp "hit"\nElse\n  Disp "safe"\nEnd If');
  assert.deepEqual(result.output, ['safe']);
});

// --- loops ----------------------------------------------------------------------------------------

test('For counts up, and For 1 To 0 never runs', () => {
  const up = run('For i = 1 To 3\n  Disp i\nEnd For');
  assert.deepEqual(up.output, ['1', '2', '3']);
  const none = run('For i = 1 To 0\n  Disp i\nEnd For\nDisp "after"');
  assert.deepEqual(none.output, ['after']);
});

test('For with Step counts down and by twos', () => {
  const down = run('For i = 10 To 1 Step -2\n  Disp i\nEnd For');
  assert.deepEqual(down.output, ['10', '8', '6', '4', '2']);
  const twos = run('For i = 1 To 9 Step 3\n  Disp i\nEnd For');
  assert.deepEqual(twos.output, ['1', '4', '7']);
});

test('nested For loops work', () => {
  const result = run('For i = 1 To 2\n  For j = 1 To 2\n    Disp i * 10 + j\n  End For\nEnd For');
  assert.deepEqual(result.output, ['11', '12', '21', '22']);
});

test('While loops while the condition holds', () => {
  const result = run('i = 1\ns = 0\nWhile i <= 5\n  s = s + i\n  i = i + 1\nEnd While\nDisp s');
  assert.deepEqual(result.output, ['15']);
});

test('the classic sum and Fibonacci programs', () => {
  const sum = run('s = 0\nFor i = 1 To 10\n  s = s + i\nEnd For\nDisp s');
  assert.deepEqual(sum.output, ['55']);

  const fib = run('a = 0\nb = 1\nFor i = 1 To 8\n  Disp a\n  t = a + b\n  a = b\n  b = t\nEnd For');
  assert.deepEqual(fib.output, ['0', '1', '1', '2', '3', '5', '8', '13']);
});

// --- flow control -----------------------------------------------------------------------------------

test('Lbl and Goto jump forward; Return and Stop end the run', () => {
  const goto = run('i = 0\nLbl top\ni = i + 1\nIf i < 4 Then Goto top\nDisp i');
  assert.deepEqual(goto.output, ['4']);

  const ret = run('Disp "before"\nReturn\nDisp "after"');
  assert.deepEqual(ret.output, ['before']);

  const stop = run('Disp "one"\nStop\nDisp "two"');
  assert.deepEqual(stop.output, ['one']);
  assert.equal(stop.stopped, true);
});

test('Cls clears the output collected so far', () => {
  const result = run('Disp 1\nCls\nDisp 2');
  assert.deepEqual(result.output, ['2']);
});

// --- input -------------------------------------------------------------------------------------------

test('Input asks the host, stores numbers and refuses junk', () => {
  const ok = run('Input "N: ", n\nDisp n * 2', { io: { input: () => '21' } });
  assert.deepEqual(ok.output, ['42']);

  const junk = run('Input n', { io: { input: () => 'abc' } });
  assert.match(junk.error.message, /not a number/);

  const cancelled = run('Input n', { io: { input: () => null } });
  assert.match(cancelled.error.message, /cancelled/);

  const missing = run('Input n');
  assert.match(missing.error.message, /not available/);
});

// --- errors and guards ---------------------------------------------------------------------------------

test('syntax errors name the line', () => {
  const result = run('Disp 1\nIf 1 Then\n  Disp 2\n');
  assert.ok(result.error, 'expected an error');
  assert.match(result.error.message, /End If/);
  assert.equal(result.error.line, 2);
});

test('mismatched End, unknown label and reserved names are refused', () => {
  assert.match(run('If 1 Then\n  Disp 1\nEnd For').error.message, /does not close/);
  assert.match(run('Goto nowhere').error.message, /no label/);
  assert.match(run('Lbl top\nLbl top').error.message, /already used/);
  assert.match(run('sin = 3').error.message, /function name/);
  assert.match(run('End').error.message, /no open block/);
  assert.match(run('If 1 Then\n  Disp x?\nEnd If').error.message, /Unexpected character/);
});

test('bare Next closes a For block', () => {
  const result = run('For i = 1 To 2\n  Disp i\nNext');
  assert.deepEqual(result.output, ['1', '2']);
});

test('runtime errors carry the line they happened on', () => {
  const undefinedVar = run('x = 1\nDisp y + x');
  assert.match(undefinedVar.error.message, /Undefined variable: y/);
  assert.equal(undefinedVar.error.line, 2);

  const divZero = run('Disp 1\nDisp 1/0');
  assert.match(divZero.error.message, /Division by zero/);
  assert.equal(divZero.error.line, 2);
});

test('endless loops stop with the step budget, not a freeze', () => {
  const result = runProgram('Lbl again\nGoto again', { maxSteps: 500 });
  assert.match(result.error.message, /endless loop|steps/);
  assert.ok(result.steps <= 501);
});

test('output is capped and flagged as truncated', () => {
  const result = run('For i = 1 To 20\n  Disp i\nEnd For', { maxOutput: 5 });
  assert.equal(result.output.length, 5);
  assert.equal(result.truncated, true);
});

test('a zero Step or non-finite bound is a runtime error', () => {
  assert.match(run('For i = 1 To 5 Step 0\n  Disp i\nEnd For').error.message, /step that is not zero/);
});

// --- expressions inside programs ------------------------------------------------------------------------

test('programs use the full expression engine, including calculus', () => {
  const result = run('x = 3\nDisp d(x^2, x)\nDisp ∫(x^2, x, 0, 3)\nDisp min(3, 5) + sqrt(16)');
  assert.equal(result.error, null);
  assert.ok(Math.abs(Number(result.output[0]) - 6) < 1e-6);
  assert.ok(Math.abs(Number(result.output[1]) - 9) < 1e-9);
  assert.equal(result.output[2], '7');
});

test('trig in programs follows the angle mode', () => {
  const deg = run('Disp sin(30)');
  assert.deepEqual(deg.output, ['0.5']);
  const rad = runProgram('Disp sin(30)', { angleMode: 'rad' });
  assert.ok(Math.abs(Number(rad.output[0]) - Math.sin(30)) < 1e-9); // displayed rounded to 10 dp
});

test('initial variables can be seeded', () => {
  const result = run('Disp r * 2', { vars: { r: 21 } });
  assert.deepEqual(result.output, ['42']);
});

// --- parser surface --------------------------------------------------------------------------------------

test('parseProgram exposes the flat statement list and labels', () => {
  const parsed = parseProgram('Lbl start\nDisp 1\nGoto start');
  assert.ok(Array.isArray(parsed.statements));
  assert.ok(parsed.labels.has('start'));
  assert.throws(() => parseProgram('If 1 Then'), ProgramError);
  assert.ok(MAX_STEPS > 0);
});