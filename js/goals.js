// Savings goals (Insights → Goals): something to save for, a target in EUR (by a date, or whenever),
// and the accounts put toward it. Each shows how far along it is, when it's reached at the pace of
// what went into those accounts a month over the last six months (what's scheduled, for an account
// without a whole month yet; investments also growing at their return so far), what's expected by
// its date, and, with a date, what it takes a month to make it.

import { today } from './market.js';
import {
  addInterval, convert, goalProgress, goalProjection, historyPoints, isLocked, lastMonthEnds, monthlyAverage, netWorthHistory, newId, returnSummary,
  scheduledEffect, timesAYear, toMinor,
} from './model.js';
import { missingTables } from './store.js';
import { accountValue, render, state, totalsOf, undoable } from './app.js';
import { ask, estimateOpts, holdingsValueEUR, returnFlows, runMap, transactionsLoaded } from './insights.js';
import { chartTip } from './holdings.js';
import { ratesArg } from './transactions.js';
import {
  button, dialog, emptyState, field, fullDate, h, iconButton, input, isPhone, latestRate, money, monthLabel, num,
  shortDate, skeleton,
} from './ui.js';

// Accounts that can hold savings (not cards or loans, which are owed).
const savingAccounts = () => state.accounts.filter((a) => !a.archived && a.type !== 'credit' && a.type !== 'loan');
const inEur = (a, minor) => convert(minor, latestRate(a.currency) ?? 1);
// A pension or retirement savings only counts toward a goal when it's available by the goal's date
// (or today, without one): money you can't take out doesn't pay for an emergency or a house.
const usableBy = (a, date) => !isLocked(a, date || today());
const lockedText = (a) => (a.unlocksOn ? `locked until ${fullDate(a.unlocksOn)}` : 'a pension, locked until you set when it’s available');

// An investment account's return so far, a year (money-weighted), or null under a year of history.
const yearlyReturn = (a) => {
  const dividends = state.transactions.filter((t) => t.kind === 'dividend' && t.date <= today());
  return returnSummary(returnFlows([a], dividends)).annual;
};

// How many whole months the pace is averaged over.
const PACE_MONTHS = 6;
// Each goal account's money in and out at the month ends of the last six months (balances_at, in
// EUR, without opening balances), or undefined while the database works it out. One question for
// every goal's accounts.
function paceRuns() {
  const ids = [...new Set(state.goals.flatMap((g) => g.accountIds))].sort();
  if (!ids.length) return {};
  return ask('balances_at', { p_dates: lastMonthEnds(today(), PACE_MONTHS), p_rates: ratesArg(), p_accounts: ids, p_skip_opening: true });
}

// The goal accounts' balances at the points of the last six months' history (month ends, then
// today), for the path chart; undefined while the database works it out.
const historyRange = () => ({ from: `${lastMonthEnds(today(), PACE_MONTHS)[0].slice(0, 8)}01`, to: today() });
function historyRuns() {
  const ids = [...new Set(state.goals.flatMap((g) => g.accountIds))].sort();
  if (!ids.length) return {};
  const { from, to } = historyRange();
  return ask('balances_at', { p_dates: historyPoints(from, to).ends.map((e) => e.date), p_rates: ratesArg(), p_accounts: ids });
}
// What a goal's accounts held at each of those points, in EUR (investments at market value).
function goalHistory(accounts, runs) {
  const { from, to } = historyRange();
  return netWorthHistory({ ...state, accounts, assets: [] }, {
    from, to, today: today(), holdingsValue: holdingsValueEUR, rateOf: (c) => latestRate(c) ?? 1, runs: runMap(runs), estimate: estimateOpts,
  }).points.map((p) => ({ date: p.date, v: p.total }));
}

