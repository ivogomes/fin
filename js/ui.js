// Building blocks shared by every page: making elements (h), form controls, icons, preferences,
// money and number formatting, category names and colours, and the page's fixed elements.

import { categoryIcon, categoryPath, formatMoney, newId, sortedCategories } from './model.js';
import { state } from './app.js';
import { selected } from './transactions.js';

export const side = document.getElementById('side');
export const main = document.getElementById('app');
export const dialog = document.getElementById('account-dialog');
export const txDialog = document.getElementById('tx-dialog');
export const status = document.getElementById('status');
// ── helpers ──────────────────────────────────────────────────────────────────

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}

export function readPref(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
export function writePref(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* per-viewer convenience only */ }
}

// Phone layout (the same width as the CSS's): bottom tab bar, Accounts as a page of its own.
export const isPhone = () => matchMedia('(max-width: 52rem)').matches;
export const say = (msg) => { status.textContent = ''; setTimeout(() => { status.textContent = msg; }, 30); };
export const category = (id) => state.categories.find((c) => c.id === id);
// A category as shown everywhere: "Parent / Child" for children.
export const catLabel = (id) => { const c = category(id); return c ? categoryPath(c, state.categories) : ''; };
// Category ids in alphabetical order of their labels, for showing. Only for showing: the stored order
// counts (Insights put a transaction under its first category).
export const byCatLabel = (ids) => [...ids].sort((a, b) => catLabel(a).localeCompare(catLabel(b)));
// Options for a category <select>: parents followed by their children.
// A colour group (0–7) per top-level category, so a family's chips share a colour. Colours go round
// in alphabetical order of the top-level categories, so neighbours in the list never share one.
export function hueOf(id) {
  const c = category(id);
  const top = c?.parentId ? category(c.parentId) ?? c : c;
  if (!top) return '0';
  if (!hueOrder) {
    hueOrder = new Map(state.categories.filter((x) => !x.parentId)
      .sort((x, y) => x.name.localeCompare(y.name)).map((x, i) => [x.id, String(i % 8)]));
  }
  return hueOrder.get(top.id) ?? '0';
}
export let hueOrder = null; // reset on every render, like iouByTx
export const catOptions = () => sortedCategories(state.categories).map((c) => [c.id, categoryPath(c, state.categories)]);
// Hide amounts (to show the app to someone): every amount and quantity is drawn as dots. The dots
// stand in for a fixed number, so their length says nothing about the real one; signs, colours and
// percentages stay. Remembered per browser.
export let hideAmounts = readPref('finance:hide-amounts', false);
export const MASK_MINOR = 123456;
export const masked = (text) => text.replace(/\d/g, '•');
// How numbers look (Settings → Display): the browser's own way, or a chosen style. Per browser.
export const NUMBER_FORMATS = {
  '': { label: 'Automatic (your browser’s language)', locale: undefined },
  dot: { label: '1,000.00', locale: 'en-GB' },
  comma: { label: '1.000,00', locale: 'de-DE' },
  space: { label: '1 000,00', locale: 'fr-FR' },
};
export let numberFormat = NUMBER_FORMATS[readPref('finance:number-format', '')] ? readPref('finance:number-format', '') : '';
export const numLocale = () => NUMBER_FORMATS[numberFormat].locale;
// A plain number with `digits` decimals (percentages, rates), in the chosen style.
export const num = (x, digits = 1) => new Intl.NumberFormat(numLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(x);
export const money = (minor, cur) => (hideAmounts ? masked(formatMoney(minor < 0 ? -MASK_MINOR : MASK_MINOR, cur, numLocale())) : formatMoney(minor, cur, numLocale()));
export const signed = (minor, cur) =>
  new Intl.NumberFormat(numLocale(), { style: 'currency', currency: cur, signDisplay: 'exceptZero' })
    .format((hideAmounts ? Math.sign(minor) * MASK_MINOR : minor) / 100).replace(/\d/g, (d) => (hideAmounts ? '•' : d));
export const shownQty = (n) => (hideAmounts ? '•••' : new Intl.NumberFormat(numLocale(), { maximumFractionDigits: 8 }).format(n));
export const tone = (minor) => (minor > 0 ? 'fin-pos' : minor < 0 ? 'fin-neg' : '');
// A small flag for a currency (EUR, USD), drawn inline so it looks the same everywhere (Windows
// shows flag emoji as letters). Decoration: the currency is always written next to it.
const FLAG_NS = 'http://www.w3.org/2000/svg';
const flagEl = (tag, attrs) => {
  const e = document.createElementNS(FLAG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
export function flag(currency) {
  const svg = flagEl('svg', { viewBox: '0 0 18 12', class: 'fin-flag', 'aria-hidden': 'true', focusable: 'false' });
  if (currency === 'EUR') {
    svg.append(flagEl('rect', { width: 18, height: 12, fill: '#003399' }));
    // Twelve gold stars in a circle (dots at this size).
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * 2 * Math.PI;
      svg.append(flagEl('circle', { cx: (9 + 3.6 * Math.sin(a)).toFixed(2), cy: (6 - 3.6 * Math.cos(a)).toFixed(2), r: 0.62, fill: '#FFCC00' }));
    }
  } else if (currency === 'USD') {
    svg.append(flagEl('rect', { width: 18, height: 12, fill: '#FFFFFF' }));
    // Thirteen stripes, red first, and the blue canton over the top seven.
    for (let i = 0; i < 13; i += 2) svg.append(flagEl('rect', { y: ((i * 12) / 13).toFixed(3), width: 18, height: (12 / 13).toFixed(3), fill: '#B22234' }));
    svg.append(flagEl('rect', { width: 7.2, height: ((7 * 12) / 13).toFixed(3), fill: '#3C3B6E' }));
  } else return null;
  return svg;
}
export const latestRate = (cur) => (cur === 'EUR' ? 1 : state.rates[`${cur}:latest`]?.rate ?? null);

export const thisYear = new Date().getFullYear();
export const shortDate = (iso) => {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString(undefined, d.getFullYear() === thisYear
    ? { day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
};
// The same, always with its year (shortDate leaves this year's out; adding it by hand doubled it).
export const fullDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export function field(label, control, hint) {
  const id = `f-${newId().slice(0, 8)}`;
  control.id = id;
  return h('div', { class: 'fin-field' },
    h('label', { for: id }, label), control, hint && h('p', { class: 'fin-hint' }, hint));
}

export const input = (attrs) => h('input', { class: 'fin-input', ...attrs });
export const select = (options, value, attrs = {}) =>
  h('select', { class: 'fin-input', ...attrs },
    options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));
export const button = (label, onclick, kind = 'secondary', attrs = {}) =>
  h('button', { type: 'button', class: `fin-btn ${kind === 'primary' ? 'btn-primary' : kind}`, onclick, ...attrs }, label);

// A transaction's type as a segmented switch (a radio group): one Tab stop, ←/→ move and pick, like
// native radios. `compact` shows only the symbols (the quick-entry grid), with the names as labels
// and tooltips. `value` reads and sets the picked type.
export const TX_TYPES = { expense: ['−', 'Expense'], income: ['+', 'Income'], refund: ['↩', 'Refund'], dividend: ['%', 'Dividend'], transfer: ['⇄', 'Transfer'] };
export function typeSwitch(kinds, value, { label = 'Transaction type', compact = false, onChange } = {}) {
  let current = value;
  const show = () => btns.forEach((b, i) => {
    b.setAttribute('aria-checked', String(kinds[i] === current));
    b.tabIndex = kinds[i] === current ? 0 : -1;
  });
  const pick = (k, focus) => {
    if (focus) btns[kinds.indexOf(k)].focus();
    if (k === current) return;
    current = k;
    show();
    onChange?.(k);
  };
  const btns = kinds.map((k) => h('button', {
    type: 'button', role: 'radio', class: 'fin-seg-btn', 'data-kind': k,
    title: compact ? TX_TYPES[k][1] : null, 'aria-label': compact ? TX_TYPES[k][1] : null,
    onclick: () => pick(k, true),
  }, h('span', { class: 'fin-seg-icon', 'aria-hidden': 'true' }, TX_TYPES[k][0]), !compact && TX_TYPES[k][1]));
  const el = h('div', {
    class: `fin-seg fin-seg--type${compact ? ' fin-seg--compact' : ''}`, role: 'radiogroup', 'aria-label': label,
    onkeydown: (ev) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key];
      if (!step) return;
      ev.preventDefault();
      pick(kinds[(kinds.indexOf(current) + step + kinds.length) % kinds.length], true);
    },
  }, btns);
  show();
  return { el, get value() { return current; }, set value(k) { current = k; show(); } };
}

// Line icons (24px grid, drawn with the text colour) for compact row actions.
export const ICONS = {
  edit: ['M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3Z', 'M13.5 6.5l3 3'],
  trash: ['M4 7h16', 'M9.5 7V4.5h5V7', 'M6.5 7l1 12.5h9l1-12.5', 'M10 11v5M14 11v5'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  plus: ['M12 5v14M5 12h14'],
  // A menu of more actions: three dots.
  dots: ['M5.5 12h.01', 'M12 12h.01', 'M18.5 12h.01'],
  refund: ['M9 14 4 9l5-5', 'M4 9h10.5a5.5 5.5 0 0 1 0 11H11'],
  // Alerts: a payment that's due, a balance that runs low
  clock: ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z', 'M12 7.5V12l3 2'],
  warn: ['M12 4 2.8 19.5h18.4Z', 'M12 10v4.5', 'M12 17.2h.01'],
  info: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M12 11v5.5', 'M12 7.8h.01'],
  pause: ['M9.5 6v12', 'M14.5 6v12'],
  cloud: ['M7 18.5h10.5a4 4 0 0 0 .4-7.98A6 6 0 0 0 6.3 9.7 4.4 4.4 0 0 0 7 18.5Z', 'M12 11v4.5', 'M12 18h.01'],
  // A subscription: a calendar page (it comes back every month or year), unlike a transfer's arrows.
  subscription: ['M4 6.5h16V20H4Z', 'M4 10.5h16', 'M8.5 4v4.5M15.5 4v4.5', 'M8.5 14.5h2M13.5 14.5h2M8.5 17h2'],
  // Transaction kinds, before the amount: a transfer, a dividend, an opening balance (a refund has its own above)
  transfer: ['M4 8.5h14', 'M14.5 5 18 8.5 14.5 12', 'M20 15.5H6', 'M9.5 12 6 15.5 9.5 19'],
  coin: ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z', 'M14.5 9.3c-.5-.9-1.4-1.4-2.6-1.4-1.5 0-2.6.8-2.6 2s1 1.7 2.7 2.1 2.7.9 2.7 2.1-1.2 2.1-2.8 2.1c-1.2 0-2.2-.5-2.7-1.5', 'M12 6v1.9M12 16.1V18'],
  flag: ['M5.5 21V4', 'M5.5 4.5h12l-2.5 4 2.5 4h-12'],
  repeat: ['M17 3.5 20.5 7 17 10.5', 'M3.5 11V10a3 3 0 0 1 3-3h14', 'M7 20.5 3.5 17 7 13.5', 'M20.5 13v1a3 3 0 0 1-3 3h-14'],
  // Account types
  'type-cash': ['M3 7h18v10H3Z', 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z', 'M6.5 10v4M17.5 10v4'],
  'type-checking': ['M3 10 12 4.5l9 5.5', 'M5.5 10.5v7M10 10.5v7M14 10.5v7M18.5 10.5v7', 'M3 20h18'],
  'type-credit': ['M3 6h18v12H3Z', 'M3 10h18', 'M7 14.5h4'],
  'type-investment': ['M3 17l6-6 4 4 8-8', 'M15 7h6v6'],
  'type-loan': ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z', 'M9 15l6-6', 'M9.25 9.25h.01', 'M14.75 14.75h.01'],
  'type-savings': ['M5 7.5c0-1.4 3.1-2.5 7-2.5s7 1.1 7 2.5-3.1 2.5-7 2.5-7-1.1-7-2.5Z', 'M5 7.5v4.5c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V7.5', 'M5 12v4.5C5 17.9 8.1 19 12 19s7-1.1 7-2.5V12'],
  // Assets, by kind
  'asset-home': ['M4 10.5 12 4l8 6.5V20H4Z', 'M9.5 20v-5.5h5V20'],
  'asset-vehicle': ['M5 16.5V12l1.8-4.2A2 2 0 0 1 8.6 6.5h6.8a2 2 0 0 1 1.8 1.3L19 12v4.5', 'M4 12h16v4.5H4Z', 'M7.5 16.5V19M16.5 16.5V19', 'M7.5 14.2h.01M16.5 14.2h.01'],
  'asset-other': ['M4 8.5 12 4l8 4.5v7L12 20l-8-4.5Z', 'M4 8.5 12 13l8-4.5', 'M12 13v7'],
  'type-archived': ['M3 5h18v4H3Z', 'M5 9v10h14V9', 'M10 13h4'],
  // Tabs and menus
  list: ['M9 6.5h11M9 12h11M9 17.5h11', 'M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01'],
  bars: ['M5 20V11M10 20V5M15 20v-6M20 20V8'],
  'in-out': ['M7 20V5', 'M3.5 8.5 7 5l3.5 3.5', 'M17 4v15', 'M13.5 15.5 17 19l3.5-3.5'],
  envelope: ['M3.5 6h17v12h-17Z', 'M3.5 6.5 12 13l8.5-6.5'],
  // Net worth: everything stacked up
  layers: ['M12 4 3 8.5l9 4.5 9-4.5Z', 'M3 12.5 12 17l9-4.5', 'M3 16.5 12 21l9-4.5'],
  goal: ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z', 'M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z', 'M12 12h.01'],
  people: ['M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z', 'M2.5 20a6.5 6.5 0 0 1 13 0', 'M16 4.3a3.5 3.5 0 0 1 0 6.4', 'M18 14a6.5 6.5 0 0 1 3.5 6'],
  person: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M4.5 20.5a7.5 7.5 0 0 1 15 0'],
  search: ['M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Z', 'm15.5 15.5 5 5'],
  eye: ['M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z'],
  'eye-off': ['M4 4l16 16', 'M9.9 5.8A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.9 3.7M6.6 7.3A16.6 16.6 0 0 0 2.5 12S6 18.5 12 18.5a9.4 9.4 0 0 0 4.4-1.1', 'M9.9 9.9a3 3 0 0 0 4.2 4.2'],
  sliders: ['M4 7h9M17 7h3M4 17h3M11 17h9', 'M15 5v4M9 15v4'],
  'sign-out': ['M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14', 'M9.5 8 5.5 12l4 4', 'M5.5 12H15'],
  // Settings pages
  tag: ['M4 4h7.5l8.5 8.5-7.5 7.5L4 11.5Z', 'M8.5 8.5h.01'],
  bolt: ['M13 3 5 13.5h6L10 21l8-10.5h-6Z'],
  'cloud-up': ['M7 18.5h10.5a4 4 0 0 0 .4-7.98A6 6 0 0 0 6.3 9.7 4.4 4.4 0 0 0 7 18.5Z', 'M12 16v-5', 'M9.8 13.2 12 11l2.2 2.2'],
  import: ['M12 4v11', 'M7.5 10.5 12 15l4.5-4.5', 'M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15'],
  export: ['M12 15V4', 'M7.5 8.5 12 4l4.5 4.5', 'M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15'],
  link: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'],
  copy: ['M8.5 8.5h11v11h-11Z', 'M15.5 8.5v-4h-11v11h4'],
  monitor: ['M3.5 5h17v11h-17Z', 'M9 20h6M12 16v4'],
};
// Arrows for moving things (the Overview's cards).
Object.assign(ICONS, {
  'chevron-up': ['M6 15l6-6 6 6'], 'chevron-down': ['M6 9l6 6 6-6'],
  'chevron-left': ['M15 6l-6 6 6 6'], 'chevron-right': ['M9 6l6 6-6 6'],
});
// Category icons (model.js CATEGORY_ICONS): `cat-<key>`, in the same line style. A few are the
// account types' and assets' drawings.
Object.assign(ICONS, {
  'cat-dining': ['M5 3v5a2 2 0 0 0 4 0V3', 'M7 10v11', 'M17 21V3c-2 1.5-3 4-3 8h3'],
  'cat-coffee': ['M5 8h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5Z', 'M16 9.5h1.5a2.5 2.5 0 0 1 0 5H16', 'M8.5 3.5v2M11.5 3.5v2', 'M5 21h11'],
  'cat-groceries': ['M4 9.5h16l-1.6 9.5H5.6Z', 'M8.5 9.5 11 4.5M15.5 9.5 13 4.5', 'M9.5 13v2.5M14.5 13v2.5'],
  'cat-fuel': ['M5 20.5V5A1.5 1.5 0 0 1 6.5 3.5h6A1.5 1.5 0 0 1 14 5v15.5', 'M3.5 20.5h12', 'M5 10h9', 'M14 8.5l3 2.5v6a1.5 1.5 0 0 0 3 0V9l-3-3'],
  'cat-car': ICONS['asset-vehicle'],
  'cat-transport': ['M5 5.5A2.5 2.5 0 0 1 7.5 3h9A2.5 2.5 0 0 1 19 5.5V17H5Z', 'M5 11h14', 'M8 17v2.5M16 17v2.5', 'M8.5 14h.01M15.5 14h.01'],
  'cat-travel': ['M4 8h16v11H4Z', 'M9 8V5.5h6V8', 'M8 8v11M16 8v11'],
  'cat-utilities': ['M9 17.5h6', 'M10 20.5h4', 'M12 3.5a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3.5Z'],
  'cat-water': ['M12 3.5s-6 6.6-6 10.5a6 6 0 0 0 12 0c0-3.9-6-10.5-6-10.5Z', 'M9.5 15a2.5 2.5 0 0 0 2.5 2.5'],
  'cat-internet': ['M3.5 9.5a12 12 0 0 1 17 0', 'M6.5 12.5a7.5 7.5 0 0 1 11 0', 'M9.5 15.5a3 3 0 0 1 5 0', 'M12 19h.01'],
  'cat-phone': ['M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3Z', 'M11 18h2'],
  'cat-home': ICONS['asset-home'],
  'cat-music': ['M9 18V5.5l11-2V16', 'M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z', 'M20 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z'],
  'cat-streaming': ['M3.5 5.5h17v11h-17Z', 'M8 20h8', 'M10.5 8.5v5l4-2.5Z'],
  'cat-subscriptions': ICONS.subscription,
  'cat-pharmacy': ['M10.6 20.4a4.9 4.9 0 0 1-7-7l6-6a4.9 4.9 0 0 1 7 7Z', 'M7 10.5l6.5 6.5'],
  'cat-health': ['M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5Z'],
  'cat-sport': ['M6.5 7v10M17.5 7v10', 'M3.5 9.5v5M20.5 9.5v5', 'M6.5 12h11'],
  'cat-beauty': ['M6 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z', 'M6 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z', 'M8 7.5 20 17', 'M8 16.5 20 7'],
  'cat-clothes': ['M8.5 3.5 4 6l1.5 4.5L8 9.5V20h8V9.5l2.5 1L20 6l-4.5-2.5a3.5 3.5 0 0 1-7 0Z'],
  'cat-tech': ['M5 5.5h14v10H5Z', 'M3 18.5h18'],
  'cat-shopping': ['M5 8h14l-1 12.5H6Z', 'M9 8V6.5a3 3 0 0 1 6 0V8'],
  'cat-leisure': ['M3.5 7h17v3a2 2 0 0 0 0 4v3h-17v-3a2 2 0 0 0 0-4Z', 'M14.5 7v2M14.5 11v2M14.5 15v2'],
  'cat-education': ['M2.5 9 12 5l9.5 4-9.5 4Z', 'M6.5 11v4.5c1.5 1.3 3.5 2 5.5 2s4-.7 5.5-2V11', 'M21.5 9v5'],
  'cat-kids': ['M12 3.5a5 5 0 0 0-5 5c0 3.5 3 6.5 5 6.5s5-3 5-6.5a5 5 0 0 0-5-5Z', 'M11 17h2l-1-2Z', 'M12 17c0 2-2 2-2 4'],
  'cat-pets': ['M12 12.5c-3 0-5 3.5-5 5.5s2 2.5 5 2.5 5-.5 5-2.5-2-5.5-5-5.5Z', 'M5 10.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0Z', 'M8.5 6.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0Z', 'M12.5 6.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0Z', 'M16 10.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0Z'],
  'cat-gifts': ['M4 9h16v4H4Z', 'M5.5 13v7h13v-7', 'M12 9v11', 'M12 9C11 6 7 5.5 7 7.8 7 9 9.5 9 12 9Zm0 0c1-3 5-3.5 5-1.2C17 9 14.5 9 12 9Z'],
  'cat-charity': ['M12 20s-7.5-4.6-7.5-10A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 7.5 3c0 5.4-7.5 10-7.5 10Z'],
  'cat-insurance': ['M12 3.5 5 6v5.5c0 4.5 3 7.7 7 9 4-1.3 7-4.5 7-9V6Z', 'M9 12l2 2 4-4'],
  'cat-taxes': ['M6 3.5h12v17l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5Z', 'M9.5 15l5-7', 'M9.75 8.75h.01', 'M14.25 14.25h.01'],
  'cat-fees': ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z', 'M8.5 12h7'],
  'cat-interest': ['M5.5 18.5l13-13', 'M7.5 9.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z', 'M16.5 18.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'],
  'cat-salary': ['M4 7a2 2 0 0 1 2-2h12v4', 'M4 7v11a2 2 0 0 0 2 2h14V9H6a2 2 0 0 1-2-2Z', 'M16 14.5h.01'],
  'cat-investments': ICONS['type-investment'],
  'cat-savings': ICONS['type-savings'],
  'cat-loan': ICONS['type-loan'],
  'cat-cash': ICONS['type-cash'],
  'cat-other': ICONS.tag,
  'cat-bar': ['M8 3.5h8l-.5 5a3.5 3.5 0 0 1-7 0Z', 'M12 12v8', 'M8.5 20.5h7'],
  'cat-fastfood': ['M4.5 11a7.5 6 0 0 1 15 0Z', 'M4 14.5h16', 'M5 17.5h14a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 17.5Z'],
  'cat-flights': ['M12 3c.8 0 1.5.7 1.5 1.5V9l7 4v2l-7-2v4l2 1.5V20l-3.5-1L8.5 20v-1.5l2-1.5v-4l-7 2v-2l7-4V4.5C10.5 3.7 11.2 3 12 3Z'],
  'cat-hotel': ['M3.5 18.5V6', 'M3.5 14h17v4.5', 'M20.5 14v-2.5a3 3 0 0 0-3-3H11V14', 'M7 11.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z'],
  'cat-bike': ['M6 17.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M18 17.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M6 14.5l3.5-6h6l2.5 6', 'M9.5 8.5 12 14.5H6', 'M14 6h2.5'],
  'cat-parking': ['M4.5 4.5h15v15h-15Z', 'M10 16.5v-9h3a2.5 2.5 0 0 1 0 5h-3'],
  'cat-moving': ['M3.5 6.5h10v10h-10Z', 'M13.5 9.5h4l3 3.5v3.5h-7', 'M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z', 'M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'],
  'cat-books': ['M4 5.5A1.5 1.5 0 0 1 5.5 4H11v15.5H5.5A1.5 1.5 0 0 1 4 18Z', 'M20 5.5A1.5 1.5 0 0 0 18.5 4H13v15.5h5.5A1.5 1.5 0 0 0 20 18Z'],
  'cat-games': ['M7 8h10a4 4 0 0 1 4 4.5l-.5 3a2.5 2.5 0 0 1-4.3 1.3L14.5 15h-5l-1.7 1.8a2.5 2.5 0 0 1-4.3-1.3l-.5-3A4 4 0 0 1 7 8Z', 'M8 10.5v3M6.5 12h3', 'M15.5 11.5h.01M17.5 13h.01'],
  'cat-cinema': ['M4 9.5h16v10H4Z', 'M4 9.5 5.5 5 19 4.5l1 4', 'M9 5l1.5 4.5M14 4.8l1.5 4.5'],
  'cat-camera': ['M4 8h3l1.5-2h7L17 8h3v11H4Z', 'M12 16.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'],
  'cat-art': ['M12 3.5a8.5 8.5 0 0 0 0 17c1 0 1.5-.7 1.5-1.5 0-1.2-1-1.5-1-2.5s.8-1.5 2-1.5h2a4 4 0 0 0 4-4c0-4.1-3.8-7.5-8.5-7.5Z', 'M7.5 12h.01M9.5 8h.01M14.5 8h.01'],
  'cat-football': ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z', 'M12 8l3.3 2.4-1.3 3.9h-4l-1.3-3.9Z', 'M12 3.5V8M15.3 10.4l4.6-1.5M14 14.3l2.6 3.9M10 14.3l-2.6 3.9M8.7 10.4 4.1 8.9'],
  'cat-party': ['M5 20.5h14', 'M5.5 20.5v-7h13v7', 'M5.5 16.5c1.5 1 3 1 4.3 0s3-1 4.4 0 3 1 4.3 0', 'M12 13.5V10', 'M12 7.5c-.8 0-1.2-.6-1.2-1.2S12 4 12 4s1.2 1.7 1.2 2.3-.4 1.2-1.2 1.2Z'],
  'cat-garden': ['M12 20.5V11', 'M12 11C12 7 9 5 5 5c0 4 3 6 7 6Z', 'M12 13c0-3 2.5-5 6-5 0 3.5-2.5 5-6 5Z', 'M7.5 20.5h9'],
  'cat-repairs': ['M15 4.5a4.5 4.5 0 0 0-4.2 6.1L4.5 17a1.8 1.8 0 0 0 2.5 2.5l6.4-6.3A4.5 4.5 0 0 0 19.5 9l-2.8 2.8-2.5-.5-.5-2.5 2.8-2.8c-.5-.1-1-.2-1.5-.2Z'],
  'cat-cleaning': ['M12 3.5l1.6 4.4 4.4 1.6-4.4 1.6L12 15.5l-1.6-4.4L6 9.5l4.4-1.6Z', 'M18.5 15l.8 2 2 .7-2 .8-.8 2-.7-2-2-.8 2-.7Z'],
  'cat-laundry': ['M5 3.5h14v17H5Z', 'M5 7.5h14', 'M12 17.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z', 'M8 5.5h.01'],
  'cat-dentist': ['M8 4c-2.5 0-4 2-4 4.5 0 2 1 3.5 1.5 5.5S6 20 7.5 20c1.3 0 1.5-4.5 4.5-4.5s3.2 4.5 4.5 4.5c1.5 0 1.5-4 2-6S20 10.5 20 8.5C20 6 18.5 4 16 4c-1.5 0-2.5 1-4 1S9.5 4 8 4Z'],
  'cat-glasses': ['M6.5 17a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M17.5 17a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M9.5 14h5', 'M3.5 14 5 6.5h2M20.5 14 19 6.5h-2'],
  'cat-tobacco': ['M3.5 14.5h13v3h-13Z', 'M18.5 14.5v3M20.5 14.5v3', 'M17 11.5c0-1.5 1.5-1.5 1.5-3S17 7 17 5.5'],
  'cat-work': ['M4 8h16v11H4Z', 'M9 8V5.5h6V8', 'M4 13h16'],
  'cat-bank': ['M3.5 9.5 12 4.5l8.5 5Z', 'M5.5 10v7M9.5 10v7M14.5 10v7M18.5 10v7', 'M3.5 19.5h17'],
  'cat-card': ['M3.5 6.5h17v11h-17Z', 'M3.5 10h17', 'M7 14.5h3'],
  'cat-stocks': ['M4 19.5h16', 'M6 16l4-5 3 3 5-6', 'M15 8h3v3'],
  'cat-crypto': ['M8 6.5h5.5a2.5 2.5 0 0 1 0 5H8Z', 'M8 11.5h6.5a2.5 2.5 0 0 1 0 5H8Z', 'M8 4.5v15', 'M10.5 4.5v2M10.5 16.5v3M13 4.5v2M13 16.5v3'],
  'cat-calendar': ['M4.5 6h15v14h-15Z', 'M4.5 10h15', 'M8.5 4v4M15.5 4v4'],
  'cat-building': ['M5 20.5V4.5h9v16', 'M14 9.5h5v11', 'M3.5 20.5h17', 'M8 8h.01M11 8h.01M8 11.5h.01M11 11.5h.01M8 15h.01M11 15h.01', 'M16.5 13h.01M16.5 16.5h.01'],
  'cat-trophy': ['M8 4h8v5a4 4 0 0 1-8 0Z', 'M8 6H5.5A2.5 2.5 0 0 0 8 10', 'M16 6h2.5A2.5 2.5 0 0 1 16 10', 'M12 13v4.5', 'M8.5 20.5h7', 'M10 17.5h4'],
  'cat-racket': ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z', 'M5.5 6.5a8.5 8.5 0 0 1 0 11', 'M18.5 6.5a8.5 8.5 0 0 0 0 11'],
  'cat-swimming': ['M3 16.5c1.5-1 3-1 4.5 0s3 1 4.5 0 3-1 4.5 0 3 1 4.5 0', 'M3 20c1.5-1 3-1 4.5 0s3 1 4.5 0 3-1 4.5 0 3 1 4.5 0', 'M16.5 7.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z', 'M6 13l4-4 3 2.5 3-2'],
  'cat-lottery': ['M6.5 4.5h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2Z', 'M9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01'],
  'cat-online': ['M7 18.5h10.5a4 4 0 0 0 .4-7.98A6 6 0 0 0 6.3 9.7 4.4 4.4 0 0 0 7 18.5Z'],
  'cat-websites': ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z', 'M3.5 12h17', 'M12 3.5c2.3 2.3 3.5 5.2 3.5 8.5s-1.2 6.2-3.5 8.5c-2.3-2.3-3.5-5.2-3.5-8.5s1.2-6.2 3.5-8.5Z'],
});
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'fin-icon');
  for (const d of ICONS[name]) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}
// A "More actions" button (three dots) opening a small menu of `items` ({ label, icon, onclick,
// danger, key }; falsy ones are left out). ↑/↓ move through it, Esc or a click outside closes it.
export function menuButton(label, items, { key = null } = {}) {
  const list = items.filter(Boolean);
  if (!list.length) return null;
  const btn = h('button', {
    type: 'button', class: 'fin-btn secondary fin-menu-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': label, title: label, 'data-key': key,
  }, icon('dots'));
  const menu = h('div', { class: 'fin-me-menu fin-pop-menu', role: 'menu', hidden: true });
  const wrap = h('span', { class: 'fin-menu-wrap' }, btn, menu);
  const outside = (e) => { if (!wrap.contains(e.target)) open(false); };
  const onScroll = () => open(false);
  // Placed on the screen under the button (fixed), so a table that scrolls sideways doesn't clip it;
  // scrolling closes it rather than leave it behind.
  const open = (on) => {
    menu.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
    if (on) {
      const r = btn.getBoundingClientRect();
      Object.assign(menu.style, { position: 'fixed', top: `${r.bottom + 6}px`, right: `${Math.max(8, innerWidth - r.right)}px`, left: 'auto' });
      // Too close to the bottom: open upwards.
      const hgt = menu.offsetHeight;
      if (r.bottom + 6 + hgt > innerHeight - 8) menu.style.top = `${Math.max(8, r.top - 6 - hgt)}px`;
      document.addEventListener('mousedown', outside);
      addEventListener('scroll', onScroll, { capture: true, passive: true });
    } else {
      document.removeEventListener('mousedown', outside);
      removeEventListener('scroll', onScroll, { capture: true });
    }
  };
  menu.append(...list.map((it) => h('button', {
    type: 'button', role: 'menuitem', class: `fin-me-item${it.danger ? ' fin-me-item--danger' : ''}`, 'data-key': it.key ?? null,
    onclick: () => { open(false); it.onclick(); },
  }, it.icon && icon(it.icon), it.label)));
  btn.addEventListener('click', () => { open(menu.hidden); if (!menu.hidden) menu.querySelector('.fin-me-item')?.focus(); });
  menu.addEventListener('keydown', (e) => {
    const all = [...menu.querySelectorAll('.fin-me-item')];
    const i = all.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); open(false); btn.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); all[(i + 1) % all.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); all[(i - 1 + all.length) % all.length].focus(); }
    else if (e.key === 'Tab') open(false);
  });
  return wrap;
}
// A website's logo, from icon.horse (only the domain is sent, no referrer); `fallback` (a function
// giving an element) stands in when it doesn't load. Decoration: hidden from screen readers.
export function siteLogo(domain, cls, fallback) {
  return h('img', {
    class: cls, src: `https://icon.horse/icon/${encodeURIComponent(domain)}`, alt: '', 'aria-hidden': 'true',
    loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', width: 32, height: 32,
    onerror: (e) => { const el = fallback?.(); if (el) e.currentTarget.replaceWith(el); else e.currentTarget.remove(); },
  });
}
// The small print of a page (how something is worked out), folded away behind a one-line ⓘ
// `label`, so it's there when wanted without being read every time.
export const infoNote = (label, ...kids) => h('details', { class: 'fin-about' },
  h('summary', {}, icon('info'), label), h('p', { class: 'fin-hint' }, ...kids));
