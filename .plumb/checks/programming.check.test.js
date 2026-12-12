// plumb-requirement: R29
// Acceptance check: the Program workspace runs a TI-Basic-style language on a
// guarded, pure interpreter — loops, conditionals, Goto, Disp/Input, the
// shared expression engine — with line-numbered errors and safe limits, and
// the page provides editor, console, examples and a saved-program library.
// Run: node --test .plumb/checks/programming.check.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runProgram, parseProgram, MAX_STEPS, MAX_OUTPUT_LINES } from '../../src/program.js';

const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
const ui = await readFile(new URL('../../src/programui.js', import.meta.url), 'utf8');

test('the language runs: assignments, Disp, If/Else, For, While, Goto, Lbl', () => {
  const result = runProgram(`
' sums and branches
x = 6
s = 0
For i = 1 To x
  s = s + i
End For
If s > 15 and s < 30 Then
  Disp "sum:", s
Else
  Disp "out of range"
End If
i = 0
Lbl top
i = i + 1
If i < 3 Then Goto top
While i < 5
  i = i + 1
End While
Disp i
`);
  assert.equal(result.error, null);
  assert.deepEqual(result.output, ['sum: 21', '5']);
});

test('For semantics: zero-run ranges, negative steps, nested loops', () => {
  assert.deepEqual(runProgram('For i = 1 To 0\n  Disp i\nEnd For\nDisp "done"').output, ['done']);
  assert.deepEqual(runProgram('For i = 10 To 1 Step -4\n  Disp i\nEnd For').output, ['10', '6', '2']);
  assert.deepEqual(
    runProgram('For a = 1 To 2\n  For b = 1 To 2\n    Disp a * 10 + b\n  End For\nEnd For').output,
    ['11', '12', '21', '22']
  );
});

test('Input goes through the host, and junk input is refused', () => {
  const ok = runProgram('Input "N: ", n\nDisp n * 2', { io: { input: () => '21' } });
  assert.deepEqual(ok.output, ['42']);
  assert.match(runProgram('Input n', { io: { input: () => 'abc' } }).error.message, /not a number/);
  assert.match(runProgram('Input n', { io: { input: () => null } }).error.message, /cancelled/);
});

test('errors carry line numbers and endless loops stop safely', () => {
  const syntax = runProgram('Disp 1\nIf 1 Then\n  Disp 2\n');
  assert.match(syntax.error.message, /End If/);
  assert.equal(syntax.error.line, 2);

  const runtime = runProgram('Disp 1\nDisp y + 1');
  assert.match(runtime.error.message, /Undefined variable: y/);
  assert.equal(runtime.error.line, 2);

  const loop = runProgram('Lbl again\nGoto again', { maxSteps: 500 });
  assert.match(loop.error.message, /endless loop|steps/);
  assert.ok(loop.steps <= 501);

  const output = runProgram('For i = 1 To 9999\n  Disp i\nEnd For', { maxOutput: 10 });
  assert.equal(output.output.length, 10);
  assert.equal(output.truncated, true);
});

test('programs share the expression engine, including calculus and DEG/RAD', () => {
  const calc = runProgram('x = 3\nDisp d(x^2, x)\nDisp ∫(x^2, x, 0, 3)');
  assert.equal(calc.error, null);
  assert.ok(Math.abs(Number(calc.output[0]) - 6) < 1e-6);
  assert.ok(Math.abs(Number(calc.output[1]) - 9) < 1e-9);

  assert.deepEqual(runProgram('Disp sin(30)').output, ['0.5']);
  const rad = runProgram('Disp sin(30)', { angleMode: 'rad' });
  assert.ok(Math.abs(Number(rad.output[0]) - Math.sin(30)) < 1e-9);
});

test('the parser exposes statements and labels; limits are exported', () => {
  const parsed = parseProgram('Lbl start\nDisp 1\nGoto start');
  assert.ok(parsed.labels.has('start'));
  assert.ok(Array.isArray(parsed.statements));
  assert.ok(MAX_STEPS >= 1000 && MAX_OUTPUT_LINES >= 10);
});

test('the page hosts editor, console, examples and a library', () => {
  assert.match(html, /id="workspace-program"[^>]*role="tabpanel"/);
  assert.match(html, /id="program-source"/);
  assert.match(html, /id="program-run"/);
  assert.match(html, /id="program-console"/);
  assert.match(html, /id="program-status"/);
  assert.match(html, /id="program-examples"/);
  assert.match(html, /id="program-library"/);
  assert.match(html, /id="program-save"/);
  assert.match(html, /id="program-delete"/);
  assert.match(html, /Command reference/); // in-page docs
});

test('the UI runs, guards Input through prompt, saves and loads programs', () => {
  assert.match(ui, /runProgram\(/);
  assert.match(ui, /window\.prompt/);
  assert.match(ui, /orbitcalc\.programs\.v1/);
  assert.match(ui, /orbitcalc\.program\.current\.v1/);
  assert.match(ui, /MAX_LIBRARY/);
  assert.match(ui, /EXAMPLES/);
  assert.match(ui, /console-error/); // errors are styled in the console
  // The console must not spam screen readers; the status line announces instead.
  assert.match(html, /id="program-console"[^>]*aria-live="off"/);
});