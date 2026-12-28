// An account: its dialog (add and edit), credit card statements and payments, alerts, and its page.

import { selectAll } from './cloud.js';
import { today } from './market.js';
import {
  ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, CURRENCIES, DEFAULT_GAINS_TAX, INVESTMENT_KINDS, LOCKED_KINDS, afterTax, balanceDip, convert, paidInBetween, pprDeduction,
  crossConvert, dueAfter, investmentValueFrom, lastStatementDate, makeTransfer, newId, occurrences,
  addInterval, annuityPayment, cleanWebsite, loanInterest, loanRateAt, loanTerm, savingsInterest, scheduledEffect, toMinor,
} from './model.js';
import { persist, transactionsComplete } from './store.js';
import {
  CARD_NETWORKS, accountValue, byName, cardMark, ensureRate, limitUse, refreshRates, render,
  selectAccount, setView, state, totalsOf, undoable, usageBar, view,
} from './app.js';
import { holdingsGain, holdingsSection, timeChart } from './holdings.js';
import { accountSinceYesterday, ask, balanceTrend, insightsPanel, investmentInsights, runMap, transactionsLoaded } from './insights.js';
import { FORECAST_DAYS, daysFromToday, openScheduleDialog } from './schedules.js';
import { loanInsights, nextPaymentCard, openAdvanceDialog, openChangeDialog } from './loans.js';
import { accountName, fetchTransactions, transactionsSection } from './transactions.js';
import { accountImport } from './imports.js';
import {
  button, countUp, dialog, field, flag, fullDate, h, icon, input, latestRate, menuButton, money, monthLabel, num,
  readPref, say, select, shortDate, signed, siteLogo, tone, writePref,
} from './ui.js';

// ── account dialog ───────────────────────────────────────────────────────────

export const mainAccount = () => state.accounts.find((a) => a.isMain && !a.archived);
// Accounts that count in net worth and the group totals (not the ones left out of totals).
export const counted = (a) => !a.excludeTotals;
export const INTEREST_EVERY = [[1, 'Every month'], [3, 'Every three months'], [12, 'Every year']];

