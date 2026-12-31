// Scheduled transactions and subscriptions.

import { today } from './market.js';
import {
  UNITS, advanceSchedule, categoriesOf, cleanWebsite, convert, crossConvert, findSubscriptions, frequencyLabel,
  loanInterestRow, logoDomain, newId, normalize, occurrences, plannedTransactions, scheduledEffect, scheduledTransactions,
  subscriptionCharges, suggestSchedules, toMinor, withMarkedSchedules,
} from './model.js';
import { persist } from './store.js';
import { cardPayments, inCurrency, payCard } from './accounts.js';
import {
  accountValue, cardMark, deleteTransactions, editingTxId, ensureRate, render, setEditingTxId, setView, state, undoable,
  view,
} from './app.js';
import { ask, inEur } from './insights.js';
import { pageLink } from './overview.js';
import {
  accountBadge, accountColumn, accountLabel, accountName, catChips, categoryCell, categoryPicker, kindMark,
  pickableAccounts, pickerField, transactionForm, txIcon,
} from './transactions.js';
import {
  button, byCatLabel, catIcon, catLabel, dialog, emptyState, field, h, hueOf, icon, iconButton, infoNote, input,
  latestRate, menuButton, money, readPref, say, select, shortDate, signed, siteLogo, skeleton, tone, writePref,
} from './ui.js';

// ── scheduled transactions ───────────────────────────────────────────────────

export const FORECAST_DAYS = 30;
export const daysFromToday = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
// A credit card's mark (its network's, or a plain card) before a payment to or from it, as in Coming up.
export const cardIcon = (card) => cardMark(card);
// A scheduled transfer to (or from) a credit card: that card's mark, or nothing.
export function scheduleCardIcon(s) {
  if (s.kind !== 'transfer') return null;
  const card = [s.toAccountId, s.accountId].map((id) => state.accounts.find((a) => a.id === id)).find((a) => a?.type === 'credit');
  return card ? cardIcon(card) : null;
}
// A schedule's tile in the lists of what's coming, like a transaction's: its first category's icon,
// or a transfer's.
export const scheduleIcon = (s) => {
  const first = categoriesOf(s)[0];
  const tile = () => (s.kind === 'transfer' || !first ? catIcon(null, { iconName: s.kind === 'transfer' ? 'transfer' : 'cat-other', cls: 'fin-cat-icon fin-tx-icon' })
    : catIcon(first, { cls: 'fin-cat-icon fin-tx-icon' }));
  // A subscription's schedule shows its logo, as its charges do.
  const domain = subscriptionOfSchedule(s) && logoDomain(s);
  return domain ? siteLogo(domain, 'fin-tx-icon fin-tx-logo', tile) : tile();
};
export const scheduleAccounts = (s) => [accountName(s.accountId), s.kind === 'transfer' && accountName(s.toAccountId)].filter(Boolean).join(' → ');

// Enter one due date: add its transaction(s) and move the schedule on. One entered ahead of its date
// is dated today, so it counts at once; an overdue one keeps its date. `edit`: then open the one in
// `edit` (an account id) for editing, to change just this date ("Change this one").
export async function enterScheduled(s, focusKey, { edit = null } = {}) {
  const now = today();
  const rows = scheduledTransactions(s, s.nextDate > now ? now : s.nextDate, state.accounts);
  const currencyOf = (t) => state.accounts.find((a) => a.id === t.accountId)?.currency ?? 'EUR';
  for (const t of rows) t.rate = await ensureRate(currencyOf(t), t.date);
  // A transfer between currencies arrives converted at that day's rate.
  if (rows.length === 2 && currencyOf(rows[0]) !== currencyOf(rows[1]) && rows[0].rate && rows[1].rate) {
    rows[1].amount = crossConvert(-rows[0].amount, rows[0].rate, rows[1].rate);
  }
  // A payment into a loan: the bank adds the month's interest, so it's added too, and the loan's
  // balance follows the statement (what's owed falls by the payment less the interest).
  const loan = s.kind === 'transfer' && state.accounts.find((a) => a.id === s.toAccountId && a.type === 'loan');
  const interest = loan && loanInterestRow(loan, accountValue(loan), rows[1].date, state.rules);
  if (interest) { interest.rate = rows[1].rate; rows.push(interest); }
  state.transactions.push(...rows);
  Object.assign(s, advanceSchedule(s));
  const open = edit && rows.find((t) => t.accountId === edit);
  if (open) setEditingTxId(open.id);
  persist(); render(open ? 'tx-desc-edit' : focusKey);
  say(open
    ? `Added ${s.description} for ${shortDate(open.date)}, open to change; the schedule goes on from ${shortDate(s.nextDate)}.`
    : `Added ${s.description}${interest ? `, with ${money(-interest.amount, loan.currency)} of interest` : ''}. Next one on ${shortDate(s.nextDate)}.`);
}

export function skipScheduled(s, focusKey) {
  const skipped = s.nextDate;
  Object.assign(s, advanceSchedule(s));
  persist(); render(focusKey);
  say(`Skipped ${s.description} on ${shortDate(skipped)}. Next one on ${shortDate(s.nextDate)}.`);
}

export function deleteScheduled(s) {
  undoable(`Stopped “${s.description}”. Transactions already entered are kept.`, ['schedules'], () => {
    state.schedules = state.schedules.filter((x) => x.id !== s.id);
  });
}

export const dueLabel = (date) => (date < today() ? 'Overdue' : date === today() ? 'Due today' : null);