// A category's icon on a tile in its colour (its family's hue, as its chips). Decoration: the
// category's name is always written beside it. `iconName` draws another icon on a plain tile.
// A category's icon's name (picked, guessed from its name, or its parent's); a plain tag without one.
export const catIconName = (id) => (category(id) ? `cat-${categoryIcon(category(id), state.categories)}` : 'cat-other');
// The small icon at the start of a category chip, in the chip's colour.
export const chipIcon = (id) => h('span', { class: 'fin-cat-chip-icon', 'aria-hidden': 'true' }, icon(catIconName(id)));
export function catIcon(id, { iconName = null, cls = 'fin-cat-icon' } = {}) {
  const plain = iconName || !id || !category(id);
  return h('span', { class: `${cls}${plain ? ' is-plain' : ''}`, 'data-hue': plain ? null : hueOf(id), 'aria-hidden': 'true' },
    icon(iconName ?? `cat-${categoryIcon(category(id), state.categories)}`));
}
// An icon-only button; `label` is its accessible name and tooltip.
export const iconButton = (name, label, onclick, { danger = false, ...attrs } = {}) =>
  h('button', { type: 'button', class: `fin-icon-btn${danger ? ' fin-icon-btn--danger' : ''}`, 'aria-label': label, title: label, onclick, ...attrs }, icon(name));

