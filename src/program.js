/**
 * OrbitCalc program workspace — a TI-Basic-flavoured interpreter, pure and safe.
 *
 * The language is deliberately small but complete enough for school work:
 *
 *   ' comments run to the end of the line; ':' chains statements
 *   Lbl name / Goto name / Return / Stop
 *   If cond Then … [Else …] End If        (also one-line: If cond Then Disp x)
 *   For i = a To b [Step s] … End For     (End / Next also close it)
 *   While cond … End While
 *   Disp expr [, expr]*                   (prints numbers and "text")
 *   Input ["prompt",] var                 (asks, via the host UI)
 *   Cls                                   (clears the output)
 *   x = expr        or      expr → x      (assignment; Let x = expr too)
 *
 * Everything inside an expression is the same engine the Algebra entry and
 * the Graph workspace use (src/expression.js), including d( and ∫(.
 *
 * Safety: the run is synchronous with hard guards — a step budget (endless
 * loops stop with a clear message), an output cap, a nesting-depth cap and a
 * source-length cap. There is no eval, no Function, no network, no file
 * access; `Input` is the host's job (the UI passes window.prompt in).
 *
 * `plumb:plaintext-ok` program text typed by the user; nothing sensitive.
 */

import { tokenize, parseExpressionAt, evaluate, nameProblem, ExpressionError } from './expression.js';
import { formatNumber } from './calculator.js';

export const MAX_STEPS = 200_000;
export const MAX_OUTPUT_LINES = 500;
export const MAX_NESTING = 24;
export const MAX_SOURCE_LENGTH = 20_000;
export const MAX_LIBRARY = 24;
export const MAX_NAME_LENGTH = 32;

/** A program problem with the line it happened on (1-based, when known). */
export class ProgramError extends Error {
  constructor(message, line = null) {
    super(message);
    this.name = 'ProgramError';
    this.line = line;
  }
}

const BLOCK_WORDS = new Set(['if', 'for', 'while']);

/**
 * Parse a program into a flat statement list plus a label map. Control flow
 * is compiled to jump targets, so Goto works anywhere and execution is a
 * simple program counter. Throws ProgramError with a line number.
 */