// Add a schedule, or edit `existing`. `preset` fills a new one (from the transaction form's Repeat).
export function openScheduleDialog(existing = null, preset = {}) {
  const s = existing ?? preset;
  const accounts = pickableAccounts(s.accountId);
  const accountOptions = accounts.map((a) => [a.id, accountLabel(a)]);
  const kind = select([['expense', 'Expense'], ['income', 'Income'], ['transfer', 'Transfer']], s.kind ?? 'expense');
  const desc = input({ type: 'text', required: true, autocomplete: 'off', value: s.description });
  const amount = input({ type: 'number', step: '0.01', min: '0.01', required: true, inputmode: 'decimal', value: s.amount ? String(s.amount / 100) : null });
  const from = select(accountOptions, s.accountId ?? view.id ?? accounts[0]?.id);
  const to = select([['', 'Choose an account'], ...accountOptions], s.toAccountId ?? '');
  // Several categories, like a transaction (chips, and a menu to add one).
  const cats = categoryPicker(categoriesOf(s), { label: 'Categories' });
  const every = input({ type: 'number', min: '1', step: '1', required: true, value: String(s.every ?? 1), inputmode: 'numeric' });
  const unit = select(UNITS.map((u) => [u, `${u}(s)`]), s.unit ?? 'month');
  const next = input({ type: 'date', required: true, value: s.nextDate ?? today() });
  const end = input({ type: 'date', value: s.endDate ?? null });
  // Marked as a subscription: listed under Scheduled → Subscriptions (expenses only).
  const subBox = h('input', { type: 'checkbox', checked: Boolean(s.subscription) });
  const subField = h('label', { class: 'fin-check' }, subBox, ' This is a subscription');
  // Its website, for a subscription's logo (expenses only): empty guesses it from the description;
  // "No logo" is for a wrong guess. The hint shows the logo it gets.
  const site = input({ type: 'text', inputmode: 'url', autocomplete: 'off', spellcheck: 'false', value: s.website || null });
  const noLogo = h('input', { type: 'checkbox', checked: s.website === '' });
  const siteHint = h('p', { class: 'fin-hint fin-site-hint', 'aria-live': 'polite' });
  const siteField = h('div', { class: 'fin-field' },
    field('Website', site), siteHint, h('label', { class: 'fin-check' }, noLogo, ' No logo'));
  const showSite = () => {
    site.disabled = noLogo.checked;
    const typed = cleanWebsite(site.value);
    const guess = logoDomain({ description: desc.value });
    site.placeholder = guess ?? 'example.com';
    const website = noLogo.checked ? '' : typed || null;
    const domain = typed === null && !noLogo.checked ? null : logoDomain({ description: desc.value, website });
    siteHint.replaceChildren(...(
      typed === null && !noLogo.checked ? ['That doesn’t look like a website, e.g. netflix.com.']
        : [subscriptionLogo({ description: desc.value || '?', website }), ' ',
          noLogo.checked ? 'Shows its initial, no logo.'
            : typed ? `Logo from ${domain}.`
              : domain ? `Logo from ${domain}, guessed from the description. Type another website if it’s wrong.`
                : 'No website found in the description, so it shows its initial. Type one for its logo.']));
  };
  for (const el of [site, desc]) el.addEventListener('input', showSite);
  noLogo.addEventListener('change', showSite);
  showSite();
  const fromField = field('Account', from);
  const toField = field('To account', to);
  const catField = pickerField('Categories', cats);
  const sync = () => {
    const transfer = kind.value === 'transfer';
    fromField.querySelector('label').textContent = transfer ? 'From account' : 'Account';
    toField.hidden = !transfer;
    to.required = transfer;
    catField.hidden = transfer;
    subField.hidden = kind.value !== 'expense';
    siteField.hidden = kind.value !== 'expense';
  };
  kind.addEventListener('change', sync);
  sync();
  const returnKey = existing ? `sched-edit-${existing.id}` : document.activeElement?.dataset?.key;
  const close = () => { dialog.close(); render(returnKey); };
  const error = h('p', { class: 'fin-error', role: 'alert' });

  dialog.replaceChildren(h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      if (kind.value === 'transfer' && (!to.value || to.value === from.value)) { error.textContent = 'Pick a different account to transfer to.'; to.focus(); return; }
      if (kind.value === 'expense' && !noLogo.checked && cleanWebsite(site.value) === null) { error.textContent = 'That website doesn’t look right: type one like netflix.com, or leave it empty.'; site.focus(); return; }
      const website = kind.value !== 'expense' ? null : noLogo.checked ? '' : cleanWebsite(site.value) || null;
      const fields = {
        description: desc.value.trim(), amount: toMinor(amount.value), kind: kind.value,
        accountId: from.value, toAccountId: kind.value === 'transfer' ? to.value : null,
        categoryIds: kind.value === 'transfer' ? [] : cats.value(), categoryId: undefined,
        every: Math.max(1, Math.round(Number(every.value))), unit: unit.value,
        anchorDay: Number(next.value.slice(8, 10)), nextDate: next.value, endDate: end.value || null,
        subscription: kind.value === 'expense' && subBox.checked, website,
      };
      if (existing) Object.assign(existing, fields);
      else state.schedules.push({ id: newId(), ...fields });
      persist(); close();
      say(existing ? 'Schedule saved.' : `Scheduled ${fields.description}, ${frequencyLabel(fields).toLowerCase()}, next on ${shortDate(fields.nextDate)}.`);
    },
  },
    h('h2', { id: 'account-dialog-h', class: 'fin-dialog-title' }, existing ? 'Edit schedule' : 'Schedule a transaction'),
    h('div', { class: 'fin-grid fin-grid-2' },
      field('Type', kind), field('Description', desc), field('Amount', amount),
      fromField, toField,
      catField,
      h('div', { class: 'fin-field' },
        h('span', { class: 'fin-field-label', id: 'sched-every-l' }, 'Repeats every'),
        h('div', { class: 'fin-inline', role: 'group', 'aria-labelledby': 'sched-every-l' },
          every, unit)),
      field('Next date', next), field('Ends on', end, 'Optional. Leave empty to repeat until you stop it.')),
    subField,
    siteField,
    error,
    h('div', { class: 'fin-dialog-actions' },
      button('Cancel', close),
      h('button', { type: 'submit', class: 'fin-btn btn-primary' }, existing ? 'Save' : 'Schedule'))));
  every.setAttribute('aria-label', 'Number');
  unit.setAttribute('aria-label', 'Unit');
  dialog.showModal();
  desc.focus();
}

