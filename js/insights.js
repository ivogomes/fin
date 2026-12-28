// Insights (income, spending, categories over a period) and net worth over time.

import { rpc, selectAll } from './cloud.js';
import { today } from './market.js';
import {
  ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, DIVIDENDS, PERIODS, REFUNDS_UNMATCHED, afterTax, cashflowFlows, previousPeriod, runningSpending,
  completeMonths, convert, historyPoints, holdingValue, insightsFrom, investedHistory, isLocked, lotFlows,
  lotSummary, netWorthHistory, paidInBetween, periodRange, pprDeduction, projectValue, returnSummary,
} from './model.js';
import { missingTables, persist, transactionsComplete } from './store.js';
import { counted, investmentGain } from './accounts.js';
import { INSIGHT_TABS, accountValue, latestClose, loadHistory, render, setView, state, totalsOf, view } from './app.js';
import { assetsInEur, renderAssets } from './assets.js';
import { pageLink } from './overview.js';
import { chartTip, lotsOfHolding, timeChart } from './holdings.js';
import { fetchTransactions, ratesArg, renderWhenIdle } from './transactions.js';
import {
  button, category, catIconName, catLabel, countUp, field, fullDate, h, hideAmounts, icon, infoNote, input, isPhone,
  latestRate, loader, money, monthLabel, num, numLocale, readPref, say, select, shortDate, shownQty, signed,
  skeleton, sparkline, tone, writePref,
} from './ui.js';

// ── insights ─────────────────────────────────────────────────────────────────

export let insightsPeriod = readPref('finance:period', { preset: 'this-month' });
// The Net worth tab counting everything, also what's left out of totals (renderNetWorth).
let netWorthAll = readPref('finance:nw-all', false);
export const compactEUR = (minor) => (hideAmounts ? '•••'
  : new Intl.NumberFormat(numLocale(), { style: 'currency', currency: 'EUR', notation: 'compact', maximumFractionDigits: 1 }).format(minor / 100));

// Period picker: presets plus a custom range. Remembered on this device.
export function periodControls(range) {
  const preset = select(Object.entries(PERIODS), insightsPeriod.preset, { 'data-key': 'period' });
  preset.addEventListener('change', () => {
    insightsPeriod = { ...insightsPeriod, preset: preset.value, from: range.from, to: range.to };
    writePref('finance:period', insightsPeriod);
    render('period');
  });
  const custom = insightsPeriod.preset === 'custom';
  const dateIn = (key) => {
    const el = input({ type: 'date', value: range[key], 'data-key': `period-${key}` });
    el.addEventListener('change', () => {
      if (!el.value) return;
      insightsPeriod = { ...insightsPeriod, [key]: el.value };
      writePref('finance:period', insightsPeriod);
      render(`period-${key}`);
    });
    return el;
  };
  return h('div', { class: 'fin-period' },
    field('Period', preset),
    custom && field('From', dateIn('from')),
    custom && field('To', dateIn('to')),
    h('p', { class: 'fin-period-range' }, `${shortDate(range.from)} – ${shortDate(range.to)}`));
}

// A period's name: "December 2026" for a whole month, "2026" for a whole year, else its dates.
function periodName({ from, to }) {
  const monthEnd = (d) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).toISOString().slice(0, 10);
  if (from.endsWith('-01') && to === monthEnd(to)) {
    if (from.slice(0, 7) === to.slice(0, 7)) return monthLabel(from.slice(0, 7));
    if (from.endsWith('-01-01') && to.endsWith('-12-31') && from.slice(0, 4) === to.slice(0, 4)) return from.slice(0, 4);
  }
  return `${fullDate(from)} – ${fullDate(to)}`;
}

