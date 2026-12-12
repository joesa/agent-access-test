/**
 * OrbitCalc expression engine — algebraic entry with operator precedence.
 *
 * Where `calculator.js` is the classic immediate-execution state machine
 * behind the 3D keys, this module is the *textbook* engine: it parses a full
 * expression (`2 + 3 × 4 ^ 2`, `sin(30) + √(16)`, `5! / (2 × 3!)`) with real
 * operator precedence, parentheses, functions, variables and the ANS value,
 * then evaluates it. It is the brain behind the Algebra entry, the Graph
 * workspace and the Program workspace, so all three agree on what `^` means.
 *
 * Pure and synchronous — no DOM, no timers — and unit-tested with `node --test`.
 * Nothing stored here is sensitive (it is maths a user typed), so it needs no
 * encryption. `plumb:plaintext-ok` pure expression logic.
 */

import { formatNumber } from './calculator.js';

/** A parse or evaluation problem, with an optional character position. */
export class ExpressionError extends Error {
  constructor(message, position = null) {
    super(message);
    this.name = 'ExpressionError';
    this.position = position;
  }
}

// --- vocabulary ---------------------------------------------------------------

/** Words the parser never treats as a variable (operators + program keywords). */
export const RESERVED_WORDS = new Set([
  // expression operators
  'and', 'or', 'xor', 'not', 'mod',
  // program statement keywords (the program parser consumes these first)
  'if', 'then', 'else', 'end', 'for', 'while', 'to', 'step', 'goto', 'lbl',
  'disp', 'print', 'echo', 'input', 'let', 'cls', 'stop', 'return', 'next',
  // calculus forms are reserved too, so `d(…)` and `∫(…)` always parse as such
  'd', 'integral'
]);

/** Constants every expression knows. `ans` reads the vars scope like a variable. */
export const CONSTANTS = ['pi', 'e', 'ans'];

/** Function names (matched case-insensitively) and their [minArgs, maxArgs]. */
export const FUNCTIONS = {
  sin: [1, 1], cos: [1, 1], tan: [1, 1],
  asin: [1, 1], acos: [1, 1], atan: [1, 1], atan2: [2, 2],
  sinh: [1, 1], cosh: [1, 1], tanh: [1, 1],
  ln: [1, 1], log: [1, 1], logBase: [2, 2], exp: [1, 1],
  sqrt: [1, 1], cbrt: [1, 1],
  abs: [1, 1], sign: [1, 1], int: [1, 1], floor: [1, 1], ceil: [1, 1], round: [1, 1],
  min: [1, 8], max: [1, 8],
  mod: [2, 2], gcd: [2, 2], lcm: [2, 2],
  nPr: [2, 2], nCr: [2, 2], factorial: [1, 1],
  deg: [1, 1], rad: [1, 1],
  // special forms parsed by the parser itself (not looked up here at runtime)
  d: [2, 2], integral: [4, 4]
};

/**
 * Why a name cannot be used as a variable, or null when it can. Shared by the
 * expression parser and the program parser so both agree on what is assignable.
 */
export function nameProblem(name) {
  const text = String(name ?? '');
  if (!/^[A-Za-zθ_][A-Za-z0-9θ_]*$/.test(text)) return `'${text}' is not a valid name`;
  const word = text.toLowerCase();
  if (RESERVED_WORDS.has(word)) return `'${text}' is a reserved word`;
  if (FUNCTION_LOOKUP.has(word)) return `'${text}' is a function name — pick another variable`;
  if (CONSTANTS.includes(word) && word !== 'ans') return `'${text}' is a constant — pick another variable`;
  return null;
}

/** Sorted, for help screens and reference lists. */
export const FUNCTION_NAMES = Object.keys(FUNCTIONS).filter((n) => n !== 'd' && n !== 'integral').sort();

const FUNCTION_LOOKUP = new Map(Object.keys(FUNCTIONS).map((name) => [name.toLowerCase(), name]));

// --- tokenizer -------------------------------------------------------------------

const TWO_CHAR_OPS = new Set(['**', '<=', '>=', '!=', '<>']);

/**
 * Split text into tokens. `options.program` turns on program-mode extras:
 * `:` statement separators and `'…` comments to end of line. Every token
 * carries `pos` (character offset) and `line` (1-based) for error messages.
 */