// What's coming for an account, as greyed rows above its transactions: the schedules falling within
// the forecast window, and transactions already added with a later date (they count once it comes).
// Soonest first. Without an account, every open account's (the Overview's All transactions), each
// row on the account it touches, so a transfer shows on both sides, as entered ones do.
export function upcomingItems(account) {
  const until = daysFromToday(FORECAST_DAYS);
  return (account ? [account] : state.accounts.filter((a) => !a.archived)).flatMap((acc) => [
    ...state.schedules
      .filter((s) => scheduledEffect(s, acc.id) !== 0)
      .flatMap((s) => occurrences(s, until).map((date, i) => ({ acc, s, date, first: i === 0, amount: scheduledEffect(s, acc.id) }))),
    ...plannedTransactions(acc.id, state.transactions, today()).map((t) => ({ acc, t, date: t.date, amount: t.amount })),
    // A card's statement payment: into the card, out of the account it's paid from.
    ...cardPayments().flatMap((p) => [
      p.card.id === acc.id && { acc, pay: p, date: p.date, amount: p.amount },
      p.from?.id === acc.id && { acc, pay: p, date: p.date, amount: -inCurrency(p.amount, p.card.currency, acc.currency) },
    ]).filter(Boolean),
  ]).sort((a, b) => a.date.localeCompare(b.date));
}
// upcomingItems as rows, newest first like the list; `cols` matches the table's. With `balance` (one
// account), each shows the balance it would leave; with `showAccount`, the account it's on. Only the
// forecast window's at first: transactions added for later wait behind a "more" row.
export function upcomingRows(account, { cols, inEur, balance = null, showAccount = false }) {
  const items = upcomingItems(account);
  if (!items.length) return [];
  const until = daysFromToday(FORECAST_DAYS);
  const soon = items.filter((it) => it.date <= until);
  const later = items.length - soon.length;
  let running = balance;
  if (balance != null) for (const it of items) it.balance = (running += it.amount);
  const dateCell = (date, chip) => h('td', { class: 'fin-nowrap c-date' }, h('time', { datetime: date }, shortDate(date)), chip);
  const amountCell = (amount, cur, t = null) => h('td', { class: `fin-r fin-num c-amt ${tone(amount)}` },
    t && kindMark(t),
    signed(amount, cur));
  const balanceCell = (b, cur) => balance != null && h('td', { class: 'fin-r fin-num fin-muted c-bal' }, money(b, cur));
  const accountCell = (acc) => showAccount && accountColumn(acc.id);
  // Across accounts, a transfer's buttons go on one side only: where the money leaves (a card's
  // payment: the card).
  const acts = (onThisSide) => Boolean(account) || onThisSide;

  const scheduleRow = ({ acc, s, date, first, amount, balance: b }) => {
    const due = dueLabel(date);
    const act = first && acts(s.kind !== 'transfer' || acc.id === s.accountId);
    return h('tr', { class: `fin-upcoming${due ? ' fin-due' : ''}` },
      h('td', { class: 'fin-tick-col c-tick' }),
      h('td', { class: 'c-desc' }, scheduleIcon(s), scheduleCardIcon(s), s.description, subscriptionChip(null, s), h('span', { class: 'fin-sub' },
        `${frequencyLabel(s)}${s.kind === 'transfer' ? ` · ${scheduleAccounts(s)}` : ''}`)),
      dateCell(date, h('span', { class: `fin-chip fin-chip-inline${due ? ' fin-chip-due' : ''}` }, due ?? 'Scheduled')),
      accountCell(acc),
      // A transfer shows where it goes (or comes from), like an entered one; anything else its
      // categories as chips (changed in the schedule, not here).
      h('td', { class: 'c-cat' }, s.kind === 'transfer'
        ? h('span', { class: 'fin-tag fin-tag--transfer' }, amount < 0 ? 'To ' : 'From ', ...accountBadge(amount < 0 ? s.toAccountId : s.accountId))
        : catChips(categoriesOf(s))),
      amountCell(amount, acc.currency, s),
      inEur && h('td', { class: 'c-eur' }),
      balanceCell(b, acc.currency),
      // Only the next date of a schedule can be entered or skipped; later ones follow from it.
      // The schedule itself can be changed from any of its dates (every one after follows).
      // Enter stays a button (the everyday action, next date only); the rest is in a ⋯ menu.
      h('td', { class: 'fin-r c-act' }, h('div', { class: 'fin-row-actions fin-upcoming-actions' },
        act && iconButton('check', `Enter ${s.description} for ${shortDate(date)}`, () => enterScheduled(s, `up-enter-${s.id}`),
          { 'data-key': `up-enter-${s.id}`, class: 'fin-icon-btn fin-enter-btn' }),
        menuButton(`More actions for ${s.description} on ${shortDate(date)}`, [
          act && { label: 'Skip', icon: 'chevron-right', onclick: () => skipScheduled(s, `up-more-${s.id}-${date}`) },
          // Just this date different (this month's rent, say): entered now, open to change.
          act && { label: 'Change this one…', icon: 'edit', onclick: () => enterScheduled(s, `up-more-${s.id}-${date}`, { edit: acc.id }) },
          { label: 'Edit the schedule…', icon: 'repeat', onclick: () => openScheduleDialog(s) },
        ], { key: `up-more-${s.id}-${date}` }))));
  };
  // A card's statement payment, with Pay (a transfer from the account it's paid from, today).
  const payRow = ({ acc, pay, date, amount, balance: b }) => {
    const due = dueLabel(date);
    const toCard = pay.card.id === acc.id;
    return h('tr', { class: `fin-upcoming${due ? ' fin-due' : ''}` },
      h('td', { class: 'fin-tick-col c-tick' }),
      h('td', { class: 'c-desc' }, catIcon(null, { iconName: 'transfer', cls: 'fin-cat-icon fin-tx-icon' }), cardIcon(pay.card), `${pay.card.name} payment`, h('span', { class: 'fin-sub' },
        `Statement of ${shortDate(pay.st.close)}${toCard ? (pay.from ? ` · from ${pay.from.name}` : ' · paid from: not set') : ''}`)),
      dateCell(date, h('span', { class: `fin-chip fin-chip-inline${due ? ' fin-chip-due' : ''}` }, due ?? 'Payment due')),
      accountCell(acc),
      h('td', { class: 'c-cat' }, h('span', { class: 'fin-tag fin-tag--transfer' }, ...(toCard ? ['From ', ...(pay.from ? accountBadge(pay.from.id) : ['…'])] : ['To ', ...accountBadge(pay.card.id)]))),
      amountCell(amount, acc.currency, { kind: 'transfer' }),
      inEur && h('td', { class: 'c-eur' }),
      balanceCell(b, acc.currency),
      h('td', { class: 'fin-r c-act' }, h('div', { class: 'fin-row-actions fin-upcoming-actions' },
        acts(toCard) && menuButton(`Actions for the ${pay.card.name} payment`, [
          { label: pay.from ? `Pay… (${money(pay.amount, pay.card.currency)} left)` : 'Set the account it’s paid from…', icon: 'coin', onclick: () => payCard(pay) },
        ], { key: `up-more-pay-${pay.card.id}` }))));
  };
  // A transaction added ahead of time: already saved, so it's edited or deleted like any other.
  const plannedRow = ({ acc, t, balance: b }) => {
    if (t.id === editingTxId) return h('tr', { class: 'fin-edit-row' }, h('td', { colspan: cols }, transactionForm(acc, t)));
    const label = `${t.description}, ${shortDate(t.date)}`;
    return h('tr', { class: 'fin-upcoming' },
      h('td', { class: 'fin-tick-col c-tick' }),
      h('td', { class: 'c-desc' }, txIcon(t), t.description, subscriptionChip(t), t.memo && h('span', { class: 'fin-sub' }, t.memo)),
      dateCell(t.date),
      accountCell(acc),
      h('td', { class: 'c-cat' }, categoryCell(t)),
      amountCell(t.amount, acc.currency, t),
      inEur && h('td', { class: 'c-eur' }),
      balanceCell(b, acc.currency),
      h('td', { class: 'fin-r c-act' }, h('div', { class: 'fin-row-actions fin-upcoming-actions' },
        menuButton(`Actions for ${label}`, [
          { label: 'Edit', icon: 'edit', onclick: () => { setEditingTxId(t.id); render('tx-desc-edit'); } },
          { label: 'Delete', icon: 'trash', danger: true, onclick: () => deleteTransactions(new Set([t.id])) },
        ], { key: `tx-edit-${t.id}` }))));
  };
  // The heading folds the rows away (remembered in this browser, for every account); folded, it
  // still says how many there are and what they add up to (across accounts, in EUR).
  const cur = account?.currency ?? 'EUR';
  const net = soon.reduce((sum, it) => sum + inCurrency(it.amount, it.acc.currency, cur), 0);
  const toggle = () => {
    upcomingOpen = !upcomingOpen;
    writePref('finance:upcoming-open', upcomingOpen);
    render('upcoming-toggle');
    say(upcomingOpen ? 'Upcoming transactions shown.' : 'Upcoming transactions folded away.');
  };
  return [
    h('tr', { class: 'fin-month fin-upcoming-head' }, h('th', { colspan: cols, scope: 'colgroup' },
      h('button', {
        type: 'button', class: 'fin-upcoming-toggle', 'aria-expanded': String(upcomingOpen), 'data-key': 'upcoming-toggle', onclick: toggle,
      },
        h('span', { class: 'fin-upcoming-chevron', 'aria-hidden': 'true' }),
        'Upcoming ', h('span', { class: 'fin-count' }, String(soon.length)),
        h('span', { class: 'fin-upcoming-note' }, upcomingOpen
          ? ` · scheduled for the next ${FORECAST_DAYS} days`
          : [` · next ${FORECAST_DAYS} days, `, h('span', { class: `fin-num ${tone(net)}` }, signed(net, cur)), ' in all'])))),
    // Newest first, so the later ones (and their row) come on top.
    upcomingOpen && later > 0 && h('tr', { class: 'fin-month fin-upcoming-head' }, h('th', { colspan: cols, scope: 'colgroup' },
      h('button', {
        type: 'button', class: 'fin-upcoming-toggle fin-upcoming-more', 'aria-expanded': String(upcomingLater), 'data-key': 'upcoming-more',
        onclick: () => { upcomingLater = !upcomingLater; render('upcoming-more'); },
      },
        h('span', { class: 'fin-upcoming-chevron', 'aria-hidden': 'true' }),
        upcomingLater ? `Hide the ${later} after ${shortDate(until)}` : `${later} more, after ${shortDate(until)}`))),
    ...(upcomingOpen ? (upcomingLater ? items : soon).reverse().map((it) => (it.t ? plannedRow(it) : it.pay ? payRow(it) : scheduleRow(it))) : []),
  ].filter(Boolean);
}
export let upcomingOpen = readPref('finance:upcoming-open', true);
let upcomingLater = false; // the ones after the forecast window shown, for this visit