// Spending against the period before: the running total of spending day by day through the period
// (up to today), over the same for the period before, lined up by day (the 6th against the 6th).
// Above the plot, spending so far and the difference with the period before by the same day. Hover
// or touch the plot to read both on a day.
export function spendingCompareChart(r, p, range, prevRange) {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const day = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const daysIn = ({ from, to }) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5) + 1;
  const end = range.to > today() ? today() : range.to;
  const cur = end < range.from ? [] : runningSpending(r.daily, range.from, end);
  const prev = runningSpending(p.daily, prevRange.from, prevRange.to);
  const len = Math.max(daysIn(range), prev.length, 2);
  // The period before, by the same day as this one has got to.
  const sameDay = cur.length ? prev[Math.min(cur.length, prev.length) - 1] ?? 0 : 0;
  const now = cur.length ? cur[cur.length - 1] : 0;
  const partial = cur.length < daysIn(range);
  const diff = now - sameDay;

  const narrow = isPhone();
  const W = narrow ? 380 : 760; const H = 230; const L = 52; const R = 12; const T = 10; const B = 26;
  const plotW = W - L - R; const plotH = H - T - B;
  const top = Math.max(1, ...cur, ...prev);
  const mag = 10 ** Math.floor(Math.log10(top));
  const niceTop = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= top);
  const x = (i) => L + (i / (len - 1)) * plotW;
  const y = (v) => T + plotH - (Math.max(0, v) / niceTop) * plotH;
  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`, class: 'fin-chart fin-compare', role: 'img',
    'aria-label': `Spending so far ${money(now, 'EUR')}, against ${money(sameDay, 'EUR')} by the same day of ${periodName(prevRange)}`,
  });
  for (let i = 0; i <= 4; i += 1) {
    const v = (niceTop / 4) * i;
    svg.append(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: i ? 'fin-grid-line' : 'fin-axis-line' }));
    const label = el('text', { x: L - 8, y: y(v) + 4, class: 'fin-tick', 'text-anchor': 'end' });
    label.textContent = compactEUR(v);
    svg.append(label);
  }
  // Dates of this period along the bottom: its first and last day and a few between.
  const ticks = narrow || len < 10 ? 3 : 5;
  for (let t = 0; t < ticks; t += 1) {
    const i = Math.round((t / (ticks - 1)) * (len - 1));
    const label = el('text', { x: x(i), y: H - 6, class: 'fin-tick', 'text-anchor': t === 0 ? 'start' : t === ticks - 1 ? 'end' : 'middle' });
    label.textContent = shortDate(day(range.from, i));
    svg.append(label);
  }
  const line = (values) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  if (prev.length) svg.append(el('path', { d: line(prev), class: 'fin-compare-prev' }));
  if (cur.length) {
    svg.append(el('path', { d: line(cur), class: 'fin-compare-cur' }));
    svg.append(el('circle', { cx: x(cur.length - 1), cy: y(now), r: 4, class: 'fin-compare-end' }));
  }
  // Hover: a line down the day, a dot on each period's total that day, both in a tooltip.
  const wrap = h('div', { class: 'fin-chart-wrap' }, svg);
  const tip = chartTip(wrap, svg);
  const guide = el('line', { y1: T, y2: T + plotH, class: 'fin-compare-guide', visibility: 'hidden' });
  const dotCur = el('circle', { r: 4, class: 'fin-compare-end', visibility: 'hidden' });
  const dotPrev = el('circle', { r: 3.5, class: 'fin-compare-dot', visibility: 'hidden' });
  const hit = el('rect', { x: L, y: T, width: plotW, height: plotH, class: 'fin-compare-hit' });
  svg.append(guide, dotPrev, dotCur, hit);
  const hide = () => { for (const n of [guide, dotCur, dotPrev]) n.setAttribute('visibility', 'hidden'); tip.hide(); };
  hit.addEventListener('pointermove', (e) => {
    const box = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(len - 1, Math.round((((e.clientX - box.left) / box.width) * W - L) / plotW * (len - 1))));
    const at = (n, values, v) => {
      const on = i < values.length;
      n.setAttribute('visibility', on ? 'visible' : 'hidden');
      if (on) { n.setAttribute('cx', x(i)); n.setAttribute('cy', y(values[i])); }
      return on && v;
    };
    guide.setAttribute('x1', x(i)); guide.setAttribute('x2', x(i)); guide.setAttribute('visibility', 'visible');
    const a = at(dotCur, cur, [h('strong', {}, shortDate(day(range.from, i))), ' ', h('span', { class: 'fin-num' }, money(cur[i], 'EUR'))]);
    const b = at(dotPrev, prev, [h('span', { class: 'fin-muted' }, shortDate(day(prevRange.from, i))), ' ', h('span', { class: 'fin-num fin-muted' }, money(prev[i], 'EUR'))]);
    if (!a && !b) { tip.hide(); return; }
    tip.show([a, a && b && h('br'), b], x(i) / W, y(Math.max(cur[i] ?? 0, prev[i] ?? 0)) / H);
  });
  hit.addEventListener('pointerleave', hide);

  return h('section', { class: 'fin-card fin-pad', 'aria-labelledby': 'compare-h' },
    h('div', { class: 'fin-chart-head' }, h('h3', { id: 'compare-h', class: 'fin-label' }, 'Spending')),
    h('div', { class: 'fin-compare-head' },
      h('div', { class: 'fin-compare-now' },
        h('span', { class: 'fin-compare-name' }, periodName(range)),
        h('span', { class: 'fin-compare-value' }, h('span', { class: 'fin-num' }, money(now, 'EUR')),
          diff !== 0 && h('span', { class: `fin-num fin-compare-diff ${diff > 0 ? 'fin-neg' : 'fin-pos'}`, title: diff > 0 ? 'More than the period before by the same day' : 'Less than the period before by the same day' },
            `${diff > 0 ? '+' : '−'}${money(Math.abs(diff), 'EUR')}`))),
      h('div', { class: 'fin-compare-before' },
        h('span', { class: 'fin-compare-name' }, periodName(prevRange),
          partial && cur.length > 0 && h('span', { class: 'fin-muted' }, ` (same ${cur.length} day${cur.length === 1 ? '' : 's'})`)),
        h('span', { class: 'fin-compare-value fin-num' }, money(sameDay, 'EUR')),
        partial && h('span', { class: 'fin-stat-note' }, `${money(prev[prev.length - 1] ?? 0, 'EUR')} in all`))),
    wrap);
}

// A donut: `slices` ({ label, amount, slot }: slot 0–6 or 'other' picks the colour) around the total.
// Hover or focus a slice to read it in the middle (and in a tooltip beside it).
export const DONUT_SLOTS = 7;
export function donutChart(title, slices, total, { share }) {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const S = 220; const C = S / 2; const RO = 104; const RI = 70;
  const svg = el('svg', { viewBox: `0 0 ${S} ${S}`, class: 'fin-donut', role: 'group', 'aria-label': `${title}: ${slices.length} slices`, 'data-anim': `donut:${title}:${total}` });
  const centre = el('text', { x: C, y: C - 4, class: 'fin-donut-value', 'text-anchor': 'middle' });
  const caption = el('text', { x: C, y: C + 18, class: 'fin-donut-label', 'text-anchor': 'middle' });
  const wrap = h('div', { class: 'fin-donut-wrap' }, svg);
  const tip = chartTip(wrap, svg);
  const showTotal = () => { centre.textContent = money(total, 'EUR'); caption.textContent = 'Total'; tip.hide(); };
  const sum = slices.reduce((x, sl) => x + sl.amount, 0);
  const pt = (r, a) => `${(C + r * Math.sin(a)).toFixed(2)},${(C - r * Math.cos(a)).toFixed(2)}`;
  let a0 = 0;
  for (const sl of slices) {
    const a1 = a0 + Math.min((sl.amount / sum) * 2 * Math.PI, 2 * Math.PI - 1e-4);
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const path = el('path', {
      class: 'fin-slice', 'data-slot': sl.slot, tabindex: '0',
      d: `M${pt(RO, a0)}A${RO},${RO} 0 ${large} 1 ${pt(RO, a1)}L${pt(RI, a1)}A${RI},${RI} 0 ${large} 0 ${pt(RI, a0)}Z`,
      'aria-label': `${sl.label}: ${money(sl.amount, 'EUR')}, ${share(sl.amount)}`,
    });
    // The middle fits about 20 characters; the tooltip and the list beside it have the full name.
    const short = sl.label.length > 16 ? `${sl.label.slice(0, 15)}…` : sl.label;
    const mid = (a0 + a1) / 2;
    const show = () => {
      centre.textContent = money(sl.amount, 'EUR');
      caption.textContent = `${short} · ${share(sl.amount)}`;
      tip.show([h('strong', {}, sl.label), ' ', h('span', { class: 'fin-num' }, money(sl.amount, 'EUR')), ` · ${share(sl.amount)}`],
        (C + RO * Math.sin(mid)) / S, (C - RO * Math.cos(mid)) / S);
    };
    path.addEventListener('pointerenter', show);
    path.addEventListener('focus', show);
    path.addEventListener('pointerleave', showTotal);
    path.addEventListener('blur', showTotal);
    svg.append(path);
    a0 = a1;
  }
  showTotal();
  svg.append(centre, caption);
  return wrap;
}

// A category's name in Insights, the made-up ones included.
const catName = (id) => (id === REFUNDS_UNMATCHED ? 'Refunds with no expense category'
  : id === DIVIDENDS ? 'Dividends'
    : id ? catLabel(id) || 'Deleted category' : 'Uncategorised');
// The search showing a category's transactions (`search` as breakdownList's), or null.
const categorySearch = (search, id) => {
  if (!search || id === REFUNDS_UNMATCHED || id == null) return null;
  return id === DIVIDENDS ? search([], ['dividend']) : search([id]);
};

// The list under a category chart: every category with its amount and share of `total`, a category
// with subcategories opening to show them. `dot(id)` gives the attributes of a row's colour dot
// (matching its slice). `search(ids, types)` gives the search showing a row's transactions in the
// period (null: none). `extra` rows ({ label, amount, dot }) go last, without a link.
function breakdownList(rows, total, search, dot, extra = []) {
  const share = (amount) => (total > 0 ? `${Math.round((amount / total) * 100)}%` : '');
  const dotEl = (attrs) => h('span', { class: 'fin-dot', 'data-slot': 'none', ...attrs, 'aria-hidden': 'true' });
  // A category's row: its icon on a tint of its slice's colour (the dot's place).
  const iconOf = (id) => (id === DIVIDENDS ? 'coin' : id === REFUNDS_UNMATCHED ? 'refund' : catIconName(id));
  const icoEl = (id, attrs) => h('span', { class: 'fin-break-ico', 'data-slot': 'none', ...attrs, 'aria-hidden': 'true' }, icon(iconOf(id)));
  // A row's name opens its transactions (not the row of an opening list, whose name opens it, nor a
  // parent's own part, without a category of its own to search for).
  const searchOf = (id) => categorySearch(search, id);
  const row = (label, amount, child, to, attrs, id) => h('div', { class: `fin-break-row fin-break-row--dot${child ? ' fin-break-child' : ''}${id !== undefined && !child ? ' fin-break-row--ico' : ''}` },
    child ? h('span', { 'aria-hidden': 'true' }) : id !== undefined ? icoEl(id, attrs) : dotEl(attrs),
    to ? pageLink(label, to, 'fin-break-name fin-break-link') : h('span', { class: 'fin-break-name' }, label),
    h('span', { class: 'fin-num fin-break-amt' }, money(amount, 'EUR')),
    h('span', { class: 'fin-num fin-break-pct fin-muted' }, share(amount)));
  const line = (id, amount, child = false, { linked = true } = {}) =>
    row(child ? (category(id)?.name ?? catName(id)) : catName(id), amount, child, linked && searchOf(id), child ? null : dot(id), id);
  return h('ul', { class: 'fin-break' },
    rows.map((c) => h('li', {},
      c.children.length
        ? h('details', {},
          h('summary', {}, line(c.id, c.amount, false, { linked: false })),
          h('div', { class: 'fin-break-children' }, c.children.map((k) => line(k.id, k.amount, true)),
            c.amount - c.children.reduce((x, k) => x + k.amount, 0) !== 0 &&
              line(null, c.amount - c.children.reduce((x, k) => x + k.amount, 0), true, { linked: false }),
            searchOf(c.id) && h('p', { class: 'fin-break-all' }, pageLink(`See all of ${catName(c.id)}`, searchOf(c.id), 'fin-link fin-link-sm'))))
        : line(c.id, c.amount))),
    extra.map((x) => h('li', {}, row(x.label, x.amount, false, null, x.dot))));
}

// The colour slot of each of `rows` by rank, as on the donuts: the biggest seven, then Other.
const slotsOf = (rows) => {
  const positive = rows.filter((c) => c.amount > 0);
  return (id) => {
    const i = positive.findIndex((c) => c.id === id);
    return i < 0 ? null : i < DONUT_SLOTS ? String(i) : 'other';
  };
};

// Rings around a summary: `outer` and `inner` are segments ({ label, amount, attrs, share }) laid
// round from the top, a full turn being `base`; what's left of a ring shows as its track. With no
// `outer` (null), the inner segments make a single ring.
// `summary` is [caption, value, note, last, lastClass] for the middle. Hover or focus a segment to read
// it in the middle (and in a tooltip beside it).
function ringsChart(title, outer, inner, base, summary) {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const S = 240; const C = S / 2; const WIDTH = 9; const R_OUT = 112; const R_IN = 97;
  const svg = el('svg', { viewBox: `0 0 ${S} ${S}`, class: 'fin-rings', role: 'group', 'aria-label': title, 'data-anim': `rings:${title}:${base}:${summary?.[1] ?? ''}` });
  const wrap = h('div', { class: 'fin-rings-wrap' }, svg);
  const tip = chartTip(wrap, svg);
  const CLASSES = ['fin-rings-cap', 'fin-rings-value', 'fin-rings-note', 'fin-rings-last'];
  const lines = [C - 28, C + 2, C + 24, C + 45].map((y, i) => el('text', { x: C, y, class: CLASSES[i], 'text-anchor': 'middle' }));
  const write = ([cap, value, note, last = '', cls = '']) => {
    [cap, value, note, last].forEach((t, i) => { lines[i].textContent = t; });
    lines[3].setAttribute('class', `fin-rings-last${cls ? ` ${cls}` : ''}`);
  };
  const pt = (r, a) => `${(C + r * Math.sin(a)).toFixed(2)},${(C - r * Math.cos(a)).toFixed(2)}`;
  const ring = (segments, r) => {
    svg.append(el('circle', { cx: C, cy: C, r, class: 'fin-rings-track', 'stroke-width': WIDTH }));
    // A gap between segments the width of the rounded ends, and a little more.
    const gap = segments.length > 1 ? (WIDTH + 3) / r : 0;
    let a0 = 0;
    for (const sg of segments) {
      if (a0 >= 2 * Math.PI - 1e-3) break;
      const span = Math.min((sg.amount / base) * 2 * Math.PI, 2 * Math.PI - a0);
      const from = a0 + gap / 2;
      const to = Math.max(from + 1e-3, a0 + span - gap / 2);
      const whole = to - from >= 2 * Math.PI - 1e-3;
      const path = el('path', {
        class: 'fin-rings-seg', tabindex: '0', 'stroke-width': WIDTH, 'data-slot': 'none', ...sg.attrs,
        d: whole ? `M${pt(r, 0)}A${r},${r} 0 1 1 ${pt(r, Math.PI)}A${r},${r} 0 1 1 ${pt(r, 0)}`
          : `M${pt(r, from)}A${r},${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${pt(r, to)}`,
        'aria-label': `${sg.label}: ${money(sg.amount, 'EUR')}, ${sg.share}`,
      });
      const mid = (from + to) / 2;
      const short = sg.label.length > 18 ? `${sg.label.slice(0, 17)}…` : sg.label;
      const show = () => {
        svg.classList.add('is-lit');
        path.classList.add('is-lit');
        write([short, money(sg.amount, 'EUR'), sg.share]);
        tip.show([h('strong', {}, sg.label), ' ', h('span', { class: 'fin-num' }, money(sg.amount, 'EUR')), ` · ${sg.share}`],
          (C + r * Math.sin(mid)) / S, (C - r * Math.cos(mid)) / S);
      };
      const hide = () => { svg.classList.remove('is-lit'); path.classList.remove('is-lit'); write(summary); tip.hide(); };
      path.addEventListener('pointerenter', show);
      path.addEventListener('focus', show);
      path.addEventListener('pointerleave', hide);
      path.addEventListener('blur', hide);
      svg.append(path);
      a0 += span;
    }
  };
  if (outer) ring(outer, R_OUT);
  ring(inner, outer ? R_IN : R_OUT);
  write(summary);
  svg.append(...lines);
  return wrap;
}

// Cash flow rings: income on the outer ring and spending on the inner one, on the same scale (the
// larger of the two), with what was spent of the income in the middle and what's left or over. What
// one ring falls short of the other shows as its empty track: on the outer ring, spending that income
// didn't cover; on the inner one, what was saved. Beside it, the lists of income and of
// spending by category. Spending keeps the donut colours; income is in shades of green by rank.
// `spendingOnly` (credit cards, whose payments are transfers): a single ring of spending, its list.
export function cashflowRings(r, searchSpend, searchEarn, { spendingOnly = false } = {}) {
  const income = spendingOnly ? 0 : Math.max(0, r.income);
  const spent = Math.max(0, r.expenses);
  const base = Math.max(income, spent);
  const over = spent - income;
  const pct = (amount, total) => (total > 0 ? `${Math.round((amount / total) * 100)}%` : '');
  const top = (rows) => {
    const positive = rows.filter((c) => c.amount > 0);
    const kept = positive.slice(0, DONUT_SLOTS);
    const rest = positive.slice(DONUT_SLOTS).reduce((sum, c) => sum + c.amount, 0);
    return { kept, rest };
  };
  // Income shades: the biggest category in full green, each next one lighter.
  const SHADES = [1, 0.78, 0.62, 0.5, 0.4, 0.32, 0.26];
  const earnRank = r.earning.filter((c) => c.amount > 0).map((c) => c.id);
  const shadeOf = (id) => {
    const i = earnRank.indexOf(id);
    return { 'data-tone': 'pos', style: `--shade: ${i < 0 ? 0 : i < SHADES.length ? SHADES[i] : 0.18}` };
  };
  const inTotal = income;
  const ins = top(r.earning);
  const outer = [
    ...ins.kept.map((c) => ({ label: catName(c.id), amount: c.amount, attrs: shadeOf(c.id), share: pct(c.amount, inTotal) })),
    ...(ins.rest > 0 ? [{ label: 'Other income', amount: ins.rest, attrs: { 'data-tone': 'pos', style: '--shade: 0.18' }, share: pct(ins.rest, inTotal) }] : []),
  ];
  const slotOf = slotsOf(r.spending);
  const outs = top(r.spending);
  const inner = [
    ...outs.kept.map((c) => ({ label: catName(c.id), amount: c.amount, attrs: { 'data-slot': slotOf(c.id) }, share: pct(c.amount, spent) })),
    ...(outs.rest > 0 ? [{ label: 'Other', amount: outs.rest, attrs: { 'data-slot': 'other' }, share: pct(outs.rest, spent) }] : []),
  ];
  const earning = r.earning.filter((c) => c.amount !== 0);
  const spending = r.spending.filter((c) => c.amount !== 0);
  const kinds = spending.length;
  const summary = spendingOnly
    ? ['Spent', money(spent, 'EUR'), kinds ? `in ${kinds} categor${kinds === 1 ? 'y' : 'ies'}` : '']
    : ['Spent', money(spent, 'EUR'), `of ${money(income, 'EUR')} income`,
      ...(base === 0 ? [] : over > 0 ? [`${money(over, 'EUR')} over`, 'fin-neg'] : [`${money(-over, 'EUR')} left`, 'fin-pos'])];
  const head = (label, n, total) => h('div', { class: 'fin-rings-head' },
    h('span', {}, label, h('span', { class: 'fin-muted' }, ` · ${n}`)),
    h('span', { class: 'fin-num' }, money(total, 'EUR')));
  const spendList = [
    head('Spending', spending.length, spent),
    spending.length
      ? breakdownList(spending, spent, searchSpend, (id) => ({ 'data-slot': slotOf(id) ?? 'none' }))
      : h('p', { class: 'fin-empty' }, 'No spending in this period.'),
  ];
  return h('section', { class: 'fin-card fin-pad', 'aria-labelledby': 'rings-h' },
    h('h3', { id: 'rings-h', class: 'fin-label' }, spendingOnly ? 'Spending by category' : 'Cash flow by category'),
    h('div', { class: 'fin-rings-card' },
      h('div', { class: 'fin-rings-side' },
        ringsChart(spendingOnly ? `Spending: ${money(spent, 'EUR')}` : `Cash flow: spent ${money(spent, 'EUR')} of ${money(income, 'EUR')} income`,
          spendingOnly ? null : outer, inner, base || 1, summary),
        !spendingOnly && h('ul', { class: 'fin-legend fin-rings-key', 'aria-label': 'Rings' },
          h('li', {}, 'Outer ring: income'), h('li', {}, 'Inner ring: spending'))),
      h('div', { class: 'fin-rings-lists' },
        !spendingOnly && [
          head('Income', earning.length, income),
          earning.length
            ? breakdownList(earning, inTotal, searchEarn, shadeOf)
            : h('p', { class: 'fin-empty' }, 'No income in this period.'),
        ],
        spendList)));
}

// Where a period's money came from and went: a Sankey chart (model.js cashflowFlows). Income
// categories on the left flow into the cash flow, which flows out to the spending categories and to
// what was saved, and each spending category on to its subcategories (not on a phone, too narrow).
// Spending keeps its donut colour. Hover or focus a category to read it and light its flows; a
// category opens its transactions in the period. `searchSpend` and `searchEarn` are breakdownList's.
export function cashflowSankey(r, searchSpend, searchEarn) {
  const flows = cashflowFlows(r);
  if (!flows) return null;
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const narrow = isPhone();
  const nodes = flows.nodes.filter((n) => !narrow || n.col < 3);
  const keys = new Set(nodes.map((n) => n.key));
  const links = flows.links.filter((l) => keys.has(l.from) && keys.has(l.to));
  const cols = Math.max(...nodes.map((n) => n.col)) + 1;
  const W = narrow ? 380 : 760; const PLOT = narrow ? 300 : 340; const NODE = narrow ? 10 : 12;
  const GAP = narrow ? 5 : 7; const PAD = 8;
  const colX = (c) => (c / (cols - 1)) * (W - NODE);
  // One scale for every column, the one that lets the fullest of columns 0–2 fit with its gaps.
  const inCol = (c) => nodes.filter((n) => n.col === c);
  const k = Math.min(...[0, 1, 2].map((c) => inCol(c)).filter((list) => list.length)
    .map((list) => (PLOT - GAP * (list.length - 1)) / list.reduce((s, n) => s + n.value, 0)));
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  for (const c of [0, 1, 2]) {
    const list = inCol(c);
    const height = list.reduce((s, n) => s + Math.max(1, n.value * k), 0) + GAP * (list.length - 1);
    let y = PAD + (PLOT - height) / 2;
    for (const n of list) {
      Object.assign(n, { x: colX(c), y, h: Math.max(1, n.value * k), outY: 0, inY: 0 });
      y += n.h + GAP;
    }
  }
  // Subcategories start level with their category, pushed down past the ones above.
  let floor = 0;
  for (const n of inCol(3)) {
    const parent = byKey.get(links.find((l) => l.to === n.key).from);
    const y = Math.max(parent.y + parent.outY, floor);
    Object.assign(n, { x: colX(3), y, h: Math.max(1, n.value * k), outY: 0, inY: 0 });
    parent.outY += n.value * k;
    floor = y + n.h + 3;
  }
  for (const n of inCol(3)) byKey.get(links.find((l) => l.to === n.key).from).outY = 0;
  const H = Math.max(PLOT + PAD * 2, floor + PAD);

  const name = (n) => (n.kind === 'cash' ? 'Cash flow' : n.kind === 'saved' ? 'Saved' : n.kind === 'deficit' ? 'From savings'
    : n.cat == null ? 'Other' : n.kind === 'sub' ? category(n.cat)?.name ?? catName(n.cat) : catName(n.cat));
  const share = (v) => (flows.income > 0 ? ` · ${Math.round((v / flows.income) * 100)}% of income` : '');
  const tone = (n) => (n.kind === 'deficit' ? 'neg' : n.slot == null ? 'pos' : null);
  const searchOf = (n) => (n.kind === 'income' ? categorySearch(searchEarn, n.cat)
    : n.kind === 'spend' || n.kind === 'sub' ? categorySearch(searchSpend, n.cat) : null);

  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H.toFixed(0)}`, class: 'fin-sankey', role: 'group',
    'aria-label': `Where the money went: ${money(flows.income, 'EUR')} of income, ${money(flows.spent, 'EUR')} of spending`,
  });
  const wrap = h('div', { class: 'fin-sankey-wrap' }, svg);
  const tip = chartTip(wrap, svg);
  const linkEls = [];
  for (const l of links) {
    const s = byKey.get(l.from); const t = byKey.get(l.to);
    const w = l.value * k;
    const x0 = s.x + NODE; const x1 = t.x; const xm = (x0 + x1) / 2;
    const y0 = s.y + s.outY; const y1 = t.y + t.inY;
    s.outY += w; t.inY += w;
    const coloured = t.col === 1 ? s : t; // a flow takes the colour of its category
    const path = el('path', {
      class: 'fin-sankey-link', 'data-slot': coloured.slot ?? 'none', 'data-tone': tone(coloured) ?? 'none',
      d: `M${x0},${y0}C${xm},${y0} ${xm},${y1} ${x1},${y1}L${x1},${y1 + w}C${xm},${y1 + w} ${xm},${y0 + w} ${x0},${y0 + w}Z`,
    });
    path.dataset.from = l.from; path.dataset.to = l.to;
    path.addEventListener('pointerenter', () => tip.show([h('strong', {}, `${name(s)} → ${name(t)}`), ' ',
      h('span', { class: 'fin-num' }, money(l.value, 'EUR'))], (xm) / W, (y1 + w / 2) / H));
    path.addEventListener('pointerleave', () => tip.hide());
    linkEls.push(path);
    svg.append(path);
  }
  const light = (key) => {
    svg.classList.toggle('is-lit', key != null);
    for (const p of linkEls) p.classList.toggle('is-lit', p.dataset.from === key || p.dataset.to === key);
  };
  for (const n of nodes) {
    const to = searchOf(n);
    const rect = el('rect', {
      class: 'fin-sankey-node', x: n.x, y: n.y, width: NODE, height: n.h, rx: Math.min(3, n.h / 2),
      'data-slot': n.slot ?? 'none', 'data-tone': tone(n) ?? 'none', tabindex: '0',
      'aria-label': `${name(n)}: ${money(n.value, 'EUR')}${share(n.value)}`, ...(to && { role: 'link' }),
    });
    const show = () => {
      light(n.key);
      tip.show([h('strong', {}, name(n)), ' ', h('span', { class: 'fin-num' }, money(n.value, 'EUR')), share(n.value)],
        (n.x + NODE / 2) / W, n.y / H);
    };
    const hide = () => { light(null); tip.hide(); };
    rect.addEventListener('pointerenter', show);
    rect.addEventListener('focus', show);
    rect.addEventListener('pointerleave', hide);
    rect.addEventListener('blur', hide);
    if (to) {
      const open = () => { setView(to); render(); };
      rect.addEventListener('click', open);
      rect.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    }
    svg.append(rect);
    // Labels sit beside their node, towards the middle for the last two columns; a node too thin for
    // its name is read by hovering it.
    if (n.kind === 'cash' ? narrow : n.h < 10) continue;
    const left = n.col >= 2;
    const lx = left ? n.x - 6 : n.x + NODE + 6;
    const two = n.h >= 22 || n.kind === 'cash';
    const cy = n.y + n.h / 2;
    const max = narrow ? 16 : 24;
    const label = name(n).length > max ? `${name(n).slice(0, max - 1)}…` : name(n);
    const text = el('text', { class: 'fin-sankey-label', x: lx, y: two ? cy - 2 : cy + 3, 'text-anchor': left ? 'end' : 'start' });
    const t1 = el('tspan', { class: 'fin-sankey-name' });
    t1.textContent = label;
    text.append(t1);
    if (two) {
      const t2 = el('tspan', { class: 'fin-sankey-amt', x: lx, dy: 12 });
      t2.textContent = money(n.value, 'EUR');
      text.append(t2);
    }
    svg.append(text);
  }
  return h('section', { class: 'fin-card fin-pad', 'aria-labelledby': 'sankey-h' },
    h('div', { class: 'fin-chart-head' }, h('h3', { id: 'sankey-h', class: 'fin-label' }, 'Where the money went')),
    wrap,
    h('p', { class: 'fin-hint' }, narrow ? 'Tap a category to see its transactions.' : 'Click a category to see its transactions.'));
}