// What's in a goal's accounts today, and what goes into them a month (in EUR): the average over the
// last six whole months of everything in and out of each (spending that isn't scheduled included,
// and a transfer between two of them counting as nothing), or what's scheduled for an account
// without a whole month yet (`fromSchedules` lists those). `scheduled` is what's scheduled into
// all of them, to compare. With investment accounts that have a year of
// history, they also grow at their return so far: `growing` lists them ({ a, rate }), and when it's
// reached, what's expected by its date and what it takes a month come from that (goalProjection).
export function goalFigures(g, runs = {}) {
  const chosen = state.accounts.filter((a) => g.accountIds.includes(a.id));
  const accounts = chosen.filter((a) => usableBy(a, g.targetDate));
  const lockedOut = chosen.filter((a) => !usableBy(a, g.targetDate));
  const valueOf = (a) => inEur(a, accountValue(a));
  const saved = accounts.reduce((sum, a) => sum + valueOf(a), 0);
  const now = today();
  const live = state.schedules.filter((s) => !s.endDate || s.endDate >= now);
  const scheduledInto = (a) => live.reduce((sum, s) => sum + inEur(a, scheduledEffect(s, a.id)) * (timesAYear(s) / 12), 0);
  // What goes into each account a month: its average when it has a whole month, else what's
  // scheduled. Money moved between two of the goal's accounts adds up to nothing across them.
  const dates = lastMonthEnds(now, PACE_MONTHS);
  const averageOf = (a) => (runs[a.id] ? monthlyAverage(runs[a.id].values.map(Number), dates, totalsOf(a.id).first) : null);
  const fromSchedules = accounts.filter((a) => averageOf(a) == null);
  const intoEach = (a) => averageOf(a) ?? scheduledInto(a);
  const monthly = Math.round(accounts.reduce((sum, a) => sum + intoEach(a), 0));
  const scheduled = Math.round(accounts.reduce((sum, a) => sum + scheduledInto(a), 0));
  // The months averaged over: the longest any of them has (up to six).
  const months = Math.max(0, ...accounts.filter((a) => averageOf(a) != null)
    .map((a) => dates.slice(0, -1).filter((d) => d >= totalsOf(a.id).first).length));
  const plain = goalProgress({ saved, target: g.target, monthly, targetDate: g.targetDate }, now);
  const investing = accounts.filter((a) => a.type === 'investment');
  // Their return needs the dividends; until they've loaded, the goal shows without growth.
  const growing = investing.length && transactionsLoaded('dividends', '&kind=eq.dividend')
    ? investing.map((a) => ({ a, rate: yearlyReturn(a) })).filter((x) => x.rate != null && valueOf(x.a) > 0)
    : [];
  const grows = new Set(growing.map((x) => x.a.id));
  const rest = accounts.filter((a) => !grows.has(a.id));
  const p = goalProjection({
    cash: rest.reduce((sum, a) => sum + valueOf(a), 0),
    cashMonthly: rest.reduce((sum, a) => sum + intoEach(a), 0),
    investments: growing.map(({ a, rate }) => ({ value: valueOf(a), rate, monthly: intoEach(a) })),
    target: g.target, targetDate: g.targetDate,
  }, now);
  const base = { accounts, lockedOut, saved, monthly, scheduled, fromSchedules, months, growing, expected: null, projected: p.expected, path: p.path, ...plain };
  if (!growing.length || plain.left === 0) return base;
  // Short of the target by its date: what's missing, spread over the months left, on top of now.
  const monthsLeft = g.targetDate
    ? (Number(g.targetDate.slice(0, 4)) - Number(now.slice(0, 4))) * 12 + Number(g.targetDate.slice(5, 7)) - Number(now.slice(5, 7))
    : 0;
  const missing = p.expected != null ? Math.max(0, g.target - p.expected) : null;
  return {
    ...base, expected: p.expected, reachBy: p.reachBy,
    needed: missing == null ? plain.needed : monthly + Math.ceil(missing / Math.max(1, monthsLeft)),
    onTrack: g.targetDate ? p.reachBy != null && p.reachBy <= g.targetDate : null,
  };
}

export function renderGoals() {
  if (missingTables().includes('goals')) {
    return h('section', { class: 'fin-card fin-pad' },
      h('p', { class: 'fin-empty' }, 'Goals need the database updated: run tools/finance/db/schema.sql again in the Supabase SQL editor, then reload.'));
  }
  return h('div', { class: 'fin-insights' },
    h('div', { class: 'fin-actions fin-goals-actions' },
      button('Add goal', () => openGoalDialog(), 'primary', { 'data-key': 'goal-add', 'aria-haspopup': 'dialog' })),
    state.goals.length === 0
      ? h('section', { class: 'fin-card fin-pad' }, emptyState('goal', 'No goals yet', 'Save toward something, like an emergency fund or a house deposit, and see when you’ll get there.',
        button('Add a goal', () => openGoalDialog(), 'primary', { 'data-key': 'goal-add-empty', 'aria-haspopup': 'dialog' })))
      : (() => {
        const runs = paceRuns();
        const past = historyRuns();
        return runs === undefined || past === undefined
          ? h('section', { class: 'fin-card fin-pad' }, skeleton('Working out what goes into your goals…', 'rows', 3))
          : h('div', { class: 'fin-asset-grid' }, state.goals.map((g) => goalCard(g, runs, past)));
      })());
}