// Payments that look recurring but have no schedule yet (model.js suggestSchedules), from the
// database's groups of repeated descriptions over the last 13 months. undefined while it's asked.
export function scheduleSuggestions() {
  const groups = ask('recurring_candidates', { p_since: daysFromToday(-400), p_today: today() });
  if (!groups) return undefined;
  return suggestSchedules(groups, { schedules: state.schedules, today: today(), hidden: state.settings.hiddenSuggestions ?? [] })
    .filter((x) => state.accounts.some((a) => a.id === x.accountId && !a.archived));
}

export function suggestionsCard() {
  const list = scheduleSuggestions();
  if (list === undefined) return h('section', { class: 'fin-card fin-pad' }, skeleton('Looking for payments that repeat…', 'rows', 3));
  if (!list.length) return null;
  const hide = (x) => {
    state.settings.hiddenSuggestions = [...(state.settings.hiddenSuggestions ?? []), x.id];
    persist(); render('sched-add');
    say(`“${x.description}” won’t be suggested again.`);
  };
  return h('section', { class: 'fin-card', 'aria-labelledby': 'suggest-h' },
    h('div', { class: 'fin-card-head' },
      h('h3', { id: 'suggest-h', class: 'fin-label' }, 'Looks recurring ', h('span', { class: 'fin-count' }, String(list.length)))),
    h('p', { class: 'fin-hint fin-pad-x' }, 'Payments that repeat but aren’t scheduled yet.'),
    h('div', { class: 'fin-scroll' }, h('table', { class: 'fin-table fin-stack' },
      h('caption', { class: 'fin-sr' }, 'Payments that look recurring'),
      h('thead', {}, h('tr', {}, ['Description', 'Account', 'Amount', 'Repeats', 'Next date'].map((t, i) =>
        h('th', { scope: 'col', class: i === 2 ? 'fin-r' : null }, t)), h('th', { scope: 'col' }, h('span', { class: 'fin-sr' }, 'Actions')))),
      h('tbody', {}, list.map((x) => {
        const cur = state.accounts.find((a) => a.id === x.accountId)?.currency ?? 'EUR';
        const shown = x.kind === 'expense' ? -x.amount : x.amount;
        return h('tr', {},
          h('td', { class: 's-desc' }, x.description, catChips(categoriesOf(x))),
          h('td', { class: 's-acc' }, accountName(x.accountId)),
          h('td', { class: `fin-r fin-num s-amt ${tone(shown)}` }, signed(shown, cur),
            x.typical !== x.amount && h('span', { class: 'fin-sub' }, `usually ${money(x.typical, cur)}`)),
          h('td', { class: 's-rep' }, frequencyLabel(x), h('span', { class: 'fin-sub' }, `${x.count} times, last on ${shortDate(x.lastDate)}`)),
          h('td', { class: 'fin-nowrap s-date' }, h('time', { datetime: x.nextDate }, shortDate(x.nextDate))),
          h('td', { class: 'fin-r s-act' }, h('div', { class: 'fin-actions fin-row-actions' },
            button('Schedule…', () => openScheduleDialog(null, x), 'secondary fin-btn-sm', { 'aria-label': `Schedule ${x.description}`, 'aria-haspopup': 'dialog' }),
            button('Not recurring', () => hide(x), 'secondary fin-btn-sm', { 'aria-label': `${x.description} isn’t recurring` }))));
      })))));
}