// What investments are made of today: a donut by holding (the biggest seven, the rest as Other), by
// currency, or by account when `holdings` span several, over the list with each one's value and share.
export let allocationBy = 'holding'; // or 'currency' or 'account'; kept while the page is open
export function allocationCard(holdings, key) {
  const rateOf = (c) => latestRate(c) ?? 1;
  const priced = holdings.map((x) => ({ x, value: convert(holdingValue(x) ?? 0, rateOf(x.currency)) })).filter((r) => r.value > 0);
  if (!priced.length) return null;
  const byAccount = new Set(priced.map(({ x }) => x.accountId)).size > 1;
  const by = allocationBy === 'account' && !byAccount ? 'holding' : allocationBy;
  const groups = new Map();
  for (const { x, value } of priced) {
    const id = by === 'currency' ? x.currency : by === 'account' ? x.accountId : x.id;
    const g = groups.get(id) ?? {
      id, amount: 0, n: 0,
      label: by === 'currency' ? x.currency : by === 'account' ? state.accounts.find((a) => a.id === x.accountId)?.name ?? '' : x.symbol,
      sub: by === 'holding' ? x.name ?? '' : '',
    };
    g.amount += value;
    g.n += 1;
    groups.set(id, g);
  }
  const rows = [...groups.values()].sort((a, b) => b.amount - a.amount);
  if (by !== 'holding') rows.forEach((g) => { g.sub = `${g.n} holding${g.n === 1 ? '' : 's'}`; });
  const total = rows.reduce((sum, g) => sum + g.amount, 0);
  const share = (amount) => (total > 0 ? `${Math.round((amount / total) * 100)}%` : '');
  const slices = rows.slice(0, DONUT_SLOTS).map((g, i) => ({ label: g.sub && by === 'holding' ? `${g.label} · ${g.sub}` : g.label, amount: g.amount, slot: String(i) }));
  const rest = rows.slice(DONUT_SLOTS).reduce((sum, g) => sum + g.amount, 0);
  if (rest > 0) slices.push({ label: 'Other', amount: rest, slot: 'other' });
  const pick = (b) => { allocationBy = b; render(`alloc-${key}-${b}`); };
  return h('section', { class: 'fin-card fin-pad', 'aria-labelledby': `alloc-${key}-h` },
    h('div', { class: 'fin-chart-head' },
      h('h3', { id: `alloc-${key}-h`, class: 'fin-label' }, 'Allocation today'),
      h('div', { class: 'fin-tabs fin-tabs-sm', role: 'group', 'aria-label': 'Allocation by' },
        [['holding', 'By holding'], ['currency', 'By currency'], byAccount && ['account', 'By account']].filter(Boolean).map(([b, label]) => h('button', {
          type: 'button', class: 'fin-tab', 'aria-pressed': String(by === b), 'data-key': `alloc-${key}-${b}`, onclick: () => pick(b),
        }, label)))),
    donutChart(`Allocation by ${by}`, slices, total, { share }),
    h('ul', { class: 'fin-break' }, rows.map((g, i) => h('li', {},
      h('div', { class: 'fin-break-row fin-break-row--dot' },
        h('span', { class: 'fin-dot', 'data-slot': i < DONUT_SLOTS ? String(i) : 'other', 'aria-hidden': 'true' }),
        h('span', { class: 'fin-break-name' }, g.label, g.sub && h('span', { class: 'fin-sub' }, g.sub)),
        h('span', { class: 'fin-num fin-break-amt' }, money(g.amount, 'EUR')),
        h('span', { class: 'fin-num fin-break-pct fin-muted' }, share(g.amount)))))),
    infoNote('How it’s worked out', 'At today’s prices. Holdings without a price are left out.'));
}