// Loading animations: Fin's fin, on a rolling wave. They're decoration (hidden from screen readers,
// still when motion is reduced); the message beside them is what's announced.
export const NS_SVG = 'http://www.w3.org/2000/svg';
export const svgEl = (tag, attrs, ...kids) => {
  const n = document.createElementNS(NS_SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
};
// A small progress ring: `share` (0 to 1) of it filled, from the top, clockwise. `level` colours it
// (ok: the category's colour from `hue`, or the accent; mid: amber; high: red); `marker` (0 to 1)
// puts a dot on the track (how far through the month, say); `center` sits in the middle.
export function progressRing(share, { label, hue = null, level = 'ok', marker = null, center = null, title = null, anim = null } = {}) {
  const S = 44; const C = S / 2; const R = 18; const W = 5;
  const pt = (t) => [C + R * Math.sin(t * 2 * Math.PI), C - R * Math.cos(t * 2 * Math.PI)].map((n) => n.toFixed(2));
  const fill = Math.max(0, Math.min(1, share));
  const svg = svgEl('svg', { viewBox: `0 0 ${S} ${S}`, 'aria-hidden': 'true' },
    svgEl('circle', { cx: C, cy: C, r: R, 'stroke-width': W, class: 'fin-ring-track' }));
  if (fill >= 0.9999) svg.append(svgEl('circle', { cx: C, cy: C, r: R, 'stroke-width': W, class: 'fin-ring-fill', transform: `rotate(-90 ${C} ${C})` }));
  else if (fill > 0) {
    svg.append(svgEl('path', {
      d: `M${pt(0).join(',')}A${R},${R} 0 ${fill > 0.5 ? 1 : 0} 1 ${pt(fill).join(',')}`, 'stroke-width': W, class: 'fin-ring-fill',
    }));
  }
  if (marker != null && marker > 0 && marker < 1) {
    const [x, y] = pt(marker);
    svg.append(svgEl('circle', { cx: x, cy: y, r: 2.2, class: 'fin-ring-mark' }));
  }
  if (title) svg.append(Object.assign(svgEl('title', {}), { textContent: title }));
  return h('span', {
    class: 'fin-ring', 'data-hue': hue, 'data-level': level, role: 'progressbar', 'aria-label': label, 'data-anim': anim && `ring:${anim}`,
    'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(fill * 100)), title,
  }, svg, center && h('span', { class: 'fin-ring-center' }, center));
}
// A small line chart of `values` (no axes), filling its width: the line, and a soft area under
// it. Drawn in currentColor, so its colour comes from the CSS (up or down). Decoration: the figures
// it stands for are written beside it.
export function sparkline(values, { height = 56, cls = 'fin-spark', anim = null } = {}) {
  const W = 300; const H = height; const pad = 3;
  const min = Math.min(...values); const max = Math.max(...values);
  const span = max - min || 1;
  const x = (i) => (values.length < 2 ? W : (i / (values.length - 1)) * W);
  const y = (v) => pad + (1 - (v - min) / span) * (H - pad * 2);
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  return svgEl('svg', { class: cls, viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true', ...(anim ? { 'data-anim': `wipe:${anim}` } : {}) },
    svgEl('path', { class: 'fin-spark-area', d: `${line} L${W} ${H} L0 ${H} Z` }),
    svgEl('path', { class: 'fin-spark-line', d: line, 'vector-effect': 'non-scaling-stroke' }));
}
// ── Motion ──────────────────────────────────────────────────────────────────────────────────
// Things move once, when they first appear on a page: the page fades up when you open it, and
// elements marked data-anim do their entrance the first time they're drawn on it ("n:" figures
// count up, "ring:" rings fill, "bar:" bars grow, "wipe:" charts draw left to right, "flip:"
// subscription days turn over from a plain day to their tile, one after another). The page is
// redrawn on every change, so what's been seen is remembered (by its key) until you move to another
// page: typing an amount doesn't replay anything, and a card that loads later still gets its turn.
// Nothing moves when the system asks for reduced motion, or with amounts hidden (for figures).
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
let animPage = null;
let animSeen = new Set();
const EASE = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
// Attributes for a money figure that counts up: spread them into the element's attrs.
export const countUp = (key, minor, cur, { sign = false } = {}) => ({ 'data-anim': `n:${key}`, 'data-count': String(minor), 'data-cur': cur, 'data-sign': sign ? '1' : null });
export function animateIn(roots, pageKey) {
  const fresh = pageKey !== animPage;
  if (fresh) { animPage = pageKey; animSeen = new Set([...animSeen].filter((k) => k.includes(':side-'))); }
  if (calm()) return;
  const [main] = roots;
  let flips = 0;
  if (fresh && main?.animate) main.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 280, easing: EASE });
  for (const root of roots) {
    for (const el of root?.querySelectorAll?.('[data-anim]') ?? []) {
      const key = el.dataset.anim;
      if (animSeen.has(key)) continue;
      animSeen.add(key);
      const kind = key.slice(0, key.indexOf(':'));
      if (kind === 'n') countFrom0(el);
      else if (kind === 'ring') fillRing(el);
      else if (kind === 'donut') el.animate?.([{ transform: 'rotate(-70deg) scale(0.88)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 750, easing: EASE });
      else if (kind === 'rings') sweepRings(el);
      else if (kind === 'bar') el.animate?.([{ transform: 'scaleX(0)' }, { transform: 'none' }], { duration: 650, easing: EASE });
      else if (kind === 'wipe') el.animate?.([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 800, easing: EASE });
      else if (kind === 'flip') flipOver(el, Math.min(flips++ * 45, 700));
    }
  }
}
// A subscription day in the calendar turns over: it starts as a plain day (just its number), turns
// edge-on, and comes round the other side as its tile (the logo, in its category's colour).
function flipOver(el, delay) {
  if (!el.animate) return;
  el.classList.add('is-unflipped');
  const half = el.animate([{ transform: 'perspective(400px) rotateY(0deg)' }, { transform: 'perspective(400px) rotateY(90deg)' }],
    { duration: 200, delay, easing: 'ease-in' });
  half.onfinish = () => {
    el.classList.remove('is-unflipped');
    el.animate([{ transform: 'perspective(400px) rotateY(-90deg)' }, { transform: 'perspective(400px) rotateY(0deg)' }], { duration: 320, easing: EASE });
  };
  half.oncancel = () => el.classList.remove('is-unflipped');
}
function countFrom0(el) {
  const end = Number(el.dataset.count);
  if (hideAmounts || !Number.isFinite(end) || end === 0 || typeof requestAnimationFrame !== 'function') return;
  const cur = el.dataset.cur || 'EUR';
  const fmt = el.dataset.sign ? signed : money;
  const final = el.textContent;
  const t0 = performance.now(); const ms = 700;
  const step = (t) => {
    if (!el.isConnected) return;
    const k = Math.min(1, (t - t0) / ms);
    el.textContent = k < 1 ? fmt(Math.round(end * (1 - (1 - k) ** 3)), cur) : final;
    if (k < 1) requestAnimationFrame(step);
  };
  el.textContent = fmt(0, cur);
  requestAnimationFrame(step);
}
// Each segment of a rings chart sweeps round in turn, from the top.
function sweepRings(svg) {
  [...svg.querySelectorAll('.fin-rings-seg')].forEach((seg, i) => {
    const len = seg.getTotalLength?.();
    if (!len || !seg.animate) return;
    seg.style.strokeDasharray = `${len} ${len}`;
    const a = seg.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 650, delay: i * 60, easing: EASE, fill: 'backwards' });
    a.onfinish = () => { seg.style.strokeDasharray = ''; };
  });
}
function fillRing(el) {
  const arc = el.querySelector('.fin-ring-fill, .fin-goal-ring-done');
  if (!arc?.getTotalLength || !arc.animate) return;
  const len = arc.getTotalLength();
  if (!len) return;
  arc.style.strokeDasharray = `${len} ${len}`;
  const a = arc.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 800, easing: EASE });
  a.onfinish = () => { arc.style.strokeDasharray = ''; };
  el.querySelectorAll('.fin-ring-mark, .fin-goal-ring-ahead').forEach((m) => m.animate?.([{ opacity: 0 }, { opacity: 0 }, { opacity: 1 }], { duration: 900 }));
}
// Money for the loaders' sea (the fin swims through your money). A coin: a disc with a rim inside
// it and, if `mark` is given, a currency symbol (money €, $, £ and crypto ₿ bitcoin, Ξ ether).
const MONEY_MARKS = ['€', '$', '£', '₿', 'Ξ'];
const moneyMark = (x, y, size, mark) =>
  svgEl('text', { x, y, dy: '0.36em', 'font-size': size, 'text-anchor': 'middle', class: 'fin-coin-mark' }, mark);
