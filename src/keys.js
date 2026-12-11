/**
 * The single source of truth for OrbitCalc's 35 keys.
 *
 * The 3D scene builds its buttons from this list, the HTML keypad mirrors it,
 * and the engine dispatches on these ids, so all three surfaces stay in sync.
 * Rows run top to bottom, five keys per row. `label` is what is drawn on the
 * cap; `aria` is the spoken name for screen readers (falls back to `label`).
 */

export const KEY_LAYOUT = [
  { key: 'memory-clear', label: 'MC', category: 'memory', aria: 'Memory clear' },
  { key: 'memory-recall', label: 'MR', category: 'memory', aria: 'Memory recall' },
  { key: 'memory-sub', label: 'M−', category: 'memory', aria: 'Memory minus' },
  { key: 'memory-add', label: 'M+', category: 'memory', aria: 'Memory plus' },
  { key: 'clear', label: 'C', category: 'control', aria: 'Clear' },

  { key: 'sin', label: 'sin', category: 'function', aria: 'Sine' },
  { key: 'cos', label: 'cos', category: 'function', aria: 'Cosine' },
  { key: 'tan', label: 'tan', category: 'function', aria: 'Tangent' },
  { key: 'pi', label: 'π', category: 'function', aria: 'Pi' },
  { key: 'e', label: 'e', category: 'function', aria: 'Euler’s number' },

  { key: 'ln', label: 'ln', category: 'function', aria: 'Natural logarithm' },
  { key: 'log', label: 'log', category: 'function', aria: 'Logarithm base 10' },
  { key: 'sqrt', label: '√', category: 'function', aria: 'Square root' },
  { key: 'sqr', label: 'x²', category: 'function', aria: 'Square' },
  { key: 'recip', label: '1/x', category: 'function', aria: 'Reciprocal' },

  { key: '7', label: '7', category: 'digit' },
  { key: '8', label: '8', category: 'digit' },
  { key: '9', label: '9', category: 'digit' },
  { key: '/', label: '÷', category: 'operator', aria: 'Divide' },
  { key: 'backspace', label: '⌫', category: 'control', aria: 'Backspace' },

  { key: '4', label: '4', category: 'digit' },
  { key: '5', label: '5', category: 'digit' },
  { key: '6', label: '6', category: 'digit' },
  { key: '*', label: '×', category: 'operator', aria: 'Multiply' },
  { key: 'fact', label: 'x!', category: 'function', aria: 'Factorial' },

  { key: '1', label: '1', category: 'digit' },
  { key: '2', label: '2', category: 'digit' },
  { key: '3', label: '3', category: 'digit' },
  { key: '-', label: '−', category: 'operator', aria: 'Minus' },
  { key: 'percent', label: '%', category: 'function', aria: 'Percent' },

  { key: '0', label: '0', category: 'digit' },
  { key: '.', label: '.', category: 'digit', aria: 'Decimal point' },
  { key: '+', label: '+', category: 'operator', aria: 'Plus' },
  { key: 'negate', label: '±', category: 'function', aria: 'Change sign' },
  { key: '=', label: '=', category: 'equals', aria: 'Equals' }
];

export const KEY_CATEGORIES = ['digit', 'operator', 'function', 'memory', 'control', 'equals'];