function goalCard(g, runs, past) {
  const f = goalFigures(g, runs);
  const pct = Math.round(f.share * 100);
  const headId = `goal-${g.id}`;
  // When it's reached (the date to look at), whether that's in time, and one short line on the pace.
  const growth = f.growing.length > 0;
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const monthsApart = (x, y) => (Number(y.slice(0, 4)) - Number(x.slice(0, 4))) * 12 + Number(y.slice(5, 7)) - Number(x.slice(5, 7));
  const late = g.targetDate && f.reachBy && f.reachBy > g.targetDate ? Math.max(1, monthsApart(g.targetDate, f.reachBy)) : 0;
  const status = f.left === 0 ? null
    : !f.reachBy ? ['Not at this pace', 'behind']
      : !g.targetDate ? null
        : late ? [`${plural(late, 'month')} late`, 'behind'] : ['On track', 'ok'];
  // The charts' colour: green when reached or on track, red when late or not at this pace.
  const level = f.left === 0 ? 'done' : status?.[1] ?? 'ok';
  const when = h('div', { class: 'fin-goal-when' },
    h('span', { class: 'fin-goal-when-label' }, f.left === 0 ? 'Goal' : 'Expected'),
    h('span', { class: `fin-goal-when-date${f.left === 0 ? ' fin-pos' : ''}` }, f.left === 0 ? 'Reached' : f.reachBy ? monthLabel(f.reachBy.slice(0, 7)) : 'Not yet'),
    status && h('span', { class: 'fin-goal-chip', 'data-level': status[1] }, status[0]));
  // The pace: what goes in a month, where that comes from, and the investments' growth.
  const source = !f.fromSchedules.length ? `${f.months}-month average` : f.fromSchedules.length === f.accounts.length ? 'scheduled' : `${f.months}-month average + scheduled`;
  const rates = f.growing.map(({ a, rate }) => `${a.name} ${rate >= 0 ? '+' : ''}${num(rate * 100)}%`).join(', ');
  const pace = f.left > 0 && [
    `${f.monthly < 0 ? '−' : ''}${money(Math.abs(f.monthly), 'EUR')}/month (${source})`,
    growth && `investments ${f.growing.length === 1 ? `${f.growing[0].rate >= 0 ? '+' : ''}${num(f.growing[0].rate * 100)}%` : 'growing'} a year`,
  ].filter(Boolean).join(' · ');
  // The details behind it, on hover: each investment's return and what's scheduled when it differs.
  const gap = f.fromSchedules.length < f.accounts.length && f.scheduled !== 0 && Math.abs(f.scheduled - f.monthly) >= Math.max(5000, Math.abs(f.monthly) * 0.25);
  const paceTitle = [growth && `Yearly return so far: ${rates}.`, gap && `${money(f.scheduled, 'EUR')} a month is scheduled.`,
    f.fromSchedules.length && f.fromSchedules.length < f.accounts.length && `Scheduled for ${f.fromSchedules.map((a) => a.name).join(', ')} (under a month of history).`].filter(Boolean).join(' ');
  const behind = g.targetDate && f.left > 0 && !f.onTrack && f.needed != null
    && `Needs ${money(f.needed, 'EUR')}/month to make ${fullDate(g.targetDate)}.`;
  return h('section', { class: 'fin-card fin-goal', 'aria-labelledby': headId },
    h('div', { class: 'fin-card-head' },
      h('div', {},
        h('h3', { id: headId, class: 'fin-asset-title' }, g.name),
        // One line: the date, then the first two accounts and how many more (all of them on hover).
        h('p', { class: 'fin-meta fin-goal-meta', title: f.accounts.map((a) => a.name).join(', ') }, [
          g.targetDate && `by ${fullDate(g.targetDate)}`,
          f.accounts.length
            ? `${f.accounts.slice(0, 2).map((a) => a.name).join(', ')}${f.accounts.length > 2 ? ` +${f.accounts.length - 2}` : ''}`
            : 'no accounts',
        ].filter(Boolean).join(' · '))),
      h('div', { class: 'fin-actions' },
        button('Edit', () => openGoalDialog(g), 'secondary fin-btn-sm', { 'data-key': `goal-edit-${g.id}`, 'aria-label': `Edit ${g.name}`, 'aria-haspopup': 'dialog' }),
        iconButton('trash', `Delete ${g.name}`, () => {
          undoable(`Goal “${g.name}” deleted.`, ['goals'], () => { state.goals = state.goals.filter((x) => x.id !== g.id); });
        }, { danger: true }))),
    h('div', { class: 'fin-pad' },
      h('p', { class: 'fin-goal-figures' },
        h('strong', { class: 'fin-num' }, money(f.saved, 'EUR')), ` of ${money(g.target, 'EUR')}`,
        h('span', { class: 'fin-muted' }, ` · ${pct}%`)),
      // Progress two ways: a ring beside when it's expected, and the path to the goal below.
      h('div', { class: 'fin-goal-ring-row' },
        goalRing(g, f, level),
        h('div', { class: 'fin-goal-outlook' },
          when,
          growth && f.expected != null && f.left > 0 && h('div', { class: 'fin-goal-when' },
            h('span', { class: 'fin-goal-when-label' }, `By ${fullDate(g.targetDate)}`),
            h('span', { class: 'fin-goal-when-date fin-num' }, `≈ ${money(f.expected, 'EUR')}`)))),
      h('div', { class: 'fin-goal-chart' }, goalPath(g, f, goalHistory(f.accounts, past), level)),
      pace && h('p', { class: 'fin-stat-note fin-goal-pace', ...(paceTitle && { title: paceTitle }) }, pace),
      behind && h('p', { class: 'fin-stat-note fin-goal-pace fin-goal-behind' }, behind),
      f.lockedOut.length > 0 && h('p', { class: 'fin-stat-note fin-goal-pace' },
        `Not counted: ${f.lockedOut.map((a) => `${a.name} (locked)`).join(', ')}.`)));
}

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