export function coin(x, y, r, mark = '') {
  return svgEl('g', {},
    svgEl('circle', { cx: x, cy: y, r, class: 'fin-coin' }),
    svgEl('circle', { cx: x, cy: y, r: r * 0.62, class: 'fin-coin-rim' }),
    ...(mark ? [moneyMark(x, y, r, mark)] : []));
}
// A bank note `w` wide (half as tall), centred on x, y and turned `rot` degrees: a border inside its
// edge and a round seal in the middle, with a symbol on it if `mark` is given.
export function note(x, y, w, rot = 0, mark = '') {
  const ht = w / 2;
  return svgEl('g', { transform: `translate(${x} ${y}) rotate(${rot})` },
    svgEl('rect', { x: -w / 2, y: -ht / 2, width: w, height: ht, rx: ht * 0.12, class: 'fin-note' }),
    svgEl('rect', { x: -w / 2 + ht * 0.14, y: -ht / 2 + ht * 0.14, width: w - ht * 0.28, height: ht * 0.72, rx: ht * 0.06, class: 'fin-note-line' }),
    svgEl('circle', { cx: 0, cy: 0, r: ht * 0.27, class: 'fin-note-seal' }),
    ...(mark ? [moneyMark(0, 0, ht * 0.42, mark)] : []));
}
// A straight row of coins from x0 to x1, `step` apart (the small loader's sea, too small for a pile).
export function coinRow(x0, x1, y, step, r) {
  const g = svgEl('g', {});
  for (let x = x0; x <= x1; x += step) g.append(coin(x, y, r));
  return g;
}
// The same "random" numbers every time for a given seed (mulberry32), so a sea looks the same on
// every visit and each repeat of its tile matches the others.
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// A sea of money from x0 to x1: a heap of coins of mixed sizes, with notes lying among them, piled
// along a surface that swells `amp` above and below `surface` once every `roll`, on solid ground down
// to `bottom` (so what swims behind it stays hidden). `size` is a typical coin's radius. The heap is
// one tile `roll` wide, repeated: the sea's animation moves it by `roll`, so the loop doesn't jump.
// `marks` puts symbols on some of the coins and notes.
export function moneySea({ x0, x1, surface, amp, size, roll, bottom, seed, cls, marks = true }) {
  const rand = seeded(seed);
  const surf = (x) => surface + amp * Math.sin((2 * Math.PI * x) / roll);
  const pick = () => (marks && rand() < 0.4 ? MONEY_MARKS[Math.floor(rand() * MONEY_MARKS.length)] : '');
  const items = [];
  const add = (x, y, noteShare) => {
    if (rand() < noteShare) items.push({ kind: 'note', x, y, w: size * (2.4 + rand() * 0.6), rot: (rand() - 0.5) * 50, mark: pick() });
    else items.push({ kind: 'coin', x, y, r: size * (0.6 + rand() * 0.45), mark: pick() });
  };
  // Along the top, close together and jostled up and down; then a few further in, under them.
  const crust = Math.round(roll / (size * 1.2));
  for (let i = 0; i < crust; i++) {
    const x = ((i + rand() * 0.8) * roll) / crust;
    add(x, surf(x) + (rand() - 0.4) * size * 0.8, 0.2);
  }
  for (let i = 0, deep = Math.round(crust * 0.6); i < deep; i++) {
    const x = rand() * roll;
    const y = surf(x) + size * (1 + rand() * 2.4);
    if (y < bottom - size * 0.4) add(x, y, 0.35);
  }
  items.sort((a, b) => a.y - b.y); // the lower on screen, the nearer: drawn last, on top
  const draw = (it) => (it.kind === 'note' ? note(it.x, it.y, it.w, it.rot, it.mark) : coin(it.x, it.y, it.r, it.mark));
  let d = '';
  for (let x = x0 - size; x <= x1 + size; x += 4) d += `${d ? 'L' : 'M'}${x} ${(surf(x) + size * 0.35).toFixed(2)}`;
  const g = svgEl('g', { class: cls }, svgEl('path', { d: `${d}V${bottom}H${x0 - size}Z`, class: 'fin-coin-ground' }));
  for (let k = Math.floor((x0 - size * 3) / roll); k * roll <= x1; k++) {
    g.append(svgEl('g', { transform: `translate(${k * roll} 0)` }, ...items.map(draw)));
  }
  return g;
}
// Coins bubbling up out of the sea, spinning as they rise and fading out: `at` lists [x, y, r].
// Each carries a currency symbol in turn: money (€, $, £) and crypto (₿ bitcoin, Ξ ether).
const BUBBLE_MARKS = ['€', '₿', '$', 'Ξ', '£'];
export function coinBubbles(at) {
  return svgEl('g', { class: 'fin-bubbles' }, ...at.map(([x, y, r], i) =>
    svgEl('g', { class: `fin-bubble fin-bubble-${i + 1}` },
      svgEl('g', { class: 'fin-bubble-spin' }, coin(x, y, r, BUBBLE_MARKS[i % BUBBLE_MARKS.length])))));
}
// The logo's fin, 24 wide and 26 tall, facing right: the tip leans back to the left, so it swims
// forward as the animations move it rightwards (the logo's own faces the other way; it stays still).
export const FIN_SHAPE = 'M24 26Q17 5 0 0Q7 9 4 26Z';