// Add an account, or edit `existing`. The currency is fixed once an account has transactions or
// holdings, because their amounts are stored in that currency. Each type has its own settings (shown
// for that type only); "More details" has the ones every account can have.
export function openAccountDialog(existing = null) {
  const a0 = existing ?? {};
  const used = existing && (totalsOf(existing.id).count > 0
    || state.holdings.some((x) => x.accountId === existing.id));
  const name = input({ type: 'text', required: true, autocomplete: 'off', value: a0.name });
  const type = select(ACCOUNT_TYPES.map((t) => [t, ACCOUNT_TYPE_LABELS[t]]), a0.type ?? 'checking');
  const cur = select(CURRENCIES.map((c) => [c, c]), a0.currency ?? 'EUR', { disabled: used });
  const money0 = (v) => (v != null ? String(v / 100) : null);
  const dayIn = (v) => input({ type: 'number', min: '1', max: '31', step: '1', inputmode: 'numeric', value: v != null ? String(v) : null });
  // Credit cards
  const network = select([['', 'Not set'], ...Object.entries(CARD_NETWORKS)], a0.cardNetwork ?? '');
  const limit = input({ type: 'number', step: '0.01', min: '0', inputmode: 'decimal', value: money0(a0.creditLimit) });
  const statementDay = dayIn(a0.statementDay);
  const dueDay = dayIn(a0.dueDay);
  const payOptions = state.accounts.filter((x) => x.type !== 'credit' && x.type !== 'loan' && !x.archived && x.id !== a0.id).sort(byName);
  const payFrom = select([['', 'Not set'], ...payOptions.map((x) => [x.id, x.name])], a0.payFrom ?? (existing ? '' : mainAccount()?.id ?? ''));
  // Checking
  const isMain = h('input', { type: 'checkbox', checked: Boolean(a0.isMain) });
  const lowBalance = input({ type: 'number', step: '0.01', inputmode: 'decimal', value: money0(a0.lowBalance) });
  // Savings
  const rate = input({ type: 'number', step: '0.01', min: '0', max: '100', inputmode: 'decimal', value: a0.interestRate != null ? String(a0.interestRate) : null });
  const rateEvery = select(INTEREST_EVERY.map(([m, label]) => [String(m), label]), String(a0.interestEvery ?? 1));
  const rateTax = input({ type: 'number', step: '0.01', min: '0', max: '100', inputmode: 'decimal', value: a0.interestTax != null ? String(a0.interestTax) : null });
  // Loans: the rate it started with, and the agreed term (so many monthly payments from a date).
  // What's owed and the repayments are asked only when adding one: they become its opening balance
  // and a monthly transfer schedule, edited from then on like any other. Later changes to the rate or
  // the term are on its Insights tab.
  const loanRate = input({ type: 'number', step: '0.01', min: '0', max: '100', inputmode: 'decimal', value: a0.interestRate != null ? String(a0.interestRate) : null });
  const loanCount = input({ type: 'number', min: '1', max: '1200', step: '1', inputmode: 'numeric', value: a0.loanPayments != null ? String(a0.loanPayments) : null });
  const loanFirst = input({ type: 'date', value: a0.loanFirst ?? (existing ? null : addInterval(today(), { every: 1, unit: 'month' }, Number(today().slice(8, 10)))) });
  const owed = input({ type: 'number', step: '0.01', min: '0', inputmode: 'decimal' });
  const repayment = input({ type: 'number', step: '0.01', min: '0', inputmode: 'decimal' });
  const repayFrom = select([['', 'Not set'], ...payOptions.map((x) => [x.id, x.name])], mainAccount()?.id ?? '');
  // Investments
  const kind = select([['', 'Not set'], ...Object.entries(INVESTMENT_KINDS)], a0.investmentKind ?? '');
  const unlocksOn = input({ type: 'date', value: a0.unlocksOn ?? null });
  const gainsTax = input({ type: 'number', step: '0.1', min: '0', max: '100', inputmode: 'decimal', placeholder: String(DEFAULT_GAINS_TAX), value: a0.gainsTax != null ? String(a0.gainsTax) : null });
  // Any account
  const institution = input({ type: 'text', autocomplete: 'off', value: a0.institution });
  // Its website, for its logo on its page (none when empty).
  const website = input({ type: 'text', inputmode: 'url', autocomplete: 'off', spellcheck: 'false', placeholder: 'e.g. cgd.pt', value: a0.website });
  const siteHint = h('p', { class: 'fin-hint fin-site-hint', 'aria-live': 'polite' });
  const showSite = () => {
    const d = cleanWebsite(website.value);
    siteHint.replaceChildren(...(d === null ? ['That doesn’t look like a website, e.g. cgd.pt.']
      : d ? [siteLogo(d, 'fin-sub-logo', () => h('span', {}, '')), ' ', `Its page shows the logo from ${d}.`]
        : ['Optional. Its page shows the website’s logo.']));
  };
  website.addEventListener('input', showSite);
  showSite();
  const lastFour = input({ type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: '4', pattern: '\\d{4}', value: a0.lastFour, title: 'Four digits' });
  const openedOn = input({ type: 'date', value: a0.openedOn ?? null });
  const closedOn = input({ type: 'date', value: a0.closedOn ?? null });
  const exclude = h('input', { type: 'checkbox', checked: Boolean(a0.excludeTotals) });

  const group = (legend, ...kids) => h('fieldset', { class: 'fin-fieldset' }, h('legend', { class: 'fin-legend-label' }, legend), h('div', { class: 'fin-grid fin-grid-2' }, ...kids));
  const sections = {
    credit: group('Credit card',
      field('Network', network), field('Credit limit', limit, 'Shows how much is left to spend.'),
      field('Statement day', statementDay, 'Day of the month the statement closes. 31 means the last day of every month (30 in April, 28 or 29 in February).'),
      field('Payment due day', dueDay, 'Day of the month it must be paid by. 31 means the last day of every month, too.'),
      field('Paid from', payFrom, 'The account the card is paid from: the payment shows there as upcoming.')),
    checking: group('Checking',
      field('Warn below', lowBalance, `Warns when what’s scheduled or due in the next ${FORECAST_DAYS} days takes the balance below this.`),
      h('label', { class: 'fin-check fin-check-field' }, isMain, ' Main account (the default for quick entry and for paying cards)')),
    savings: group('Savings',
      field('Interest rate (% a year)', rate, 'Before tax. Shows the interest it should earn.'),
      field('Interest paid', rateEvery),
      field('Tax on interest (%)', rateTax, 'Withheld from each payment, e.g. 28. The estimate is what arrives after it.')),
    investment: group('Investment', field('Kind', kind, 'Pensions and retirement savings are shown apart from what’s within reach.'),
      // A pension's date it can be taken out; the others' tax on gains (shown by the kind picked).
      h('div', { 'data-kind': 'locked' }, field('Available from', unlocksOn, 'When you can take it out, e.g. at retirement. It counts as within reach from then, and its Insights tab estimates what it will be worth.')),
      h('div', { 'data-kind': 'open' }, field('Tax on gains (%)', gainsTax, `What selling would cost in tax on the gain. Empty: ${DEFAULT_GAINS_TAX}%, Portugal’s rate.`))),
    loan: group('Loan',
      !existing && field('Amount owed', owed, 'What’s left to pay today. It becomes the opening balance, below zero.'),
      field('Interest rate (% a year)', loanRate, existing && a0.loanChanges?.some((c) => c.rate != null)
        ? 'The rate it started with. Later changes are on its Insights tab.'
        : 'Shows about what a month of interest costs on what’s still owed.'),
      field('Number of payments', loanCount, 'Monthly payments agreed in all, e.g. 60 for five years (paid ones included).'),
      field('First payment', loanFirst, 'Its date sets the day of the month every payment falls on.'),
      !existing && field('Monthly payment', repayment, 'Leave empty to work it out from what’s owed, the rate and the payments left.'),
      !existing && field('Paid from', repayFrom, 'Scheduled as a transfer into the loan every month.')),
  };
  const more = h('details', { class: 'fin-more', open: Boolean(a0.institution || a0.website || a0.lastFour || a0.openedOn || a0.closedOn || a0.excludeTotals) },
    h('summary', {}, 'More details'),
    h('div', { class: 'fin-grid fin-grid-2' },
      field('Bank or institution', institution),
      h('div', { class: 'fin-field' }, field('Website', website), siteHint),
      field('Last four digits', lastFour, 'Of the card or account number. CSV imports use it to find this account.'),
      field('Opened on', openedOn), field('Closed on', closedOn, 'Net worth counts it until then.'),
      h('label', { class: 'fin-check fin-check-field' }, exclude, ' Leave out of totals (net worth and its group)')));
  const syncType = () => { for (const [t, el] of Object.entries(sections)) el.hidden = type.value !== t; };
  const syncKind = () => {
    sections.investment.querySelector('[data-kind="locked"]').hidden = !LOCKED_KINDS.has(kind.value);
    sections.investment.querySelector('[data-kind="open"]').hidden = LOCKED_KINDS.has(kind.value);
  };
  kind.addEventListener('change', syncKind);
  syncKind();
  type.addEventListener('change', syncType);
  syncType();

  const intOrNull = (el) => (el.value === '' ? null : Math.min(31, Math.max(1, Math.round(Number(el.value)))));
  const values = () => {
    const t = type.value;
    return {
      name: name.value.trim(), type: t, currency: cur.value,
      creditLimit: t === 'credit' && limit.value !== '' ? toMinor(limit.value) : null,
      cardNetwork: (t === 'credit' && network.value) || null,
      statementDay: t === 'credit' ? intOrNull(statementDay) : null,
      dueDay: t === 'credit' ? intOrNull(dueDay) : null,
      payFrom: (t === 'credit' && payFrom.value) || null,
      lowBalance: t === 'checking' && lowBalance.value !== '' ? toMinor(lowBalance.value) : null,
      isMain: t === 'checking' && isMain.checked,
      interestRate: t === 'savings' && rate.value !== '' ? Number(rate.value)
        : t === 'loan' && loanRate.value !== '' ? Number(loanRate.value) : null,
      interestEvery: t === 'savings' && rate.value !== '' ? Number(rateEvery.value) : null,
      interestTax: t === 'savings' && rate.value !== '' && rateTax.value !== '' ? Number(rateTax.value) : null,
      investmentKind: (t === 'investment' && kind.value) || null,
      unlocksOn: (t === 'investment' && LOCKED_KINDS.has(kind.value) && unlocksOn.value) || null,
      gainsTax: t === 'investment' && !LOCKED_KINDS.has(kind.value) && gainsTax.value !== '' ? Number(gainsTax.value) : null,
      loanPayments: t === 'loan' && loanCount.value !== '' ? Math.max(1, Math.round(Number(loanCount.value))) : null,
      loanFirst: (t === 'loan' && loanFirst.value) || null,
      institution: institution.value.trim() || null, website: cleanWebsite(website.value) || null, lastFour: lastFour.value.trim() || null,
      openedOn: openedOn.value || null, closedOn: closedOn.value || null, excludeTotals: exclude.checked,
    };
  };
  // Settings left empty aren't kept on the account.
  const apply = (account, v) => {
    for (const [k, val] of Object.entries(v)) {
      if (val == null || val === false) delete account[k]; else account[k] = val;
    }
    // One main account at most.
    if (account.isMain) for (const x of state.accounts) if (x !== account) delete x.isMain;
  };
  const returnKey = existing ? 'edit-account' : document.activeElement?.dataset?.key;
  const close = () => { dialog.close(); render(returnKey); };
  const error = h('p', { class: 'fin-error', role: 'alert' });
  // A new loan's opening balance and repayment schedule, from what was filled in.
  const loanSetup = async (account) => {
    const parts = [];
    const owedMinor = owed.value !== '' ? toMinor(owed.value) : 0;
    if (owedMinor > 0) {
      const date = today();
      state.transactions.push({
        id: newId(), accountId: account.id, date, description: 'Opening balance', amount: -owedMinor,
        categoryIds: [], memo: '', kind: 'opening', rate: await ensureRate(account.currency, date),
      });
      parts.push(`${money(owedMinor, account.currency)} owed`);
    }
    // With the term agreed, the payment left empty is the one that pays it off on time.
    const term = loanTerm(account, today());
    const payMinor = repayment.value !== '' ? toMinor(repayment.value)
      : owedMinor > 0 && term?.left ? annuityPayment(owedMinor, account.interestRate ?? 0, term.left) : 0;
    if (payMinor > 0 && repayFrom.value && term?.left !== 0) {
      const day = Number((account.loanFirst ?? today()).slice(8, 10));
      const nextDate = term?.next ?? nextOnDay(day);
      state.schedules.push({
        id: newId(), description: `${account.name} payment`, amount: payMinor, kind: 'transfer',
        accountId: repayFrom.value, toAccountId: account.id, categoryIds: [],
        every: 1, unit: 'month', anchorDay: day, nextDate, endDate: term?.end ?? null,
      });
      parts.push(`${money(payMinor, account.currency)} a month from ${accountName(repayFrom.value)}, next on ${shortDate(nextDate)}${term ? `, the last on ${shortDate(term.end)}` : ''}`);
    }
    return parts.length ? ` ${parts.join('; ')}.` : '';
  };
  dialog.replaceChildren(h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      if (cleanWebsite(website.value) === null) {
        error.textContent = 'That website doesn’t look right: type one like cgd.pt, or leave it empty.';
        more.open = true; website.focus();
        return;
      }
      const newLoan = !existing && type.value === 'loan';
      if (newLoan && repayment.value !== '' && toMinor(repayment.value) > 0 && !repayFrom.value) {
        error.textContent = 'Pick the account the monthly payment comes from, or leave the payment empty.';
        repayFrom.focus();
        return;
      }
      if (existing) {
        apply(existing, values());
        persist(); close(); say(`Saved ${existing.name}.`);
      } else {
        const account = { id: newId() };
        apply(account, values());
        state.accounts.push(account);
        const setup = newLoan ? await loanSetup(account) : '';
        dialog.close();
        selectAccount(account.id);
        say(`Added account ${account.name}.${setup}`);
      }
      await refreshRates();
    },
  },
    h('h2', { id: 'account-dialog-h', class: 'fin-dialog-title' }, existing ? 'Edit account' : 'Add account'),
    h('div', { class: 'fin-grid fin-grid-2' },
      field('Type', type), field('Name', name),
      field('Currency', cur, used
        ? 'Fixed, because this account already has transactions.'
        : 'USD amounts are converted to EUR at the daily rate.')),
    ...Object.values(sections),
    more,
    error,
    h('div', { class: 'fin-dialog-actions' },
      button('Cancel', close),
      h('button', { type: 'submit', class: 'fin-btn btn-primary' }, existing ? 'Save' : 'Add account'))));
  dialog.showModal();
  // Adding: the type first, as it decides what else is asked. Editing: the name.
  (existing ? name : type).focus();
}

