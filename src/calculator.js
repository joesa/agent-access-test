/**
 * OrbitCalc engine — the arithmetic brain, with no DOM or three.js anywhere.
 *
 * It is a small state machine that behaves like a classic handheld calculator:
 * binary operators run with *immediate execution* (left to right, no operator
 * precedence), unary scientific functions apply straight to the displayed
 * value, and a single memory slot plus a DEG/RAD mode ride along. Everything is
 * pure and synchronous so the whole rule set can be proven with `node --test`
 * without a browser.
 *
 * The UI layer (3D scene, HTML keypad, keyboard) feeds it key ids from
 * `keys.js` and reads back a plain snapshot via `getState()`.
 */

import { KEY_LAYOUT } from './keys.js';

/** Keys this engine understands. Anything else is ignored on purpose. */
const VALID_KEYS = new Set(KEY_LAYOUT.map((entry) => entry.key));
const DIGIT_KEYS = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
const OPERATORS = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => a / b };
const OPERATOR_SYMBOLS = { '+': '+', '-': '−', '*': '×', '/': '÷' };

const MAX_INPUT_DIGITS = 15; // hard cap on typed digits before the engine stops accepting more
const TRIG_SNAP = 1e-10; // results below this (from trig) are snapped to zero, e.g. sin(180°)

/** Round away binary floating-point noise and format for a fixed-width display. */
export function formatNumber(value) {
  if (!Number.isFinite(value)) return 'Error';
  if (value === 0) return '0';

  const abs = Math.abs(value);
  if (abs >= 1e12 || abs < 1e-9) {
    // Exponential notation for very large / very small magnitudes.
    let text = value.toExponential(6);
    // Trim trailing zeros in the mantissa: "1.500000e+12" -> "1.5e+12".
    text = text.replace(/(\.\d*?)0+e/, '$1e').replace(/\.e/, 'e');
    return text;
  }

  // Fixed notation with enough decimals to be exact, then strip trailing zeros.
  let text = value.toFixed(10);
  if (text.includes('.')) text = text.replace(/0+$/, '').replace(/\.$/, '');
  // Guard against a rounding artifact pushing us into exponential territory.
  if (text === '' || text === '-') text = '0';
  return text;
}

function toRadians(value, angleMode) {
  return angleMode === 'deg' ? (value * Math.PI) / 180 : value;
}

export class Calculator {
  constructor() {
    /**
     * Optional listener, called with `{type:'computed', expression, result}`
     * when a calculation completes and `{type:'error', message}` when the
     * engine hits a domain error. The UI uses it for the history tape.
     */
    this.onEvent = null;
    this.reset();
  }

  /** Return to a clean slate: calculation, memory and angle mode all reset. */
  reset() {
    this.#clearCalculation();
    this.memory = 0;
    this.angleMode = 'deg';
  }