// Opening a page: a fin circling through a sea of money across the middle of the screen (gliding
// along, diving at the edge, surfacing on the other side), with a joke under the message that changes every few seconds.
export const QUIPS = [
  'Something’s circling your spending…', 'Testing the waters…', 'Swimming through your transactions…',
  'Fin-ding your money…', 'Smelling a bargain…', 'Diving into the details…', 'Making a splash…', 'Circling the numbers…',
];
export function circlingFin() {
  const clipId = `fin-water-${newId().slice(0, 6)}`;
  return svgEl('svg', { viewBox: '0 0 160 64', class: 'fin-circling', 'aria-hidden': 'true' },
    svgEl('defs', {}, svgEl('clipPath', { id: clipId }, svgEl('rect', { x: 0, y: 0, width: 160, height: 46 }))),
    moneySea({ x0: -60, x1: 220, surface: 43, amp: 1.2, size: 3.6, roll: 60, bottom: 64, seed: 7, cls: 'fin-coins fin-coins-back', marks: false }),
    svgEl('g', { 'clip-path': `url(#${clipId})` },
      svgEl('g', { transform: 'translate(0 20)' },
        svgEl('g', { class: 'fin-swim' }, svgEl('path', { d: FIN_SHAPE, class: 'fin-shape' })))),
    coinBubbles([[34, 44, 3.6], [66, 45, 3], [100, 44, 3.8], [130, 45, 3.2]]),
    moneySea({ x0: -60, x1: 220, surface: 49, amp: 1.5, size: 4.6, roll: 60, bottom: 64, seed: 3, cls: 'fin-coins fin-coins-front' }));
}
export function pageLoader(text) {
  let i = Math.floor(Math.random() * QUIPS.length);
  const quip = h('span', { class: 'fin-loader-quip', 'aria-hidden': 'true' }, QUIPS[i]);
  const box = h('div', { class: 'fin-page-loader', role: 'status' },
    circlingFin(), h('p', { class: 'fin-loader-text' }, text), quip);
  const timer = setInterval(() => {
    if (!box.isConnected) { clearInterval(timer); return; }
    i = (i + 1) % QUIPS.length;
    quip.textContent = QUIPS[i];
  }, 2400);
  return box;
}