// The next date (today or later) that falls on `day` of the month, the month's last day when shorter.
function nextOnDay(day) {
  const now = today();
  const [y, m] = now.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const iso = `${now.slice(0, 7)}-${String(Math.min(day, last)).padStart(2, '0')}`;
  return iso >= now ? iso : addInterval(iso, { every: 1, unit: 'month' }, day);
}

export function setArchived(account, archived) {
  if (archived) {
    const value = accountValue(account);
    if (value !== 0 && !confirm(`${account.name} still has a balance of ${signed(value, account.currency)}. Archived accounts don't count toward net worth. Archive it anyway?`)) return;
  }
  account.archived = archived;
  persist();
  render('account-more');
  say(archived ? `${account.name} archived. Its transactions are kept.` : `${account.name} restored.`);
}

// ── credit card statements, upcoming payments and alerts ──────────────────────

// An amount in another currency at today's rates.
export const inCurrency = (minor, from, to) => (from === to ? minor : crossConvert(minor, latestRate(from) ?? 1, latestRate(to) ?? 1));

// A card's latest statement (it has a statement day): its date, what was owed then (from the
// database), what's been paid into the card since, what's left, and when it's due (with a due day).
// undefined while it's worked out.
export function statementOf(card) {
  if (card.type !== 'credit' || !card.statementDay) return null;
  const close = lastStatementDate(today(), card.statementDay);
  const runs = ask('balances_at', { p_dates: [close], p_accounts: [card.id], p_native: true });
  const since = transactionsLoaded(`card:${card.id}:${close}`, `&account_id=eq.${encodeURIComponent(card.id)}&date=gt.${close}`);
  if (!runs || !since) return undefined;
  const owed = Math.max(0, -Number(runMap(runs).get(card.id)?.values?.[0] ?? 0));
  // Transfers into the card since the statement are its payments.
  const paid = state.transactions.filter((t) => t.accountId === card.id && t.transferId && t.amount > 0 && t.date > close && t.date <= today())
    .reduce((sum, t) => sum + t.amount, 0);
  return { close, owed, paid, left: Math.max(0, owed - paid), due: card.dueDay ? dueAfter(close, card.dueDay) : null };
}