export function tokenize(text, options = {}) {
  const program = Boolean(options.program);
  const src = String(text ?? '');
  const tokens = [];
  let i = 0;
  let line = 1;

  const push = (type, value, pos) => tokens.push({ type, value, pos, line });

  while (i < src.length) {
    const ch = src[i];

    if (ch === '\n') {
      // Program mode keeps newlines as tokens so statement boundaries are
      // visible to the parser; expression mode skips them as whitespace.
      if (program) push('nl', '\n', i);
      line += 1;
      i += 1;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i += 1;
      continue;
    }

    // Comment to end of line (program mode only).
    if (ch === "'" && program) {
      while (i < src.length && src[i] !== '\n') i += 1;
      continue;
    }

    // String literal ("…" with "" as an escaped quote).
    if (ch === '"') {
      const start = i;
      i += 1;
      let value = '';
      let closed = false;
      while (i < src.length) {
        if (src[i] === '"') {
          if (src[i + 1] === '"') {
            value += '"';
            i += 2;
            continue;
          }
          closed = true;
          i += 1;
          break;
        }
        if (src[i] === '\n') break;
        value += src[i];
        i += 1;
      }
      if (!closed) throw new ExpressionError('Unterminated text string', start);
      push('string', value, start);
      continue;
    }

    // Numbers: 12, 1.5, .5, 5., 6.02E23 (exponent marker must be followed by digits).
    if ((ch >= '0' && ch <= '9') || (ch === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')) {
      const start = i;
      while (i < src.length && src[i] >= '0' && src[i] <= '9') i += 1;
      if (src[i] === '.') {
        i += 1;
        while (i < src.length && src[i] >= '0' && src[i] <= '9') i += 1;
      }
      // Scientific notation with E (or e) only when digits follow, so `2e`
      // still means 2 × Euler's number while `2e3` means 2000.
      if ((src[i] === 'E' || src[i] === 'e') && /[0-9]|[+-][0-9]/.test(src[i + 1] ?? '')) {
        i += 1;
        if (src[i] === '+' || src[i] === '-') i += 1;
        while (i < src.length && src[i] >= '0' && src[i] <= '9') i += 1;
      }
      const value = Number(src.slice(start, i));
      if (!Number.isFinite(value)) throw new ExpressionError('That number is too large', start);
      push('num', value, start);
      continue;
    }

    // Identifiers: letters, θ, underscore, then letters/digits/θ/underscore.
    if (/[A-Za-zθ_]/.test(ch)) {
      const start = i;
      while (i < src.length && /[A-Za-z0-9θ_]/.test(src[i])) i += 1;
      push('ident', src.slice(start, i), start);
      continue;
    }

    // Unicode punctuation that stands for something else.
    if (ch === '√') {
      // A prefix operator, so `√16` works without parentheses like the key.
      push('op', '√', i);
      i += 1;
      continue;
    }
    if (ch === 'π') {
      push('ident', 'pi', i);
      i += 1;
      continue;
    }
    if (ch === '∫') {
      push('ident', 'integral', i);
      i += 1;
      continue;
    }
    if (ch === '²') {
      push('op', '^', i);
      push('num', 2, i);
      i += 1;
      continue;
    }
    if (ch === '³') {
      push('op', '^', i);
      push('num', 3, i);
      i += 1;
      continue;
    }

    // Multi-character operators.
    const two = src.slice(i, i + 2);
    if (TWO_CHAR_OPS.has(two)) {
      push('op', two === '**' ? '^' : two === '<>' ? '!=' : two, i);
      i += 2;
      continue;
    }

    // Single-character operators and punctuation.
    if ('+-*/^<>=(),%'.includes(ch)) {
      const type = ch === '(' ? 'lparen' : ch === ')' ? 'rparen' : ch === ',' ? 'comma' : 'op';
      push(type, ch, i);
      i += 1;
      continue;
    }
    if (ch === '!') {
      // `!=` is a comparison; a lone `!` is the factorial postfix.
      if (src[i + 1] === '=') {
        push('op', '!=', i);
        i += 2;
      } else {
        push('op', '!', i);
        i += 1;
      }
      continue;
    }
    if (ch === '→') {
      push('arrow', '→', i);
      i += 1;
      continue;
    }
    if (ch === ':' && program) {
      push('colon', ':', i);
      i += 1;
      continue;
    }
    if (ch === '≤') {
      push('op', '<=', i);
      i += 1;
      continue;
    }
    if (ch === '≥') {
      push('op', '>=', i);
      i += 1;
      continue;
    }
    if (ch === '≠') {
      push('op', '!=', i);
      i += 1;
      continue;
    }
    // Friendly minus/dot variants.
    if (ch === '−' || ch === '–' || ch === '—') {
      push('op', '-', i);
      i += 1;
      continue;
    }
    if (ch === '×') {
      push('op', '*', i);
      i += 1;
      continue;
    }
    if (ch === '÷') {
      push('op', '/', i);
      i += 1;
      continue;
    }
    if (ch === '·' || ch === '⋅') {
      push('op', '*', i);
      i += 1;
      continue;
    }

    throw new ExpressionError(`Unexpected character '${ch}'`, i);
  }

  tokens.push({ type: 'eof', value: null, pos: src.length, line });
  return tokens;
}

// --- parser -------------------------------------------------------------------------

const COMPARISONS = new Set(['=', '<', '>', '<=', '>=', '!=']);
const WORD_OPERATORS = new Set(['and', 'or', 'xor', 'mod']);

function isWord(token, word) {
  return token.type === 'ident' && token.value.toLowerCase() === word;
}

function startsValue(token) {
  if (token.type === 'num' || token.type === 'lparen') return true;
  if (token.type === 'ident') return !RESERVED_WORDS.has(token.value.toLowerCase());
  return false;
}

/**
 * Parse one expression from `tokens` starting at `start`.
 * Returns `{node, pos}` where `pos` is the first token NOT consumed —
 * statement keywords and `:` simply stop the parse, which is what lets the
 * program parser build on top of this one.
 */
export function parseExpressionAt(tokens, start = 0, options = {}) {
  const allowStrings = Boolean(options.allowStrings);
  let pos = start;

  const peek = (k = 0) => tokens[Math.min(pos + k, tokens.length - 1)];
  const at = () => peek();
  const next = () => tokens[pos++];

  const fail = (message, token = at()) => {
    throw new ExpressionError(message, token.pos);
  };

  function parseExpression() {
    return parseOr();
  }

  function parseOr() {
    let left = parseAnd();
    for (;;) {
      const t = at();
      if (isWord(t, 'or') || isWord(t, 'xor')) {
        next();
        const right = parseAnd();
        left = { type: 'logic', op: isWord(t, 'or') ? 'or' : 'xor', left, right, pos: t.pos };
      } else break;
    }
    return left;
  }

  function parseAnd() {
    let left = parseNot();
    while (isWord(at(), 'and')) {
      const t = next();
      const right = parseNot();
      left = { type: 'logic', op: 'and', left, right, pos: t.pos };
    }
    return left;
  }

  function parseNot() {
    if (isWord(at(), 'not')) {
      const t = next();
      return { type: 'unary', op: 'not', argument: parseNot(), pos: t.pos };
    }
    return parseComparison();
  }

  function parseComparison() {
    let left = parseAddSub();
    while (at().type === 'op' && COMPARISONS.has(at().value)) {
      const t = next();
      const right = parseAddSub();
      left = { type: 'compare', op: t.value, left, right, pos: t.pos };
    }
    return left;
  }

  function parseAddSub() {
    let left = parseMulDiv();
    while (at().type === 'op' && (at().value === '+' || at().value === '-')) {
      const t = next();
      const right = parseMulDiv();
      left = { type: 'binary', op: t.value, left, right, pos: t.pos };
    }
    return left;
  }

  function parseMulDiv() {
    let left = parseUnary();
    for (;;) {
      const t = at();
      if (t.type === 'op' && (t.value === '*' || t.value === '/')) {
        next();
        left = { type: 'binary', op: t.value, left, right: parseUnary(), pos: t.pos };
        continue;
      }
      if (isWord(t, 'mod')) {
        next();
        left = { type: 'binary', op: 'mod', left, right: parseUnary(), pos: t.pos };
        continue;
      }
      // Implicit multiplication: `2x`, `2π`, `3(4+1)`, `(1+2)(3+4)`, `2sin(x)`.
      if (t.type === 'op' && t.value === '√') {
        left = { type: 'binary', op: '*', left, right: parseUnary(), pos: t.pos, implicit: true };
        continue;
      }
      if (startsValue(t)) {
        left = { type: 'binary', op: '*', left, right: parseUnary(), pos: t.pos, implicit: true };
        continue;
      }
      break;
    }
    return left;
  }

  function parsePower() {
    const base = parsePostfix();
    if (at().type === 'op' && at().value === '^') {
      const t = next();
      // Right-associative, and the exponent may carry its own sign: 2^-3.
      const exponent = parseUnary();
      return { type: 'binary', op: '^', left: base, right: exponent, pos: t.pos };
    }
    return base;
  }

  function parsePostfix() {
    let value = parsePrimary();
    for (;;) {
      const t = at();
      if (t.type === 'op' && t.value === '!') {
        next();
        value = { type: 'postfix', op: '!', argument: value, pos: t.pos };
        continue;
      }
      if (t.type === 'op' && t.value === '%') {
        next();
        value = { type: 'postfix', op: '%', argument: value, pos: t.pos };
        continue;
      }
      break;
    }
    return value;
  }

  function parseUnary() {
    const t = at();
    if (t.type === 'op' && t.value === '√') {
      // The radical extends over the following power: √9^2 reads √(9²).
      next();
      return { type: 'call', name: 'sqrt', args: [parsePower()], pos: t.pos };
    }
    if (t.type === 'op' && (t.value === '-' || t.value === '+')) {
      next();
      return { type: 'unary', op: t.value, argument: parseUnary(), pos: t.pos };
    }
    return parsePower();
  }

  function parseVariableName(token, what) {
    if (token.type !== 'ident') fail(`Expected ${what}, found '${token.value ?? token.type}'`, token);
    const word = token.value.toLowerCase();
    if (RESERVED_WORDS.has(word)) fail(`'${token.value}' is a reserved word`, token);
    if (FUNCTION_LOOKUP.has(word)) fail(`'${token.value}' is a function name — pick another ${what}`, token);
    if (CONSTANTS.includes(word) && word !== 'ans') fail(`'${token.value}' is a constant — pick another ${what}`, token);
    return token.value;
  }

  function parsePrimary() {
    const t = at();

    if (t.type === 'num') {
      next();
      return { type: 'num', value: t.value, pos: t.pos };
    }

    if (t.type === 'lparen') {
      next();
      const inner = parseExpression();
      if (at().type !== 'rparen') fail('Unbalanced parenthesis — expected )', at());
      next();
      return inner;
    }

    if (t.type === 'string') {
      if (!allowStrings) fail('Text is not allowed in a number expression', t);
      next();
      return { type: 'string', value: t.value, pos: t.pos };
    }

    if (t.type === 'ident') {
      next();
      const word = t.value.toLowerCase();

      // Special calculus forms: d(f, x) and ∫(f, x, a, b).
      if (word === 'd' && at().type === 'lparen') {
        next();
        const body = parseExpression();
        if (at().type !== 'comma') fail('d(f, x) needs a comma and the variable name', at());
        next();
        const varName = parseVariableName(at(), 'variable name');
        next();
        if (at().type !== 'rparen') fail('Unbalanced parenthesis — expected )', at());
        next();
        return { type: 'deriv', body, varName, pos: t.pos };
      }
      if (word === 'integral' && at().type === 'lparen') {
        next();
        const body = parseExpression();
        if (at().type !== 'comma') fail('∫(f, x, a, b) needs commas', at());
        next();
        const varName = parseVariableName(at(), 'variable name');
        next();
        if (at().type !== 'comma') fail('∫(f, x, a, b) needs four values', at());
        next();
        const from = parseExpression();
        if (at().type !== 'comma') fail('∫(f, x, a, b) needs four values', at());
        next();
        const to = parseExpression();
        if (at().type !== 'rparen') fail('Unbalanced parenthesis — expected )', at());
        next();
        return { type: 'integral', body, varName, from, to, pos: t.pos };
      }

      // Function names win over the reserved-word check so `mod(7, 3)` works
      // as a function while `7 mod 3` stays the operator (handled upstream).
      const canonical = FUNCTION_LOOKUP.get(word);
      if (canonical) {
        if (at().type !== 'lparen') fail(`${canonical} needs parentheses — try ${canonical}(…)`, t);
        next();
        const args = [];
        if (at().type !== 'rparen') {
          for (;;) {
            args.push(parseExpression());
            if (at().type === 'comma') {
              next();
              continue;
            }
            break;
          }
        }
        if (at().type !== 'rparen') fail('Unbalanced parenthesis — expected )', at());
        next();
        const [minArgs, maxArgs] = FUNCTIONS[canonical];
        if (args.length < minArgs || args.length > maxArgs) {
          fail(
            minArgs === maxArgs
              ? `${canonical} takes ${minArgs} value${minArgs === 1 ? '' : 's'}`
              : `${canonical} takes ${minArgs} to ${maxArgs} values`,
            t
          );
        }
        return { type: 'call', name: canonical, args, pos: t.pos };
      }

      if (RESERVED_WORDS.has(word)) fail(`Unexpected keyword '${t.value}'`, t);
      if (CONSTANTS.includes(word)) return { type: 'var', name: word, pos: t.pos };
      return { type: 'var', name: t.value, pos: t.pos };
    }

    if (t.type === 'rparen') return fail('Unexpected )', t);
    if (t.type === 'eof') return fail('The expression ends too early', t);
    return fail(`Unexpected '${t.value ?? t.type}'`, t);
  }

  const node = parseExpression();
  return { node, pos };
}

/** Parse a whole expression; anything left over is an error. */
export function parse(text, options = {}) {
  const tokens = tokenize(text, options);
  const { node, pos } = parseExpressionAt(tokens, 0, options);
  if (tokens[pos].type !== 'eof') {
    throw new ExpressionError(`Unexpected '${tokens[pos].value ?? tokens[pos].type}'`, tokens[pos].pos);
  }
  return node;
}

// --- evaluator ------------------------------------------------------------------------

const TRIG_SNAP = 1e-10;

function toRadians(value, angleMode) {
  return angleMode === 'deg' ? (value * Math.PI) / 180 : value;
}

function fromRadians(value, angleMode) {
  return angleMode === 'deg' ? (value * 180) / Math.PI : value;
}

function snapTrig(value) {
  return Math.abs(value) < TRIG_SNAP ? 0 : value;
}

function readVar(vars, name) {
  if (vars instanceof Map) return vars.has(name) ? vars.get(name) : undefined;
  if (vars && typeof vars === 'object') {
    return Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : undefined;
  }
  return undefined;
}

function childVars(vars, name, value) {
  if (vars instanceof Map) return new Map(vars).set(name, value);
  return { ...(vars ?? {}), [name]: value };
}

function requireNumber(value, node) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ExpressionError('Math error', node?.pos ?? null);
  }
  return value;
}

