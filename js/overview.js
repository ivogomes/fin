// The Overview: where things stand, alerts, what's coming up, this month's spending, credit cards.

import { today } from './market.js';
import { persist } from './store.js';
import { REFUNDS_UNMATCHED, assetValuations, frequencyLabel, interleaveLayout, moveCard, occurrences, overviewLayout } from './model.js';
import { accountAlerts, alertsBox, cardPayments, payCard, renderWelcome } from './accounts.js';
import {
  netWorthNow, quickAdd, render, setTxPage, setView, state, urlOf, view,
} from './app.js';
import { backupToDrive, driveBackupDue, driveFailed, driveOn } from './backups.js';
import { insightsFor, netWorthTrendCard, sinceYesterday, transactionsLoaded } from './insights.js';
import { investmentsTodayCard } from './holdings.js';
import {
  cardIcon, daysFromToday, deleteScheduled, dueLabel, enterScheduled, openScheduleDialog, scheduleAccounts, scheduleCardIcon, scheduleSuggestions,
  skipScheduled, subEur, subscriptionCalendar, subscriptionChip, subscriptionsFound,
} from './schedules.js';
import { accountName, allAccountsSection, selected, transferPartner } from './transactions.js';
import {
  button, category, catIcon, catLabel, countUp, h, hueOf, icon, iconButton, menuButton, money, readPref, say,
  shortDate, signed, skeleton, tone, writePref,
} from './ui.js';

// ── overview ─────────────────────────────────────────────────────────────────