// Card payments still to make: open cards with a statement and due day and something left to pay,
// each with the account it's paid from (null when not set).
export function cardPayments() {
  return state.accounts.filter((a) => a.type === 'credit' && !a.archived && a.statementDay && a.dueDay)
    .map((card) => ({ card, st: statementOf(card) }))
    .filter(({ st }) => st && st.left > 0)
    .map(({ card, st }) => ({ card, st, from: state.accounts.find((x) => x.id === card.payFrom && !x.archived) ?? null, date: st.due, amount: st.left }));
}

// Paying a card: a dialog with what's left on its statement filled in, today's date and the account
// it's paid from, each of which can be changed (the minimum, part of it, another date or account).
// Paying less leaves the rest to pay, as the statement takes off what's paid. Between currencies,
// what leaves the other account is converted at that day's rate unless typed. Without a "Paid from"
// account set yet, the card's own dialog opens to set one.
export function payCard(p) {
  if (!p.from) { openAccountDialog(p.card); return; }
  const card = p.card;
  const returnKey = document.activeElement?.dataset?.key;
  const close = () => { dialog.close(); render(returnKey); };
  const sources = state.accounts.filter((a) => a.id !== card.id && !a.archived).sort(byName);
  const amount = input({ type: 'number', step: '0.01', min: '0.01', required: true, inputmode: 'decimal', value: (p.amount / 100).toFixed(2) });
  const date = input({ type: 'date', required: true, value: today() });
  const from = select(sources.map((a) => [a.id, `${a.name} (${a.currency})`]), p.from.id);
  const sent = input({ type: 'number', step: '0.01', min: '0.01', inputmode: 'decimal' });
  const sentField = field('Amount sent', sent, 'Converted at that day’s rate. Change it to what actually left the account.');
  const note = h('p', { class: 'fin-hint', 'aria-live': 'polite' });
  const error = h('p', { class: 'fin-error', role: 'alert' });
  let sentTouched = false;
  const acc = () => state.accounts.find((a) => a.id === from.value);
  // What leaves the other account: the same, or converted at the day's rate (unless typed).
  const sync = async () => {
    const a = acc();
    const cross = a && a.currency !== card.currency;
    sentField.hidden = !cross;
    sent.required = Boolean(cross);
    const left = p.amount - toMinor(amount.value);
    note.textContent = toMinor(amount.value) > 0 && left > 0 ? `${money(left, card.currency)} of the statement stays to pay.` : '';
    if (!cross) return;
    sentField.querySelector('label').textContent = `Amount sent (${a.currency})`;
    if (sentTouched) return;
    const [rf, rt] = await Promise.all([ensureRate(a.currency, date.value), ensureRate(card.currency, date.value)]);
    if (rf != null && rt != null && toMinor(amount.value) > 0) sent.value = (crossConvert(toMinor(amount.value), rt, rf) / 100).toFixed(2);
  };
  amount.addEventListener('input', sync);
  date.addEventListener('change', sync);
  from.addEventListener('change', () => { sentTouched = false; sync(); });
  sent.addEventListener('input', () => { sentTouched = true; });
  dialog.replaceChildren(h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      const received = toMinor(amount.value);
      const a = acc();
      if (!(received > 0)) { error.textContent = 'The amount must be above zero.'; amount.focus(); return; }
      if (!a) { error.textContent = 'Pick the account it’s paid from.'; from.focus(); return; }
      const [rf, rt] = [await ensureRate(a.currency, date.value), await ensureRate(card.currency, date.value)];
      const paid = a.currency === card.currency ? received
        : sentTouched && toMinor(sent.value) > 0 ? toMinor(sent.value)
          : rf == null || rt == null ? received : crossConvert(received, rt, rf);
      const legs = makeTransfer({ from: a, to: card, sent: paid, received, date: date.value, description: `${card.name} payment` });
      legs[0].rate = rf;
      legs[1].rate = rt;
      dialog.close();
      undoable(`Paid ${money(received, card.currency)} to ${card.name} from ${a.name}${date.value > today() ? `, on ${shortDate(date.value)} (it waits under Upcoming)` : ''}.`,
        ['transactions'], () => { state.transactions.push(...legs); });
    },
  },
    h('h2', { id: 'account-dialog-h', class: 'fin-dialog-title' }, `Pay ${card.name}`),
    h('p', { class: 'fin-hint' }, p.st
      ? `${money(p.amount, card.currency)} left to pay on the ${shortDate(p.st.close)} statement${p.date ? `, due ${shortDate(p.date)}` : ''}.`
      : `${money(p.amount, card.currency)} left to pay.`),
    h('div', { class: 'fin-grid fin-grid-2' },
      field(`Amount (${card.currency})`, amount), field('Date', date),
      field('From', from), sentField),
    note, error,
    h('div', { class: 'fin-dialog-actions' },
      button('Cancel', close),
      h('button', { type: 'submit', class: 'fin-btn btn-primary' }, 'Pay'))));
  sync();
  dialog.showModal();
  amount.focus();
  amount.select();
}

// What's coming for an account in the next 30 days, as { date, amount } in its currency: scheduled
// dates, transactions added ahead, and card payments to or from it.
export function upcomingEffects(account, days = FORECAST_DAYS) {
  const until = daysFromToday(days);
  return [
    ...state.schedules.filter((sc) => scheduledEffect(sc, account.id) !== 0)
      .flatMap((sc) => occurrences(sc, until).map((date) => ({ date, amount: scheduledEffect(sc, account.id) }))),
    ...state.transactions.filter((t) => t.accountId === account.id && t.date > today() && t.date <= until).map((t) => ({ date: t.date, amount: t.amount })),
    ...cardPayments().flatMap((p) => [
      p.card.id === account.id && { date: p.date, amount: p.amount },
      p.from?.id === account.id && { date: p.date, amount: -inCurrency(p.amount, p.card.currency, account.currency) },
    ]).filter(Boolean),
  ];
}