// ── subscriptions ────────────────────────────────────────────────────────────

// Subscriptions found in the payments that repeat (model.js findSubscriptions), over the last three
// years and a bit, in groups of two or more so a yearly plan shows after two charges; plus schedules
// marked as subscriptions. undefined while the database works it out.
export function subscriptionsFound() {
  const groups = ask('recurring_candidates', { p_since: daysFromToday(-1200), p_today: today(), p_min: 2 });
  if (!groups) return undefined;
  const found = findSubscriptions(groups, { today: today(), hidden: state.settings.hiddenSuggestions ?? [] });
  return withMarkedSchedules(found, state.schedules, today())
    .filter((x) => state.accounts.some((a) => a.id === x.accountId && !a.archived));
}
// The subscription a transaction is a charge of (same account and description, like the finder),
// or null. Indexed once per render (render calls resetSubscriptionIndex), as it's asked for every row.
let subIndex = null;
export const resetSubscriptionIndex = () => { subIndex = null; };
export function subscriptionOf(t) {
  if (t.transferId || t.amount >= 0) return null;
  if (!subIndex) {
    const list = subscriptionsFound();
    if (!list) return null; // still being worked out; the next render has it
    subIndex = new Map(list.map((x) => [`${x.accountId}|${normalize(x.description)}`, x]));
  }
  return subIndex.get(`${t.accountId}|${normalize(t.description)}`) ?? null;
}
// A schedule's subscription: one marked as such, or the one the finder matched to it.
export function subscriptionOfSchedule(s) {
  if (s.kind === 'transfer') return null;
  return subscriptionOf({ accountId: s.accountId, description: s.description, amount: -1 })
    ?? (s.subscription ? { scheduleId: s.id, description: s.description } : null);
}
// A small subscription mark (an icon, its name for screen readers and on hover) after a transaction
// that's a charge of one or a schedule that is one (`s`): it opens the subscription's schedule, or a
// new one filled in from it when it has none yet.
export function subscriptionChip(t, s = null) {
  const x = s ? subscriptionOfSchedule(s) : subscriptionOf(t);
  if (!x) return null;
  const what = (t ?? s).description;
  return h('button', {
    type: 'button', class: 'fin-chip fin-chip-inline fin-chip-link fin-chip-sub', 'aria-haspopup': 'dialog',
    'aria-label': `Subscription: ${x.scheduleId ? 'edit its schedule' : 'schedule it'} (${what})`,
    title: x.scheduleId ? 'Subscription: edit its schedule' : 'Subscription: schedule it',
    onclick: () => openSubscriptionSchedule(x),
  }, icon('subscription'));
}
// Its schedule, to change it; one that isn't scheduled yet opens a new schedule filled in from it.
export function openSubscriptionSchedule(x) {
  const sched = x.scheduleId && state.schedules.find((y) => y.id === x.scheduleId);
  if (sched) openScheduleDialog(sched);
  else openScheduleDialog(null, { ...x, kind: 'expense', subscription: true });
}
export const subCurrency = (x) => state.accounts.find((a) => a.id === x.accountId)?.currency ?? 'EUR';
export const subEur = (x, minor) => convert(minor, latestRate(subCurrency(x)) ?? 1);