// The whole Insights panel for some accounts (a Set of ids) or all of them (null).
// Answers from the database's insight functions, by question, kept until something they depend on
// is saved. `ask` returns undefined while one is on its way, and draws again when it arrives.
export const answers = new Map();
export function ask(name, args) {
  const key = `${name}:${JSON.stringify(args)}`;
  const hit = answers.get(key);
  if (hit) return hit.value;
  const entry = {};
  answers.set(key, entry);
  rpc(name, args)
    .then((value) => { entry.value = value; renderWhenIdle(); })
    .catch((err) => { answers.delete(key); say(`Couldn’t load Insights: ${err.message}`); });
  return undefined;
}
// Insights for a period (see model.js insightsFrom), or undefined while the database works it out.
// Counts up to today: transactions dated later (scheduled ones) haven't happened yet.
export function insightsFor(range, accountIds, onlyCategory = null) {
  const totals = ask('insight_totals', {
    p_from: range.from, p_to: range.to > today() ? today() : range.to, p_accounts: accountIds ? [...accountIds] : null, p_only: onlyCategory, p_rates: ratesArg(),
  });
  return totals && insightsFrom(totals, { ...range, categories: state.categories });
}

// `spendingOnly` (credit cards): just spending, no income, net or savings. `balanceOf` (an account's
// own tab): its balance over the period, after the cards and before the other charts.
export function insightsPanel(accountIds, { spendingOnly = false, balanceOf = null } = {}) {
  // "All time" starts at the first transaction of these accounts (from the account totals).
  const firsts = state.accounts.filter((a) => !accountIds || accountIds.has(a.id)).map((a) => totalsOf(a.id).first).filter(Boolean);
  const first = firsts.reduce((min, d) => (d < min ? d : min), today());
  const range = periodRange(insightsPeriod.preset, today(), { from: insightsPeriod.from, to: insightsPeriod.to, first });
  if (range.from > range.to) [range.from, range.to] = [range.to, range.from];
  // The same length of time just before, to compare with (this year → last year).
  const prevRange = previousRange(range);
  const whole = completeMonths(range.from, range.to, today());
  const r = insightsFor(range, accountIds);
  const p = insightsFor(prevRange, accountIds);
  const avgR = whole && whole.months >= 2 ? insightsFor(whole, accountIds) : null;
  if (!r || !p || avgR === undefined) {
    return h('div', { class: 'fin-insights' }, periodControls(range), loader('Working out Insights…'));
  }
  const rate = r.savingsRate == null ? '—' : `${Math.round(r.savingsRate * 100)}%`;
  const searchFor = (cats, types) => ({
    name: 'search', cats, types, accounts: accountIds ? [...accountIds] : [], from: range.from, to: range.to > today() ? today() : range.to, // the same period as the totals
  });
  // Each category opens its transactions in the period (in these accounts) as search results;
  // uncategorised ones only of the chart's own kind.
  const searchSpend = (ids, types) => searchFor(ids, types ?? (ids[0] === '' ? ['expense', 'refund'] : []));
  const searchEarn = (ids, types) => searchFor(ids, types ?? (ids[0] === '' ? ['income'] : []));
  const vs = (now, before) => h('p', { class: 'fin-stat-note' }, versus(now, before, prevRange));
  const avg = avgR ? {
    months: whole.months,
    r: avgR,
    note: `over ${whole.months} months, ${monthLabel(whole.from.slice(0, 7))} – ${monthLabel(whole.to.slice(0, 7))}`,
  } : null;
  return h('div', { class: 'fin-insights' },
    periodControls(range),
    h('dl', { class: 'fin-stats' },
      !spendingOnly && h('div', {}, h('dt', {}, 'Income'), h('dd', { class: 'fin-pos' }, money(r.income, 'EUR')), vs(r.income, p.income)),
      h('div', {}, h('dt', {}, 'Spending'), h('dd', { class: 'fin-neg' }, money(r.expenses, 'EUR')),
        vs(r.expenses, p.expenses),
        r.refunds > 0 && h('p', { class: 'fin-stat-note' }, `after ${money(r.refunds, 'EUR')} of refunds`)),
      !spendingOnly && h('div', {}, h('dt', {}, 'Net'), h('dd', { class: tone(r.net) }, signed(r.net, 'EUR')),
        h('p', { class: 'fin-stat-note' }, `${signed(p.net, 'EUR')} the ${prevLabel(prevRange)}`)),
      !spendingOnly && h('div', {}, h('dt', {}, 'Saved'), h('dd', {}, rate),
        h('p', { class: 'fin-stat-note' }, 'of income')),
      // Averages over the whole months of the period that have ended (not this month, still going).
      avg && h('div', {}, h('dt', {}, 'Average spending a month'), h('dd', { class: 'fin-neg' }, money(Math.round(avg.r.expenses / avg.months), 'EUR')),
        h('p', { class: 'fin-stat-note' }, avg.note)),
      avg && !spendingOnly && h('div', {}, h('dt', {}, 'Average income a month'), h('dd', { class: 'fin-pos' }, money(Math.round(avg.r.income / avg.months), 'EUR')),
        h('p', { class: 'fin-stat-note' }, avg.note))),
    // An account's own tab: its balance over the period, first of the charts.
    balanceOf && balanceChart(balanceOf, range),
    r.count === 0
      ? h('p', { class: 'fin-notice' }, spendingOnly
        ? 'No spending in this period. Payments to the card are transfers, so they don’t count.'
        : 'No income or spending in this period. Transfers between your accounts don’t count.')
      : [
        !spendingOnly && cashflowSankey(r, searchSpend, searchEarn),
        spendingCompareChart(r, p, range, prevRange),
        cashflowRings(r, searchSpend, searchEarn, { spendingOnly }),
      ],
    infoNote('How it’s worked out', 'Transfers between your accounts, opening balances and transactions after today aren’t counted. Loans and repayments count only what isn’t owed back, refunds lower spending (in their first category that isn’t an income one, like a salary), and a transaction with several categories counts under its first one.'));
}

