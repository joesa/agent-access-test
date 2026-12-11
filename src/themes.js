/**
 * Theme definitions for OrbitCalc.
 *
 * Each theme is a flat map of colors that drives two things at once: the 3D
 * materials in the scene (shell, key caps per category, LCD screen) and the
 * page chrome (CSS custom properties). Colors are plain `#rrggbb` strings so
 * the same value feeds a three.js `Color` and a CSS variable with no conversion.
 *
 * Pure data, so tests can assert the shape and the UI can cycle through themes.
 */

export const THEME_IDS = ['graphite', 'ivory', 'ocean', 'coral'];

export const THEMES = {
  graphite: {
    id: 'graphite',
    name: 'Graphite',
    pageFrom: '#20242e',
    pageTo: '#0c0e13',
    body: '#2a2f3a',
    bodyEdge: '#171a21',
    keyDigit: '#3a4150',
    keyFunction: '#2c313d',
    keyOperator: '#e0873c',
    keyEquals: '#3fa7a5',
    keyMemory: '#39404e',
    keyControl: '#4a3540',
    keyLabel: '#eef1f6',
    keyLabelSoft: '#aeb6c4',
    screen: '#0e1418',
    screenText: '#8df0e0',
    screenDim: '#5c7a76',
    screenIndicator: '#e0873c',
    accent: '#e0873c',
    panel: 'rgba(18, 21, 28, 0.86)',
    text: '#e9ecf3',
    textSoft: '#9aa3b2'
  },

  ivory: {
    id: 'ivory',
    name: 'Ivory',
    pageFrom: '#efe7d6',
    pageTo: '#cbbfa6',
    body: '#f3ecdc',
    bodyEdge: '#c9bda3',
    keyDigit: '#fbf7ee',
    keyFunction: '#e7ddc8',
    keyOperator: '#c0562f',
    keyEquals: '#2f7d63',
    keyMemory: '#ded3ba',
    keyControl: '#d8c3b0',
    keyLabel: '#33302a',
    keyLabelSoft: '#6b6455',
    screen: '#cdd3c4',
    screenText: '#20261c',
    screenDim: '#5c6455',
    screenIndicator: '#c0562f',
    accent: '#c0562f',
    panel: 'rgba(247, 241, 228, 0.9)',
    text: '#33302a',
    textSoft: '#6b6455'
  },

  ocean: {
    id: 'ocean',
    name: 'Ocean',
    pageFrom: '#123047',
    pageTo: '#06131f',
    body: '#173c56',
    bodyEdge: '#0a1e2d',
    keyDigit: '#1f4d6b',
    keyFunction: '#173c56',
    keyOperator: '#4fc3f7',
    keyEquals: '#37d0a0',
    keyMemory: '#1b4560',
    keyControl: '#274a63',
    keyLabel: '#eaf6ff',
    keyLabelSoft: '#a9c6d8',
    screen: '#061219',
    screenText: '#6fe3ff',
    screenDim: '#3d6274',
    screenIndicator: '#4fc3f7',
    accent: '#4fc3f7',
    panel: 'rgba(9, 26, 39, 0.86)',
    text: '#eaf6ff',
    textSoft: '#9dbdd0'
  },

  coral: {
    id: 'coral',
    name: 'Coral',
    pageFrom: '#3a1524',
    pageTo: '#160a11',
    body: '#4a1c2c',
    bodyEdge: '#2a0f19',
    keyDigit: '#5f2438',
    keyFunction: '#4a1c2c',
    keyOperator: '#ff8a5c',
    keyEquals: '#ffd166',
    keyMemory: '#552033',
    keyControl: '#6b2b3f',
    keyLabel: '#fff0ea',
    keyLabelSoft: '#e6b3a6',
    screen: '#1a0a10',
    screenText: '#ffb3a0',
    screenDim: '#7a4a52',
    screenIndicator: '#ffd166',
    accent: '#ff8a5c',
    panel: 'rgba(30, 12, 20, 0.86)',
    text: '#fff0ea',
    textSoft: '#d9a99e'
  }
};

/** The color a given key category uses in a theme. */
export function keyColor(theme, category) {
  const map = {
    digit: theme.keyDigit,
    operator: theme.keyOperator,
    function: theme.keyFunction,
    memory: theme.keyMemory,
    control: theme.keyControl,
    equals: theme.keyEquals
  };
  return map[category] ?? theme.keyFunction;
}

export function themeById(id) {
  return THEMES[id] ?? THEMES.graphite;
}

export function nextThemeId(id) {
  const index = THEME_IDS.indexOf(id);
  return THEME_IDS[(index + 1) % THEME_IDS.length];
}

export default THEMES;