function bigFactorial(n) {
  let result = 1n;
  for (let k = 2n; k <= BigInt(n); k += 1n) result *= k;
  return result;
}

function factorialValue(input, node) {
  if (!Number.isInteger(input) || input < 0 || input > 170) {
    throw new ExpressionError('Factorial needs a whole number from 0 to 170', node?.pos ?? null);
  }
  let result = 1;
  for (let k = 2; k <= input; k += 1) result *= k;
  return result;
}

function tiMod(a, b) {
  if (b === 0) throw new ExpressionError('Modulo by zero');
  return a - b * Math.floor(a / b);
}

function requireInteger(input, name, node) {
  if (!Number.isInteger(input) || Math.abs(input) > 1e15) {
    throw new ExpressionError(`${name} needs whole numbers`, node?.pos ?? null);
  }
  return input;
}

/** Apply one function by canonical name. `ctx` = {angleMode}. */
function callFunction(name, args, ctx, node) {
  const [a, b] = args;
  const deg = ctx.angleMode !== 'rad';
  switch (name) {
    case 'sin':
      return snapTrig(Math.sin(toRadians(a, ctx.angleMode)));
    case 'cos':
      return snapTrig(Math.cos(toRadians(a, ctx.angleMode)));
    case 'tan': {
      const rad = toRadians(a, ctx.angleMode);
      const cos = Math.cos(rad);
      if (Math.abs(cos) < 1e-12) throw new ExpressionError('tan is undefined at this angle', node?.pos ?? null);
      return snapTrig(Math.sin(rad) / cos);
    }
    case 'asin':
      if (a < -1 || a > 1) throw new ExpressionError('asin needs −1 ≤ x ≤ 1', node?.pos ?? null);
      return fromRadians(Math.asin(a), ctx.angleMode);
    case 'acos':
      if (a < -1 || a > 1) throw new ExpressionError('acos needs −1 ≤ x ≤ 1', node?.pos ?? null);
      return fromRadians(Math.acos(a), ctx.angleMode);
    case 'atan':
      return fromRadians(Math.atan(a), ctx.angleMode);
    case 'atan2':
      return fromRadians(Math.atan2(a, b), ctx.angleMode);
    case 'sinh':
      return Math.sinh(a);
    case 'cosh':
      return Math.cosh(a);
    case 'tanh':
      return Math.tanh(a);
    case 'ln':
      if (a <= 0) throw new ExpressionError('ln needs x > 0', node?.pos ?? null);
      return Math.log(a);
    case 'log':
      if (a <= 0) throw new ExpressionError('log needs x > 0', node?.pos ?? null);
      return Math.log10(a);
    case 'logBase':
      if (a <= 0 || a === 1) throw new ExpressionError('logBase needs a base > 0 that is not 1', node?.pos ?? null);
      if (b <= 0) throw new ExpressionError('logBase needs x > 0', node?.pos ?? null);
      return Math.log(b) / Math.log(a);
    case 'exp':
      return Math.exp(a);
    case 'sqrt':
      if (a < 0) throw new ExpressionError('√ of a negative number', node?.pos ?? null);
      return Math.sqrt(a);
    case 'cbrt':
      return Math.cbrt(a);
    case 'abs':
      return Math.abs(a);
    case 'sign':
      return Math.sign(a);
    case 'int':
    case 'floor':
      return Math.floor(a);
    case 'ceil':
      return Math.ceil(a);
    case 'round':
      return Math.sign(a) * Math.floor(Math.abs(a) + 0.5);
    case 'min':
      return Math.min(...args);
    case 'max':
      return Math.max(...args);
    case 'mod':
      return tiMod(a, b);
    case 'gcd': {
      let x = Math.abs(requireInteger(a, 'gcd', node));
      let y = Math.abs(requireInteger(b, 'gcd', node));
      while (y !== 0) [x, y] = [y, x % y];
      return x;
    }
    case 'lcm': {
      const x = Math.abs(requireInteger(a, 'lcm', node));
      const y = Math.abs(requireInteger(b, 'lcm', node));
      if (x === 0 || y === 0) return 0;
      let p = x;
      let q = y;
      while (q !== 0) [p, q] = [q, p % q];
      return (x / p) * y;
    }
    case 'nPr':
    case 'nCr': {
      const n = requireInteger(a, name, node);
      const r = requireInteger(b, name, node);
      if (n < 0 || r < 0 || r > n || n > 1000) {
        throw new ExpressionError(`${name} needs whole numbers with 0 ≤ r ≤ n ≤ 1000`, node?.pos ?? null);
      }
      const value =
        name === 'nPr'
          ? Number(bigFactorial(n) / bigFactorial(n - r))
          : Number(bigFactorial(n) / (bigFactorial(r) * bigFactorial(n - r)));
      if (!Number.isFinite(value)) throw new ExpressionError('Overflow', node?.pos ?? null);
      return value;
    }
    case 'factorial':
      return factorialValue(a, node);
    case 'deg':
      return (a * 180) / Math.PI;
    case 'rad':
      return (a * Math.PI) / 180;
    default:
      throw new ExpressionError(`Unknown function: ${name}`, node?.pos ?? null);
  }
}