  /**
   * Clear the current calculation only. Memory and the angle mode survive —
   * they are settings, and memory has its own MC key, the way a physical
   * calculator behaves.
   */
  #clearCalculation() {
    this.display = '0';
    this.expression = '';
    this.error = null;
    this.accumulator = null;
    this.pendingOp = null;
    this.lastOp = null;
    this.lastOperand = null;
    this.freshEntry = true;
    this.repeatReady = false;
  }

  /** A plain, renderable snapshot of the current state. */
  getState() {
    return {
      display: this.display,
      expression: this.expression,
      memory: this.memory,
      angleMode: this.angleMode,
      error: this.error,
      memoryActive: this.memory !== 0,
      pendingOp: this.pendingOp
    };
  }

  /** True when the key id is one this engine handles. */
  static handles(key) {
    return VALID_KEYS.has(key);
  }

  /**
   * Apply a key id (as used by keys.js) to the calculator.
   * Returns true if the key changed anything, false if it was ignored.
   */
  press(key) {
    if (!VALID_KEYS.has(key)) return false;
    // A repeated '=' is only valid on the keypress immediately after '=';
    // anything else starts fresh input and disarms it.
    if (key !== '=') this.repeatReady = false;

    if (DIGIT_KEYS.has(key)) return this.#inputDigit(key);

    switch (key) {
      case '.':
        return this.#inputDecimal();
      case '+':
      case '-':
      case '*':
      case '/':
        return this.#inputOperator(key);
      case '=':
        return this.#equals();
      case 'clear':
        this.#clearCalculation();
        return true;
      case 'backspace':
        return this.#backspace();
      case 'negate':
        return this.#negate();
      case 'percent':
        return this.#percent();
      case 'memory-clear':
        this.memory = 0;
        return true;
      case 'memory-recall':
        return this.#memoryRecall();
      case 'memory-add':
        return this.#memoryAdjust(1);
      case 'memory-sub':
        return this.#memoryAdjust(-1);
      case 'sin':
      case 'cos':
      case 'tan':
      case 'ln':
      case 'log':
      case 'sqrt':
      case 'sqr':
      case 'recip':
      case 'fact':
      case 'pi':
      case 'e':
        return this.#unary(key);
      default:
        return false;
    }
  }

  /** Flip between degrees and radians. Not a keypad key; toggled from the UI. */
  toggleAngleMode() {
    this.angleMode = this.angleMode === 'deg' ? 'rad' : 'deg';
    return true;
  }

  /**
   * Load an external value — a history entry, for example — into the display
   * as the current operand. Returns false for anything non-numeric.
   */
  insertValue(text) {
    const value = Number(text);
    if (text === '' || !Number.isFinite(value)) return false;
    this.error = null;
    this.display = formatNumber(value);
    this.freshEntry = false; // it counts as a typed operand now
    if (this.pendingOp === null) this.expression = '';
    return true;
  }

  // --- internal helpers ---------------------------------------------------

  #emit(event) {
    if (typeof this.onEvent === 'function') this.onEvent(event);
  }

  #currentValue() {
    const value = Number(this.display);
    return Number.isFinite(value) ? value : 0;
  }

  #setError(message) {
    this.error = message;
    this.display = 'Error';
    this.expression = '';
    this.accumulator = null;
    this.pendingOp = null;
    this.lastOp = null;
    this.lastOperand = null;
    this.freshEntry = true;
    this.#emit({ type: 'error', message });
  }

  #clearErrorIfAny() {
    if (this.error !== null) {
      this.error = null;
      this.display = '0';
      this.freshEntry = true;
    }
  }

  #countDigits(text) {
    let count = 0;
    for (const ch of text) if (ch >= '0' && ch <= '9') count += 1;
    return count;
  }

  #inputDigit(digit) {
    this.#clearErrorIfAny();

    if (this.freshEntry) {
      this.display = digit;
      this.freshEntry = false;
      this.expression = this.pendingOp ? this.expression : '';
      return true;
    }

    if (this.display === '0') {
      this.display = digit;
      return true;
    }

    if (this.#countDigits(this.display) >= MAX_INPUT_DIGITS) return false;
    this.display += digit;
    return true;
  }

  #inputDecimal() {
    this.#clearErrorIfAny();
    if (this.freshEntry) {
      this.display = '0.';
      this.freshEntry = false;
      return true;
    }
    if (this.display.includes('.')) return false;
    this.display += '.';
    return true;
  }

  #backspace() {
    if (this.error !== null) return false;
    if (this.freshEntry) return false; // nothing typed in this entry yet

    let text = this.display.slice(0, -1);
    if (text === '' || text === '-' || text === '-.') text = '0';
    this.display = text;
    return true;
  }

  #negate() {
    if (this.error !== null) return false;
    const value = this.#currentValue();
    if (value === 0) return true;
    this.display = formatNumber(-value);
    return true;
  }

  #inputOperator(op) {
    if (this.error !== null) return false;

    const current = this.#currentValue();

    if (this.pendingOp !== null && !this.freshEntry) {
      // Chain: evaluate the pending operation first (immediate execution).
      const result = this.#compute(this.accumulator, this.pendingOp, current);
      if (!result.ok) {
        this.#setError(result.error);
        return true;
      }
      this.accumulator = result.value;
      this.display = formatNumber(result.value);
    } else if (this.pendingOp === null) {
      this.accumulator = current;
    }
    // If pendingOp is set and freshEntry, the user just swapped the operator.

    this.pendingOp = op;
    this.lastOp = null;
    this.lastOperand = null;
    this.freshEntry = true;
    this.expression = `${formatNumber(this.accumulator)} ${OPERATOR_SYMBOLS[op]}`;
    return true;
  }

  #compute(a, op, b) {
    if (op === '/' && b === 0) return { ok: false, error: 'Division by zero' };
    const value = OPERATORS[op](a, b);
    if (!Number.isFinite(value)) return { ok: false, error: 'Overflow' };
    return { ok: true, value };
  }

  #equals() {
    if (this.error !== null) return false;

    if (this.pendingOp !== null) {
      const b = this.#currentValue();
      const result = this.#compute(this.accumulator, this.pendingOp, b);
      if (!result.ok) {
        this.#setError(result.error);
        return true;
      }
      this.expression = `${formatNumber(this.accumulator)} ${OPERATOR_SYMBOLS[this.pendingOp]} ${formatNumber(b)} =`;
      this.display = formatNumber(result.value);
      this.lastOp = this.pendingOp;
      this.lastOperand = b;
      this.pendingOp = null;
      this.accumulator = null;
      this.freshEntry = true;
      this.repeatReady = true;
      this.#emit({ type: 'computed', expression: this.expression, result: this.display });
      return true;
    }

    // Repeated '=': apply the last operation to the current display again.
    if (this.repeatReady && this.lastOp !== null) {
      const a = this.#currentValue();
      const result = this.#compute(a, this.lastOp, this.lastOperand);
      if (!result.ok) {
        this.#setError(result.error);
        return true;
      }
      this.expression = `${formatNumber(a)} ${OPERATOR_SYMBOLS[this.lastOp]} ${formatNumber(this.lastOperand)} =`;
      this.display = formatNumber(result.value);
      this.freshEntry = true;
      this.repeatReady = true;
      this.#emit({ type: 'computed', expression: this.expression, result: this.display });
      return true;
    }

    return false;
  }

  #percent() {
    if (this.error !== null) return false;
    const current = this.#currentValue();
    let value;

    if (this.pendingOp === '+' || this.pendingOp === '-') {
      // 200 + 10% -> 200 + 20
      value = (this.accumulator * current) / 100;
    } else if (this.pendingOp === '*' || this.pendingOp === '/') {
      // 200 × 10% -> 200 × 0.1
      value = current / 100;
    } else {
      value = current / 100;
    }

    this.display = formatNumber(value);
    this.freshEntry = false;
    return true;
  }

  #memoryAdjust(sign) {
    if (this.error !== null) return false;
    const next = this.memory + sign * this.#currentValue();
    if (!Number.isFinite(next)) {
      this.#setError('Overflow');
      return true;
    }
    this.memory = next;
    this.freshEntry = true; // the entry is stored; the next digit starts fresh
    return true;
  }

  #memoryRecall() {
    if (this.error !== null) return false;
    this.display = formatNumber(this.memory);
    this.freshEntry = true;
    return true;
  }

  #unary(fn) {
    if (this.error !== null) return false;
    const input = this.#currentValue();
    let result;
    let label;

    switch (fn) {
      case 'sin':
      case 'cos':
      case 'tan': {
        const rad = toRadians(input, this.angleMode);
        if (fn === 'tan') {
          const cos = Math.cos(rad);
          if (Math.abs(cos) < TRIG_SNAP) {
            this.#setError('Math error');
            return true;
          }
          result = Math.sin(rad) / cos;
        } else {
          result = Math[fn](rad);
        }
        if (Math.abs(result) < TRIG_SNAP) result = 0; // sin(180°) and friends read as 0
        label = `${fn}(`;
        break;
      }
      case 'ln':
        if (input <= 0) {
          this.#setError('Math error');
          return true;
        }
        result = Math.log(input);
        label = 'ln(';
        break;
      case 'log':
        if (input <= 0) {
          this.#setError('Math error');
          return true;
        }
        result = Math.log10(input);
        label = 'log(';
        break;
      case 'sqrt':
        if (input < 0) {
          this.#setError('Math error');
          return true;
        }
        result = Math.sqrt(input);
        label = '√(';
        break;
      case 'sqr':
        result = input * input;
        label = 'sqr(';
        break;
      case 'recip':
        if (input === 0) {
          this.#setError('Division by zero');
          return true;
        }
        result = 1 / input;
        label = '1/(';
        break;
      case 'fact': {
        if (!Number.isInteger(input) || input < 0 || input > 170) {
          this.#setError('Math error');
          return true;
        }
        result = 1;
        for (let i = 2; i <= input; i += 1) result *= i;
        label = '(';
        break;
      }
      case 'pi':
        result = Math.PI;
        label = 'π';
        break;
      case 'e':
        result = Math.E;
        label = 'e';
        break;
      default:
        return false;
    }

    if (!Number.isFinite(result)) {
      this.#setError('Overflow');
      return true;
    }

    if (fn === 'pi' || fn === 'e') {
      this.expression = label; // just the constant symbol
    } else if (fn === 'fact') {
      this.expression = `(${formatNumber(input)})!`;
    } else {
      this.expression = `${label}${formatNumber(input)})`;
    }
    this.display = formatNumber(result);
    this.freshEntry = true;
    return true;
  }
}

export default Calculator;