// Things to look at: checking accounts heading below their alert, and card payments due within five
// days or overdue. Each: { account, text, level ('warn' or 'due') }.
export function accountAlerts(only = null) {
  const out = [];
  for (const a of state.accounts) {
    if (a.archived || (only && a.id !== only.id)) continue;
    if (a.type === 'checking' && a.lowBalance != null) {
      const { below, lowest } = balanceDip(totalsOf(a.id).balance, upcomingEffects(a), a.lowBalance);
      if (below) {
        out.push({
          account: a, level: 'warn',
          text: below.date
            ? `${a.name} drops to ${money(below.balance, a.currency)} on ${shortDate(below.date)}, below your ${money(a.lowBalance, a.currency)} alert${lowest.balance < below.balance ? `, and to ${money(lowest.balance, a.currency)} on ${shortDate(lowest.date)}` : ''}.`
            : `${a.name} is at ${money(below.balance, a.currency)}, below your ${money(a.lowBalance, a.currency)} alert.`,
        });
      }
    }
  }
  // A credit card with a limit that's 80% or more used.
  for (const a of state.accounts) {
    if (a.archived || (only && a.id !== only.id)) continue;
    const use = limitUse(a, accountValue(a));
    if (use && use.used >= 80) {
      out.push({
        account: a, level: 'warn',
        text: `${a.name} has used ${use.used}% of its ${money(a.creditLimit, a.currency)} limit, with ${money(Math.max(0, use.left), a.currency)} left.`,
      });
    }
  }
  // November and December: PPRs short of this year's full IRS deduction. Only when what went in is
  // known for all of them (their buys, or every transaction loaded), so it never nags by mistake.
  const pprs = state.accounts.filter((a) => !a.archived && a.investmentKind === 'retirement');
  const lotsBased = (a) => {
    const own = state.holdings.filter((x) => x.accountId === a.id);
    return own.length > 0 && own.every((x) => state.lots.some((l) => l.holdingId === x.id));
  };
  if (pprs.length && today().slice(5, 7) >= '11' && (!only || pprs.includes(only)) && (transactionsComplete() || pprs.every(lotsBased))) {
    const year = today().slice(0, 4);
    const paid = pprs.reduce((sum, a) => sum + paidInBetween(a, state, `${year}-01-01`, today(), (c) => latestRate(c) ?? 1), 0);
    const d = pprDeduction(paid, Number(year), state.settings.birthYear);
    if (d.left > 0) {
      out.push({
        account: pprs[0], level: 'due',
        text: `PPR: ${money(d.left, 'EUR')} more by 31 December gets this year’s full ${money(d.limit, 'EUR')} IRS deduction (${money(d.deduction, 'EUR')} so far).`,
      });
    }
  }
  for (const p of cardPayments()) {
    if (only && p.card.id !== only.id && p.from?.id !== only.id) continue;
    const days = Math.round((Date.parse(p.date) - Date.parse(today())) / 864e5);
    if (days > 5) continue;
    out.push({
      account: p.card, level: 'due', pay: p,
      text: `${p.card.name}: ${money(p.amount, p.card.currency)} ${days < 0 ? `was due on ${shortDate(p.date)}` : days === 0 ? 'is due today' : `is due on ${shortDate(p.date)}`}${p.from ? `, from ${p.from.name}` : ''}.`,
    });
  }
  return out;
}

// A list of alerts in one card, a row each: a round badge (a clock for a payment due, a warning
// sign for a low balance, a loop for payments that look recurring), what it's about, and its action:
// the Pay button for a card payment, or `action` (an element, such as a link to the page).
export function alertsBox(list, { label = 'Heads up' } = {}) {
  if (!list.length) return null;
  return h('section', { class: 'fin-alerts', 'aria-label': label },
    h('ul', {}, list.map((al) => h('li', { class: `fin-alert fin-alert--${al.level}` },
      h('span', { class: 'fin-alert-icon' }, icon({ due: 'clock', overdue: 'clock', recurring: 'repeat', stopped: 'pause', backup: 'cloud', revalue: 'asset-home' }[al.level] ?? 'warn')),
      h('span', { class: 'fin-alert-text' }, al.text),
      al.action,
      al.pay && button(al.pay.from ? 'Pay…' : 'Set where it’s paid from', () => payCard(al.pay), 'secondary fin-btn-sm',
        { 'aria-label': al.pay.from ? `Pay ${al.pay.card.name}, ${money(al.pay.amount, al.pay.card.currency)} left to pay` : `Set the account ${al.pay.card.name} is paid from`, 'aria-haspopup': 'dialog' })))));
}

// ── main: account ────────────────────────────────────────────────────────────

export function renderWelcome() {
  return h('div', { class: 'fin-welcome' },
    h('h2', { class: 'fin-title' }, 'Start with an account'),
    h('p', { class: 'fin-empty' }, 'Add your checking accounts, credit cards and investments. Accounts are in EUR unless you pick USD.'),
    button('Add account', () => openAccountDialog(), 'primary'));
}

// An investment account's gain: from its holdings' buys and sells when every one has them (what
// they cost), otherwise its value less the money put in. Null without holdings.
export function investmentGain(account, value = accountValue(account)) {
  if (account.type !== 'investment') return null;
  const inv = investmentValueFrom(account, state.holdings, totalsOf(account.id).balance, (c) => latestRate(c) ?? 1);
  if (!inv?.hasHoldings) return null;
  const hg = holdingsGain(account);
  return hg ? { gain: hg.gain, base: hg.cost, fromLots: true } : { gain: value - inv.invested, base: inv.invested, fromLots: false };
}

// An account's mark by its name on its page: a credit card's card mark, else its type's icon.
const typeMark = (account) => (account.type === 'credit' ? cardMark(account, 'fin-card-mark--title')
  : h('span', { class: `fin-group-icon fin-group-icon--title fin-group--${account.type}`, 'aria-hidden': 'true' }, icon(`type-${account.type}`)));