// A subscription's logo, from icon.horse by its website (its schedule's, else guessed: model.js
// logoDomain), or its initial when it has none or the logo doesn't load. Only the website's name
// is sent, no referrer.
const initialOf = (x) => (x.description.trim()[0] ?? '?').toUpperCase();
export function subscriptionLogo(x, cls = 'fin-sub-logo') {
  const domain = logoDomain(x);
  const letter = () => h('span', { class: `${cls} is-letter`, 'aria-hidden': 'true' }, initialOf(x));
  return domain ? siteLogo(domain, cls, letter) : letter();
}

// A month of subscription charges as a calendar: each day with a charge is a tile in the colour of
// the subscription's category, with its logo or initial (the dearest one's, and how many more); it
// opens that subscription's schedule, and turns over from a plain day when it first appears. Today is outlined. Starts on this month; ‹ › move a month.
let calMonth = null;
// `onOverview`: in the Overview's slot beside Coming up, it says what it is and links to Plan.
export function subscriptionCalendar(active, { onOverview = false } = {}) {
  const now = today().slice(0, 7);
  const month = calMonth ?? now;
  const charges = subscriptionCharges(active, month, state.schedules);
  const byDay = new Map();
  for (const c of charges) byDay.set(c.date, [...(byDay.get(c.date) ?? []), c.sub]);
  const total = charges.reduce((sum, c) => sum + subEur(c.sub, c.sub.amount), 0);
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // weeks start on Monday
  const title = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const weekdays = [...Array(7)].map((_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(undefined, { weekday: 'narrow', timeZone: 'UTC' }));
  const longDay = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const move = (n) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    calMonth = d.toISOString().slice(0, 7);
    render(`subcal-${n < 0 ? 'prev' : 'next'}`);
    say(d.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }));
  };
  const cells = [...Array(lead)].map(() => h('div', { class: 'fin-subcal-day is-blank', 'aria-hidden': 'true' }));
  for (let d = 1; d <= days; d += 1) {
    const iso = `${month}-${String(d).padStart(2, '0')}`;
    const subs = byDay.get(iso);
    const cls = `fin-subcal-day${iso === today() ? ' is-today' : ''}${iso < today() ? ' is-past' : ''}`;
    if (!subs) {
      cells.push(h('div', { class: cls }, h('span', { class: 'fin-subcal-num' }, String(d))));
      continue;
    }
    const top = subs[0];
    const what = subs.map((x) => `${x.description}, ${money(x.amount, subCurrency(x))}`).join('; ');
    cells.push(h('button', {
      type: 'button', class: `${cls} fin-subcal-tile`, 'data-hue': hueOf(categoriesOf(top)[0]), 'data-key': `subcal-${iso}`,
      'data-anim': `flip:subcal-${iso}`, // turns over from a plain day the first time it's shown (ui.js)
      title: subs.map((x) => `${x.description} · ${money(x.amount, subCurrency(x))}`).join('\n'),
      'aria-label': `${longDay(iso)}: ${what}. ${top.scheduleId ? 'Edit' : 'Schedule'} ${top.description}`,
      'aria-haspopup': 'dialog', onclick: () => openSubscriptionSchedule(top),
    },
    h('span', { class: 'fin-subcal-num' }, String(d)),
    subscriptionLogo(top, 'fin-subcal-mark'),
    subs.length > 1 && h('span', { class: 'fin-subcal-more', 'aria-hidden': 'true' }, `+${subs.length - 1}`)));
  }
  return h('section', { class: 'fin-card fin-subcal', 'aria-labelledby': 'subcal-h' },
    h('div', { class: 'fin-subcal-head' },
      h('h3', { id: 'subcal-h', class: 'fin-label' }, onOverview ? `Subscriptions · ${title}` : title),
      h('span', { class: 'fin-subcal-total' }, h('span', { class: 'fin-sr' }, 'Charged this month: '), money(total, 'EUR')),
      h('div', { class: 'fin-subcal-nav' },
        button('‹', () => move(-1), 'secondary fin-btn-sm', { 'data-key': 'subcal-prev', 'aria-label': 'Previous month' }),
        month !== now && button('This month', () => { calMonth = null; render('subcal-next'); }, 'secondary fin-btn-sm'),
        button('›', () => move(1), 'secondary fin-btn-sm', { 'data-key': 'subcal-next', 'aria-label': 'Next month' }))),
    h('div', { class: 'fin-subcal-grid', role: 'presentation' },
      weekdays.map((w) => h('div', { class: 'fin-subcal-wd', 'aria-hidden': 'true' }, w)),
      cells),
    charges.length === 0 && h('p', { class: 'fin-hint fin-pad-x' }, 'No subscription charges this month.'),
    onOverview && h('p', { class: 'fin-subcal-foot' }, pageLink('All subscriptions ›', { name: 'plan', tab: 'subscriptions' }, 'fin-link fin-link-sm')));
}