// A ring filling as it's saved, the share in the middle. With a date, a lighter arc goes
// on to what's expected by then.
function goalRing(g, f, level) {
  const S = 120; const C = S / 2; const R = 50; const W = 10;
  const share = Math.min(1, f.share);
  const ahead = f.projected != null && f.left > 0 ? Math.min(1, Math.max(share, f.projected / g.target)) : share;
  const arc = (from, to) => {
    if (to - from <= 0) return null;
    if (to - from >= 0.9999) return svgEl('circle', { cx: C, cy: C, r: R, 'stroke-width': W, transform: `rotate(-90 ${C} ${C})` });
    const pt = (t) => `${(C + R * Math.sin(t * 2 * Math.PI)).toFixed(2)},${(C - R * Math.cos(t * 2 * Math.PI)).toFixed(2)}`;
    return svgEl('path', { d: `M${pt(from)}A${R},${R} 0 ${to - from > 0.5 ? 1 : 0} 1 ${pt(to)}`, 'stroke-width': W });
  };
  const svg = svgEl('svg', {
    viewBox: `0 0 ${S} ${S}`, class: 'fin-goal-ring', 'data-level': level, 'data-anim': `ring:goal-${g.id}`, role: 'progressbar', 'aria-label': `${g.name}: saved`,
    'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(share * 100)),
  });
  svg.append(svgEl('circle', { cx: C, cy: C, r: R, 'stroke-width': W, class: 'fin-goal-ring-track' }));
  const later = arc(share, ahead);
  if (later) { later.setAttribute('class', 'fin-goal-ring-ahead'); svg.append(later); }
  const done = arc(0, share);
  if (done) { done.setAttribute('class', 'fin-goal-ring-done'); svg.append(done); }
  const pct = svgEl('text', { x: C, y: C + 6, class: 'fin-goal-ring-pct', 'text-anchor': 'middle' });
  pct.textContent = `${Math.round(f.share * 100)}%`;
  svg.append(pct);
  if (later) svg.append(Object.assign(svgEl('title'), { textContent: `≈ ${Math.round(ahead * 100)}% expected by ${fullDate(g.targetDate)}` }));
  return svg;
}