// An account's balance over a period, in its own currency, at the end of each day, week or month
// (from the database's balances_at), up to today.
export function balanceChart(account, range) {
  const to = range.to > today() ? today() : range.to;
  const { ends } = historyPoints(range.from, to);
  if (ends.length < 2) return null;
  const runs = ask('balances_at', { p_dates: ends.map((e) => e.date), p_accounts: [account.id], p_native: true });
  if (!runs) return h('section', { class: 'fin-card fin-pad' }, skeleton('Working out the balance…', 'chart'));
  const values = runMap(runs).get(account.id)?.values ?? [];
  return h('section', { class: 'fin-card fin-pad' }, timeChart(ends.map((e, i) => ({ date: e.date, v: Number(values[i] ?? 0) })), {
    id: `bal-${account.id}`, title: 'Balance', unit: `in ${account.currency}`, format: (v) => money(v, account.currency), wide: true,
  }));
}

// Under an account's balance: how it moved over the last 30 days (in its own currency, from
// balances_at) and the line it took; null while it loads or with too little history.
export function balanceTrend(account) {
  const to = today();
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - 30 * 864e5).toISOString().slice(0, 10);
  const { ends } = historyPoints(from, to, { dailyUpTo: 120 });
  if (ends.length < 2) return null;
  const runs = ask('balances_at', { p_dates: ends.map((e) => e.date), p_accounts: [account.id], p_native: true });
  if (!runs) return null;
  const values = (runMap(runs).get(account.id)?.values ?? []).map(Number);
  if (values.length < 2 || values.every((v) => v === values[0])) return null;
  const change = values.at(-1) - values[0];
  return [
    h('p', { class: `fin-stat-note fin-stat-day ${tone(change)}` },
      change !== 0 && h('span', { 'aria-hidden': 'true' }, change > 0 ? '▲ ' : '▼ '), change === 0 ? 'same as 30 days ago' : `${signed(change, account.currency)} in 30 days`),
    h('div', { class: `fin-stat-spark ${change >= 0 ? 'is-up' : 'is-down'}` }, sparkline(values, { height: 40, anim: `bal-${account.id}` })),
  ];
}

// The period of the same length just before `range`.
export const previousRange = previousPeriod;
export const prevLabel = ({ from, to }) => `${fullDate(from)} – ${fullDate(to)}`;
// "+12% vs 1 Jan 2025 – 31 Dec 2025", "new", or "same as …".
export function versus(now, before, prevRange) {
  if (!before) return now ? `nothing in ${prevLabel(prevRange)}` : '';
  const pct = Math.round(((now - before) / Math.abs(before)) * 100);
  return pct === 0 ? `same as ${prevLabel(prevRange)}` : `${pct > 0 ? '+' : ''}${pct}% vs ${prevLabel(prevRange)}`;
}

// Insights across all accounts: income and spending, net worth, investments, and assets.
export function renderInsights() {
  const tab = INSIGHT_TABS.includes(view.tab) ? view.tab : 'spending';
  const worth = tab === 'networth';
  const pick = (t) => { setView({ name: 'insights', ...(t !== 'spending' && { tab: t }) }); render(`ins-tab-${t}`); };
  return h('div', {},
    h('div', { class: 'fin-account-head' },
      h('div', {}, h('h2', { class: 'fin-title', id: 'insights-h', tabindex: '-1' }, 'Insights'))),
    h('div', { class: 'fin-tabs', role: 'group', 'aria-label': 'Insights view' },
      [['spending', 'Income and spending', 'in-out'], ['networth', 'Net worth', 'layers'],
        ['investments', 'Investments', 'type-investment'], ['assets', 'Assets', 'asset-home']].map(([t, label, ic]) => h('button', {
        type: 'button', class: 'fin-tab', 'aria-pressed': String(tab === t), 'data-key': `ins-tab-${t}`, onclick: () => pick(t),
      }, icon(ic), label))),
    worth ? renderNetWorth() : tab === 'assets' ? renderAssets() : tab === 'investments' ? renderInvestments() : insightsPanel(null));
}

// ── net worth over time ──────────────────────────────────────────────────────

// An investment account's market value today in EUR, or null when it has no holdings.
export function holdingsValueEUR(a) {
  if (!state.holdings.some((x) => x.accountId === a.id)) return null;
  return convert(accountValue(a), latestRate(a.currency) ?? 1);
}

// Once a day, keep what each investment account is worth at market prices, so the net-worth
// history shows real values from today on instead of what was put in.
export function recordSnapshot() {
  if (missingTables().includes('snapshots')) return;
  const values = {};
  for (const a of state.accounts) {
    if (a.type !== 'investment' || a.archived) continue;
    const v = holdingsValueEUR(a);
    if (v != null) values[a.id] = v;
  }
  if (!Object.keys(values).length) return;
  const existing = state.snapshots.find((x) => x.date === today());
  if (existing && JSON.stringify(existing.values) === JSON.stringify(values)) return;
  if (existing) existing.values = values;
  else state.snapshots.push({ id: today(), date: today(), values });
  persist();
}

// Transactions a view needs beyond the page's own, fetched once per page (`filter` is a PostgREST
// filter, e.g. '&kind=eq.dividend'). Whether they're here yet; draws again when they arrive.
export const fetchedSets = new Map(); // key → 'loading' | 'done'
export function transactionsLoaded(key, filter) {
  if (transactionsComplete() || fetchedSets.get(key) === 'done') return true;
  if (!fetchedSets.has(key)) {
    fetchedSets.set(key, 'loading');
    fetchTransactions(() => selectAll('transactions', 'id', filter))
      .then(() => { fetchedSets.set(key, 'done'); renderWhenIdle(); })
      .catch((err) => { fetchedSets.delete(key); say(`Couldn’t load the transactions: ${err.message}`); });
  }
  return false;
}

// A transaction in EUR, at its own rate (today's while it has none).
export const inEur = (t) => convert(t.amount, t.rate ?? latestRate(state.accounts.find((a) => a.id === t.accountId)?.currency ?? 'EUR') ?? 1);
// Net worth history estimates investments without buys and sells from what was put in (model.js).
export const estimateOpts = { paidIn: (a) => convert(totalsOf(a.id).balance, latestRate(a.currency) ?? 1), first: (a) => totalsOf(a.id).first };

// "+7.2% a year", or the plain return when it's under a year; with a note on what it covers.
export function returnText(sum) {
  if (sum.annual != null) return { text: `${sum.annual >= 0 ? '+' : ''}${num(sum.annual * 100)}% a year`, value: sum.annual };
  if (sum.simple != null) return { text: `${sum.simple >= 0 ? '+' : ''}${num(sum.simple * 100)}%`, value: sum.simple, short: true };
  return null;
}

// Money in and out of investment accounts for their return, in EUR: an account whose holdings all
// have buys and sells counts those, its dividends and its holdings' value today; any other counts the
// money moved in and out of it and its value today. A dividend belongs to the account of its holding
// when that's one of `accounts`, else to the account it landed in, so none counts twice.
export function returnFlows(accounts, dividends) {
  const rateOf = (c) => latestRate(c) ?? 1;
  const ids = new Set(accounts.map((a) => a.id));
  const holdingAccount = new Map(state.holdings.map((x) => [x.id, x.accountId]));
  const owner = (t) => (ids.has(holdingAccount.get(t.holdingId)) ? holdingAccount.get(t.holdingId) : t.accountId);
  const divFlows = (list) => list.map((t) => ({ date: t.date, amount: inEur(t) }));
  return accounts.flatMap((a) => {
    const own = state.holdings.filter((x) => x.accountId === a.id);
    const mine = dividends.filter((t) => owner(t) === a.id);
    if (own.length > 0 && own.every((x) => lotsOfHolding(x.id).length)) {
      return [
        ...own.flatMap((x) => lotFlows(lotsOfHolding(x.id)).map((f) => ({ date: f.date, amount: convert(f.amount, rateOf(x.currency)) }))),
        ...divFlows(mine),
        { date: today(), amount: own.reduce((sum, x) => sum + convert(holdingValue(x) ?? 0, rateOf(x.currency)), 0) },
      ];
    }
    return [
      ...state.transactions.filter((t) => t.accountId === a.id && t.date <= today() && !(t.kind === 'dividend' && owner(t) === a.id))
        .map((t) => ({ date: t.date, amount: -inEur(t) })),
      ...divFlows(mine.filter((t) => t.accountId !== a.id)),
      { date: today(), amount: convert(accountValue(a), rateOf(a.currency)) },
    ];
  });
}