// Inside a page (a table, a chart): a small fin bobbing in rolling coins beside the message.
export function loader(text) {
  const svg = svgEl('svg', { viewBox: '0 0 28 20', class: 'fin-bobbing', 'aria-hidden': 'true' },
    svgEl('g', { transform: 'translate(8 2) scale(0.5)' }, svgEl('g', { class: 'fin-bob' }, svgEl('path', { d: FIN_SHAPE, class: 'fin-shape' }))),
    svgEl('g', { class: 'fin-coins fin-coins-front fin-coins-small' },
      coinRow(-8, 40, 15, 4, 2), coinRow(-6, 42, 18.5, 4, 2), coinRow(-8, 40, 22, 4, 2)));
  return h('div', { class: 'fin-loader', role: 'status' }, svg, h('span', {}, text));
}

// An empty list's message: a soft round icon, a title, a line on what it's for, and the action
// that fills it (a button, optional).
export const emptyState = (iconName, title, text, action = null) => h('div', { class: 'fin-empty-state' },
  h('span', { class: 'fin-empty-ico', 'aria-hidden': 'true' }, icon(iconName)),
  h('p', { class: 'fin-empty-title' }, title),
  text && h('p', { class: 'fin-empty-text' }, text),
  action);

// A card's placeholder while it loads: grey shapes in its layout (so nothing jumps when it arrives),
// shimmering unless motion is reduced; `text` is what's announced. Shapes: 'rows' (an icon and two
// lines, `n` times), 'figure' (a big number, a line and a chart), 'calendar' (a month of tiles),
// 'chart' (one block).
export function skeleton(text, shape = 'rows', n = 4) {
  const bone = (cls, style) => { const el = h('span', { class: `fin-bone ${cls}` }); if (style) el.style.cssText = style; return el; };
  const rows = () => Array.from({ length: n }, (_, i) => h('div', { class: 'fin-skel-row' },
    bone('fin-bone-ico'), h('div', { class: 'fin-skel-lines' }, bone('fin-bone-line', `width: ${70 - (i % 3) * 12}%`), bone('fin-bone-line fin-bone-sm', `width: ${40 - (i % 2) * 10}%`)),
    bone('fin-bone-line fin-bone-amt')));
  const kids = shape === 'figure' ? [bone('fin-bone-line fin-bone-big', 'width: 45%'), bone('fin-bone-line fin-bone-sm', 'width: 30%'), bone('fin-bone-block', 'height: 56px')]
    : shape === 'calendar' ? [h('div', { class: 'fin-skel-cal' }, Array.from({ length: 35 }, () => bone('fin-bone-tile')))]
      : shape === 'chart' ? [bone('fin-bone-block', 'height: 180px')]
        : rows();
  return h('div', { class: `fin-skel fin-skel--${shape}`, role: 'status' }, h('span', { class: 'fin-sr' }, text), h('div', { 'aria-hidden': 'true' }, kids));
}