// The path to the goal. What the accounts held over the last six months (solid), then what's
// expected from today (dotted, from goalProjection) up to the goal's date or when it's reached, under
// a dashed line at the target; the goal's date and the expected month are marked. Hover for the
// amount on a month.
function goalPath(g, f, past, level) {
  const now = today();
  const step = (n) => addInterval(now, { every: n, unit: 'month' }, Number(now.slice(8, 10)));
  const monthsTo = (d) => (Number(d.slice(0, 4)) - Number(now.slice(0, 4))) * 12 + Number(d.slice(5, 7)) - Number(now.slice(5, 7));
  // How far ahead: to the later of the goal's date and the expected month (two years without either),
  // at most ten years, and a little past it.
  const ends = [g.targetDate, f.left > 0 && f.reachBy].filter(Boolean).map(monthsTo);
  const ahead = Math.min(120, Math.max(3, ...(ends.length ? ends : [24])) + 2);
  const future = f.left > 0 ? (f.path ?? []).slice(0, ahead).map((v, i) => ({ date: step(i + 1), v })) : [];
  const points = [...past.filter((p) => p.date < now), { date: now, v: f.saved }, ...future];
  const t = (d) => Date.parse(`${d}T00:00:00Z`);
  const t0 = t(points[0].date); const t1 = t(points.at(-1).date);
  const narrow = isPhone();
  const W = narrow ? 340 : 420; const H = 130; const L = 8; const R = 8; const T = 14; const B = 20;
  const top = Math.max(g.target * 1.08, ...points.map((p) => p.v));
  const x = (d) => L + ((t(d) - t0) / Math.max(1, t1 - t0)) * (W - L - R);
  const y = (v) => T + (H - T - B) * (1 - Math.max(0, v) / top);
  const svg = svgEl('svg', {
    viewBox: `0 0 ${W} ${H}`, class: 'fin-goal-path', 'data-level': level, role: 'img',
    'aria-label': `${g.name}: ${money(f.saved, 'EUR')} saved of ${money(g.target, 'EUR')}${f.left > 0 && f.reachBy ? `, expected in ${monthLabel(f.reachBy.slice(0, 7))}` : ''}`,
  });
  const line = (list) => list.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  // The target, and the goal's date.
  svg.append(svgEl('line', { x1: L, x2: W - R, y1: y(g.target), y2: y(g.target), class: 'fin-goal-path-target' }));
  const tl = svgEl('text', { x: L, y: y(g.target) - 4, class: 'fin-goal-path-label' });
  tl.textContent = money(g.target, 'EUR');
  svg.append(tl);
  const mark = (d, label, cls, anchor) => {
    if (d < points[0].date || d > points.at(-1).date) return;
    svg.append(svgEl('line', { x1: x(d), x2: x(d), y1: T, y2: H - B, class: cls }));
    const tx = svgEl('text', { x: x(d), y: H - 6, class: 'fin-goal-path-label', 'text-anchor': anchor(x(d)) });
    tx.textContent = label;
    svg.append(tx);
  };
  const anchorOf = (px) => (px < 40 ? 'start' : px > W - 40 ? 'end' : 'middle');
  mark(now, 'Today', 'fin-goal-path-today', anchorOf);
  if (g.targetDate) mark(g.targetDate, shortDate(g.targetDate), 'fin-goal-path-due', anchorOf);
  // Saved so far, then what's expected.
  const pastPts = points.filter((p) => p.date <= now);
  svg.append(svgEl('path', { d: line(pastPts), class: 'fin-goal-path-past' }));
  if (future.length) svg.append(svgEl('path', { d: line([pastPts.at(-1), ...future]), class: 'fin-goal-path-ahead' }));
  svg.append(svgEl('circle', { cx: x(now), cy: y(f.saved), r: 3.5, class: 'fin-goal-path-dot' }));
  if (f.left > 0 && f.reachBy && f.reachBy <= points.at(-1).date) {
    svg.append(svgEl('circle', { cx: x(f.reachBy), cy: y(g.target), r: 4.5, class: 'fin-goal-path-reach' }));
  }
  // Hover: the nearest month's amount.
  const wrap = h('div', { class: 'fin-goal-path-wrap' }, svg);
  const tip = chartTip(wrap, svg);
  const dot = svgEl('circle', { r: 3.5, class: 'fin-goal-path-dot', visibility: 'hidden' });
  const hit = svgEl('rect', { x: 0, y: 0, width: W, height: H, fill: 'transparent' });
  svg.append(dot, hit);
  hit.addEventListener('pointermove', (e) => {
    const box = svg.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const p = points.reduce((best, q) => (Math.abs(x(q.date) - px) < Math.abs(x(best.date) - px) ? q : best));
    dot.setAttribute('cx', x(p.date)); dot.setAttribute('cy', y(p.v)); dot.setAttribute('visibility', 'visible');
    tip.show([h('strong', {}, p.date > now ? `${monthLabel(p.date.slice(0, 7))} (expected)` : shortDate(p.date)), ' ', h('span', { class: 'fin-num' }, money(p.v, 'EUR'))],
      x(p.date) / W, y(p.v) / H);
  });
  hit.addEventListener('pointerleave', () => { dot.setAttribute('visibility', 'hidden'); tip.hide(); });
  return wrap;
}