export function parseProgram(source) {
  if (typeof source !== 'string') throw new ProgramError('Program source must be text');
  if (source.length > MAX_SOURCE_LENGTH) {
    throw new ProgramError(`Program is too long (limit ${MAX_SOURCE_LENGTH} characters)`);
  }

  const tokens = tokenize(source, { program: true });
  const statements = [];
  const labels = new Map();
  const loops = new Map(); // frameId → {varName, end, step, initialized}
  let pos = 0;
  let depth = 0;

  const at = (k = 0) => tokens[Math.min(pos + k, tokens.length - 1)];
  const kw = (word, k = 0) => {
    const t = at(k);
    return t.type === 'ident' && t.value.toLowerCase() === word;
  };
  const fail = (message, token = at()) => {
    throw new ProgramError(message, token?.line ?? null);
  };

  const isSeparator = (t) => t.type === 'nl' || t.type === 'colon';

  function skipSeparators() {
    while (isSeparator(at())) pos += 1;
  }

  function parseExprNode(options = {}) {
    const before = pos;
    let result;
    try {
      result = parseExpressionAt(tokens, pos, options);
    } catch (err) {
      // Expressions never span a newline, so the opening token's line is the
      // error's line — translate once here and the rest stays ProgramError.
      if (err instanceof ExpressionError) {
        const t = tokens[Math.min(before, tokens.length - 1)];
        throw new ProgramError(err.message, t?.line ?? null);
      }
      throw err;
    }
    if (result.pos === before) fail('Expected a value here');
    pos = result.pos;
    return result.node;
  }

  function parseVariableToken(what = 'variable name') {
    const t = at();
    if (t.type !== 'ident') fail(`Expected ${what}, found '${t.value ?? t.type}'`);
    const problem = nameProblem(t.value);
    if (problem) fail(problem, t);
    pos += 1;
    return t.value;
  }

  function enterBlock() {
    depth += 1;
    if (depth > MAX_NESTING) fail(`Blocks are nested deeper than ${MAX_NESTING} levels`);
  }

  function leaveBlock() {
    depth -= 1;
  }

  /** Consume `End [word]` or `Next`; a matching word is optional (TI-style bare `End` works). */
  function expectEnd(expected, openToken) {
    if (kw('next') && expected === 'for') {
      pos += 1;
      return;
    }
    if (!kw('end')) {
      const display = expected.charAt(0).toUpperCase() + expected.slice(1);
      fail(`This block needs  End ${display}  to close it`, openToken);
    }
    pos += 1;
    const t = at();
    if (t.type === 'ident' && BLOCK_WORDS.has(t.value.toLowerCase())) {
      const word = t.value.toLowerCase();
      if (word !== expected) fail(`End ${word} does not close an ${expected} block`);
      pos += 1;
    }
  }

  function parseStatementList(isTerminator) {
    for (;;) {
      skipSeparators();
      if (at().type === 'eof') return 'eof';
      if (isTerminator()) return 'terminator';
      parseStatement();
    }
  }

  function parseIf() {
    const ifToken = at();
    pos += 1; // 'if'
    const cond = parseExprNode();
    if (!kw('then')) fail("If needs  Then  after its condition", at());
    pos += 1;
    const line = ifToken.line;

    const t = at();
    const singleLine = !(isSeparator(t) || t.type === 'eof' || (t.type === 'ident' && ['else', 'end', 'next'].includes(t.value.toLowerCase())));

    if (singleLine) {
      // One statement on this line:  If cond Then Disp x  [Else y]
      const i = statements.length;
      statements.push({ kind: 'if', cond, elseJump: -1, line });
      parseStatement();
      if (kw('else')) {
        pos += 1;
        const jmpIndex = statements.length;
        statements.push({ kind: 'jmp', target: -1, line });
        parseStatement();
        statements[jmpIndex].target = statements.length;
        statements[i].elseJump = jmpIndex + 1;
      } else {
        statements[i].elseJump = statements.length;
      }
      return;
    }

    enterBlock();
    const i = statements.length;
    statements.push({ kind: 'if', cond, elseJump: -1, line });
    parseStatementList(() => kw('else') || kw('end') || at().type === 'eof');
    if (kw('else')) {
      pos += 1;
      const jmpIndex = statements.length;
      statements.push({ kind: 'jmp', target: -1, line });
      parseStatementList(() => kw('end') || at().type === 'eof');
      expectEnd('if', ifToken);
      statements.push({ kind: 'end', line });
      statements[jmpIndex].target = statements.length;
      statements[i].elseJump = jmpIndex + 1;
    } else {
      expectEnd('if', ifToken);
      statements.push({ kind: 'end', line });
      statements[i].elseJump = statements.length;
    }
    leaveBlock();
  }

  function parseFor() {
    const forToken = at();
    pos += 1; // 'for'
    const varName = parseVariableToken("loop variable");
    if (!(at().type === 'op' && at().value === '=')) fail('For looks like  For i = 1 To 10');
    pos += 1;
    const startNode = parseExprNode();
    if (!kw('to')) fail("For needs  To  (For i = 1 To 10)", at());
    pos += 1;
    const endNode = parseExprNode();
    let stepNode = null;
    if (kw('step')) {
      pos += 1;
      stepNode = parseExprNode();
    }

    enterBlock();
    const frameId = statements.length;
    statements.push({ kind: 'for-init', varName, startNode, endNode, stepNode, frameId, endJump: -1, line: forToken.line });
    loops.set(frameId, { varName, end: 0, step: 0, initialized: false });
    parseStatementList(() => kw('end') || kw('next') || at().type === 'eof');
    const nextIndex = statements.length;
    statements.push({ kind: 'for-next', frameId, endJump: -1, line: forToken.line });
    expectEnd('for', forToken);
    statements.push({ kind: 'end', line: forToken.line });
    // Both the pre-test (for-init) and the iteration step (for-next) need to
    // know where the block ends.
    statements[frameId].endJump = statements.length;
    statements[nextIndex].endJump = statements.length;
    leaveBlock();
  }

  function parseWhile() {
    const whileToken = at();
    pos += 1; // 'while'
    const cond = parseExprNode();

    enterBlock();
    const i = statements.length;
    statements.push({ kind: 'while', cond, endJump: -1, line: whileToken.line });
    parseStatementList(() => kw('end') || at().type === 'eof');
    statements.push({ kind: 'jmp', target: i, line: whileToken.line });
    expectEnd('while', whileToken);
    statements.push({ kind: 'end', line: whileToken.line });
    statements[i].endJump = statements.length;
    leaveBlock();
  }

  function parseAssignment() {
    const line = at().line;
    const varName = parseVariableToken();
    if (!(at().type === 'op' && at().value === '=')) fail('Assignment needs  =  between the name and the value');
    pos += 1;
    const node = parseExprNode();
    statements.push({ kind: 'assign', varName, node, line });
  }

  function parseStatement() {
    const t = at();

    if (t.type === 'ident') {
      const word = t.value.toLowerCase();
      switch (word) {
        case 'lbl': {
          pos += 1;
          const nameToken = at();
          if (nameToken.type !== 'ident' && nameToken.type !== 'num') fail('Lbl needs a name');
          const name = String(nameToken.value);
          if (nameToken.type === 'ident') {
            const problem = nameProblem(name);
            if (problem) fail(problem, nameToken);
          }
          pos += 1;
          const key = name.toLowerCase();
          if (labels.has(key)) fail(`Label '${name}' is already used`, nameToken);
          labels.set(key, statements.length);
          statements.push({ kind: 'label', name, line: t.line });
          return;
        }
        case 'goto': {
          pos += 1;
          const nameToken = at();
          if (nameToken.type !== 'ident' && nameToken.type !== 'num') fail('Goto needs a label name');
          pos += 1;
          statements.push({ kind: 'goto', name: String(nameToken.value), line: t.line });
          return;
        }
        case 'return':
          pos += 1;
          statements.push({ kind: 'return', line: t.line });
          return;
        case 'stop':
          pos += 1;
          statements.push({ kind: 'stop', line: t.line });
          return;
        case 'cls':
          pos += 1;
          statements.push({ kind: 'cls', line: t.line });
          return;
        case 'disp':
        case 'print':
        case 'echo': {
          pos += 1;
          const items = [];
          const next = at();
          if (!(isSeparator(next) || next.type === 'eof')) {
            for (;;) {
              items.push(parseExprNode({ allowStrings: true }));
              if (at().type === 'comma') {
                pos += 1;
                continue;
              }
              break;
            }
          }
          statements.push({ kind: 'disp', items, line: t.line });
          return;
        }
        case 'input': {
          pos += 1;
          let promptText = null;
          if (at().type === 'string') {
            promptText = at().value;
            pos += 1;
          }
          if (at().type === 'comma') pos += 1;
          const varName = parseVariableToken("a variable to store the answer in");
          statements.push({ kind: 'input', promptText, varName, line: t.line });
          return;
        }
        case 'let': {
          pos += 1;
          parseAssignment();
          return;
        }
        case 'if':
          parseIf();
          return;
        case 'for':
          parseFor();
          return;
        case 'while':
          parseWhile();
          return;
        case 'end':
        case 'next':
          // A stray End/Next at statement level: only legal as a block closer,
          // which the block parsers consume themselves.
          fail(`'${t.value}' closes a block — there is no open block here`, t);
          return;
        default: {
          // `name = expr` is an assignment; anything else must end in → name.
          if (at(1).type === 'op' && at(1).value === '=') {
            parseAssignment();
            return;
          }
          parseExpressionStatement();
          return;
        }
      }
    }

    parseExpressionStatement();
  }

  /** `expr → name` assignments, and the "this line does nothing" refusal. */
  function parseExpressionStatement() {
    const line = at().line;
    const node = parseExprNode();
    if (at().type === 'arrow') {
      pos += 1;
      const varName = parseVariableToken();
      statements.push({ kind: 'assign', varName, node, line });
      return;
    }
    fail('This line does nothing on its own — assign with  =  or  → , or show a value with Disp');
  }

  skipSeparators();
  parseStatementList(() => at().type === 'eof');
  if (at().type !== 'eof') fail(`Unexpected '${at().value ?? at().type}'`);

  // Resolve Goto targets now that every label is known.
  for (const stmt of statements) {
    if (stmt.kind === 'goto') {
      const target = labels.get(stmt.name.toLowerCase());
      if (target === undefined) fail(`Goto: there is no label '${stmt.name}'`, { line: stmt.line });
      stmt.target = target;
    }
  }

  return { statements, labels, loops };
}