export const monthLabel = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

export const setHueOrder = (v) => { hueOrder = v; };
export const setHideAmountsValue = (v) => { hideAmounts = v; };
export const setNumberFormat = (v) => { numberFormat = v; };

// After drawing: a highlight card's figure too wide for its card is made smaller until it fits (the
// others keep their size), and a row of tabs wider than the screen scrolls to show the one picked.
export function fitLayout(root = document) {
  for (const dd of root.querySelectorAll('.fin-stats dd')) {
    dd.style.fontSize = '';
    if (dd.scrollWidth <= dd.clientWidth) continue;
    const size = parseFloat(getComputedStyle(dd).fontSize);
    dd.style.fontSize = `${Math.max(12, Math.floor((size * dd.clientWidth) / dd.scrollWidth))}px`;
  }
  for (const tabs of root.querySelectorAll('.fin-tabs')) {
    const on = tabs.querySelector('[aria-pressed="true"]');
    if (!on || tabs.scrollWidth <= tabs.clientWidth) continue;
    const left = on.getBoundingClientRect().left - tabs.getBoundingClientRect().left + tabs.scrollLeft;
    if (left < tabs.scrollLeft || left + on.offsetWidth > tabs.scrollLeft + tabs.clientWidth) {
      tabs.scrollLeft = left - (tabs.clientWidth - on.offsetWidth) / 2;
    }
  }
}