// Portugal's PPR deduction for this year: what went into the retirement savings accounts among
// `accounts` since 1 January, the deduction that gives, and what more would get all of it. On one
// account's tab, other PPRs aren't counted (the limit is for all of them), so it says where to look.
export function pprCard(accounts) {
  const pprs = accounts.filter((a) => a.investmentKind === 'retirement');
  if (!pprs.length) return null;
  const year = today().slice(0, 4);
  const paid = pprs.reduce((sum, a) => sum + paidInBetween(a, state, `${year}-01-01`, today(), (c) => latestRate(c) ?? 1), 0);
  const d = pprDeduction(paid, Number(year), state.settings.birthYear);
  const others = state.accounts.some((a) => !a.archived && a.investmentKind === 'retirement' && !pprs.includes(a));
  const bar = h('span', { class: 'fin-usage-bar', 'data-level': d.left === 0 ? 'done' : 'ok' });
  bar.style.setProperty('--used', `${Math.min(100, Math.round((paid / d.full) * 100))}%`);
  return h('section', { class: 'fin-card fin-pad', 'aria-labelledby': 'ppr-h' },
    h('h3', { id: 'ppr-h', class: 'fin-label' }, `PPR tax deduction, ${year}`),
    h('p', { class: 'fin-goal-figures' }, h('strong', {}, money(d.deduction, 'EUR')), ` of ${money(d.limit, 'EUR')} off your IRS`),
    h('span', { class: 'fin-usage', 'aria-hidden': 'true' }, bar),
    h('p', { class: 'fin-hint fin-goal-pace' },
      `${money(paid, 'EUR')} paid in this year. The deduction is 20% of it, up to ${money(d.limit, 'EUR')}${d.guessed ? '' : ` at ${d.age}`}. `,
      d.left > 0 ? `${money(d.left, 'EUR')} more by 31 December gets all of it.` : 'That’s all of it.',
      d.guessed && [' ', pageLink('Set your year of birth', { name: 'settings', section: 'account' }, 'fin-link'), ': the limit is lower from 35.'],
      others && ' Your other PPRs count toward the same limit: Insights → Investments has them together.'));
}

// The open investment accounts, for Insights → Investments.
export const investmentAccounts = () => state.accounts.filter((a) => a.type === 'investment' && !a.archived);

// Insights → Investments: every open investment account together.
export function renderInvestments() {
  const accounts = investmentAccounts();
  if (!accounts.length) {
    return h('section', { class: 'fin-card fin-pad' }, h('p', { class: 'fin-empty' },
      'No investment accounts yet. Add one (Accounts → Add account, type Investment) with its holdings to see how your investments are doing.'));
  }
  return investmentInsights(accounts, { key: 'all' });
}

// Insights for investment accounts (one, on its own Insights tab, or several, on Insights →
// Investments): their value against what was put in, over the period, the annual return and
// dividends, and each holding's value, cost, gain, dividends and return today. Several accounts also
// also get today's value, invested and gain.
export function investmentInsights(accounts, { key = accounts[0].id } = {}) {
  const several = accounts.length > 1 || key === 'all';
  const ids = new Set(accounts.map((a) => a.id));
  const own = state.holdings.filter((x) => ids.has(x.accountId));
  const ownLots = state.lots.filter((l) => own.some((x) => x.id === l.holdingId));
  const first = [...accounts.map((a) => totalsOf(a.id).first), ...ownLots.map((l) => l.date)].filter(Boolean)
    .reduce((min, d) => (d < min ? d : min), today());
  const range = periodRange(insightsPeriod.preset, today(), { from: insightsPeriod.from, to: insightsPeriod.to, first });
  if (range.from > range.to) [range.from, range.to] = [range.to, range.from];
  const to = range.to > today() ? today() : range.to;
  const rateOf = (c) => latestRate(c) ?? 1;
  // The accounts' totals at each point from the database: all of it, and without opening balances
  // (what was put in).
  const dates = historyPoints(range.from, to).ends.map((e) => e.date);
  const runs = ask('balances_at', { p_dates: dates, p_rates: ratesArg(), p_accounts: [...ids] });
  const paidIn = ask('balances_at', { p_dates: dates, p_rates: ratesArg(), p_accounts: [...ids], p_skip_opening: true });
  const holdingsOf = (a) => own.filter((x) => x.accountId === a.id);
  const lotsBased = (a) => holdingsOf(a).length > 0 && holdingsOf(a).every((x) => lotsOfHolding(x.id).length);
  const byLots = accounts.every(lotsBased);
  // Dividends anywhere (they may land in another account), and the transactions of accounts whose
  // return comes from the money moved in.
  const dividendsReady = transactionsLoaded('dividends', '&kind=eq.dividend');
  const movesReady = accounts.filter((a) => !lotsBased(a))
    .map((a) => transactionsLoaded(`account:${a.id}`, `&account_id=eq.${encodeURIComponent(a.id)}`)).every(Boolean);
  if (!runs || !paidIn || !dividendsReady || !movesReady) return h('div', { class: 'fin-insights' }, periodControls(range), loader('Working out the history…'));
  // These accounts alone: not the assets, which would otherwise come along with the rest of the state.
  const hist = netWorthHistory({ ...state, accounts, assets: [] }, { from: range.from, to, today: today(), holdingsValue: holdingsValueEUR, rateOf, runs: runMap(runs), estimate: estimateOpts });
  const paidMap = runMap(paidIn);
  const investedBy = new Map(accounts.map((a) => [a.id, investedHistory(a, state, dates, rateOf, paidMap.get(a.id) ?? { values: [] })]));
  const invested = dates.map((_, i) => accounts.reduce((sum, a) => sum + investedBy.get(a.id)[i], 0));
  const pts = hist.points.map((p, i) => ({ key: p.key, date: p.date, total: p.total, investments: invested[i] }));
  const now = pts.at(-1);
  const change = now.total - pts[0].total;

  // Dividends: paid by their holdings (wherever they landed) or into these accounts.
  const ownIds = new Set(own.map((x) => x.id));
  const dividends = state.transactions.filter((t) => t.kind === 'dividend' && t.date <= today() && (ownIds.has(t.holdingId) || ids.has(t.accountId)));
  const divInRange = dividends.filter((t) => t.date >= range.from && t.date <= to).reduce((sum, t) => sum + inEur(t), 0);
  const divAll = dividends.reduce((sum, t) => sum + inEur(t), 0);
  const divFlows = (list) => list.map((t) => ({ date: t.date, amount: inEur(t) }));

  const rows = own.map((x) => {
    const value = convert(holdingValue(x) ?? 0, rateOf(x.currency));
    const lotsX = lotsOfHolding(x.id);
    const cost = lotsX.length ? convert(lotSummary(lotsX).cost, rateOf(x.currency)) : null;
    const divs = dividends.filter((t) => t.holdingId === x.id);
    // Its return: buys, sells and dividends, with today's value as if sold today.
    const ret = lotsX.length ? returnSummary([
      ...lotFlows(lotsX).map((f) => ({ date: f.date, amount: convert(f.amount, rateOf(x.currency)) })),
      ...divFlows(divs), { date: today(), amount: value },
    ]) : null;
    return { x, value, cost, gain: cost == null ? null : value - cost, dividends: divs.reduce((sum, t) => sum + inEur(t), 0), ret };
  }).sort((a, b) => b.value - a.value);
  const totalValue = rows.reduce((s, r) => s + r.value, 0);
  const flows = returnFlows(accounts, dividends);
  const yearly = returnText(returnSummary(flows));
  const since = flows.map((f) => f.date).sort()[0];

  // Several accounts: their value today and what was put in.
  const valueToday = accounts.reduce((sum, a) => sum + convert(accountValue(a), rateOf(a.currency)), 0);
  const putToday = invested.at(-1) ?? 0;
  const tint = (v) => (v > 0 ? 'fin-pos' : v < 0 ? 'fin-neg' : '');
  // One locked account with a date it's available from: what it may be worth by then, at its return
  // so far and with what went in over the last year going in every year.
  const unlock = !several && isLocked(accounts[0], today()) && accounts[0].unlocksOn ? (() => {
    const a = accounts[0];
    const yearAgo = `${Number(today().slice(0, 4)) - 1}${today().slice(4)}`;
    const yearly = paidInBetween(a, state, yearAgo, today(), rateOf);
    const rate = returnSummary(flows).annual;
    const years = (Date.parse(a.unlocksOn) - Date.parse(today())) / (365.25 * 864e5);
    return { date: a.unlocksOn, yearly, rate, value: projectValue(convert(accountValue(a), rateOf(a.currency)), yearly, rate, years) };
  })() : null;

  return h('div', { class: 'fin-insights' },
    periodControls(range),
    // On an account, value, invested and gain are at the top of its page; here, what's about the
    // period and the return. Several accounts have them here too.
    h('dl', { class: 'fin-stats' },
      several && h('div', { class: 'fin-stat-key' }, h('dt', {}, 'Value today'), h('dd', {}, money(valueToday, 'EUR')),
        h('p', { class: 'fin-stat-note' }, `${accounts.length} account${accounts.length === 1 ? '' : 's'}`)),
      several && h('div', {}, h('dt', {}, 'Gain'), h('dd', { class: tone(valueToday - putToday) }, signed(valueToday - putToday, 'EUR')),
        h('p', { class: 'fin-stat-note' }, `on ${money(putToday, 'EUR')} invested`, putToday > 0 ? ` · ${valueToday >= putToday ? '+' : ''}${num(((valueToday - putToday) / putToday) * 100)}%` : '')),
      h('div', {}, h('dt', {}, `Change since ${shortDate(pts[0].date)}`),
        h('dd', { class: tone(change) }, signed(change, 'EUR')),
        h('p', { class: 'fin-stat-note' }, 'value, including new money')),
      // Money-weighted (XIRR): money added late counts for less time. Over everything, not the period.
      yearly && h('div', {}, h('dt', {}, yearly.short ? 'Return' : 'Annual return'),
        h('dd', { class: tint(yearly.value) }, yearly.text),
        h('p', { class: 'fin-stat-note' }, yearly.short
          ? `since ${shortDate(since)}; under a year, so not made yearly`
          : `money-weighted, since ${fullDate(since)}${dividends.length ? ', with dividends' : ''}`)),
      dividends.length > 0 && h('div', {}, h('dt', {}, 'Dividends'), h('dd', { class: 'fin-pos' }, money(divInRange, 'EUR')),
        h('p', { class: 'fin-stat-note' }, `in this period · ${money(divAll, 'EUR')} in all`)),
      unlock && h('div', {}, h('dt', {}, `By ${monthLabel(unlock.date.slice(0, 7))}`), h('dd', {}, `≈ ${money(unlock.value, 'EUR')}`),
        h('p', { class: 'fin-stat-note' }, [
          unlock.rate != null ? `at ${num(unlock.rate * 100)}% a year, its return so far` : 'without growth (under a year of history)',
          unlock.yearly > 0 ? `with ${money(unlock.yearly, 'EUR')} a year going in, as over the last year` : 'with nothing more going in',
        ].join(', ')))),
    pprCard(accounts),
    pts.length > 1
      ? h('section', { class: 'fin-card fin-pad' }, timeChart(pts.map((p) => ({ date: p.date, v: p.total })), {
        id: `inv-${key}`, title: 'Value over time', unit: 'in EUR', format: (v) => money(v, 'EUR'), wide: true,
        ref: pts.map((p) => ({ date: p.date, v: p.investments })), refLabel: 'Invested',
      }))
      : h('p', { class: 'fin-notice' }, `Pick a longer period to see ${several ? 'your investments' : 'the account'} over time.`),
    infoNote('How it’s worked out',
      'Value is at market prices today and on days the app has recorded (once a day, when you open it). Before that, ',
      byLots
        ? (own.every((x) => latestClose(x)) ? 'it’s the units held then times that week’s closing price.' : 'it’s the units held then times the latest trade price by then; load the price history for real weekly values.')
        : hist.estimated
          ? `it’s ${several ? 'for accounts without buys and sells ' : ''}an estimate: the money put in by then, plus today’s gain growing evenly from the first transaction. Adding the buys and sells (Lots, or an FT.com import) gives real values over time.`
          : `it’s ${several ? 'for accounts without buys and sells ' : ''}the money put in, as there’s no record of units held; adding the buys and sells (Lots, or an FT.com import) gives real values over time.`),
    (() => {
      const missing = own.filter((x) => lotsOfHolding(x.id).length && !latestClose(x));
      return missing.length > 0 && h('div', { class: 'fin-actions fin-mt' },
        button(`Load price history (${missing.length} holding${missing.length === 1 ? '' : 's'})`,
          async (e) => { e.target.disabled = true; e.target.textContent = 'Loading…'; await loadHistory(missing); },
          'secondary', { 'data-key': 'load-history' }),
        h('span', { class: 'fin-hint' }, 'One lookup per holding, with your Market data keys. It then updates itself weekly.'));
    })(),
    rows.length > 0 && h('section', { class: 'fin-card fin-pad', 'aria-labelledby': `inv-${key}-h` },
      h('h3', { id: `inv-${key}-h`, class: 'fin-label' }, 'Holdings today'),
      h('div', { class: 'fin-scroll' }, h('table', { class: 'fin-table fin-hold-ins' },
        h('caption', { class: 'fin-sr' }, several ? 'Holdings of your investment accounts' : `Holdings of ${accounts[0].name}`),
        h('thead', {}, h('tr', {}, ['Holding', 'Units', 'Value', 'Cost', 'Gain', 'Dividends', 'Return', 'Share'].map((t, i) => h('th', { scope: 'col', class: i ? 'fin-r' : null }, t)))),
        // On a phone each row stacks as a card (fin-hold-ins in finance.css), each cell in its place
        // (hi-…), the figures without their header saying what they are (fin-stack-label).
        h('tbody', {}, rows.map(({ x, value, cost, gain: g, dividends: d, ret }) => {
          const r = ret && returnText(ret);
          const label = (text) => h('span', { class: 'fin-stack-label' }, `${text} `);
          const sub = several ? [x.name, state.accounts.find((a) => a.id === x.accountId)?.name].filter(Boolean).join(' · ') : x.name ?? '';
          return h('tr', {},
            h('td', { class: 'hi-sym' }, x.symbol, h('span', { class: 'fin-sub' }, sub)),
            h('td', { class: 'fin-r fin-num hi-units' }, shownQty(x.quantity), h('span', { class: 'fin-stack-label' }, ' units')),
            h('td', { class: 'fin-r fin-num hi-val' }, money(value, 'EUR')),
            h('td', { class: 'fin-r fin-num fin-muted hi-cost' }, label('cost'), cost == null ? '—' : money(cost, 'EUR')),
            h('td', { class: `fin-r fin-num hi-gain ${g == null ? '' : tone(g)}` }, g == null ? '—' : signed(g, 'EUR'),
              g != null && cost > 0 && h('span', { class: 'fin-sub' }, `${g >= 0 ? '+' : ''}${num((g / cost) * 100)}%`)),
            h('td', { class: 'fin-r fin-num hi-div' }, label('Dividends'), d ? money(d, 'EUR') : '—'),
            h('td', { class: `fin-r fin-num hi-ret ${r ? tint(r.value) : ''}` }, label('Return'), r ? r.text : '—',
              r?.short && h('span', { class: 'fin-sub' }, 'under a year')),
            h('td', { class: 'fin-r fin-num fin-muted hi-share' }, totalValue ? `${Math.round((value / totalValue) * 100)}%` : '',
              totalValue > 0 && h('span', { class: 'fin-stack-label' }, several ? ' of holdings' : ' of the account')));
        })))),
      infoNote('How it’s worked out', 'Return is money-weighted (XIRR) over each holding’s buys, sells and dividends, with today’s value as if sold today. It needs the holding’s buys and sells.')),
    !several && allocationCard(own, key));
}