// A note under a figure, or nothing when there's nothing to add.
const statNote = (text) => text && h('p', { class: 'fin-stat-note' }, text);

export function renderAccount(account) {
  const value = accountValue(account);
  const inv = account.type === 'investment'
    ? investmentValueFrom(account, state.holdings, totalsOf(account.id).balance, (c) => latestRate(c) ?? 1)
    : null;
  const rate = latestRate(account.currency);
  return h('div', {},
    h('div', { class: 'fin-account-head' },
      h('div', {},
        // The type's icon, as in the account list; a credit card has its card mark instead.
        // With a website, its logo instead (and the icon back if the logo doesn't load).
        h('h2', { class: 'fin-title fin-account-title' },
          account.website ? siteLogo(account.website, 'fin-account-logo', () => typeMark(account)) : typeMark(account),
          h('span', {}, account.name)),
        h('p', { class: 'fin-meta' }, [
          ACCOUNT_TYPE_LABELS[account.type] + (account.investmentKind ? `, ${INVESTMENT_KINDS[account.investmentKind].toLowerCase()}` : ''),
          account.currency,
          [account.institution, account.lastFour && `••${account.lastFour}`].filter(Boolean).join(' '),
          account.isMain && 'Main account',
          account.openedOn && `Opened ${monthLabel(account.openedOn.slice(0, 7))}`,
          account.closedOn && `Closed ${fullDate(account.closedOn)}`,
          LOCKED_KINDS.has(account.investmentKind) && account.unlocksOn && `${account.unlocksOn > today() ? 'Available from' : 'Available since'} ${fullDate(account.unlocksOn)}`,
          account.excludeTotals && 'Not in totals',
          account.archived && 'Archived',
        ].filter(Boolean).join(' · '))),
      h('div', { class: 'fin-actions' },
        // Edit stays in view; the rest (a loan's own actions, archiving, deleting) is in the menu.
        button('Edit', () => openAccountDialog(account), 'secondary', { 'data-key': 'edit-account' }),
        menuButton(`More actions for ${account.name}`, [
          account.type === 'loan' && !account.archived && accountValue(account) < 0 && { label: 'Pay in advance…', icon: 'coin', key: 'loan-advance', onclick: () => openAdvanceDialog(account) },
          account.type === 'loan' && !account.archived && accountValue(account) < 0 && { label: 'Change rate or term…', icon: 'sliders', key: 'loan-change', onclick: () => openChangeDialog(account) },
          account.archived
            ? { label: 'Unarchive', icon: 'type-archived', key: 'unarchive-account', onclick: () => setArchived(account, false) }
            : { label: 'Archive', icon: 'type-archived', key: 'archive-account', onclick: () => setArchived(account, true) },
          { label: 'Delete account…', icon: 'trash', danger: true, key: 'delete-account', onclick: async () => {
          if (!confirm(`Delete "${account.name}" and everything in it?`)) return;
          // All of its transactions are needed here, so undo can bring every one of them back.
          if (!transactionsComplete()) {
            say('Getting the account’s transactions…');
            await fetchTransactions(() => selectAll('transactions', 'id', `&account_id=eq.${encodeURIComponent(account.id)}`));
          }
          undoable(`${account.name} deleted.`, ['accounts', 'transactions', 'ious', 'holdings', 'lots', 'schedules'], () => {
            state.accounts = state.accounts.filter((a) => a.id !== account.id);
            const gone = new Set(state.transactions.filter((t) => t.accountId === account.id).map((t) => t.id));
            state.ious = state.ious.filter((e) => !gone.has(e.transactionId));
            state.transactions = state.transactions.filter((t) => t.accountId !== account.id);
            const goneHoldings = new Set(state.holdings.filter((x) => x.accountId === account.id).map((x) => x.id));
            state.lots = state.lots.filter((l) => !goneHoldings.has(l.holdingId));
            state.holdings = state.holdings.filter((x) => x.accountId !== account.id);
            state.schedules = state.schedules.filter((x) => x.accountId !== account.id && x.toAccountId !== account.id);
            setView({ name: 'account', id: [...state.accounts].sort(byName).find((a) => !a.archived)?.id });
          });
        } },
        ], { key: 'account-more' }))),
    account.archived && h('p', { class: 'fin-notice' },
      'This account is archived. It is hidden from the account groups and left out of net worth. Its transactions are kept.'),
    !account.archived && alertsBox(accountAlerts(account)),
    // Each card: a label, the figure, and a short note under it (as on the Insights tabs).
    // The balance card says how it's doing by its colour (the figure taking the card's): red below
    // zero, warning yellow below the account's Warn below. A card, where owing is the norm, goes red
    // over its limit and yellow from 90% of it used.
    h('dl', { class: 'fin-stats' },
      (() => {
        const use = limitUse(account, value);
        const neg = account.type === 'credit' ? Boolean(use && use.left < 0) : account.type !== 'loan' && value < 0;
        const low = !neg && (account.type === 'credit' ? use?.level === 'high' : account.lowBalance != null && value < account.lowBalance);
        // With holdings: the gain or loss since yesterday, as net worth's on the Overview.
        const since = inv?.hasHoldings ? accountSinceYesterday(account) : null;
        return h('div', { class: `fin-stat-key${neg ? ' is-neg' : low ? ' is-low' : ''}` },
          h('dt', {}, inv?.hasHoldings ? 'Value' : 'Balance'), h('dd', { class: `fin-num${neg ? ' fin-neg' : ''}`, ...countUp(`acct-${account.id}`, value, account.currency, { sign: true }) }, signed(value, account.currency)),
          since && h('p', { class: `fin-stat-note fin-stat-day ${tone(since.day)}` },
            since.day !== 0 && h('span', { 'aria-hidden': 'true' }, since.day > 0 ? '▲ ' : '▼ '), since.text),
          // Without holdings: how the balance moved over the last 30 days, and its line.
          !inv?.hasHoldings && balanceTrend(account),
          // Only what the figure alone doesn't say: what's owed, warnings.
          !inv?.hasHoldings && statNote(account.type === 'loan' ? (value < 0 ? 'still owed' : value === 0 ? 'paid off' : 'paid more than owed')
            : account.type === 'credit' ? (neg ? `owed on the card, over its ${money(account.creditLimit, account.currency)} limit` : low ? `owed on the card, ${use.used}% of its limit` : value < 0 ? 'owed on the card' : 'in your favour')
              : low ? `below your ${money(account.lowBalance, account.currency)} warning` : neg ? 'overdrawn' : null));
      })(),
      // A credit card with a limit: what's left to spend (the limit, less what's owed) and how much is used.
      limitUse(account, value) && (() => {
        const { used, left } = limitUse(account, value);
        return h('div', {}, h('dt', {}, 'Available'),
          h('dd', { class: `fin-num ${left < 0 ? 'fin-neg' : ''}` }, money(left, account.currency)),
          usageBar(limitUse(account, value)),
          h('p', { class: 'fin-stat-note' }, left < 0
            ? `${money(-left, account.currency)} over the ${money(account.creditLimit, account.currency)} limit`
            : `${used}% of the ${money(account.creditLimit, account.currency)} limit used`));
      })(),
      account.currency !== 'EUR' && h('div', {}, h('dt', { class: 'fin-dt-flag' }, flag('EUR'), 'In EUR'),
        h('dd', { class: 'fin-num' }, rate == null ? 'rate pending' : signed(convert(value, rate), 'EUR')),
        h('p', { class: 'fin-stat-note' }, rate == null ? 'waiting for today’s rate' : `at today’s rate, 1 ${account.currency} = ${num(rate, 4)} EUR`)),
      // Invested and Gain come from the holdings, like the holdings table: what their buys and sells
      // cost, and their value less that. Without lots for every holding, from the money put in (the
      // account's transactions) instead.
      ...(() => {
        if (!inv?.hasHoldings) return [];
        const { gain, base, fromLots: hg } = investmentGain(account, value);
        // What selling it all today would leave after tax on the gain (brokerage, crypto…; not pensions).
        const net = afterTax(account, value, gain);
        return [h('div', {}, h('dt', {}, 'Invested'), h('dd', { class: 'fin-num' }, money(base, account.currency)),
          h('p', { class: 'fin-stat-note' }, hg ? 'what the holdings cost' : 'money put in')),
        h('div', {}, h('dt', {}, 'Gain'),
          h('dd', { class: `fin-num ${tone(gain)}` }, signed(gain, account.currency)),
          h('p', { class: 'fin-stat-note' }, base > 0
            ? `${gain >= 0 ? '+' : ''}${num((gain / base) * 100)}% on what ${hg ? 'the holdings cost' : 'was put in'}`
            : hg ? 'on what the holdings cost' : 'value less what was put in')),
        net?.tax > 0 && h('div', {}, h('dt', {}, 'After tax'), h('dd', { class: 'fin-num' }, money(net.value, account.currency)),
          h('p', { class: 'fin-stat-note' }, `if sold today: ${money(net.tax, account.currency)} tax, ${num(net.rate)}% of the gain`))];
      })(),
      // A credit card's latest statement: what it said, what's left to pay and by when.
      statementCard(account),
      // Savings with an interest rate: what it should earn. A loan: what a month of interest costs.
      interestCard(account, value),
      // Like Buxfer's forecast: the balance once everything scheduled in the next 30 days happens,
      // the transactions already added for those days, and card payments.
      // A loan: its next payment instead, as the forecast's 30 days say little over years of payments.
      account.type === 'loan' ? nextPaymentCard(account, value) : (() => {
        const coming = upcomingEffects(account);
        if (!coming.length) return null;
        const next = coming.reduce((sum, it) => sum + it.amount, value);
        return h('div', {}, h('dt', {}, `Forecast, ${FORECAST_DAYS} days`),
          h('dd', { class: `fin-num ${tone(next)}` }, signed(next, account.currency)));
      })()),
    accountTabs(account),
    accountTab(account) === 'ahead' ? balanceAhead(account)
      : accountTab(account) === 'insights'
        ? (account.type === 'investment' ? investmentInsights([account]) : account.type === 'loan' ? loanInsights(account)
          : insightsPanel(new Set([account.id]), { spendingOnly: account.type === 'credit', balanceOf: account }))
        : [accountImport(account), account.type === 'investment' && holdingsSection(account), transactionsSection(account)]);
}