function checkFinite(value, node) {
  if (Number.isNaN(value)) throw new ExpressionError('Math error', node?.pos ?? null);
  if (!Number.isFinite(value)) throw new ExpressionError('Overflow', node?.pos ?? null);
  return value;
}

/**
 * Evaluate a parsed node. `env` is `{vars, angleMode}` where `vars` maps names
 * to numbers (a plain object or a Map) and `angleMode` is 'deg' | 'rad'.
 */
export function evaluate(node, env = {}) {
  const vars = env.vars ?? {};
  const angleMode = env.angleMode === 'rad' ? 'rad' : 'deg';

  switch (node.type) {
    case 'num':
      return node.value;

    case 'var': {
      if (node.name === 'pi') return Math.PI;
      if (node.name === 'e') return Math.E;
      const value = readVar(vars, node.name);
      if (value === undefined) {
        throw new ExpressionError(`Undefined variable: ${node.name}`, node.pos);
      }
      return requireNumber(value, node);
    }

    case 'unary': {
      const value = evaluate(node.argument, env);
      if (node.op === '-') return -value;
      if (node.op === '+') return value;
      return value === 0 ? 1 : 0; // not
    }

    case 'binary': {
      const left = evaluate(node.left, env);
      const right = evaluate(node.right, env);
      switch (node.op) {
        case '+':
          return checkFinite(left + right, node);
        case '-':
          return checkFinite(left - right, node);
        case '*':
          return checkFinite(left * right, node);
        case '/':
          if (right === 0) throw new ExpressionError('Division by zero', node.pos);
          return checkFinite(left / right, node);
        case '^': {
          const value = left ** right;
          return checkFinite(value, node);
        }
        case 'mod':
          return checkFinite(tiMod(left, right), node);
        default:
          throw new ExpressionError(`Unknown operator '${node.op}'`, node.pos);
      }
    }

    case 'compare': {
      const left = evaluate(node.left, env);
      const right = evaluate(node.right, env);
      switch (node.op) {
        case '=':
          return left === right ? 1 : 0;
        case '<':
          return left < right ? 1 : 0;
        case '>':
          return left > right ? 1 : 0;
        case '<=':
          return left <= right ? 1 : 0;
        case '>=':
          return left >= right ? 1 : 0;
        case '!=':
          return left !== right ? 1 : 0;
        default:
          throw new ExpressionError(`Unknown comparison '${node.op}'`, node.pos);
      }
    }

    case 'logic': {
      // and/or short-circuit like TI: `x ≠ 0 and 1/x > 2` is safe at x = 0.
      if (node.op === 'and') {
        const left = evaluate(node.left, env);
        if (left === 0) return 0;
        return evaluate(node.right, env) !== 0 ? 1 : 0;
      }
      if (node.op === 'or') {
        const left = evaluate(node.left, env);
        if (left !== 0) return 1;
        return evaluate(node.right, env) !== 0 ? 1 : 0;
      }
      const left = evaluate(node.left, env) !== 0;
      const right = evaluate(node.right, env) !== 0;
      return left !== right ? 1 : 0; // xor
    }

    case 'postfix': {
      const value = evaluate(node.argument, env);
      if (node.op === '!') return factorialValue(value, node);
      return value / 100; // %
    }

    case 'call': {
      const args = node.args.map((arg) => evaluate(arg, env));
      return checkFinite(callFunction(node.name, args, { angleMode }, node), node);
    }

    case 'deriv': {
      // Central difference: f'(x) ≈ (f(x+h) − f(x−h)) / 2h.
      const raw = readVar(vars, node.varName);
      if (raw === undefined) throw new ExpressionError(`Undefined variable: ${node.varName}`, node.pos);
      const x0 = requireNumber(raw, node);
      const h = 1e-5 * Math.max(1, Math.abs(x0));
      const envAt = (x) => evaluate(node.body, { vars: childVars(vars, node.varName, x), angleMode });
      return checkFinite((envAt(x0 + h) - envAt(x0 - h)) / (2 * h), node);
    }

    case 'integral': {
      // Simpson's rule with 200 subintervals — plenty for school functions.
      const a = evaluate(node.from, env);
      const b = evaluate(node.to, env);
      if (a === b) return 0;
      const n = 200;
      const h = (b - a) / n;
      const envAt = (x) => evaluate(node.body, { vars: childVars(vars, node.varName, x), angleMode });
      let sum = envAt(a) + envAt(b);
      for (let k = 1; k < n; k += 1) {
        sum += envAt(a + k * h) * (k % 2 === 1 ? 4 : 2);
      }
      return checkFinite((sum * h) / 3, node);
    }

    case 'string':
      throw new ExpressionError('Text is not allowed in a number expression', node.pos);

    default:
      throw new ExpressionError(`Cannot evaluate '${node.type}'`);
  }
}

/** Parse + evaluate in one step. Throws ExpressionError on any problem. */
export function evaluateExpression(text, options = {}) {
  const ast = parse(text, options);
  return evaluate(ast, options);
}

export { formatNumber };
export default evaluateExpression;