// balances_at's answer as accountRuns gives it: Map(accountId → { last, values }).
export const runMap = (obj) => new Map(Object.entries(obj ?? {}));

// How net worth changed since yesterday (EUR minor units), from the same history as the Net worth
// page, or undefined while the database works it out.
export function netWorthSinceYesterday() {
  const to = today();
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
  const runs = ask('balances_at', { p_dates: [from, to], p_rates: ratesArg() });
  if (!runs) return undefined;
  const [before, now] = netWorthHistory({ ...state, accounts: state.accounts.filter(counted), assets: [] }, {
    from, to, today: to, holdingsValue: holdingsValueEUR, rateOf: (c) => latestRate(c) ?? 1, runs: runMap(runs), estimate: estimateOpts,
  }).points;
  return now.total - before.total;
}
// An investment account's gain or loss since yesterday, in its currency: the change in its value less
// the money moved in or out since (so a deposit isn't a gain). { day, text }, or null while it's
// worked out.
export function accountSinceYesterday(account) {
  const to = today();
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
  const runs = ask('balances_at', { p_dates: [from, to], p_rates: ratesArg(), p_accounts: [account.id] });
  if (!runs) return null;
  const map = runMap(runs);
  const [before, now] = netWorthHistory({ ...state, accounts: [account], assets: [] }, {
    from, to, today: to, holdingsValue: holdingsValueEUR, rateOf: (c) => latestRate(c) ?? 1, runs: map, estimate: estimateOpts,
  }).points;
  const moved = map.get(account.id)?.values ?? [];
  const eur = now.total - before.total - (Number(moved[1] ?? 0) - Number(moved[0] ?? 0));
  const day = Math.round(eur / (latestRate(account.currency) ?? 1));
  return { day, text: day === 0 ? 'no change since yesterday' : `${signed(day, account.currency)} since yesterday` };
}
// The same, said: { day, text }, or null while it's worked out (or with no accounts).
export function sinceYesterday() {
  const day = state.accounts.length ? netWorthSinceYesterday() : undefined;
  if (day == null) return null;
  return { day, text: day === 0 ? 'no change since yesterday' : `${signed(day, 'EUR')} since yesterday` };
}

// The Overview's net worth card: where it stands, how it changed over the last 3 months or the
// last year (picked on the card, remembered in this browser), and the line it took, from the same
// history as the Net worth tab (what counts in totals, no assets).
let trendSpan = readPref('finance:nw-trend', '3m') === '1y' ? '1y' : '3m';
export function netWorthTrendCard() {
  if (!state.accounts.length) return null;
  const to = today();
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - (trendSpan === '1y' ? 365 : 91) * 864e5).toISOString().slice(0, 10);
  const dates = historyPoints(from, to, { dailyUpTo: 120 }).ends.map((e) => e.date);
  const runs = ask('balances_at', { p_dates: dates, p_rates: ratesArg() });
  const pick = (t) => { trendSpan = t; writePref('finance:nw-trend', t); render(`nw-trend-${t}`); };
  const head = h('div', { class: 'fin-card-head' },
    h('h3', { id: 'nw-trend-h', class: 'fin-label' }, 'Net worth'),
    h('div', { class: 'fin-seg', role: 'group', 'aria-label': 'Over' },
      [['3m', '3M', 'the last 3 months'], ['1y', '1Y', 'the last year']].map(([t, label, long]) => h('button', {
        type: 'button', class: 'fin-seg-btn', 'aria-pressed': String(trendSpan === t), 'aria-label': `Over ${long}`, 'data-key': `nw-trend-${t}`, onclick: () => pick(t),
      }, label))));
  if (!runs) return h('section', { class: 'fin-card fin-trend', 'aria-labelledby': 'nw-trend-h' }, head, h('div', { class: 'fin-trend-body' }, skeleton('Working out the history…', 'figure')));
  const pts = netWorthHistory({ ...state, accounts: state.accounts.filter(counted), assets: [] }, {
    from, to, today: to, holdingsValue: holdingsValueEUR, rateOf: (c) => latestRate(c) ?? 1, runs: runMap(runs), estimate: estimateOpts, dailyUpTo: 120,
  }).points;
  const now = pts.at(-1).total;
  const change = now - pts[0].total;
  const pct = pts[0].total > 0 ? (change / pts[0].total) * 100 : null;
  return h('section', { class: `fin-card fin-trend ${change >= 0 ? 'is-up' : 'is-down'}`, 'aria-labelledby': 'nw-trend-h' },
    head,
    h('div', { class: 'fin-trend-body' },
      h('p', { class: 'fin-trend-now fin-num', ...countUp(`nw-trend-${trendSpan}`, now, 'EUR') }, money(now, 'EUR')),
      h('p', { class: `fin-trend-change ${tone(change)}` },
        h('span', { 'aria-hidden': 'true' }, change > 0 ? '▲ ' : change < 0 ? '▼ ' : ''),
        signed(change, 'EUR'), pct != null && ` (${pct >= 0 ? '+' : ''}${num(pct)}%)`, ` since ${shortDate(pts[0].date)}`),
      pts.length > 1 && sparkline(pts.map((p) => p.total), { anim: `nw-${trendSpan}` }),
      h('p', { class: 'fin-trend-foot' }, pageLink('Net worth ›', { name: 'insights', tab: 'networth' }, 'fin-link fin-link-sm'))));
}