// The balance ahead, months out: what's scheduled (loan payments included), transactions dated
// ahead, and card payments (the next of each card, as later statements aren't known yet), with the
// lowest point, and the account's "Warn below" as a line to compare with.
const AHEAD = [[3, 'Next 3 months'], [6, 'Next 6 months'], [12, 'Next 12 months']];
let aheadMonths = readPref('finance:ahead', 6);
function balanceAhead(account) {
  const cur = account.currency;
  const now = today();
  const until = addInterval(now, { every: aheadMonths, unit: 'month' }, Number(now.slice(8, 10)));
  const days = Math.round((Date.parse(until) - Date.parse(now)) / 864e5);
  const items = upcomingEffects(account, days).sort((a, b) => a.date.localeCompare(b.date));
  const start = accountValue(account);
  const points = [{ date: now, v: start }];
  for (const it of items) {
    if (points.at(-1).date === it.date) points.at(-1).v += it.amount;
    else points.push({ date: it.date, v: points.at(-1).v + it.amount });
  }
  if (points.at(-1).date < until) points.push({ date: until, v: points.at(-1).v });
  const { lowest } = balanceDip(start, items, -Infinity);
  const end = points.at(-1).v;
  // Laid out like Insights: the period, then the figures, then the chart in its own card.
  const period = select(AHEAD.map(([m, label]) => [String(m), label]), String(aheadMonths), { 'data-key': 'ahead-period' });
  period.addEventListener('change', () => { aheadMonths = Number(period.value); writePref('finance:ahead', aheadMonths); render('ahead-period'); });
  return h('div', { class: 'fin-insights' },
    h('div', { class: 'fin-period' },
      field('Period', period),
      h('p', { class: 'fin-period-range' }, `${shortDate(now)} – ${shortDate(until)}`)),
    items.length === 0
      ? h('section', { class: 'fin-card fin-pad' }, h('p', { class: 'fin-empty' }, 'Nothing scheduled or dated ahead for this account, so its balance stays as it is.'))
      : [
        h('dl', { class: 'fin-stats' },
          h('div', { class: 'fin-stat-key' }, h('dt', {}, `On ${fullDate(until)}`),
            h('dd', { class: `fin-num ${tone(end)}` }, signed(end, cur)),
            h('p', { class: 'fin-stat-note' }, `${signed(end - start, cur)} from today`)),
          h('div', { class: lowest.balance < 0 ? 'fin-stat-key is-neg' : account.lowBalance != null && lowest.balance < account.lowBalance ? 'fin-stat-key is-low' : '' },
            h('dt', {}, 'Lowest'), h('dd', { class: `fin-num ${tone(lowest.balance)}` }, signed(lowest.balance, cur)),
            h('p', { class: 'fin-stat-note' }, lowest.date ? `on ${fullDate(lowest.date)}` : 'today')),
          h('div', {}, h('dt', {}, 'Coming in'), h('dd', { class: 'fin-num fin-pos' }, money(items.filter((it) => it.amount > 0).reduce((sum, it) => sum + it.amount, 0), cur)),
            h('p', { class: 'fin-stat-note' }, 'scheduled or dated ahead')),
          h('div', {}, h('dt', {}, 'Going out'), h('dd', { class: 'fin-num fin-neg' }, money(-items.filter((it) => it.amount < 0).reduce((sum, it) => sum + it.amount, 0), cur)),
            h('p', { class: 'fin-stat-note' }, 'card payments: the next statement only'))),
        h('section', { class: 'fin-card fin-pad' }, timeChart(points, {
          id: `ahead-${account.id}`, title: 'Balance ahead', unit: cur, format: (v) => money(v, cur), wide: true,
          ref: account.lowBalance != null ? points.map((p) => ({ date: p.date, v: account.lowBalance })) : null, refLabel: 'Warn below',
        })),
      ]);
}