export function subscriptionsPanel() {
  const list = subscriptionsFound();
  if (list === undefined) return h('section', { class: 'fin-card fin-pad' }, skeleton('Looking for subscriptions…', 'calendar'));
  const active = list.filter((x) => x.status === 'active');
  const stopped = list.filter((x) => x.status === 'stopped');
  const monthly = active.reduce((sum, x) => sum + subEur(x, x.monthly), 0);
  const rises = active.filter((x) => x.priceChange && x.priceChange.to > x.priceChange.from);
  const hiddenCount = (state.settings.hiddenSuggestions ?? []).filter((id) => id.startsWith('sub|')).length;
  // Found ones are hidden; a schedule marked as one is unmarked (and hidden too, if it was also found).
  const hide = (x) => {
    const sc = x.marked && state.schedules.find((y) => y.id === x.scheduleId);
    if (sc) sc.subscription = false;
    if (!x.id.startsWith('sched|')) state.settings.hiddenSuggestions = [...(state.settings.hiddenSuggestions ?? []), x.id];
    persist(); render('sched-add');
    say(`“${x.description}” isn’t treated as a subscription any more.`);
  };
  // Stacked on a phone (fin-stack), the columns lose their headers, so these few say what they are.
  const label = (text) => h('span', { class: 'fin-stack-label' }, `${text} `);
  const name = (x) => h('td', { class: 's-desc' }, h('span', { class: 'fin-sub-name' }, subscriptionLogo(x), x.description),
    h('span', { class: 'fin-sub' }, [...byCatLabel(categoriesOf(x)).map(catLabel), accountName(x.accountId)].filter(Boolean).join(' · ')));
  const find = (x) => pageLink('Find', { name: 'search', q: x.description }, 'fin-link fin-link-sm');
  return h('div', {},
    h('dl', { class: 'fin-stats' },
      h('div', {}, h('dt', {}, 'A month'), h('dd', { class: 'fin-neg' }, money(monthly, 'EUR')),
        h('p', { class: 'fin-stat-note' }, `${active.length} subscription${active.length === 1 ? '' : 's'}`)),
      h('div', {}, h('dt', {}, 'A year'), h('dd', { class: 'fin-neg' }, money(active.reduce((sum, x) => sum + subEur(x, x.yearly), 0), 'EUR'))),
      h('div', {}, h('dt', {}, 'Went up'), h('dd', { class: rises.length ? 'fin-neg' : '' }, String(rises.length)),
        h('p', { class: 'fin-stat-note' }, rises.length
          // Each rise as a monthly cost: the rise's share of the price, of what it costs a month.
          ? `+${money(rises.reduce((sum, x) => sum + subEur(x, Math.round(((x.priceChange.to - x.priceChange.from) / x.amount) * x.monthly)), 0), 'EUR')} a month in all`
          : 'no price rises seen'))),
    active.length > 0 && subscriptionCalendar(active),
    h('section', { class: 'fin-card', 'aria-labelledby': 'subs-h' },
      h('div', { class: 'fin-card-head' }, h('h3', { id: 'subs-h', class: 'fin-label' }, 'Active ', h('span', { class: 'fin-count' }, String(active.length)))),
      active.length === 0
        ? h('div', { class: 'fin-pad' }, emptyState('subscription', 'No subscriptions found', 'They show here once one has been charged three times for the same price, or when you mark a schedule as one.'))
        : h('div', { class: 'fin-scroll' }, h('table', { class: 'fin-table fin-subs fin-stack' },
          h('caption', { class: 'fin-sr' }, 'Active subscriptions, dearest first'),
          h('thead', {}, h('tr', {}, ['Subscription', 'Price', 'A month', 'Last charged', 'Next'].map((t, i) =>
            h('th', { scope: 'col', class: i === 1 || i === 2 ? 'fin-r' : null }, t)), h('th', { scope: 'col' }, h('span', { class: 'fin-sr' }, 'Actions')))),
          h('tbody', {}, active.map((x) => {
            const cur = subCurrency(x);
            const up = x.priceChange && x.priceChange.to > x.priceChange.from;
            return h('tr', {},
              name(x),
              h('td', { class: 'fin-r fin-num s-amt' }, money(x.amount, cur), h('span', { class: 'fin-sub' }, frequencyLabel(x).toLowerCase()),
                x.priceChange && h('span', { class: `fin-chip fin-chip-inline ${up ? 'fin-chip-up' : 'fin-chip-down'}` },
                  `${up ? '↑' : '↓'} from ${money(x.priceChange.from, cur)} in ${new Date(`${x.priceChange.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}`)),
              h('td', { class: 'fin-r fin-num s-rep' }, money(subEur(x, x.monthly), 'EUR'), h('span', { class: 'fin-stack-label' }, ' a month')),
              x.lastDate
                ? h('td', { class: 'fin-nowrap s-acc' }, label('Last charged'), h('time', { datetime: x.lastDate }, shortDate(x.lastDate)),
                  h('span', { class: 'fin-sub' }, `${x.count} charges since ${shortDate(x.firstDate)}`))
                : h('td', { class: 'fin-muted s-acc' }, 'Not seen yet'),
              h('td', { class: 'fin-nowrap s-date' }, label('Next'), h('time', { datetime: x.nextDate }, shortDate(x.nextDate)),
                x.scheduleId && h('span', { class: 'fin-sub' }, x.marked ? 'marked in its schedule' : 'scheduled')),
              h('td', { class: 'fin-r s-act' }, h('div', { class: 'fin-actions fin-row-actions' },
                !x.scheduleId && button('Schedule…', () => openScheduleDialog(null, { ...x, kind: 'expense', subscription: true }), 'secondary fin-btn-sm', { 'aria-label': `Schedule ${x.description}`, 'aria-haspopup': 'dialog' }),
                x.scheduleId && button('Edit schedule', () => openScheduleDialog(state.schedules.find((y) => y.id === x.scheduleId)), 'secondary fin-btn-sm', { 'aria-label': `Edit the schedule of ${x.description}`, 'aria-haspopup': 'dialog' }),
                find(x),
                button('Not a subscription', () => hide(x), 'secondary fin-btn-sm', { 'aria-label': `${x.description} isn’t a subscription` }))));
          }))))),
    stopped.length > 0 && h('section', { class: 'fin-card', 'aria-labelledby': 'subs-stop-h' },
      h('div', { class: 'fin-card-head' }, h('h3', { id: 'subs-stop-h', class: 'fin-label' }, 'Looks cancelled ', h('span', { class: 'fin-count' }, String(stopped.length)))),
      h('p', { class: 'fin-hint fin-pad-x' }, 'Their last charge is well overdue. If you didn’t cancel one, check it’s still being paid.'),
      h('div', { class: 'fin-scroll' }, h('table', { class: 'fin-table fin-stack' },
        h('caption', { class: 'fin-sr' }, 'Subscriptions that look cancelled'),
        h('thead', {}, h('tr', {}, ['Subscription', 'Price', 'Last charged', 'Was due'].map((t, i) =>
          h('th', { scope: 'col', class: i === 1 ? 'fin-r' : null }, t)), h('th', { scope: 'col' }, h('span', { class: 'fin-sr' }, 'Actions')))),
        h('tbody', {}, stopped.map((x) => h('tr', {},
          name(x),
          h('td', { class: 'fin-r fin-num s-amt' }, money(x.amount, subCurrency(x)), h('span', { class: 'fin-sub' }, frequencyLabel(x).toLowerCase())),
          h('td', { class: 'fin-nowrap s-acc' }, x.lastDate ? [label('Last charged'), h('time', { datetime: x.lastDate }, shortDate(x.lastDate))] : '—'),
          h('td', { class: 'fin-nowrap s-date' }, label('Was due'), h('time', { datetime: x.nextDate }, shortDate(x.nextDate)),
            x.marked && h('span', { class: 'fin-sub' }, 'its schedule has ended')),
          h('td', { class: 'fin-r s-act' }, h('div', { class: 'fin-actions fin-row-actions' },
            find(x),
            button('Not a subscription', () => hide(x), 'secondary fin-btn-sm', { 'aria-label': `${x.description} isn’t a subscription` }))))))))),
    infoNote('How it’s worked out', 'Found in the last three years of payments: something charged at a steady rhythm (weekly, monthly, quarterly or yearly; a yearly one after two charges) for the same price each time, give or take 5% for foreign-currency charges, or with one price change. You can also tick “This is a subscription” on any schedule. Rent or a loan can look like one too; say “Not a subscription” and it won’t show again.'),
    hiddenCount > 0 && h('p', { class: 'fin-hint' }, h('button', {
        type: 'button', class: 'fin-link fin-link-sm',
        onclick: () => {
          state.settings.hiddenSuggestions = (state.settings.hiddenSuggestions ?? []).filter((id) => !id.startsWith('sub|'));
          persist(); render(); say('Hidden subscriptions are back.');
        },
      }, `Show the ${hiddenCount} you hid`)));
}

// Plan → Schedules: suggestions from payments that repeat, and the schedules, soonest first.
export function schedulesTab() {
  const list = [...state.schedules].sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  return [
    suggestionsCard(),
    h('section', { class: 'fin-card' },
      list.length === 0
        ? h('div', { class: 'fin-pad' }, emptyState('clock', 'Nothing scheduled yet', 'Rent, salary, bills: schedule them once and see them coming. Repeat, when adding a transaction, does it too.',
          button('Schedule a transaction', () => openScheduleDialog(), 'primary', { 'data-key': 'sched-add-empty', 'aria-haspopup': 'dialog' })))
        : h('div', { class: 'fin-scroll' }, h('table', { class: 'fin-table fin-stack' },
          h('caption', { class: 'fin-sr' }, 'Scheduled transactions'),
          h('thead', {}, h('tr', {}, ['Next date', 'Description', 'Account', 'Amount', 'Repeats'].map((t, i) =>
            h('th', { scope: 'col', class: i === 3 ? 'fin-r' : null }, t)), h('th', { scope: 'col' }, h('span', { class: 'fin-sr' }, 'Actions')))),
          h('tbody', {}, list.map((s) => {
            const due = dueLabel(s.nextDate);
            const cur = state.accounts.find((a) => a.id === s.accountId)?.currency ?? 'EUR';
            const shown = s.kind === 'expense' ? -s.amount : s.amount;
            return h('tr', { class: due ? 'fin-due' : null },
              h('td', { class: 'fin-nowrap s-date' }, h('time', { datetime: s.nextDate }, shortDate(s.nextDate)),
                due && h('span', { class: 'fin-chip fin-chip-inline fin-chip-due' }, due)),
              h('td', { class: 's-desc' }, scheduleCardIcon(s), s.description, s.subscription && h('span', { class: 'fin-chip fin-chip-inline fin-chip-sub', role: 'img', 'aria-label': 'Subscription', title: 'Subscription' }, icon('subscription')),
                catChips(categoriesOf(s))),
              h('td', { class: 's-acc' }, scheduleAccounts(s)),
              h('td', { class: `fin-r fin-num s-amt ${s.kind === 'transfer' ? '' : tone(shown)}` }, s.kind === 'transfer' ? money(s.amount, cur) : signed(shown, cur)),
              h('td', { class: 'fin-nowrap s-rep' }, frequencyLabel(s), s.endDate && h('span', { class: 'fin-sub' }, `until ${shortDate(s.endDate)}`)),
              h('td', { class: 'fin-r s-act' }, h('div', { class: 'fin-actions fin-row-actions' },
                due && button('Enter', () => enterScheduled(s, `sched-edit-${s.id}`), 'secondary fin-btn-sm', { 'aria-label': `Enter ${s.description}` }),
                button('Edit', () => openScheduleDialog(s), 'secondary fin-btn-sm', { 'aria-label': `Edit ${s.description}`, 'data-key': `sched-edit-${s.id}` }),
                button('Stop', () => deleteScheduled(s), 'danger fin-btn-sm', { 'aria-label': `Stop ${s.description}` }))));
          })))))];
}