// The Net worth tab of Insights (without the page's heading).
const NW_DAILY_DAYS = 366;
export function renderNetWorth() {
  const first = state.accounts.map((a) => totalsOf(a.id).first).filter(Boolean).reduce((min, d) => (d < min ? d : min), today());
  const range = periodRange(insightsPeriod.preset, today(), { from: insightsPeriod.from, to: insightsPeriod.to, first });
  if (range.from > range.to) [range.from, range.to] = [range.to, range.from];
  const to = range.to > today() ? today() : range.to; // the future has no balances yet
  // Each account's running total at each point comes from the database; investments are valued here.
  // A point a day for up to a year (the app records investments daily), else by week, month or year.
  const runs = ask('balances_at', { p_dates: historyPoints(range.from, to, { dailyUpTo: NW_DAILY_DAYS }).ends.map((e) => e.date), p_rates: ratesArg() });
  if (!runs) {
    return h('div', { class: 'fin-insights' }, periodControls(range), loader('Working out the history…'));
  }
  // Show total wealth (remembered in this browser): also the assets (never in net worth: they aren't
  // money) and the accounts left out of totals, for a total worth. Offered only when there's more.
  const leftOut = state.accounts.some((a) => !a.archived && !counted(a)) || state.assets.length > 0;
  const everything = leftOut && netWorthAll;
  const inTotals = (a) => everything || counted(a);
  const hist = netWorthHistory({ ...state, accounts: state.accounts.filter(inTotals), assets: everything ? state.assets : [] }, {
    from: range.from, to, today: today(), holdingsValue: holdingsValueEUR, rateOf: (c) => latestRate(c) ?? 1, runs: runMap(runs), estimate: estimateOpts, dailyUpTo: NW_DAILY_DAYS,
  });
  // Net worth (or, counting everything, total worth) and what's within reach (without pensions and
  // retirement savings, locked away until later, and without any assets counted), both from the same
  // point of the history.
  const pts = hist.points;
  const now = pts.at(-1);
  const start = pts[0];
  const change = now.total - start.total;
  const reachOf = (p) => p.total - p.locked - (p.assets ?? 0);
  // Tax due today if the investments within reach were sold (on their gains, at each one's rate).
  const gainsTax = state.accounts.filter((a) => a.type === 'investment' && !a.archived && inTotals(a)).reduce((sum, a) => {
    const value = accountValue(a);
    return sum + convert(afterTax(a, value, investmentGain(a, value)?.gain)?.tax ?? 0, latestRate(a.currency) ?? 1);
  }, 0);
  const hasReach = pts.some((p) => p.locked || p.assets) || gainsTax > 0;
  const allSwitch = leftOut && h('label', { class: 'fin-switch fin-nw-all' },
    h('input', {
      type: 'checkbox', role: 'switch', checked: everything, 'data-key': 'nw-all',
      onchange: (e) => { netWorthAll = e.target.checked; writePref('finance:nw-all', netWorthAll); render('nw-all'); },
    }),
    h('span', { class: 'fin-switch-track', 'aria-hidden': 'true' }),
    `Show total wealth (includes ${[state.assets.length && 'assets', state.accounts.some((a) => !a.archived && !counted(a)) && 'what’s left out of totals'].filter(Boolean).join(' and ')})`);

  // Today's split by account type (archived accounts are closed, so they're not part of it).
  const byType = ACCOUNT_TYPES.map((type) => {
    const value = state.accounts.filter((a) => a.type === type && !a.archived && inTotals(a))
      .reduce((sum, a) => sum + convert(accountValue(a), latestRate(a.currency) ?? 1), 0);
    return { type, value };
  }).filter((x) => x.value !== 0);
  // Assets, when counting everything, as one more line (by their own icon).
  if (now.assets) byType.push({ type: 'assets', label: 'Assets', icon: 'asset-home', value: now.assets });
  const assets = byType.filter((x) => x.value > 0).reduce((s, x) => s + x.value, 0);
  const debts = byType.filter((x) => x.value < 0).reduce((s, x) => s - x.value, 0);

  return h('div', {},
    h('div', { class: 'fin-insights' },
      periodControls(range),
      allSwitch,
      h('dl', { class: 'fin-stats' },
        h('div', { class: 'fin-stat-key' }, h('dt', {}, everything ? 'Total worth today' : 'Net worth today'), h('dd', {}, money(now.total, 'EUR')),
          !everything && now.locked > 0 && h('p', { class: 'fin-stat-note' }, 'pensions included')),
        h('div', {}, h('dt', {}, `Change since ${shortDate(start.date)}`),
          h('dd', { class: tone(change) }, signed(change, 'EUR')),
          start.total > 0 && h('p', { class: 'fin-stat-note' }, `${change >= 0 ? '+' : ''}${num((change / start.total) * 100)}%`)),
        h('div', {}, h('dt', {}, 'Investments'), h('dd', {}, money(now.investments, 'EUR')),
          now.total > 0 && h('p', { class: 'fin-stat-note' }, `${Math.round((now.investments / now.total) * 100)}% of net worth`)),
        h('div', {}, h('dt', {}, 'Debts'), h('dd', { class: debts ? 'fin-neg' : '' }, money(debts, 'EUR'))),
        // Assets (a home, vehicles…: the Assets page): never in net worth, only in a total worth.
        state.assets.some((x) => !x.soldOn) && h('div', {}, h('dt', {}, 'Assets'), h('dd', {}, money(assetsInEur(state.assets.filter((x) => !x.soldOn)), 'EUR')),
          h('p', { class: 'fin-stat-note' }, everything ? 'in total worth · ' : 'not in net worth · ',
            pageLink('See them', { name: 'insights', tab: 'assets' }, 'fin-link fin-link-sm'))),
        // Within reach: net worth less pensions and assets, from the same point of the history.
        hasReach && h('div', {}, h('dt', {}, 'Within reach'), h('dd', {}, money(reachOf(now), 'EUR')),
          h('p', { class: 'fin-stat-note' }, [
            (now.locked > 0 || now.assets > 0) && `without ${[now.locked > 0 && `${money(now.locked, 'EUR')} in pensions`, now.assets > 0 && `${money(now.assets, 'EUR')} in assets`].filter(Boolean).join(' and ')}`,
            gainsTax > 0 && `${money(reachOf(now) - gainsTax, 'EUR')} after ${money(gainsTax, 'EUR')} tax on investment gains`,
          ].filter(Boolean).join(' · ')))),
      pts.length > 1
        ? [
          h('section', { class: 'fin-card fin-pad' },
            timeChart(pts.map((p) => ({ date: p.date, v: p.total })), { id: 'nw', title: everything ? 'Total worth over time' : 'Net worth over time', unit: 'in EUR', format: (v) => money(v, 'EUR'), wide: true })),
        ]
        : h('p', { class: 'fin-notice' }, 'Pick a longer period to see net worth over time.'),
      infoNote('How it’s worked out',
        hist.firstSnapshot
          ? `Investments are at market value from ${fullDate(hist.firstSnapshot)}, recorded once a day when you open the app. Before that, holdings with buys and sells are valued as the units held times the latest trade price`
          : 'Investments are at market value today. Earlier, holdings with buys and sells are valued as the units held times the latest trade price',
        hist.estimated
          ? '; accounts without them are estimated as what was put in by then plus today’s gain growing evenly from their first transaction.'
          : '; others at what was put in, as there’s no price history.',
        !hist.firstSnapshot && ' From today the app records market values once a day, so the history fills in.',
        ' Closed (archived) accounts count until their last transaction.'),
      h('section', { class: 'fin-card fin-pad', 'aria-labelledby': 'nw-type-h' },
        h('h3', { id: 'nw-type-h', class: 'fin-label' }, 'By account type, and assets, today'),
        h('ul', { class: 'fin-break' }, byType.map(({ type, value, label, icon: ic }) => h('li', {},
          h('div', { class: `fin-break-row fin-type-row fin-group--${type}` },
            h('span', { class: 'fin-break-name' }, h('span', { class: 'fin-group-icon' }, icon(ic ?? `type-${type}`)), label ?? ACCOUNT_TYPE_LABELS[type]),
            (() => {
              const NS = 'http://www.w3.org/2000/svg';
              const svg = document.createElementNS(NS, 'svg');
              svg.setAttribute('class', 'fin-hbar');
              svg.setAttribute('aria-hidden', 'true');
              const rect = document.createElementNS(NS, 'rect');
              rect.setAttribute('class', value < 0 ? 'fin-mark-out' : 'fin-mark-net');
              rect.setAttribute('height', '100%');
              rect.setAttribute('rx', '3');
              rect.setAttribute('width', `${Math.max(0.5, (Math.abs(value) / Math.max(1, assets)) * 100)}%`);
              svg.append(rect);
              return svg;
            })(),
            h('span', { class: `fin-num fin-break-amt ${value < 0 ? 'fin-neg' : ''}` }, money(value, 'EUR')),
            h('span', { class: 'fin-num fin-break-pct fin-muted' }, value > 0 && assets ? `${Math.round((value / assets) * 100)}%` : ''))))))));
}