export function statementCard(card) {
  const st = statementOf(card);
  if (st === null) return null;
  const cur = card.currency;
  if (st === undefined) return h('div', {}, h('dt', {}, 'Statement'), h('dd', {}, '…'), h('p', { class: 'fin-stat-note' }, 'working it out…'));
  const p = cardPayments().find((x) => x.card.id === card.id);
  return h('div', {}, h('dt', {}, `Statement, ${shortDate(st.close)}`),
    h('dd', { class: `fin-num ${st.left ? 'fin-neg' : ''}` }, money(st.owed, cur)),
    h('p', { class: 'fin-stat-note' }, st.owed === 0 ? 'nothing to pay'
      : st.left === 0 ? 'paid'
        : [st.paid ? `${money(st.left, cur)} left to pay` : 'to pay', st.due && `, due ${shortDate(st.due)}`].filter(Boolean).join('')),
    p && h('div', { class: 'fin-stat-action' }, button(p.from ? `Pay from ${p.from.name}…` : 'Set where it’s paid from', () => payCard(p), 'secondary fin-btn-sm', { 'data-key': 'pay-card', 'aria-haspopup': 'dialog' })));
}

// An estimate: "~" on screen, "about" for screen readers (which would read the tilde as "tilde").
const approx = (text) => [h('span', { 'aria-hidden': 'true' }, '~'), h('span', { class: 'fin-sr' }, 'about '), text];

export function interestCard(account, value) {
  if (account.type === 'loan') {
    const r = loanRateAt(account, today());
    if (!r) return null;
    return h('div', {}, h('dt', {}, 'Interest'),
      h('dd', { class: 'fin-num fin-neg' }, approx(money(loanInterest(value, r), account.currency))),
      h('p', { class: 'fin-stat-note' }, `a month, at ${num(r, 2)}% a year on what’s owed`));
  }
  if (account.type !== 'savings' || !account.interestRate) return null;
  const every = account.interestEvery ?? 1;
  const tax = account.interestTax ?? 0;
  const est = savingsInterest(value, account.interestRate, every, tax);
  const label = INTEREST_EVERY.find(([m]) => m === every)?.[1].toLowerCase() ?? '';
  const scheduled = state.schedules.some((sc) => sc.accountId === account.id && sc.kind === 'income' && /interest|juro/i.test(sc.description));
  return h('div', {}, h('dt', {}, 'Interest'),
    h('dd', { class: 'fin-num fin-pos' }, approx(money(est.perPayment, account.currency))),
    h('p', { class: 'fin-stat-note' }, tax
      ? `${label} at ${num(account.interestRate, 2)}% a year, after ${num(tax, tax % 1 ? 2 : 0)}% tax (${money(est.gross.perPayment, account.currency)} before it; ${money(est.yearly, account.currency)} a year)`
      : `${label} at ${num(account.interestRate, 2)}% a year (${money(est.yearly, account.currency)} a year), before tax`),
    !scheduled && est.perPayment > 0 && h('div', { class: 'fin-stat-action' }, button('Schedule it', () => openScheduleDialog(null, {
      kind: 'income', description: 'Interest', amount: est.perPayment, accountId: account.id, every, unit: 'month',
      nextDate: daysFromToday(30 * every).slice(0, 8) + '01',
    }), 'secondary fin-btn-sm', { 'aria-haspopup': 'dialog' })));
}

// Transactions or Insights for the selected account.
// Accounts whose balance is worth looking ahead at (not cards, loans or investments).
const hasAhead = (account) => !['credit', 'loan', 'investment'].includes(account.type);
const TAB_LABELS = { transactions: 'Transactions', insights: 'Insights', ahead: 'Balance ahead' };
const TAB_ICONS = { transactions: 'list', insights: 'bars', ahead: 'ahead' };
export const accountTab = (account) => (view.tab === 'insights' || (view.tab === 'ahead' && hasAhead(account)) ? view.tab : 'transactions');
export function accountTabs(account) {
  const tab = accountTab(account);
  const pick = (t) => { setView({ ...view, tab: t }); render(`tab-${t}`); };
  return h('div', { class: 'fin-tabs', role: 'group', 'aria-label': 'Account view' },
    ['transactions', 'insights', hasAhead(account) && 'ahead'].filter(Boolean).map((t) => h('button', {
      type: 'button', class: 'fin-tab', 'aria-pressed': String(tab === t), 'data-key': `tab-${t}`, onclick: () => pick(t),
    }, icon(TAB_ICONS[t]), TAB_LABELS[t])));
}

// Only one page of rows is put in the DOM. The running balance is still worked out over all of the
// account's transactions, so every page shows the true balance after each row.