/**
 * Run a program. Returns `{output, error, stopped, truncated, steps, vars}`;
 * `error` is `{message, line}` when parsing or execution failed. `options`:
 * `{vars, angleMode, io, maxSteps, maxOutput}` where `io` may provide
 * `input(prompt) → string|null`, `clear()` and `onOutput(line)`.
 */
export function runProgram(source, options = {}) {
  const angleMode = options.angleMode === 'rad' ? 'rad' : 'deg';
  const vars = new Map();
  const initial = options.vars instanceof Map ? options.vars : options.vars ?? {};
  if (initial instanceof Map) {
    for (const [key, value] of initial) {
      if (typeof value === 'number' && Number.isFinite(value)) vars.set(key, value);
    }
  } else if (typeof initial === 'object') {
    for (const [key, value] of Object.entries(initial)) {
      if (typeof value === 'number' && Number.isFinite(value)) vars.set(key, value);
    }
  }
  const io = options.io && typeof options.io === 'object' ? options.io : {};
  const maxSteps = Number.isFinite(options.maxSteps) ? options.maxSteps : MAX_STEPS;
  const maxOutput = Number.isFinite(options.maxOutput) ? options.maxOutput : MAX_OUTPUT_LINES;

  const output = [];
  let truncated = false;
  let steps = 0;
  let stopped = false;
  let error = null;
  let currentLine = null;

  let parsed;
  try {
    parsed = parseProgram(source);
  } catch (err) {
    const message = err instanceof ProgramError ? err.message : `Cannot parse the program: ${err.message}`;
    return { output, error: { message, line: err?.line ?? null }, stopped: false, truncated: false, steps: 0, vars: {} };
  }

  const { statements, loops } = parsed;

  const emit = (text) => {
    if (output.length >= maxOutput) {
      truncated = true;
      return;
    }
    output.push(text);
    if (typeof io.onOutput === 'function') io.onOutput(text);
  };

  const env = { vars, angleMode };

  try {
    let pc = 0;
    while (pc >= 0 && pc < statements.length) {
      steps += 1;
      if (steps > maxSteps) {
        throw new ProgramError(`Stopped after ${maxSteps.toLocaleString('en-US')} steps — is there an endless loop?`, statements[pc]?.line ?? null);
      }
      const stmt = statements[pc];
      currentLine = stmt.line ?? null;

      switch (stmt.kind) {
        case 'label':
        case 'end':
          pc += 1;
          break;

        case 'goto':
          pc = stmt.target;
          break;

        case 'jmp':
          pc = stmt.target;
          break;

        case 'return':
          pc = statements.length;
          break;

        case 'stop':
          stopped = true;
          pc = statements.length;
          break;

        case 'cls':
          output.length = 0;
          if (typeof io.clear === 'function') io.clear();
          pc += 1;
          break;

        case 'disp': {
          const parts = stmt.items.map((item) => {
            if (item.type === 'string') return item.value;
            return formatNumber(evaluate(item, env));
          });
          emit(parts.join(' '));
          pc += 1;
          break;
        }

        case 'input': {
          if (typeof io.input !== 'function') {
            throw new ProgramError('Input is not available in this context', stmt.line);
          }
          const raw = io.input(stmt.promptText);
          if (raw === null || raw === undefined) {
            throw new ProgramError('Input was cancelled', stmt.line);
          }
          const text = String(raw).trim();
          const value = Number(text);
          if (text === '' || !Number.isFinite(value)) {
            throw new ProgramError(`"${text.slice(0, 24)}" is not a number`, stmt.line);
          }
          vars.set(stmt.varName, value);
          pc += 1;
          break;
        }

        case 'assign':
          vars.set(stmt.varName, evaluate(stmt.node, env));
          pc += 1;
          break;

        case 'if': {
          const cond = evaluate(stmt.cond, env);
          pc = cond !== 0 ? pc + 1 : stmt.elseJump;
          break;
        }

        case 'while': {
          const cond = evaluate(stmt.cond, env);
          pc = cond !== 0 ? pc + 1 : stmt.endJump;
          break;
        }

        case 'for-init': {
          const rec = loops.get(stmt.frameId);
          const start = evaluate(stmt.startNode, env);
          const end = evaluate(stmt.endNode, env);
          const step = stmt.stepNode ? evaluate(stmt.stepNode, env) : 1;
          if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(step) || step === 0) {
            throw new ProgramError('For needs finite bounds and a step that is not zero', stmt.line);
          }
          rec.end = end;
          rec.step = step;
          rec.initialized = true;
          vars.set(stmt.varName, start);
          // Test before the first pass, like TI and every C-style for:
          // `For i = 1 To 0` runs zero times.
          const continues = step > 0 ? start <= end : start >= end;
          pc = continues ? pc + 1 : stmt.endJump;
          break;
        }

        case 'for-next': {
          const rec = loops.get(stmt.frameId);
          if (!rec || !rec.initialized) {
            throw new ProgramError('The For loop state was lost — a Goto left it halfway', stmt.line);
          }
          const current = vars.get(rec.varName);
          if (typeof current !== 'number') {
            throw new ProgramError('The loop variable was changed to a non-number inside the loop', stmt.line);
          }
          const next = current + rec.step;
          vars.set(rec.varName, next);
          const continues = rec.step > 0 ? next <= rec.end : next >= rec.end;
          pc = continues ? stmt.frameId + 1 : stmt.endJump;
          break;
        }

        default:
          throw new ProgramError(`Unknown statement '${stmt.kind}'`, stmt.line);
      }
    }
  } catch (err) {
    if (err instanceof ExpressionError) {
      error = { message: err.message, line: currentLine };
    } else if (err instanceof ProgramError) {
      error = { message: err.message, line: err.line ?? currentLine };
    } else {
      error = { message: err?.message ?? 'The program failed', line: currentLine };
    }
  }

  return {
    output,
    error,
    stopped,
    truncated,
    steps,
    vars: Object.fromEntries(vars)
  };
}

export default runProgram;