function openGoalDialog(existing = null) {
  const g0 = existing ?? { accountIds: [] };
  const name = input({ type: 'text', required: true, autocomplete: 'off', value: g0.name, placeholder: 'e.g. Emergency fund, House deposit' });
  const target = input({ type: 'number', step: '0.01', min: '0.01', required: true, inputmode: 'decimal', value: g0.target != null ? String(g0.target / 100) : null });
  const by = input({ type: 'date', value: g0.targetDate ?? null });
  // Pensions locked past the goal's date can't be picked (they'd count for nothing); the note says why.
  const boxes = savingAccounts().map((a) => {
    const box = h('input', { type: 'checkbox', value: a.id, checked: g0.accountIds.includes(a.id) });
    const note = h('span', { class: 'fin-muted' });
    const label = h('label', { class: 'fin-check' }, box, ` ${a.name}`, h('span', { class: 'fin-muted' }, ` · ${money(accountValue(a), a.currency)}`), note);
    label.sync = () => {
      box.disabled = !usableBy(a, by.value);
      note.textContent = box.disabled ? ` · ${lockedText(a)}` : '';
    };
    label.sync();
    return label;
  });
  by.addEventListener('change', () => boxes.forEach((l) => l.sync()));
  const error = h('p', { class: 'fin-error', role: 'alert' });
  const returnKey = existing ? `goal-edit-${existing.id}` : 'goal-add';
  const close = () => { dialog.close(); render(returnKey); };
  dialog.replaceChildren(h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      const accountIds = boxes.map((l) => l.querySelector('input')).filter((b) => b.checked && !b.disabled).map((b) => b.value);
      if (!accountIds.length) { error.textContent = 'Pick at least one account that goes toward it.'; boxes[0]?.querySelector('input').focus(); return; }
      const fields = { name: name.value.trim(), target: toMinor(target.value), targetDate: by.value || null, accountIds };
      dialog.close();
      if (existing) undoable(`Saved ${fields.name}.`, ['goals'], () => Object.assign(existing, fields));
      else undoable(`Added goal ${fields.name}.`, ['goals'], () => { state.goals.push({ id: newId(), ...fields }); });
    },
  },
    h('h2', { id: 'account-dialog-h', class: 'fin-dialog-title' }, existing ? `Edit ${existing.name}` : 'Add goal'),
    h('div', { class: 'fin-grid fin-grid-2' },
      field('Name', name), field('Target (EUR)', target),
      field('By', by, 'Optional. Shows what it takes a month to get there by then. Pensions count only if they’re available by then.')),
    h('fieldset', { class: 'fin-fieldset' }, h('legend', { class: 'fin-legend-label' }, 'Accounts that go toward it'),
      boxes.length ? h('div', { class: 'fin-goal-accounts' }, boxes) : h('p', { class: 'fin-empty' }, 'No accounts to save in yet.')),
    error,
    h('div', { class: 'fin-dialog-actions' },
      button('Cancel', close),
      h('button', { type: 'submit', class: 'fin-btn btn-primary' }, existing ? 'Save' : 'Add goal'))));
  dialog.showModal();
  name.focus();
}