export const OVERVIEW_DAYS = 14;
// A link to another page (a view). A plain click goes there the app's way (saving first); Ctrl/⌘-click
// still opens a new tab.
export const pageLink = (label, v, cls) => h('a', {
  class: cls, href: urlOf(v),
  onclick: (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setView(v);
    render();
  },
}, label);
// The first page: where things stand, this month's spending against last month's, what's coming in
// the next two weeks, credit cards, and payments that look recurring.
export function renderOverview() {
  const now = today();
  const day = Number(now.slice(8, 10));
  const monthStart = `${now.slice(0, 7)}-01`;
  // Last month up to the same day (or its last day), so the two compare like for like.
  const prevStart = new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5, 7)) - 2, 1)).toISOString().slice(0, 10);
  const prevLast = new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5, 7)) - 1, 0)).toISOString().slice(0, 10);
  const prevEnd = `${prevStart.slice(0, 8)}${String(Math.min(day, Number(prevLast.slice(8, 10)))).padStart(2, '0')}`;
  const r = insightsFor({ from: monthStart, to: now }, null);
  const p = insightsFor({ from: prevStart, to: prevEnd }, null);
  const nw = netWorthNow();
  const since = sinceYesterday();
  const lastMonth = new Date(`${prevStart}T00:00:00`).toLocaleDateString(undefined, { month: 'long' });
  const sameDays = `${lastMonth} 1–${Number(prevEnd.slice(8, 10))}`;
  const vsLast = (a, b) => (!b ? `nothing by this day in ${lastMonth}` : (() => {
    const pct = Math.round(((a - b) / Math.abs(b)) * 100);
    return pct === 0 ? `same as ${sameDays}` : `${pct > 0 ? '+' : ''}${pct}% vs ${sameDays}`;
  })());

  const head = h('div', { class: 'fin-account-head' },
    h('div', {}, h('h2', { class: 'fin-title', id: 'overview-h', tabindex: '-1' }, 'Overview'),
      h('p', { class: 'fin-meta' }, new Date(`${now}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))),
    h('div', { class: 'fin-actions' },
      state.accounts.length > 0 && button(arranging ? 'Done' : 'Arrange', () => { arranging = !arranging; render('ov-arrange'); say(arranging ? 'Arranging the cards: move each with its arrows.' : 'Done arranging.'); },
        arranging ? 'primary' : 'secondary', { 'data-key': 'ov-arrange', 'aria-pressed': String(arranging) }),
      !arranging && button('Add transactions', quickAdd, 'primary', { 'data-key': 'ov-add', 'aria-haspopup': 'dialog' })));
  if (state.accounts.length === 0) return h('div', { class: 'fin-overview' }, head, renderWelcome());
  // Every account's transactions in one list is Search with nothing searched for.

  return h('div', { class: 'fin-overview' },
    head, [
      alertsBox(overviewAlerts()),
      h('dl', { class: 'fin-stats' },
        // Net worth only on a phone: elsewhere the side panel's card, beside this, shows it.
        h('div', { class: `fin-stat-key fin-stat-phone${nw.total < 0 ? ' is-neg' : ''}` }, h('dt', {}, 'Net worth'), h('dd', { class: tone(nw.total), ...countUp('ov-networth', nw.total, 'EUR') }, money(nw.total, 'EUR')),
          // How it changed since yesterday, as on the side panel's card.
          since && h('p', { class: `fin-stat-note fin-stat-day ${tone(since.day)}` },
            since.day !== 0 && h('span', { 'aria-hidden': 'true' }, since.day > 0 ? '▲ ' : '▼ '), since.text),
          nw.unconverted > 0 && h('p', { class: 'fin-stat-note' }, `${nw.unconverted} account(s) waiting for exchange rates`)),
        h('div', {}, h('dt', {}, 'Spent this month'), h('dd', { class: 'fin-neg', ...(r ? countUp('ov-spent', r.expenses, 'EUR') : {}) }, r ? money(r.expenses, 'EUR') : '…'),
          h('p', { class: 'fin-stat-note' }, r && p ? vsLast(r.expenses, p.expenses) : 'working it out…')),
        h('div', {}, h('dt', {}, 'Income this month'), h('dd', { class: 'fin-pos', ...(r ? countUp('ov-income', r.income, 'EUR') : {}) }, r ? money(r.income, 'EUR') : '…'),
          h('p', { class: 'fin-stat-note' }, r && p ? vsLast(r.income, p.income) : 'working it out…'))),
      overviewCards({
        coming: () => comingUpCard(),
        subs: () => {
          const subs = subscriptionsFound();
          return subs === undefined ? h('section', { class: 'fin-card fin-pad' }, skeleton('Looking for subscriptions…', 'calendar'))
            : subscriptionCalendar(subs.filter((x) => x.status === 'active'), { onOverview: true });
        },
        spending: () => (r && p ? monthCategoriesCard(r, p, sameDays) : h('section', { class: 'fin-card fin-pad' }, skeleton('Working out this month…', 'rows', 5))),
        networth: () => netWorthTrendCard(),
        investments: () => investmentsTodayCard(),
      }),
    ]);
}

// The Overview's cards, in two columns, each card straight under the one above (no rows to line
// up), as arranged: Arrange (in the page's head) gives each card arrows to move it up, down, or to
// the other column. The layout is saved with your account (settings.overview_layout), so it's the
// same on every device; one arranged in this browser before that is taken over once. In one column (narrower screens) the cards
// go turn about, left's first, right's first… (CSS order), and up and down move through that list.
const OVERVIEW_CARDS = {
  coming: 'Coming up', subs: 'Subscriptions', spending: 'Spending this month',
  networth: 'Net worth', investments: 'Investments today',
};
const DEFAULT_LAYOUT = { left: ['coming', 'spending', 'investments'], right: ['subs', 'networth'] };
const twoColumns = () => matchMedia('(min-width: 64rem)').matches;
let arranging = false;
function overviewCards(renderers) {
  const local = readPref('finance:overview-layout', null);
  if (local && !state.settings.overviewLayout) { state.settings.overviewLayout = overviewLayout(local, DEFAULT_LAYOUT); persist(); }
  if (local) writePref('finance:overview-layout', null);
  const layout = overviewLayout(state.settings.overviewLayout, DEFAULT_LAYOUT);
  const flat = interleaveLayout(layout);
  const single = !twoColumns();
  const move = (key, dir) => {
    state.settings.overviewLayout = moveCard(layout, key, dir, { single });
    persist();
    render(`ov-move-${key}-${dir}`);
    say(`${OVERVIEW_CARDS[key]} moved ${dir === 'left' || dir === 'right' ? `to the ${dir}` : dir}.`);
  };
  const slot = (key, side, i) => {
    const card = renderers[key]?.();
    const name = OVERVIEW_CARDS[key];
    // Where it can go: in one column, through the one list; in two, its column and the other one.
    const at = single ? flat.indexOf(key) : i;
    const last = single ? flat.length - 1 : layout[side].length - 1;
    const bar = arranging && h('div', { class: 'fin-arrange-bar', role: 'group', 'aria-label': `Move ${name}` },
      h('span', { class: 'fin-arrange-name' }, name),
      [['up', 'Move up', 'chevron-up', at === 0], ['down', 'Move down', 'chevron-down', at === last],
        ...(single ? [] : [['left', 'Move to the left column', 'chevron-left', side === 'left'], ['right', 'Move to the right column', 'chevron-right', side === 'right']])]
        .map(([dir, label, ic, off]) => iconButton(ic, `${label}: ${name}`, () => move(key, dir), { disabled: off, 'data-key': `ov-move-${key}-${dir}` })));
    return h('div', { class: `fin-ov-slot${arranging ? ' is-arranging' : ''}`, style: `order: ${flat.indexOf(key)}`, 'data-card': key },
      bar,
      // While arranging, a card with nothing to show still has a place, so it can be moved.
      card ?? (arranging && h('section', { class: 'fin-card fin-pad fin-arrange-empty' }, `${name}: nothing to show right now.`)));
  };
  return h('div', { class: 'fin-overview-cols' },
    ['left', 'right'].map((side) => h('div', { class: 'fin-overview-col' }, layout[side].map((key, i) => slot(key, side, i)))));
}

// Everything due in the next two weeks, across accounts: scheduled dates (with Enter and Skip for
// the next one of each) and transactions already added with a later date. Overdue ones first.
export function comingUpCard() {
  const now = today();
  const until = daysFromToday(OVERVIEW_DAYS);
  const plannedReady = transactionsLoaded('planned', `&date=gt.${now}`);
  const items = [
    ...state.schedules.filter((sc) => state.accounts.some((a) => a.id === sc.accountId && !a.archived))
      .flatMap((sc) => occurrences(sc, until).map((date, i) => ({ s: sc, date, first: i === 0 }))),
    // A transfer shows once, from the side the money leaves.
    ...state.transactions.filter((t) => t.date > now && t.date <= until && !(t.transferId && t.amount > 0)).map((t) => ({ t, date: t.date })),
    ...cardPayments().filter((p) => p.date <= until).map((p) => ({ pay: p, date: p.date })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const cur = (id) => state.accounts.find((a) => a.id === id)?.currency ?? 'EUR';
  const amountOf = (it) => {
    if (it.pay) return h('span', { class: 'fin-num' }, money(it.pay.amount, it.pay.card.currency));
    if (it.t) return h('span', { class: `fin-num ${it.t.transferId ? '' : tone(it.t.amount)}` }, it.t.transferId ? money(-it.t.amount, cur(it.t.accountId)) : signed(it.t.amount, cur(it.t.accountId)));
    const shown = it.s.kind === 'expense' ? -it.s.amount : it.s.amount;
    return h('span', { class: `fin-num ${it.s.kind === 'transfer' ? '' : tone(shown)}` }, it.s.kind === 'transfer' ? money(it.s.amount, cur(it.s.accountId)) : signed(shown, cur(it.s.accountId)));
  };
  return h('section', { class: 'fin-card', 'aria-labelledby': 'coming-h' },
    h('div', { class: 'fin-card-head' },
      h('h3', { id: 'coming-h', class: 'fin-label' }, `Coming up, next ${OVERVIEW_DAYS} days `, h('span', { class: 'fin-count' }, String(items.length))),
      pageLink('All schedules ›', { name: 'plan' }, 'fin-link fin-link-sm')),
    !plannedReady && items.length === 0 ? h('div', { class: 'fin-pad' }, skeleton('Looking ahead…', 'rows', 3))
      : items.length === 0 ? h('p', { class: 'fin-empty fin-pad' }, 'Nothing scheduled or dated in the next two weeks.')
        : h('ul', { class: 'fin-coming' }, items.map((it) => {
          const due = it.s || it.pay ? dueLabel(it.date) : null;
          const t = it.t;
          const name = t ? t.description : it.pay ? `${it.pay.card.name} payment` : it.s.description;
          const where = it.pay ? `${it.pay.from?.name ?? 'paid from: not set'} → ${it.pay.card.name}`
            : t ? (t.transferId ? `${accountName(t.accountId)} → ${accountName(transferPartner(t)?.accountId)}` : accountName(t.accountId)) : scheduleAccounts(it.s);
          return h('li', { class: `fin-coming-row${due ? ' fin-due' : ''}` },
            h('time', { class: 'fin-coming-date fin-nowrap', datetime: it.date }, shortDate(it.date)),
            // A card payment (or a scheduled transfer to a card) leads with the card: its network's
            // mark, else a card icon.
            h('span', { class: 'fin-coming-what' }, it.pay ? cardIcon(it.pay.card) : it.s && scheduleCardIcon(it.s), name,
              t ? subscriptionChip(t) : it.s && subscriptionChip(null, it.s),
              h('span', { class: 'fin-sub' }, where, ' · ', it.pay ? `statement of ${shortDate(it.pay.st.close)}` : t ? 'added ahead' : frequencyLabel(it.s).toLowerCase()),
              due && h('span', { class: 'fin-chip fin-chip-inline fin-chip-due' }, due)),
            amountOf(it),
            // Enter stays a button when it's due; the rest is in a ⋯ menu, as on an account's upcoming rows.
            h('span', { class: 'fin-coming-actions' },
              it.s && it.first && it.date <= now && iconButton('check', `Enter ${name} for ${shortDate(it.date)}`, () => enterScheduled(it.s, `ov-enter-${it.s.id}`),
                { 'data-key': `ov-enter-${it.s.id}`, class: 'fin-icon-btn fin-enter-btn' }),
              menuButton(`More actions for ${name} on ${shortDate(it.date)}`, [
              it.pay && { label: it.pay.from ? `Pay… (${money(it.pay.amount, it.pay.card.currency)} left)` : 'Set the account it’s paid from…', icon: 'coin', onclick: () => payCard(it.pay) },
              it.s && it.first && it.date <= now && { label: 'Skip', icon: 'chevron-right', onclick: () => skipScheduled(it.s, `ov-more-${it.s.id}`) },
              it.s && { label: 'Edit the schedule…', icon: 'repeat', onclick: () => openScheduleDialog(it.s) },
            ], { key: it.s ? `ov-more-${it.s.id}` : it.pay ? `ov-more-pay-${it.pay.card.id}` : undefined })));
        })));
}

// This month's spending by top-level category: one bar split by category (in their colours), then
// the biggest ones with their icon, amount and how that compares with last month up to the same day.
export function monthCategoriesCard(r, p, sameDays) {
  const all = r.spending.filter((c) => c.amount > 0);
  const rows = all.slice(0, 5);
  const total = all.reduce((n, c) => n + c.amount, 0);
  const rest = total - rows.reduce((n, c) => n + c.amount, 0);
  const name = (id) => (id === REFUNDS_UNMATCHED ? 'Refunds with no expense category' : id ? catLabel(id) || 'Deleted category' : 'Uncategorised');
  const real = (id) => id && id !== REFUNDS_UNMATCHED && category(id);
  const seg = (amount, id, label) => {
    const el = h('span', { class: `fin-spend-seg${real(id) ? '' : ' is-plain'}`, 'data-hue': real(id) ? hueOf(id) : null, title: `${label}: ${money(amount, 'EUR')}` });
    el.style.flexGrow = String(amount);
    return el;
  };
  const delta = (now, before) => {
    if (!before) return h('span', { class: 'fin-spend-delta is-new' }, 'new');
    const d = now - before;
    if (Math.abs(d) < 100) return h('span', { class: 'fin-spend-delta' }, 'same');
    // Spending more than last month is the bad direction: red up, green down.
    return h('span', { class: `fin-spend-delta ${d > 0 ? 'is-more' : 'is-less'}`, title: `${money(before, 'EUR')} by now last month` },
      h('span', { 'aria-hidden': 'true' }, d > 0 ? '▲ ' : '▼ '), `${d > 0 ? '+' : '−'}${money(Math.abs(d), 'EUR')}`);
  };
  return h('section', { class: 'fin-card fin-pad', 'aria-labelledby': 'ov-cat-h' },
    h('h3', { id: 'ov-cat-h', class: 'fin-label' }, 'Spending this month'),
    rows.length === 0 ? h('p', { class: 'fin-empty' }, 'No spending yet this month.') : [
      h('div', { class: 'fin-spend-bar', 'aria-hidden': 'true', 'data-anim': 'bar:spend' },
        rows.map((c) => seg(c.amount, c.id, name(c.id))), rest > 0 && seg(rest, null, 'Everything else')),
      h('ul', { class: 'fin-spend-list' }, rows.map((c) => {
        const before = p.spending.find((x) => x.id === c.id)?.amount ?? 0;
        return h('li', { class: 'fin-spend-row' },
          catIcon(real(c.id) ? c.id : null, { iconName: real(c.id) ? null : 'cat-other' }),
          h('span', { class: 'fin-spend-name' }, name(c.id),
            h('span', { class: 'fin-sub' }, `${Math.round((c.amount / total) * 100)}%`)),
          h('span', { class: 'fin-num fin-spend-amt' }, money(c.amount, 'EUR')),
          delta(c.amount, before));
      })),
      h('p', { class: 'fin-sub fin-spend-foot' }, `Changes compare with ${sameDays}.`),
    ],
    pageLink('More in Insights ›', { name: 'insights' }, 'fin-link fin-link-sm'));
}

// The Overview's alerts, most pressing first: schedules left overdue, the accounts' own (low
// balances, cards near their limit, card payments due), a Drive backup that didn't go through,
// subscriptions that stopped but are still scheduled, and payments that look recurring.
export function overviewAlerts() {
  const now = today();
  const days = (d) => Math.round((Date.parse(now) - Date.parse(d)) / 864e5);
  const overdue = state.schedules.filter((s) => s.nextDate < now).sort((a, b) => a.nextDate.localeCompare(b.nextDate))
    .map((s) => ({
      level: 'overdue',
      text: `${s.description} was due on ${shortDate(s.nextDate)}, ${days(s.nextDate) === 1 ? 'yesterday' : `${days(s.nextDate)} days ago`}, and hasn’t been entered or skipped.`,
      action: h('div', { class: 'fin-actions fin-alert-actions' },
        button('Enter', () => enterScheduled(s, 'ov-add'), 'secondary fin-btn-sm', { 'aria-label': `Enter ${s.description} of ${shortDate(s.nextDate)}` }),
        button('Skip', () => skipScheduled(s, 'ov-add'), 'secondary fin-btn-sm', { 'aria-label': `Skip ${s.description} of ${shortDate(s.nextDate)}` })),
    }));
  // Found by the subscription finder as stopped, while its schedule still expects the next charge.
  const stopped = (subscriptionsFound() ?? []).filter((x) => x.status === 'stopped' && x.scheduleId).map((x) => {
    const sched = state.schedules.find((y) => y.id === x.scheduleId);
    return sched && {
      level: 'stopped',
      text: `${x.description} hasn’t been charged since ${shortDate(x.lastDate)}, but its schedule still expects it on ${shortDate(sched.nextDate)}.`,
      action: button('Stop the schedule', () => deleteScheduled(sched), 'secondary fin-btn-sm', { 'aria-label': `Stop the schedule of ${x.description}` }),
    };
  });
  // An asset not valued for over a year: its value since is an estimate, worth checking.
  const revalue = state.assets.filter((x) => !x.soldOn).flatMap((x) => {
    const last = assetValuations(x).at(-1);
    if (!last || days(last.date) < 365) return [];
    return [{
      level: 'revalue',
      text: `${x.name} was last valued on ${shortDate(last.date)}${last.bought ? ' (its purchase)' : ''}; what it’s worth since is an estimate.`,
      action: button('Value it', () => { setView({ name: 'insights', tab: 'assets' }); render(); }, 'secondary fin-btn-sm', { 'aria-label': `Value ${x.name} now` }),
    }];
  });
  return [...overdue, ...accountAlerts(), driveAlert(), ...stopped, ...revalue, recurringAlert()].filter(Boolean);
}

// Today's backup to Google Drive didn't go through when Fin opened (Google needed you to confirm,
// say); the button tries again, letting Google ask.
export function driveAlert() {
  if (!driveFailed || !driveOn() || !driveBackupDue()) return null;
  return {
    level: 'backup',
    text: `Today’s backup to Google Drive didn’t go through (${driveFailed.replace(/\.$/, '')}).`,
    action: button('Back up now', () => backupToDrive({ interactive: true }), 'secondary fin-btn-sm'),
  };
}

// An alert pointing to payments that look recurring, when there are any (for alertsBox).
export function recurringAlert() {
  const list = scheduleSuggestions();
  if (!list?.length) return null;
  return {
    level: 'recurring',
    text: `${list.length} payment${list.length === 1 ? '' : 's'} look${list.length === 1 ? 's' : ''} recurring but ${list.length === 1 ? 'has' : 'have'} no schedule: ${list.slice(0, 3).map((x) => x.description).join(', ')}${list.length > 3 ? '…' : ''}.`,
    action: pageLink('Review them', { name: 'plan' }, 'fin-btn secondary fin-btn-sm'),
  };
}
