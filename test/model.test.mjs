import test from 'node:test';
import assert from 'node:assert/strict';
import { makeZip, readZip, crc32 } from '../js/zip.js';
import { readXlsx } from '../js/xlsx.js';
import { readXls } from '../js/xls.js';
import {
  toMinor, formatMoney, categorize, convert, rateFor, accountBalance, plannedTransactions,
  holdingValue, investmentValue, netWorth, defaultState, withRunningBalance,
  crossConvert, batchRow, makeTransfer,
  parseCsv, toCsv, parseAmount, parseDate, guessDateFormat, guessDecimal, guessMapping, findHeaderRow, importRows,
  parseStatement, statementAccount, spentIn, unbudgeted, monthsBetween, budgetProgress, addMonths, assignedIn, assignedThrough, freezePast, toBudget,
  findTransferPairs, findDuplicates, detectBuxferFile, buxferImport, isFundMovements, fundMovementsToFt,
  categoryPath, categoryResolver, categoriesOf, mergeCategory, isLocked, afterTax, pprDeduction, paidInBetween, projectValue, sortedCategories, searchCategories, assetValue, assetValuations,
  parseBuxferIou, iouSign, iouType, personBalances, personHistory,
  periodRange, granularity, insights, completeMonths, holdingHistory, accountRuns, historyPoints, incomeCategories, REFUNDS_UNMATCHED, netWorthHistory, isFtExport, ftImport, lotSummary, lotGains, investedHistory,
  descriptionIndex, suggestDescriptions, filterTransactions, ruleSuggestion,
  parseFrequency, addInterval, occurrences, forecast, scheduledTransactions, advanceSchedule,
  splitsOf, scaleSplits, DIVIDENDS, recurringGroups, suggestSchedules, xirr, lotFlows, returnSummary, findSubscriptions, withMarkedSchedules, subscriptionCharges, subscriptionDomain, cleanWebsite, logoDomain, guessCategoryIcon, categoryIcon, overviewLayout, interleaveLayout, moveCard, timesAYear,
  lastStatementDate, dueAfter, balanceDip, savingsInterest, loanPlan, annuityPayment, loanInterestSoFar, loanTerm, loanRateAt, loanInterestRow, goalProgress,
  cashflowFlows, previousPeriod, runningSpending, goalProjection, lastMonthEnds, monthlyAverage,
} from '../js/model.js';

test('periods: presets relative to today, Monday weeks, granularity', () => {
  const today = '2026-11-04'; // a Wednesday
  assert.deepEqual(periodRange('this-week', today), { from: '2026-11-02', to: '2026-11-08' });
  assert.deepEqual(periodRange('last-week', today), { from: '2026-10-26', to: '2026-11-01' });
  assert.deepEqual(periodRange('this-month', today), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(periodRange('last-month', '2026-01-15'), { from: '2025-12-01', to: '2025-12-31' });
  assert.deepEqual(periodRange('last-12m', today), { from: '2025-12-01', to: '2026-11-30' });
  assert.deepEqual(periodRange('last-year', today), { from: '2025-01-01', to: '2025-12-31' });
  assert.deepEqual(periodRange('all', today, { first: '2014-03-11' }), { from: '2014-03-11', to: today });
  assert.deepEqual(periodRange('custom', today, { from: '2026-01-01', to: '2026-03-31' }), { from: '2026-01-01', to: '2026-03-31' });
  assert.equal(granularity('2026-11-02', '2026-11-08'), 'day');
  assert.equal(granularity('2026-11-01', '2026-11-30'), 'week');
  assert.equal(granularity('2026-01-01', '2026-12-31'), 'month');
  assert.equal(granularity('2014-01-01', '2026-12-31'), 'year');
});

test('insights: transfers and openings ignored, IOUs netted, refunds lower spending, USD converted', () => {
  const accounts = [{ id: 'eur', currency: 'EUR' }, { id: 'usd', currency: 'USD' }];
  const categories = [{ id: 'casa', name: 'Casa', parentId: null }, { id: 'luz', name: 'Luz', parentId: 'casa' }, { id: 'sal', name: 'Salary', parentId: null }];
  const tx = [
    { id: 's', accountId: 'eur', date: '2026-10-27', amount: 300000, categoryIds: ['sal'], rate: 1 },
    { id: 'l', accountId: 'eur', date: '2026-10-28', amount: -6000, categoryIds: ['luz'], rate: 1 },
    { id: 'r', accountId: 'eur', date: '2026-10-29', amount: 1000, categoryIds: ['luz'], rate: 1, kind: 'refund' },
    { id: 't1', accountId: 'eur', date: '2026-10-10', amount: -50000, transferId: 'x', rate: 1 },
    { id: 'o', accountId: 'eur', date: '2026-10-01', amount: 99999, kind: 'opening', rate: 1 },
    { id: 'loan', accountId: 'eur', date: '2026-10-05', amount: -900000, rate: 1 },
    { id: 'bill', accountId: 'eur', date: '2026-10-06', amount: -754, categoryIds: ['casa'], rate: 1 },
    { id: 'u', accountId: 'usd', date: '2026-10-07', amount: -10000, rate: 0.9 },
    { id: 'out', accountId: 'eur', date: '2026-09-30', amount: -100, rate: 1 }, // outside the period
  ];
  const ious = [{ transactionId: 'loan', amount: 900000 }, { transactionId: 'bill', amount: 500 }];
  const r = insights(tx, { from: '2026-10-01', to: '2026-10-31', accounts, categories, ious });
  assert.equal(r.income, 300000);
  assert.equal(r.expenses, 6000 - 1000 + 254 + 9000);
  assert.equal(r.refunds, 1000);
  assert.equal(r.net, 300000 - 14254);
  const casa = r.spending.find((c) => c.id === 'casa');
  assert.equal(casa.amount, 5000 + 254); // electricity after its refund, plus my share of the bill
  assert.deepEqual(casa.children, [{ id: 'luz', amount: 5000 }]);
  assert.equal(r.earning.find((c) => c.id === 'casa'), undefined); // a refund is never income
  assert.equal(r.spending.find((c) => c.id === '').amount, 9000); // uncategorised USD spend
  assert.equal(r.unit, 'week');
  assert.equal(r.series.reduce((s, b) => s + b.expenses, 0), r.expenses);
  const onlyUsd = insights(tx, { from: '2026-10-01', to: '2026-10-31', accounts, categories, ious, accountIds: new Set(['usd']) });
  assert.deepEqual([onlyUsd.income, onlyUsd.expenses], [0, 9000]);
});

test('net worth history: archived accounts close, investments at cost then snapshots then holdings', () => {
  const accounts = [
    { id: 'bank', type: 'checking', currency: 'EUR' },
    { id: 'old', type: 'savings', currency: 'EUR', archived: true },
    { id: 'etf', type: 'investment', currency: 'EUR' },
    { id: 'usd', type: 'checking', currency: 'USD' },
  ];
  const transactions = [
    { accountId: 'bank', date: '2026-01-05', amount: 100000, rate: 1 },
    { accountId: 'old', date: '2026-01-10', amount: 50000, rate: 1 },
    { accountId: 'old', date: '2026-03-10', amount: -45000, rate: 1 }, // closed with a 5,000 leftover
    { accountId: 'bank', date: '2026-03-10', amount: 45000, rate: 1 },
    { accountId: 'bank', date: '2026-02-01', amount: -30000, rate: 1 },
    { accountId: 'etf', date: '2026-02-01', amount: 30000, rate: 1 },
    { accountId: 'usd', date: '2026-01-20', amount: 10000, rate: 0.9 },
  ];
  const snapshots = [{ date: '2026-04-15', values: { etf: 33000 } }];
  const { points, unit, firstSnapshot } = netWorthHistory({ accounts, transactions, snapshots }, {
    from: '2026-01-01', to: '2026-05-31', today: '2026-05-20', holdingsValue: (a) => (a.id === 'etf' ? 36000 : null),
  });
  assert.equal(unit, 'month');
  assert.equal(firstSnapshot, '2026-04-15');
  const at = (k) => points.find((p) => p.key === k);
  assert.equal(at('2026-01').total, 100000 + 50000 + 9000);
  assert.equal(at('2026-02').total, 70000 + 50000 + 30000 + 9000); // the ETF at cost
  assert.equal(at('2026-03').total, 115000 + 30000 + 9000); // the old account closed: its leftover is gone
  assert.equal(at('2026-04').investments, 33000); // snapshot
  assert.equal(at('2026-05').date, '2026-05-31');
  assert.equal(at('2026-05').investments, 36000); // today's holdings
  assert.equal(at('2026-05').byType.checking, 115000 + 9000);
});

test('lots: gain per buy at today\'s price, per sell against the average cost then', () => {
  const lots = [
    { id: 'b1', date: '2025-01-10', kind: 'buy', quantity: 10, price: 100, fees: 2 },
    { id: 'b2', date: '2025-06-10', kind: 'buy', quantity: 10, price: 120, fees: 0 },
    { id: 's1', date: '2025-09-01', kind: 'sell', quantity: 5, price: 130, fees: 1 },
  ];
  const g = lotGains(lots, 125);
  assert.deepEqual(g.get('b1'), { gain: 24800, pct: 248 / 1002 }); // 1250 − 1002
  assert.deepEqual(g.get('b2'), { gain: 5000, pct: 50 / 1200 }); // 1250 − 1200
  // Average cost then: 2202 / 20 = 110.1 a unit, so 5 cost 550.5; 650 − 1 − 550.5 = 98.5.
  assert.equal(g.get('s1').gain, 9850);
  assert.ok(Math.abs(g.get('s1').pct - 98.5 / 550.5) < 1e-12);
  // Without a price, buys have no gain; sells still do.
  assert.equal(lotGains(lots, null).get('b1'), null);
  assert.equal(lotGains(lots, null).get('s1').gain, 9850);
});

test('lots: FT.com import matches holdings, skips duplicates and dividends, recalculates units', () => {
  const rows = parseCsv([
    'Date,Name,Symbol,Type,Quantity,Price,Price Currency,Fees,Fees Currency,Shares,Amount',
    '2024-01-11,Vanguard FTSE All-World,VWCE:FRA:EUR,Long buy,175,138.4353,EUR,0,EUR,,',
    '2026-03-19,Vanguard FTSE All-World,VWCE:FRA:EUR,Long buy,25,145.1,EUR,0,EUR,,',
    '2026-04-01,Vanguard FTSE All-World,VWCE:FRA:EUR,Long sell,50,150,EUR,2,EUR,,',
    '2025-11-11,iShares Core S&P 500,SXR8:GER:EUR,Long buy,30,576.9083,EUR,0,EUR,,',
    '2026-05-01,Vanguard FTSE All-World,VWCE:FRA:EUR,Dividend,0,0,EUR,0,EUR,,',
  ].join('\n'));
  assert.ok(isFtExport(rows[0]));
  let n = 0;
  const ctx = { id: () => `n${++n}`, holdings: [{ id: 'h1', accountId: 'etf', symbol: 'VWCE', quantity: 1520, mic: null }], lots: [] };
  const res = ftImport(rows, 'etf', ctx);
  assert.equal(res.newLots.length, 4);
  assert.equal(res.skipped.length, 1);
  assert.deepEqual(res.holdingUpdates, [{ id: 'h1', quantity: 150, before: 1520, mic: 'XFRA', exchange: 'Frankfurt' }]);
  assert.equal(res.newHoldings.length, 1);
  assert.deepEqual([res.newHoldings[0].symbol, res.newHoldings[0].mic, res.newHoldings[0].quantity, res.newHoldings[0].price], ['SXR8', 'XETR', 30, 576.9083]);
  const again = ftImport(rows, 'etf', { ...ctx, holdings: [...ctx.holdings, ...res.newHoldings], lots: res.newLots });
  assert.deepEqual([again.newLots.length, again.duplicates], [0, 4]);

  const s = lotSummary(res.newLots.filter((l) => l.holdingId === 'h1'));
  assert.equal(s.quantity, 150);
  // 175 @ 138.4353 + 25 @ 145.1, then 50 sold at the average cost: 150 units keep 150/200 of the cost
  assert.equal(s.cost, Math.round(((175 * 138.4353 + 25 * 145.1) * 150) / 200 * 100));
});

test('net worth history: investments from lots before snapshots', () => {
  const accounts = [{ id: 'etf', type: 'investment', currency: 'EUR' }];
  const holdings = [{ id: 'h', accountId: 'etf', currency: 'EUR' }];
  const lots = [
    { holdingId: 'h', date: '2024-01-11', kind: 'buy', quantity: 100, price: 100 },
    { holdingId: 'h', date: '2025-06-01', kind: 'buy', quantity: 50, price: 120 },
  ];
  const transactions = [{ accountId: 'etf', date: '2024-01-10', amount: 1000000, rate: 1 }, { accountId: 'etf', date: '2025-05-30', amount: 600000, rate: 1 }];
  const { points } = netWorthHistory({ accounts, transactions, holdings, lots }, {
    from: '2023-01-01', to: '2026-12-31', today: '2026-11-02', holdingsValue: () => 2100000,
  });
  const at = (k) => points.find((p) => p.key === k).investments;
  assert.equal(at('2023'), 0);
  assert.equal(at('2024'), 100 * 100 * 100); // 100 units at the last trade price
  assert.equal(at('2025'), 150 * 120 * 100); // 150 units, priced at the latest buy
  assert.equal(at('2026'), 2100000); // today: market value
});

test('invested over time: from lots when every holding has them, otherwise money moved in', () => {
  const account = { id: 'etf', currency: 'EUR' };
  const holdings = [{ id: 'h', accountId: 'etf', currency: 'EUR' }];
  const lots = [
    { holdingId: 'h', date: '2024-01-11', kind: 'buy', quantity: 100, price: 100, fees: 5 },
    { holdingId: 'h', date: '2025-06-01', kind: 'sell', quantity: 50, price: 130 },
  ];
  const transactions = [{ accountId: 'etf', date: '2024-01-10', amount: 1000000, rate: 1 }];
  const dates = ['2023-12-31', '2024-12-31', '2025-12-31'];
  assert.deepEqual(investedHistory(account, { transactions, holdings, lots }, dates), [0, 1000500, 500250]);
  assert.deepEqual(investedHistory(account, { transactions, holdings, lots: [] }, dates), [0, 1000000, 1000000]);
});

test('description suggestions: one per name, latest use wins, ranked by match, account, use, date', () => {
  const tx = [
    { accountId: 'a', date: '2026-01-01', description: 'Continente', amount: -3000, categoryIds: ['groc'] },
    { accountId: 'a', date: '2026-03-01', description: 'continente', amount: -4500, categoryIds: ['groc', 'casa'] },
    { accountId: 'b', date: '2026-02-01', description: 'Café Continental', amount: -150, categoryIds: ['cafe'] },
    { accountId: 'a', date: '2026-02-10', description: 'Pingo Doce Continente', amount: -2000, categoryIds: [] },
    { accountId: 'a', date: '2026-02-11', description: 'Refund Continente', amount: 500, kind: 'refund', categoryIds: ['groc'] },
    { accountId: 'a', date: '2026-02-12', description: 'Pagamento Cartão', amount: -10000, transferId: 't' },
    { accountId: 'card', date: '2026-02-12', description: 'Pagamento Cartão', amount: 10000, transferId: 't' },
    { accountId: 'a', date: '2026-02-13', description: 'Orphan', amount: -100, transferId: 'lost' },
  ];
  const index = descriptionIndex(tx);
  assert.equal(index.length, 5); // the two "Continente" are one; a transfer counts once; a lone side is left out
  const pay = index.find((e) => e.key === 'pagamento cartao');
  assert.deepEqual([pay.kind, pay.accountId, pay.toAccountId, pay.amount, pay.count], ['transfer', 'a', 'card', -10000, 1]);
  const c = index.find((e) => e.key === 'continente');
  assert.deepEqual([c.count, c.description, c.amount, c.categoryIds], [2, 'continente', -4500, ['groc', 'casa']]);
  // Starts-with first; then word-start matches, the most recent first.
  assert.deepEqual(suggestDescriptions(index, 'conti').map((e) => e.description),
    ['continente', 'Refund Continente', 'Pingo Doce Continente', 'Café Continental']);
  // With an account given, matches used there come first within the same rank.
  assert.deepEqual(suggestDescriptions(index, 'conti', { accountId: 'b' }).map((e) => e.description),
    ['continente', 'Café Continental', 'Refund Continente', 'Pingo Doce Continente']);
  assert.equal(suggestDescriptions(index, 'cafe')[0].description, 'Café Continental'); // accents ignored
  assert.deepEqual(suggestDescriptions(index, ''), []);
  assert.equal(suggestDescriptions(index, 'refund')[0].kind, 'refund');
});

test('batch rows: transfers need a different account to go to', () => {
  const base = { description: 'Card payment', amount: '100', sign: 't', date: '2026-11-02', accountId: 'bank', categoryIds: [] };
  assert.equal(batchRow(base, []).error, 'needs an account to transfer to');
  assert.equal(batchRow({ ...base, toAccountId: 'bank' }, []).error, 'transfers to the same account');
  assert.deepEqual(batchRow({ ...base, toAccountId: 'card' }, []).transfer,
    { fromId: 'bank', toId: 'card', date: '2026-11-02', description: 'Card payment', sent: 10000 });
});

test('filters: text and amounts, categories with children, types, ranges, accounts', () => {
  const categories = [{ id: 'casa', name: 'Casa', parentId: null }, { id: 'luz', name: 'Luz', parentId: 'casa' }, { id: 'fun', name: 'Fun', parentId: null }];
  const tx = [
    { id: '1', accountId: 'a', date: '2026-10-01', description: 'Endesa', amount: -6216, categoryIds: ['luz'] },
    { id: '2', accountId: 'a', date: '2026-10-02', description: 'Cinema', memo: 'with Ana', amount: -1299, categoryIds: ['fun'] },
    { id: '3', accountId: 'b', date: '2026-10-03', description: 'Refund Endesa', amount: 1000, kind: 'refund', categoryIds: ['luz'] },
    { id: '4', accountId: 'a', date: '2026-10-04', description: 'Salary', amount: 300000, categoryIds: [] },
    { id: '5', accountId: 'a', date: '2026-10-05', description: 'Card payment', amount: -5000, transferId: 't' },
    { id: '6', accountId: 'a', date: '2026-09-30', description: 'Old', amount: -100, categoryIds: [] },
  ];
  const ids = (f) => filterTransactions(tx, f, { categories }).map((t) => t.id);
  assert.deepEqual(ids({ text: 'endesa' }), ['3', '1']);
  assert.deepEqual(ids({ text: 'ana' }), ['2']); // memo
  assert.deepEqual(ids({ text: '12,99' }), ['2']); // amount
  assert.deepEqual(ids({ categoryIds: ['casa'] }), ['3', '1']); // the parent includes its children
  assert.deepEqual(ids({ categoryIds: [''] }), ['4', '6']); // uncategorized, transfers excluded
  // An IOU transaction shows its type, not categories: out of uncategorized, unless it's a shared bill.
  const withIous = (ious) => filterTransactions(tx, { categoryIds: [''] }, { categories, ious }).map((t) => t.id);
  assert.deepEqual(withIous([{ transactionId: '6', kind: 'loan', amount: 100 }]), ['4']);
  assert.deepEqual(withIous([{ transactionId: '6', kind: 'shared_bill', amount: 50 }]), ['4', '6']);
  assert.deepEqual(ids({ types: ['expense'] }), ['2', '1', '6']);
  assert.deepEqual(ids({ types: ['income'] }), ['4']);
  assert.deepEqual(ids({ types: ['refund'] }), ['3']);
  assert.deepEqual(ids({ types: ['transfer'] }), ['5']);
  assert.deepEqual(ids({ min: '50', max: '100' }), ['5', '1']);
  assert.deepEqual(ids({ from: '2026-10-02', to: '2026-10-03' }), ['3', '2']);
  assert.deepEqual(ids({ accountIds: ['b'] }), ['3']);
  // Several of each: any of them matches.
  assert.deepEqual(ids({ categoryIds: ['fun', ''] }), ['4', '2', '6']);
  assert.deepEqual(ids({ categoryIds: ['casa', 'fun'] }), ['3', '2', '1']);
  assert.deepEqual(ids({ types: ['income', 'transfer'] }), ['5', '4']);
  assert.deepEqual(ids({ accountIds: ['a', 'b'], types: ['refund', 'income'] }), ['4', '3']);
  assert.deepEqual(ids({ categoryIds: [], types: [], accountIds: [] }).length, 6);
});

test('rule suggestions: offered unless the rules already pick it; counts others to fill', () => {
  const rules = [{ pattern: 'continente', match: 'contains', categoryId: 'groc' }];
  const tx = [
    { id: '1', description: 'Continente', categoryIds: ['groc'] },
    { id: '2', description: 'Lunch spot', categoryIds: ['meals'] },
    { id: '3', description: 'lunch SPOT', categoryIds: [] },
    { id: '4', description: 'Lunch spot', categoryIds: ['other'] },
  ];
  assert.equal(ruleSuggestion(tx[0], 'groc', rules, tx), null);
  assert.deepEqual(ruleSuggestion(tx[1], 'meals', rules, tx), { pattern: 'Lunch spot', match: 'equals', categoryId: 'meals', others: 1 });
  assert.ok(ruleSuggestion(tx[0], 'other', rules, tx)); // a different category than the rule's
});

test('insights for one category, and history priced from weekly closes', () => {
  const categories = [{ id: 'casa', name: 'Casa', parentId: null }, { id: 'luz', name: 'Luz', parentId: 'casa' }, { id: 'fun', name: 'Fun', parentId: null }];
  const tx = [
    { id: '1', accountId: 'a', date: '2026-10-01', amount: -6000, categoryIds: ['luz'], rate: 1 },
    { id: '2', accountId: 'a', date: '2026-10-02', amount: -1000, categoryIds: ['fun', 'luz'], rate: 1 },
    { id: '3', accountId: 'a', date: '2026-10-03', amount: -2000, categoryIds: ['casa'], rate: 1 },
  ];
  const r = insights(tx, { from: '2026-10-01', to: '2026-10-31', accounts: [{ id: 'a', currency: 'EUR' }], categories, onlyCategory: 'casa' });
  assert.equal(r.expenses, 8000); // its first category decides: the fun-first one isn't counted

  const accounts = [{ id: 'etf', type: 'investment', currency: 'EUR' }];
  const holdings = [{ id: 'h', accountId: 'etf', currency: 'EUR', priceHistory: { '2024-06-28': 110, '2024-12-27': 90 } }];
  const lots = [{ holdingId: 'h', date: '2024-01-11', kind: 'buy', quantity: 100, price: 100 }];
  const { points } = netWorthHistory({ accounts, transactions: [], holdings, lots }, {
    from: '2024-01-01', to: '2024-12-31', today: '2026-11-02', holdingsValue: () => 0,
  });
  const at = (k) => points.find((p) => p.key === k).investments;
  assert.equal(at('2024-03'), 100 * 100 * 100); // before the history starts: the trade price
  assert.equal(at('2024-08'), 100 * 110 * 100); // the latest weekly close by then
  assert.equal(at('2024-12'), 100 * 90 * 100);
});

test('zip: what makeZip writes, readZip reads back; also compressed entries from other tools', async () => {
  const files = [
    { name: 'README.txt', data: 'Backup of Finance' },
    { name: 'transactions.csv', data: 'Date,Description\n2026-11-02,Café ☕\n' },
    { name: 'empty.csv', data: '' },
  ];
  const back = await readZip(makeZip(files, new Date(2026, 10, 2, 15, 30)));
  const dec = new TextDecoder();
  assert.deepEqual([...back.keys()], ['README.txt', 'transactions.csv', 'empty.csv']);
  assert.equal(dec.decode(back.get('transactions.csv')), 'Date,Description\n2026-11-02,Café ☕\n');
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926); // the standard check value
  await assert.rejects(readZip(new TextEncoder().encode('not a zip at all, just text')), /Not a ZIP/);

  // A compressed ("deflate") entry, as other zip tools write: rebuild the stored zip with the data
  // deflated and the method, sizes and offsets patched.
  const { deflateRawSync } = await import('node:zlib');
  const text = 'hello '.repeat(200);
  const plain = new TextEncoder().encode(text);
  const packed = new Uint8Array(deflateRawSync(plain));
  const stored = makeZip([{ name: 'a.txt', data: plain }]);
  const nameLen = 5;
  const local = stored.slice(0, 30 + nameLen);
  const central = stored.slice(30 + nameLen + plain.length, 30 + nameLen + plain.length + 46 + nameLen);
  const end = stored.slice(stored.length - 22);
  const lv = new DataView(local.buffer); lv.setUint16(8, 8, true); lv.setUint32(18, packed.length, true);
  const cv = new DataView(central.buffer); cv.setUint16(10, 8, true); cv.setUint32(20, packed.length, true);
  const ev = new DataView(end.buffer); ev.setUint32(16, local.length + packed.length, true);
  const zipped = new Uint8Array([...local, ...packed, ...central, ...end]);
  assert.equal(dec.decode((await readZip(zipped)).get('a.txt')), text);
});

test('batch rows: refunds are positive and marked', () => {
  const { tx } = batchRow({ description: 'Refund', amount: '5', sign: 'r', date: '2026-11-02', accountId: 'a', categoryIds: [] }, []);
  assert.deepEqual([tx.amount, tx.kind], [500, 'refund']);
});

test('IOUs: Buxfer column, signs, balances and history', () => {
  assert.deepEqual(parseBuxferIou('Íris/Sérgio: 9.000,00'), [{ name: 'Íris/Sérgio', amount: 900000 }]);
  assert.deepEqual(parseBuxferIou('Pedro Ivo: 2,50; Gonçalo Ribeiro: 2,50'), [{ name: 'Pedro Ivo', amount: 250 }, { name: 'Gonçalo Ribeiro', amount: 250 }]);
  assert.deepEqual(parseBuxferIou(' '), []);
  assert.equal(iouSign(-900000), 1); // a loan: money out, they owe you
  assert.equal(iouSign(1000000), -1); // a settlement: money in, they owe you less
  const ious = [
    { personId: 'p', date: '2024-04-03', amount: 900000 },
    { personId: 'p', date: '2022-06-28', amount: -1000000 },
    { personId: 'p', date: '2020-01-15', amount: 1000000 },
    { personId: 'q', date: '2020-01-01', amount: -500 },
  ];
  assert.deepEqual([...personBalances(ious)], [['p', 900000], ['q', -500]]);
  assert.deepEqual(personHistory('p', ious).map((e) => [e.date, e.balance]), [['2024-04-03', 900000], ['2022-06-28', 0], ['2020-01-15', 1000000]]);
});

test('import: IOU column becomes people and entries linked to their transactions', () => {
  const csv = [
    'ID,Date,Description,Currency,Amount,Type,Tags,Account,Status,Memo,IOU',
    '1,2024-04-03,Empréstimo,EUR,-9000,Loan,,Bank,Cleared,,"Íris/Sérgio: 9.000,00"',
    '2,2022-06-28,Devolução,EUR,10000,Settlement,,Bank,Cleared,,"íris/sérgio: 10.000,00"',
    '3,2023-01-01,Jantar,EUR,-7.54,Shared bill,,Bank,Cleared,,"Pedro Ivo: 2,50; Gonçalo Ribeiro: 2,50"',
    '4,2023-01-02,Café,EUR,-2,Expense,,Bank,Cleared,',
  ].join('\n');
  const [header, ...body] = parseCsv(csv);
  const mapping = guessMapping(header);
  assert.equal(mapping.iou, 10);
  let n = 0;
  const res = importRows(body, { mapping, dateFormat: 'ymd', decimal: '.', defaultAccountId: null },
    { id: () => `n${++n}`, accounts: [{ id: 'bank', name: 'Bank' }], categories: [], rules: [], transactions: [], people: [] });
  assert.deepEqual(res.newPeople.map((p) => p.name), ['Íris/Sérgio', 'Pedro Ivo', 'Gonçalo Ribeiro']); // matched case-insensitively
  const balances = personBalances(res.ious);
  assert.equal(balances.get(res.newPeople[0].id), -100000);
  assert.equal(balances.get(res.newPeople[1].id), 250);
  assert.ok(res.ious.every((e) => res.transactions.some((t) => t.id === e.transactionId)));
  assert.deepEqual(res.ious.map((e) => e.kind), ['loan', 'settlement', 'shared_bill', 'shared_bill']);
  assert.equal(iouType('Paid for friend', -1325), 'paid_for_friend');
  assert.equal(iouType('', 500), 'settlement');
});

test('categories: paths, resolving and creating parents, order, legacy single category', () => {
  let n = 0;
  const id = () => `c${++n}`;
  const existing = [{ id: 'compras', name: 'Compras', parentId: null }];
  const r = categoryResolver(existing, id);
  const merc = r.resolve('compras / Mercearia'); // parent found case-insensitively
  assert.deepEqual([merc.name, merc.parentId], ['Mercearia', 'compras']);
  assert.equal(r.resolve('Compras / MERCEARIA'), merc); // no duplicate
  const voos = r.resolve('Viagens / Voos'); // creates the parent too
  const viagens = r.created.find((c) => c.name === 'Viagens');
  assert.equal(voos.parentId, viagens.id);
  assert.deepEqual(r.created.map((c) => c.name), ['Mercearia', 'Viagens', 'Voos']);
  const all = [...existing, ...r.created];
  assert.equal(categoryPath(voos, all), 'Viagens / Voos');
  assert.deepEqual(sortedCategories(all).map((c) => categoryPath(c, all)), ['Compras', 'Compras / Mercearia', 'Viagens', 'Viagens / Voos']);
  assert.deepEqual(categoriesOf({ categoryId: 'x' }), ['x']);
  assert.deepEqual(categoriesOf({ categoryIds: ['a', 'b'] }), ['a', 'b']);
  assert.deepEqual(categoriesOf({}), []);
});

test('import: several tags per row, each a path; Buxfer tags.csv builds the tree', () => {
  let n = 0;
  const files = {
    tags: parseCsv('"TAG NAME","PARENT TAG NAME"\nBanco,\n"Banco / Comissões e Despesas",Banco\nCasa,\nSeguros,'),
    transactions: parseCsv([
      'ID,Date,Description,Currency,Amount,Type,Tags,Account,Status,Memo',
      '1,2026-10-01,Insurance,EUR,-50,Expense,"Casa,Seguros",Bank,Cleared,',
      '2,2026-10-02,Fee,EUR,-1,Expense,"Banco / Comissões e Despesas",Bank,Cleared,',
      '3,2026-10-03,Flight,EUR,-200,Expense,"Viagens / Voos,Viagens / Islandia\'27",Bank,Cleared,',
    ].join('\n')),
  };
  const res = buxferImport(files, { id: () => `n${++n}`, today: '2026-11-02', accounts: [], categories: [], rules: [], transactions: [], holdings: [], schedules: [] });
  const cats = res.newCategories;
  const path = (cid) => categoryPath(cats.find((c) => c.id === cid), cats);
  assert.deepEqual(res.transactions.map((t) => t.categoryIds.map(path)), [
    ['Casa', 'Seguros'], ['Banco / Comissões e Despesas'], ['Viagens / Voos', "Viagens / Islandia'27"],
  ]);
  assert.equal(cats.filter((c) => c.name === 'Viagens').length, 1);
  assert.equal(cats.find((c) => c.name === 'Comissões e Despesas').parentId, cats.find((c) => c.name === 'Banco').id);
});

test('schedules: frequencies, month-end anchoring, occurrences, forecast', () => {
  assert.deepEqual(parseFrequency('1 month'), { every: 1, unit: 'month' });
  assert.deepEqual(parseFrequency('30 days'), { every: 30, unit: 'day' });
  assert.equal(parseFrequency('fortnightly'), null);

  const monthly = { every: 1, unit: 'month' };
  assert.equal(addInterval('2026-01-31', monthly, 31), '2026-02-28');
  assert.equal(addInterval('2026-02-28', monthly, 31), '2026-03-31'); // back to the 31st
  assert.equal(addInterval('2028-02-29', { every: 1, unit: 'year' }, 29), '2029-02-28');
  assert.equal(addInterval('2026-11-29', { every: 30, unit: 'day' }), '2026-12-29');
  assert.equal(addInterval('2026-11-02', { every: 2, unit: 'week' }), '2026-11-16');

  const netflix = { kind: 'expense', amount: 1299, accountId: 'card', every: 1, unit: 'month', anchorDay: 5, nextDate: '2026-11-05' };
  assert.deepEqual(occurrences(netflix, '2027-01-31'), ['2026-11-05', '2026-12-05', '2027-01-05']);
  assert.deepEqual(occurrences({ ...netflix, endDate: '2026-12-01' }, '2027-01-31'), ['2026-11-05']);

  const ppr = { kind: 'transfer', amount: 5000, accountId: 'bank', toAccountId: 'ppr', every: 1, unit: 'month', anchorDay: 6, nextDate: '2026-11-06' };
  const salary = { kind: 'income', amount: 488735, accountId: 'bank', every: 1, unit: 'month', anchorDay: 27, nextDate: '2026-11-27' };
  assert.equal(forecast('bank', 100000, [netflix, ppr, salary], '2026-12-02'), 100000 - 5000 + 488735);
  assert.equal(forecast('ppr', 0, [netflix, ppr, salary], '2026-12-02'), 5000);

  const [out, inn] = scheduledTransactions(ppr, '2026-11-06', [{ id: 'bank', name: 'Bank' }, { id: 'ppr', name: 'PPR' }], (() => { let n = 0; return () => `x${++n}`; })());
  assert.deepEqual([out.amount, inn.amount, out.transferId === inn.transferId], [-5000, 5000, true]);
  assert.equal(advanceSchedule(salary).nextDate, '2026-12-27');
});

test('Buxfer reminders: signs from type, transfers "A > B", missing account skipped, no duplicates', () => {
  const files = {
    accounts: parseCsv('NAME,BALANCE,TYPE,CURRENCY,BANK\nBank,0,Checking,EUR,X\nPPR,0,Investment,EUR,X'),
    reminders: parseCsv([
      'DESCRIPTION,"DUE DATE",FREQUENCY,"STOP DATE",TYPE,AMOUNT,ACCOUNT,TAGS',
      'Netflix,2026-11-05,"1 month",2026-10-04,expense,12.99,Bank,"Serviços / Subscrições Online"',
      'Salary,2026-11-27,"1 month",2026-01-27,income,-4887.35,Bank,Vencimento',
      'Reforço PPR,2026-11-06,"1 month",,transfer,50,"Bank > PPR",Poupança',
      'Amazon Prime,2027-07-05,"1 year",2025-07-04,expense,49.9,,',
    ].join('\n')),
  };
  assert.equal(detectBuxferFile(files.reminders[0]), 'reminders');
  let n = 0;
  const ctx = { id: () => `n${++n}`, today: '2026-11-02', accounts: [], categories: [], rules: [], transactions: [], holdings: [], schedules: [] };
  const res = buxferImport(files, ctx);
  const s = Object.fromEntries(res.schedules.map((x) => [x.description, x]));
  assert.deepEqual([s.Netflix.kind, s.Netflix.amount, s.Netflix.nextDate, s.Netflix.endDate], ['expense', 1299, '2026-11-05', null]);
  assert.deepEqual([s.Salary.kind, s.Salary.amount], ['income', 488735]);
  const bank = res.newAccounts.find((a) => a.name === 'Bank');
  const ppr = res.newAccounts.find((a) => a.name === 'PPR');
  assert.deepEqual([s['Reforço PPR'].accountId, s['Reforço PPR'].toAccountId, s['Reforço PPR'].categoryIds], [bank.id, ppr.id, []]);
  assert.deepEqual(res.skippedReminders.map((x) => [x.description, x.reason]), [['Amazon Prime', 'no account in Buxfer']]);
  assert.ok(res.newCategories.some((c) => c.name === 'Vencimento'));

  const again = buxferImport(files, { ...ctx, accounts: res.newAccounts, categories: res.newCategories, schedules: res.schedules });
  assert.equal(again.schedules.length, 0);
});

test('Buxfer export: accounts with types, archived extras, holdings from lots, opening balances', () => {
  const files = {
    accounts: parseCsv([
      'NAME,BALANCE,TYPE,CURRENCY,BANK',
      'Bank,150.00,Checking,EUR,X',
      'Card,-20.00,Credit card,EUR,X',
      'ETF,300.00,Investment,EUR,X',
      'Broker,50.00,Investment - 401K,USD,X',
    ].join('\n')),
    transactions: parseCsv([
      'ID,Date,Description,Currency,Amount,Type,Tags,Account,Status,Memo,IOU',
      '1,2026-01-10,Salary,EUR,100,Income,Vencimento,Bank,Cleared," "',
      '2,2026-01-11,Lunch,EUR,-20,Expense,Refeições,Card,Reconciled,',
      '3,2026-01-12,VWCE,EUR,-250,Transfer,Investimento,Bank,Cleared,',
      '3,2026-01-12,VWCE,EUR,250,Transfer,Investimento,ETF,Cleared,',
      '4,2026-01-13,Old,EUR,-5,Expense,,Closed account,Cleared,',
    ].join('\n')),
    investments: parseCsv([
      'ACCOUNT,SYMBOL,VALUE,QUANTITY,PRICE,DESCRIPTION',
      'ETF,VWCE,200.00,2,100,Vanguard All-World',
      'ETF,VWCE,100.00,1,100,Vanguard All-World',
    ].join('\n')),
  };
  assert.deepEqual(Object.values(files).map((f) => detectBuxferFile(f[0])), ['accounts', 'transactions', 'investments']);
  let n = 0;
  const ctx = { id: () => `n${++n}`, today: '2026-11-02', accounts: [], categories: [], rules: [], transactions: [], holdings: [] };
  const res = buxferImport(files, ctx);

  const acc = Object.fromEntries(res.newAccounts.map((a) => [a.name, a]));
  assert.deepEqual([acc.Bank.type, acc.Card.type, acc.ETF.type, acc.Broker.type, acc.Broker.currency], ['checking', 'credit', 'investment', 'investment', 'USD']);
  assert.equal(acc['Closed account'].archived, true);
  assert.equal(acc.Bank.archived, false);
  assert.equal(res.linkedTransfers, 1);

  assert.equal(res.newHoldings.length, 1); // two lots, one holding
  assert.deepEqual([res.newHoldings[0].quantity, res.newHoldings[0].price, res.newHoldings[0].manual], [3, 100, true]);

  const rec = Object.fromEntries(res.reconciliation.map((r) => [r.name, r]));
  // Bank: 100 - 250 = -150 from transactions, Buxfer says 150 → opening balance of +300
  assert.equal(rec.Bank.opening, 30000);
  assert.ok(rec.Bank.matches && rec.Card.matches && rec.ETF.matches);
  assert.equal(rec.ETF.valued, true);
  assert.equal(rec.ETF.opening, 0); // valued by holdings, never adjusted
  const opening = res.transactions.find((t) => t.description === 'Opening balance (from Buxfer)');
  assert.deepEqual([opening.date, opening.amount], ['2026-01-09', 30000]);
  // Broker has no transactions and no holdings: an opening balance gives it its Buxfer balance
  assert.equal(rec.Broker.opening, 5000);

  // Running it again on top of the result adds nothing.
  const after = {
    ...ctx, accounts: res.newAccounts, categories: res.newCategories,
    transactions: res.transactions, holdings: res.newHoldings,
  };
  const again = buxferImport(files, after);
  assert.deepEqual([again.newAccounts.length, again.imported, again.openings, again.newHoldings.length], [0, 0, 0, 0]);
  assert.equal(again.duplicates, 5);
});

test('import: Buxfer transfers (two rows sharing an id) become one linked transfer', () => {
  const csv = [
    'Id,Date,Description,Currency,Amount,Type,Tags,Account,Status,Memo',
    '246892753,2026-10-30,VWCE,EUR,-3385.04,Transfer,Investimento,ActivoBank,Cleared," "',
    '246892753,2026-10-30,VWCE,EUR,3385.04,Transfer,Investimento,"ActivoBank (ETF)",Cleared," "',
    '246892754,2026-10-29,Lunch,EUR,-12.50,Expense,Meals,ActivoBank,Cleared,',
    '246892755,2026-10-28,Orphan,EUR,-5,Transfer,,ActivoBank,Cleared,',
  ].join('\n');
  const [header, ...body] = parseCsv(csv);
  const mapping = guessMapping(header);
  assert.equal(mapping.reference, 0);
  assert.equal(mapping.category, 6);
  let n = 0;
  const ctx = {
    id: () => `n${++n}`, accounts: [{ id: 'bank', name: 'ActivoBank' }, { id: 'etf', name: 'ActivoBank (ETF)' }],
    categories: [{ id: 'meals', name: 'Meals' }], rules: [], transactions: [],
  };
  const res = importRows(body, { mapping, dateFormat: 'ymd', decimal: '.', defaultAccountId: null }, ctx);
  const [out, inn, lunch, orphan] = res.transactions;
  assert.equal(res.linkedTransfers, 1);
  assert.equal(res.unpairedTransfers, 1);
  assert.ok(out.transferId && out.transferId === inn.transferId);
  assert.deepEqual([out.accountId, out.amount, inn.accountId, inn.amount], ['bank', -338504, 'etf', 338504]);
  assert.deepEqual(out.categoryIds, []);
  assert.deepEqual(res.newCategories, []); // "Investimento" isn't created just for transfers
  assert.equal(lunch.transferId, undefined);
  assert.deepEqual(lunch.categoryIds, ['meals']);
  assert.equal(orphan.transferId, undefined);
});

test('import: a shared reference links a cross-currency transfer with different amounts', () => {
  let n = 0;
  const ctx = { id: () => `n${++n}`, accounts: [{ id: 'eur', name: 'Bank' }, { id: 'usd', name: 'Broker' }], categories: [], rules: [], transactions: [] };
  const mapping = { reference: 0, date: 1, description: 2, amount: 3, type: 4, account: 5, category: -1, memo: -1, currency: -1 };
  const rows = [['9', '2026-10-01', 'Fund', '-1000', 'Transfer', 'Bank'], ['9', '2026-10-01', 'Fund', '1117.40', 'Transfer', 'Broker']];
  const res = importRows(rows, { mapping, dateFormat: 'ymd', decimal: '.', defaultAccountId: null }, ctx);
  assert.equal(res.linkedTransfers, 1);
  assert.equal(res.transactions[0].transferId, res.transactions[1].transferId);
});

test('finding transfers in existing data: same date and description, opposite amounts, two accounts', () => {
  const tx = [
    { id: '1', accountId: 'bank', date: '2026-10-30', description: 'VWCE', amount: -338504 },
    { id: '2', accountId: 'etf', date: '2026-10-30', description: 'vwce', amount: 338504 },
    { id: '3', accountId: 'bank', date: '2026-10-30', description: 'Refund', amount: -500 },
    { id: '4', accountId: 'bank', date: '2026-10-30', description: 'Refund', amount: 500 }, // same account: not a transfer
    { id: '5', accountId: 'bank', date: '2026-10-29', description: 'X', amount: -100, transferId: 't' },
    { id: '6', accountId: 'etf', date: '2026-10-29', description: 'X', amount: 100, transferId: 't' },
  ];
  assert.deepEqual(findTransferPairs(tx).map(([a, b]) => [a.id, b.id]), [['1', '2']]);
});

test('CSV: quotes, doubled quotes, newlines in cells, CRLF, BOM, semicolons', () => {
  const text = '﻿Date;Description;Amount\r\n30/10/2026;"Lunch; ""team""";-12,50\r\n29/10/2026;"Two\nlines";5\r\n\r\n';
  assert.deepEqual(parseCsv(text), [
    ['Date', 'Description', 'Amount'],
    ['30/10/2026', 'Lunch; "team"', '-12,50'],
    ['29/10/2026', 'Two\nlines', '5'],
  ]);
});

test('CSV round-trips through toCsv', () => {
  const rows = [['a', 'b,c', 'say "hi"'], ['1', '', 'x\ny']];
  assert.deepEqual(parseCsv(toCsv(rows)), rows);
});

test('amounts in both decimal styles, with signs and symbols', () => {
  assert.equal(parseAmount('1.234,56', ','), 123456);
  assert.equal(parseAmount('-12,50', ','), -1250);
  assert.equal(parseAmount('1,234.56', '.'), 123456);
  assert.equal(parseAmount('(3.00)', '.'), -300);
  assert.equal(parseAmount('€ 7', '.'), 700);
  assert.equal(parseAmount('12.50-', '.'), -1250);
  assert.ok(Number.isNaN(parseAmount('abc', '.')));
});

test('dates in three orders, rejecting impossible ones', () => {
  assert.equal(parseDate('31/12/2026', 'dmy'), '2026-12-31');
  assert.equal(parseDate('12/31/2026', 'mdy'), '2026-12-31');
  assert.equal(parseDate('2026-12-31', 'ymd'), '2026-12-31');
  assert.equal(parseDate('1.2.26', 'dmy'), '2026-02-01');
  assert.equal(parseDate('31/02/2026', 'dmy'), null);
  assert.equal(guessDateFormat(['2026-01-02']), 'ymd');
  assert.equal(guessDateFormat(['12/31/2026']), 'mdy');
  assert.equal(guessDateFormat(['01/02/2026']), 'dmy');
  assert.equal(guessDecimal(['-12,50', '3']), ',');
  assert.equal(guessDecimal(['1,234.50']), '.');
  assert.equal(guessDecimal(['-71,91 EUR', '€ 1.234,50']), ',');
});

test('header mapping is guessed from common names', () => {
  const m = guessMapping(['Data', 'Descrição', 'Valor', 'Conta', 'Tags']);
  assert.deepEqual([m.date, m.description, m.amount, m.account, m.category, m.memo], [0, 1, 2, 3, 4, -1]);
});

test('import: creates missing accounts and categories, applies type, skips duplicates', () => {
  let n = 0;
  const ctx = {
    id: () => `n${++n}`,
    accounts: [{ id: 'a1', name: 'ActivoBank', currency: 'EUR' }],
    categories: [{ id: 'meals', name: 'Meals' }],
    rules: [{ pattern: 'uber', match: 'contains', categoryId: 'transport' }],
    transactions: [{ accountId: 'a1', date: '2026-10-30', amount: -1250, description: 'Lunch' }],
  };
  const rows = [
    ['30/10/2026', 'Lunch', '12,50', 'Expense', 'activobank', 'meals'], // duplicate of the existing one
    ['30/10/2026', 'Lunch', '12,50', 'Expense', 'ActivoBank', 'Meals'], // a second lunch: kept
    ['29/10/2026', 'Uber', '-8,00', '', 'Revolut', ''], // new account, category from rules
    ['28/10/2026', 'Salary', '2.000,00', 'Income', 'ActivoBank', 'Vencimento'], // new category
    ['99/99/2026', 'Bad', '1', '', 'ActivoBank', ''],
  ];
  const mapping = { date: 0, description: 1, amount: 2, type: 3, account: 4, category: 5, memo: -1, currency: -1 };
  const res = importRows(rows, { mapping, dateFormat: 'dmy', decimal: ',', defaultAccountId: null }, ctx);
  assert.equal(res.duplicates, 1);
  assert.equal(res.errors.length, 1);
  assert.equal(res.errors[0].line, 6);
  assert.deepEqual(res.transactions.map((t) => [t.description, t.amount, t.categoryIds]), [
    ['Lunch', -1250, ['meals']], ['Uber', -800, ['transport']], ['Salary', 200000, [res.newCategories[0].id]],
  ]);
  assert.deepEqual(res.newAccounts.map((a) => a.name), ['Revolut']);
  assert.equal(res.transactions[1].accountId, res.newAccounts[0].id);
  assert.deepEqual(res.newCategories.map((c) => c.name), ['Vencimento']);
});

test('batch rows: skip empty, reject half-filled, sign and rules applied', () => {
  const rules = [{ pattern: 'lunch', match: 'contains', categoryId: 'meals' }];
  const base = { date: '2026-11-02', accountId: 'a', categoryIds: [], sign: '-' };
  assert.deepEqual(batchRow({ ...base, description: ' ', amount: '' }, rules), { skip: true });
  assert.equal(batchRow({ ...base, description: 'Lunch', amount: '' }, rules).error, 'needs an amount above zero');
  assert.equal(batchRow({ ...base, description: '', amount: '5' }, rules).error, 'needs a description');
  const { tx } = batchRow({ ...base, description: 'Lunch', amount: '12.50' }, rules);
  assert.equal(tx.amount, -1250);
  assert.deepEqual(tx.categoryIds, ['meals']);
  assert.equal(batchRow({ ...base, description: 'Refund', amount: '3', sign: '+' }, rules).tx.amount, 300);
  assert.deepEqual(batchRow({ ...base, description: 'Lunch', amount: '1', categoryIds: ['fun'] }, rules).tx.categoryIds, ['fun']);
  assert.deepEqual(batchRow({ ...base, description: 'Lunch', amount: '1', categoryIds: ['fun', 'meals'] }, rules).tx.categoryIds, ['fun', 'meals']);
  assert.deepEqual(batchRow({ ...base, description: 'Taxi', amount: '1' }, rules).tx.categoryIds, []);
});

test('transfers: two linked legs, out and in, in each account currency', () => {
  let n = 0;
  const id = () => `id${++n}`;
  const [out, inn] = makeTransfer({
    from: { id: 'eur', name: 'Bank' }, to: { id: 'usd', name: 'Broker' },
    sent: 10000, received: crossConvert(10000, 1, 0.9), date: '2026-11-02',
  }, id);
  assert.equal(out.transferId, inn.transferId);
  assert.deepEqual([out.accountId, out.amount], ['eur', -10000]);
  assert.deepEqual([inn.accountId, inn.amount], ['usd', 11111]);
  assert.equal(out.description, 'Transfer: Bank → Broker');
  assert.deepEqual(out.categoryIds, []);
});

test('running balance: newest first, same-day entries keep entry order', () => {
  const tx = [
    { id: 'b', accountId: 'a', date: '2026-10-02', amount: -300 },
    { id: 'a', accountId: 'a', date: '2026-10-01', amount: 1000 },
    { id: 'c', accountId: 'a', date: '2026-10-02', amount: -200 },
    { id: 'x', accountId: 'other', date: '2026-10-01', amount: 5 },
  ];
  const rows = withRunningBalance('a', tx);
  assert.deepEqual(rows.map((r) => [r.id, r.balance]), [['c', 500], ['b', 700], ['a', 1000]]);
});

test('money round-trips through minor units without float drift', () => {
  assert.equal(toMinor('0.1') + toMinor('0.2'), toMinor('0.3'));
  assert.equal(toMinor(19.99), 1999);
});

test('formats EUR and USD', () => {
  assert.match(formatMoney(123456, 'EUR', 'en-IE'), /€1,234\.56/);
  assert.match(formatMoney(123456, 'USD', 'en-US'), /\$1,234\.56/);
});

test('categorize: case, accents and match modes', () => {
  const rules = [
    { pattern: 'lunch', match: 'contains', categoryId: 'meals' },
    { pattern: 'uber', match: 'starts', categoryId: 'transport' },
    { pattern: 'rent', match: 'equals', categoryId: 'rent' },
  ];
  assert.equal(categorize('Team LUNCH at Café', rules), 'meals');
  assert.equal(categorize('Uber trip', rules), 'transport');
  assert.equal(categorize('my uber', rules), null);
  assert.equal(categorize('Rent', rules), 'rent');
  assert.equal(categorize('Parent', rules), null);
  assert.equal(categorize('', rules), null);
});

test('categorize: first matching rule wins', () => {
  const rules = [
    { pattern: 'coffee', match: 'contains', categoryId: 'a' },
    { pattern: 'coffee', match: 'contains', categoryId: 'b' },
  ];
  assert.equal(categorize('coffee', rules), 'a');
});

test('convert and rate lookup', () => {
  assert.equal(convert(10000, 0.895), 8950);
  assert.equal(rateFor('EUR', {}, '2026-10-30'), 1);
  assert.equal(rateFor('USD', { 'USD:2026-10-30': 0.9 }, '2026-10-30'), 0.9);
  assert.equal(rateFor('USD', {}, '2026-10-30'), null);
});

test('credit card balance is negative when money is owed', () => {
  const card = { id: 'c', type: 'credit', currency: 'EUR' };
  const tx = [{ accountId: 'c', amount: -5000 }, { accountId: 'c', amount: 1500 }, { accountId: 'x', amount: 99 }];
  assert.equal(accountBalance(card, tx), -3500);
});

test('transactions dated after today wait: out of the balance and net worth, listed as planned', () => {
  const acc = { id: 'a', type: 'checking', currency: 'EUR' };
  const tx = [
    { id: '1', accountId: 'a', date: '2026-11-02', amount: 10000 },
    { id: '3', accountId: 'a', date: '2026-12-01', amount: -2500 },
    { id: '2', accountId: 'a', date: '2026-11-03', amount: -1000 },
    { id: '4', accountId: 'b', date: '2026-11-20', amount: -700 },
  ];
  assert.equal(accountBalance(acc, tx, '2026-11-02'), 10000);
  assert.equal(accountBalance(acc, tx), 6500); // no date: everything, as before
  assert.deepEqual(plannedTransactions('a', tx, '2026-11-02').map((t) => t.id), ['2', '3']);
  const nw = netWorth({ accounts: [acc], transactions: tx, holdings: [] }, () => 1, '2026-11-02');
  assert.equal(nw.total, 10000);
});

test('investment value: holdings in another currency convert through EUR', () => {
  const acc = { id: 'i', type: 'investment', currency: 'EUR' };
  const holdings = [
    { accountId: 'i', quantity: 10, price: 100, currency: 'USD' },
    { accountId: 'i', quantity: 2, price: 50, currency: 'EUR' },
    { accountId: 'i', quantity: 1, price: null, currency: 'EUR' },
  ];
  const latest = (c) => (c === 'USD' ? 0.9 : 1);
  assert.equal(holdingValue(holdings[0]), 100000);
  const { total, invested, missing } = investmentValue(acc, holdings, [{ accountId: 'i', amount: 1000 }], latest);
  assert.equal(total, 90000 + 10000); // holdings only: money paid in is not counted twice
  assert.equal(invested, 1000);
  assert.equal(missing, 1);
});

test('investment value without holdings is the sum of its transactions', () => {
  const acc = { id: 'i', type: 'investment', currency: 'EUR' };
  const r = investmentValue(acc, [], [{ accountId: 'i', amount: 5000 }], () => 1);
  assert.deepEqual([r.total, r.invested, r.hasHoldings], [5000, 5000, false]);
});

test('net worth sums accounts in EUR and flags missing rates', () => {
  const s = defaultState();
  s.accounts = [
    { id: 'a', type: 'checking', currency: 'EUR' },
    { id: 'b', type: 'checking', currency: 'USD' },
    { id: 'c', type: 'credit', currency: 'USD' },
  ];
  s.transactions = [
    { accountId: 'a', amount: 100000 },
    { accountId: 'b', amount: 20000 },
    { accountId: 'c', amount: -5000 },
  ];
  assert.deepEqual(netWorth(s, (c) => (c === 'USD' ? 0.9 : 1)), { total: 100000 + 18000 - 4500, unconverted: 0 });
  assert.deepEqual(netWorth(s, (c) => (c === 'USD' ? null : 1)), { total: 100000, unconverted: 2 });
});

test('net worth leaves out archived accounts', () => {
  const s = defaultState();
  s.accounts = [{ id: 'a', type: 'checking', currency: 'EUR' }, { id: 'b', type: 'checking', currency: 'EUR', archived: true }];
  s.transactions = [{ accountId: 'a', amount: 100 }, { accountId: 'b', amount: 900 }];
  assert.equal(netWorth(s, () => 1).total, 100);
});

test('monthly averages use whole months finished by today', () => {
  assert.deepEqual(completeMonths('2026-01-01', '2026-12-31', '2026-11-02'), { from: '2026-01-01', to: '2026-10-31', months: 10 });
  assert.deepEqual(completeMonths('2025-01-01', '2025-12-31', '2026-11-02'), { from: '2025-01-01', to: '2025-12-31', months: 12 });
  // starts mid-month (all time from a first transaction): that month is left out
  assert.deepEqual(completeMonths('2014-08-21', '2026-11-02', '2026-11-02'), { from: '2014-09-01', to: '2026-10-31', months: 146 });
  assert.equal(completeMonths('2026-11-01', '2026-11-30', '2026-11-02'), null);
  assert.deepEqual(completeMonths('2026-10-01', '2026-10-31', '2026-11-02'), { from: '2026-10-01', to: '2026-10-31', months: 1 });
});

test('refunds tagged with an income category lower spending in their spending category, or on their own line', () => {
  const accounts = [{ id: 'a', currency: 'EUR' }];
  const categories = [{ id: 'sal', name: 'Salary', parentId: null }, { id: 'trip', name: 'Travel', parentId: null }];
  const tx = [
    { id: '1', accountId: 'a', date: '2025-01-28', amount: 300000, categoryIds: ['sal'], rate: 1 },
    { id: '2', accountId: 'a', date: '2025-03-01', amount: -90000, categoryIds: ['trip'], rate: 1 },
    { id: '3', accountId: 'a', date: '2025-03-20', amount: 40000, categoryIds: ['sal', 'trip'], rate: 1, kind: 'refund' },
    { id: '4', accountId: 'a', date: '2025-03-29', amount: 3000, categoryIds: ['sal'], rate: 1, kind: 'refund' },
  ];
  assert.deepEqual([...incomeCategories(tx, categories)], ['sal']);
  const r = insights(tx, { from: '2025-01-01', to: '2025-12-31', accounts, categories });
  assert.equal(r.income, 300000); // refunds are never income
  assert.equal(r.expenses, 90000 - 40000 - 3000);
  assert.equal(r.spending.find((c) => c.id === 'trip').amount, 90000 - 40000);
  assert.equal(r.spending.find((c) => c.id === REFUNDS_UNMATCHED).amount, -3000);
  assert.equal(r.spending.find((c) => c.id === 'sal'), undefined); // no negative salary spending
});

test('account runs: EUR totals at each date and the last date, as the database gives them for net worth', () => {
  const accounts = [{ id: 'a', currency: 'EUR' }, { id: 'u', currency: 'USD' }];
  const tx = [
    { accountId: 'a', date: '2026-01-10', amount: 1000, rate: 1, kind: 'opening' },
    { accountId: 'a', date: '2026-02-03', amount: -250, rate: 1 },
    { accountId: 'u', date: '2026-01-31', amount: 1000 }, // no rate: today's
    { accountId: 'a', date: '2026-04-01', amount: 5 }, // after the last date: only "last"
  ];
  const { unit, ends } = historyPoints('2026-01-01', '2026-03-15');
  assert.equal(unit, 'week');
  const dates = ['2026-01-31', '2026-02-28', '2026-03-15'];
  const runs = accountRuns(accounts, tx, dates, (c) => (c === 'USD' ? 0.9 : 1));
  assert.deepEqual(runs.get('a'), { last: '2026-04-01', values: [1000, 750, 750] });
  assert.deepEqual(runs.get('u'), { last: '2026-01-31', values: [900, 900, 900] });
  assert.deepEqual(accountRuns(accounts, tx, dates, () => 1, { skipOpening: true }).get('a').values, [0, -250, -250]);
  assert.equal(ends.at(-1).date, '2026-03-15');
});

test('historyPoints: a point a day up to dailyUpTo days', () => {
  const year = historyPoints('2026-01-01', '2026-12-31', { dailyUpTo: 366 });
  assert.equal(year.unit, 'day');
  assert.equal(year.ends.length, 365);
  assert.equal(year.ends.at(-1).date, '2026-12-31');
  assert.equal(historyPoints('2025-01-01', '2026-12-31', { dailyUpTo: 366 }).unit, 'month');
  assert.equal(historyPoints('2026-01-01', '2026-12-31').unit, 'month');
});

test('fund movements list (pension fund export) → lots of one holding, priced by hand', () => {
  const rows = [
    ['Data', 'Carteira', 'Classe', 'Fundo', 'Operação', 'Nº UPs', 'Valor UP', 'Valor', 'Saldo Ups', 'Valorização', ''],
    ['15.03.2026', 'Work', 'Fundos Pensões', 'Some Pension Fund', 'Subscrição - UPC', '2,5000', '8,0000', '20,0000', '12,5100', '100,08', ''],
    ['10.02.2026', 'Work', 'Fundos Pensões', 'Some Pension Fund', 'Subs-Retroc.Comissão - RDC', '0,0100', '7,9000', '0,0800', '10,0100', '79,08', ''],
    ['05.01.2026', 'Work', 'Fundos Pensões', 'Some Pension Fund', 'Subscrição - UPC', '1.000,0000', '0,0100', '10,0000', '10,0000', '78,00', ''],
    ['01.01.2026', 'Work', 'Fundos Pensões', 'Some Pension Fund', 'Comissão de gestão', '0,1000', '7,8000', '0,7800', '', '', ''],
  ];
  assert.equal(isFundMovements(rows[0]), true);
  assert.equal(isFundMovements(['Date', 'Name', 'Symbol']), false);
  const ft = fundMovementsToFt(rows);
  assert.deepEqual(ft[1], ['2026-03-15', 'Some Pension Fund', 'Some Pension Fund', 'Buy', '2.5', '8', 'EUR', '0']);
  assert.equal(ft[3][4], '1000'); // thousands separator
  let n = 0;
  const res = ftImport(ft, 'acc', { id: () => `i${++n}`, holdings: [], lots: [] });
  assert.equal(res.newHoldings.length, 1);
  const h = res.newHoldings[0];
  assert.deepEqual([h.symbol, h.exchange, h.mic, h.manual, h.price], ['Some Pension Fund', 'By hand', null, true, 8]);
  assert.equal(res.newLots.length, 3);
  assert.equal(res.skipped.length, 1); // the fee row isn't a buy or a sell
  // a holding added by hand under a short name is matched by its name
  const byHand = [{ id: 'h', accountId: 'acc', symbol: 'PENSION', name: 'Some Pension Fund', currency: 'EUR', quantity: 0, manual: true }];
  const again = ftImport(ft, 'acc', { id: () => `j${++n}`, holdings: byHand, lots: [] });
  assert.equal(again.newHoldings.length, 0);
  assert.ok(again.newLots.every((l) => l.holdingId === 'h'));
});

test('holding history: price, units, cost and gain at each known price, from the first buy', () => {
  const x = { id: 'h', quantity: 15, price: 12, priceAt: '2026-03-10T09:00:00Z', priceHistory: { '2025-12-26': 9, '2026-01-09': 10, '2026-02-06': 11 } };
  const lots = [
    { holdingId: 'h', date: '2026-01-05', kind: 'buy', quantity: 10, price: 10, fees: 0 },
    { holdingId: 'h', date: '2026-02-20', kind: 'buy', quantity: 10, price: 11, fees: 0 },
    { holdingId: 'h', date: '2026-03-01', kind: 'sell', quantity: 5, price: 11.5, fees: 0 },
  ];
  const hist = holdingHistory(x, lots, '2026-03-15');
  assert.deepEqual(hist.map((p) => p.date), ['2026-01-05', '2026-01-09', '2026-02-06', '2026-02-20', '2026-03-01', '2026-03-10']);
  assert.deepEqual(hist[1], { date: '2026-01-09', price: 10, units: 10, cost: 10000, value: 10000, gain: 0 });
  assert.deepEqual(hist[2], { date: '2026-02-06', price: 11, units: 10, cost: 10000, value: 11000, gain: 1000 });
  const last = hist.at(-1); // 15 units left, costing 15 × 10.50 after the sell at average cost
  assert.deepEqual([last.units, last.cost, last.value, last.gain], [15, 15750, 18000, 2250]);
  // without buys and sells: today's units, no cost or gain
  const plain = holdingHistory({ ...x, id: 'other' }, lots, '2026-03-15');
  assert.equal(plain[0].date, '2025-12-26');
  assert.equal(plain[0].gain, null);
});

test('splits: each part counts under its own category; IOUs go with the first part; refunds too', () => {
  const accounts = [{ id: 'eur', currency: 'EUR' }];
  const categories = [{ id: 'food', name: 'Food', parentId: null }, { id: 'home', name: 'Home', parentId: null }, { id: 'pay', name: 'Pay', parentId: null }];
  const tx = [
    { id: 'p', accountId: 'eur', date: '2026-10-01', amount: 200000, categoryIds: ['pay'], rate: 1 },
    {
      id: 'shop', accountId: 'eur', date: '2026-10-03', amount: -5000, rate: 1, categoryIds: ['food', 'home'],
      splits: [{ categoryId: 'food', amount: -3200 }, { categoryId: 'home', amount: -1800 }],
    },
    { id: 'back', accountId: 'eur', date: '2026-10-04', amount: 900, rate: 1, kind: 'refund', categoryIds: ['home', 'pay'],
      splits: [{ categoryId: 'home', amount: 500 }, { categoryId: 'pay', amount: 400 }] },
  ];
  const ious = [{ transactionId: 'shop', amount: 1000 }];
  const r = insights(tx, { from: '2026-10-01', to: '2026-10-31', accounts, categories, ious });
  assert.equal(r.spending.find((c) => c.id === 'food').amount, 3200 - 1000);
  assert.equal(r.spending.find((c) => c.id === 'home').amount, 1800 - 500);
  assert.equal(r.spending.find((c) => c.id === REFUNDS_UNMATCHED).amount, -400); // a refund part in an income category
  assert.equal(r.expenses, 5000 - 1000 - 900);
  const onlyHome = insights(tx, { from: '2026-10-01', to: '2026-10-31', accounts, categories, ious, onlyCategory: 'home' });
  assert.equal(onlyHome.expenses, 1300);
  assert.deepEqual(scaleSplits([{ categoryId: 'a', amount: -3000 }, { categoryId: 'b', amount: -1000 }], -5001),
    [{ categoryId: 'a', amount: -3751 }, { categoryId: 'b', amount: -1250 }]);
  assert.equal(splitsOf({ splits: [] }), null);
});

test('dividends: income on their own line without a category, and a filter type', () => {
  const accounts = [{ id: 'eur', currency: 'EUR' }];
  const tx = [
    { id: 'd1', accountId: 'eur', date: '2026-10-02', amount: 1234, rate: 1, kind: 'dividend', categoryIds: [] },
    { id: 'd2', accountId: 'eur', date: '2026-10-03', amount: 500, rate: 1, kind: 'dividend', categoryIds: ['inv'] },
    { id: 'x', accountId: 'eur', date: '2026-10-03', amount: 700, rate: 1, categoryIds: [] },
  ];
  const r = insights(tx, { from: '2026-10-01', to: '2026-10-31', accounts, categories: [{ id: 'inv', name: 'Investing', parentId: null }] });
  assert.equal(r.income, 2434);
  assert.equal(r.earning.find((c) => c.id === DIVIDENDS).amount, 1234);
  assert.equal(r.earning.find((c) => c.id === 'inv').amount, 500);
  assert.deepEqual(filterTransactions(tx, { types: ['dividend'] }).map((t) => t.id), ['d2', 'd1']);
});

test('recurring: monthly and weekly rhythms are suggested; irregular, stopped, varying or scheduled ones are not', () => {
  const t = (id, accountId, date, amount, description) => ({ id, accountId, date, amount, description, categoryIds: ['c'] });
  const tx = [
    // monthly rent, drifting a couple of days with weekends
    t('r1', 'a', '2026-07-01', -80000, 'Rent'), t('r2', 'a', '2026-08-03', -80000, 'rent'), t('r3', 'a', '2026-09-01', -80000, 'Rent'), t('r4', 'a', '2026-10-01', -80000, 'Rent'),
    // weekly lessons
    t('w1', 'a', '2026-10-06', -2000, 'Lesson'), t('w2', 'a', '2026-10-13', -2000, 'Lesson'), t('w3', 'a', '2026-10-20', -2000, 'Lesson'),
    // irregular
    t('i1', 'a', '2026-08-01', -500, 'Cafe'), t('i2', 'a', '2026-08-04', -500, 'Cafe'), t('i3', 'a', '2026-09-20', -500, 'Cafe'),
    // monthly, but stopped in June
    t('s1', 'a', '2026-04-10', -999, 'Gym'), t('s2', 'a', '2026-05-10', -999, 'Gym'), t('s3', 'a', '2026-06-10', -999, 'Gym'),
    // monthly, but the amounts wander
    t('v1', 'a', '2026-08-15', -1000, 'Shop'), t('v2', 'a', '2026-09-15', -5000, 'Shop'), t('v3', 'a', '2026-10-15', -9000, 'Shop'),
    // already scheduled
    t('k1', 'a', '2026-08-20', -3000, 'Phone'), t('k2', 'a', '2026-09-20', -3000, 'Phone'), t('k3', 'a', '2026-10-20', -3000, 'Phone'),
    // a transfer is never suggested
    { ...t('x1', 'a', '2026-08-25', -100, 'Save'), transferId: 'q1' }, { ...t('x2', 'a', '2026-09-25', -100, 'Save'), transferId: 'q2' }, { ...t('x3', 'a', '2026-10-25', -100, 'Save'), transferId: 'q3' },
  ];
  const groups = recurringGroups(tx, { since: '2025-11-01', until: '2026-11-02' });
  const list = suggestSchedules(groups, { today: '2026-11-02', schedules: [{ accountId: 'a', description: 'PHONE' }] });
  assert.deepEqual(list.map((s) => [s.description, s.every, s.unit, s.nextDate]), [
    ['Rent', 1, 'month', '2026-11-01'], // a day late may just not be entered yet
    ['Lesson', 1, 'week', '2026-11-03'],
  ]);
  const rent = list.find((s) => s.description === 'Rent');
  assert.deepEqual([rent.kind, rent.amount, rent.categoryIds, rent.count, rent.anchorDay], ['expense', 80000, ['c'], 4, 1]);
  assert.equal(suggestSchedules(groups, { today: '2026-11-02', hidden: [rent.id] }).some((s) => s.description === 'Rent'), false);
});

test('returns: XIRR on dated flows, lot flows, and no annual rate under a year', () => {
  // 1,000 in, worth 1,100 a year later: 10% a year.
  assert.ok(Math.abs(xirr([{ date: '2025-01-01', amount: -100000 }, { date: '2026-01-01', amount: 110000 }]) - 0.1) < 0.001);
  // Money added late counts for less time: 1,000 for two years and 1,000 for one, worth 2,300.
  const r = xirr([{ date: '2024-01-01', amount: -100000 }, { date: '2025-01-01', amount: -100000 }, { date: '2026-01-01', amount: 230000 }]);
  const yrs = (d) => (Date.parse('2026-01-01') - Date.parse(d)) / (365.25 * 864e5);
  assert.ok(Math.abs(100000 * (1 + r) ** yrs('2024-01-01') + 100000 * (1 + r) ** yrs('2025-01-01') - 230000) < 1);
  assert.equal(xirr([{ date: '2025-01-01', amount: -100 }]), null);
  assert.deepEqual(lotFlows([
    { date: '2025-01-01', kind: 'buy', quantity: 10, price: 50, fees: 2 },
    { date: '2025-06-01', kind: 'sell', quantity: 4, price: 60, fees: 1 },
  ]), [{ date: '2025-01-01', amount: -50200 }, { date: '2025-06-01', amount: 23900 }]);
  const short = returnSummary([{ date: '2026-09-01', amount: -100000 }, { date: '2026-11-01', amount: 105000 }]);
  assert.deepEqual([short.annual, short.gain, short.simple], [null, 5000, 0.05]);
});

test('net worth history: an investment without buys and sells climbs to its value instead of jumping', () => {
  const accounts = [{ id: 'fund', type: 'investment', currency: 'EUR' }];
  const transactions = [{ accountId: 'fund', date: '2026-01-01', amount: 100000, rate: 1 }];
  const opts = { from: '2026-01-01', to: '2026-05-31', today: '2026-05-31', holdingsValue: () => 120000 };
  const plain = netWorthHistory({ accounts, transactions }, opts);
  assert.deepEqual(plain.points.map((p) => p.total), [100000, 100000, 100000, 100000, 120000]);
  assert.equal(plain.estimated, false);
  const smooth = netWorthHistory({ accounts, transactions }, { ...opts, estimate: { paidIn: () => 100000, first: () => '2026-01-01' } });
  const totals = smooth.points.map((p) => p.total);
  assert.equal(smooth.estimated, true);
  assert.equal(totals.at(-1), 120000);
  assert.ok(totals.every((v, i) => i === 0 || v > totals[i - 1])); // rising all the way
  assert.equal(totals[0], Math.round(100000 * (1 + 0.2 * (30 / 150)))); // end of January: 30 of 150 days
});

test('subscriptions: steady prices, one price rise, yearly ones, stopped ones; bills and income left out', () => {
  const g = (key, sign, dates, amounts) => ({ accountId: 'a', key, sign, description: key, categoryIds: ['c'], dates, amounts });
  const groups = [
    g('streaming', -1, ['2026-06-03', '2026-07-03', '2026-08-03', '2026-09-03', '2026-10-03'], [-999, -999, -999, -1299, -1299]),
    g('cloud', -1, ['2023-11-20', '2024-11-20', '2025-11-20'], [-2999, -2999, -2999]),
    g('music', -1, ['2026-03-10', '2026-04-10', '2026-05-10'], [-1099, -1099, -1099]), // stopped in May
    g('power', -1, ['2026-07-15', '2026-08-15', '2026-09-15', '2026-10-15'], [-6000, -4500, -7200, -5100]), // a bill
    g('usd app', -1, ['2026-08-01', '2026-09-01', '2026-10-01'], [-1000, -1030, -990]), // currency wobble
    g('salary', 1, ['2026-08-25', '2026-09-25', '2026-10-25'], [300000, 300000, 300000]),
  ];
  const list = findSubscriptions(groups, { today: '2026-11-02' });
  assert.deepEqual(list.map((x) => [x.description, x.status, x.unit, x.monthly, x.nextDate]), [
    ['streaming', 'active', 'month', 1299, '2026-11-03'],
    ['usd app', 'active', 'month', 990, '2026-11-01'],
    ['cloud', 'active', 'year', 250, '2026-11-20'],
    ['music', 'stopped', 'month', 1099, '2026-06-10'],
  ]);
  assert.deepEqual(list[0].priceChange, { from: 999, to: 1299, date: '2026-09-03' });
  assert.equal(list.find((x) => x.description === 'cloud').yearly, 2999);
  assert.equal(findSubscriptions(groups, { today: '2026-11-02', hidden: [list[0].id] }).length, 3);
});

test('subscriptions: a yearly plan after two charges; marked schedules join or stand alone', () => {
  const g = (key, dates, amounts) => ({ accountId: 'a', key, sign: -1, description: key, categoryIds: [], dates, amounts });
  const found = findSubscriptions([
    g('domain', ['2024-12-01', '2025-11-28'], [-1500, -1500]), // two charges a year apart
    g('twice', ['2026-09-01', '2026-10-01'], [-500, -500]), // two a month apart: not enough
  ], { today: '2026-11-02' });
  assert.deepEqual(found.map((x) => [x.description, x.unit, x.nextDate, x.monthly]), [['domain', 'year', '2026-11-28', 125]]);
  const schedules = [
    { id: 's1', kind: 'expense', accountId: 'a', description: 'DOMAIN', amount: 1800, every: 1, unit: 'year', nextDate: '2026-11-28', subscription: true },
    { id: 's2', kind: 'expense', accountId: 'a', description: 'Gym', amount: 3000, every: 1, unit: 'month', nextDate: '2026-11-05', subscription: true },
    { id: 's3', kind: 'expense', accountId: 'a', description: 'Old box', amount: 900, every: 1, unit: 'month', nextDate: '2026-06-01', endDate: '2026-06-30', subscription: true },
    { id: 's4', kind: 'expense', accountId: 'a', description: 'Rent', amount: 90000, every: 1, unit: 'month', nextDate: '2026-11-01' },
  ];
  const all = withMarkedSchedules(found, schedules, '2026-11-02');
  assert.deepEqual(all.map((x) => [x.description, x.status, x.amount, x.monthly, x.scheduleId, x.lastDate]), [
    ['Gym', 'active', 3000, 3000, 's2', null],
    ['domain', 'active', 1800, 150, 's1', '2025-11-28'], // the schedule's price, what was found kept
    ['Old box', 'stopped', 900, 900, 's3', null],
  ]);
  assert.ok(Math.abs(timesAYear({ every: 2, unit: 'week' }) - 26.09) < 0.01);
});

test('account settings: statement and due dates, balance dips, savings interest, closing dates, last four digits', () => {
  assert.equal(lastStatementDate('2026-11-02', 20), '2026-10-20');
  assert.equal(lastStatementDate('2026-11-20', 20), '2026-11-20');
  assert.equal(lastStatementDate('2026-03-05', 31), '2026-02-28'); // a short month
  assert.equal(dueAfter('2026-10-20', 5), '2026-11-05');
  assert.equal(dueAfter('2026-10-05', 25), '2026-10-25');
  assert.equal(dueAfter('2026-01-31', 30), '2026-02-28');
  const dip = balanceDip(50000, [{ date: '2026-11-10', amount: 100000 }, { date: '2026-11-05', amount: -40000 }, { date: '2026-11-08', amount: -20000 }], 20000);
  assert.deepEqual(dip, { lowest: { date: '2026-11-08', balance: -10000 }, below: { date: '2026-11-05', balance: 10000 } });
  assert.equal(balanceDip(50000, [], 20000).below, null);
  const plain = { monthly: 2500, perPayment: 7500, yearly: 30000 };
  assert.deepEqual(savingsInterest(1200000, 2.5, 3), { ...plain, gross: plain });
  // 28% withheld: what arrives is 72% of it.
  assert.deepEqual(savingsInterest(1200000, 2.5, 3, 28), { monthly: 1800, perPayment: 5400, yearly: 21600, gross: plain });
  // A closing date ends an account in the net worth history even when it isn't archived.
  const { points } = netWorthHistory({ accounts: [{ id: 'x', type: 'savings', currency: 'EUR', closedOn: '2026-02-15' }], transactions: [{ accountId: 'x', date: '2026-01-05', amount: 5000, rate: 1 }] },
    { from: '2026-01-01', to: '2026-04-30', today: '2026-05-01', holdingsValue: () => null });
  assert.deepEqual(points.map((p) => p.total), [5000, 0, 0, 0]);
  // CSV rows find an account by the last four digits of its number.
  const r = importRows([['2026-01-02', 'Shop', '-5', 'VISA ****4321']], { mapping: { date: 0, description: 1, amount: 2, account: 3, type: -1, category: -1, memo: -1, currency: -1, reference: -1, iou: -1 }, dateFormat: 'ymd', decimal: '.', defaultAccountId: null },
    { accounts: [{ id: 'card', name: 'Travel card', currency: 'EUR', lastFour: '4321' }], categories: [], rules: [], transactions: [], id: (() => { let i = 0; return () => `n${i += 1}`; })() });
  assert.deepEqual([r.transactions[0].accountId, r.newAccounts.length], ['card', 0]);
});

test('category search: every word in the path, accents ignored, name prefix first', () => {
  const cats = [
    { id: 'food', name: 'Food' }, { id: 'gro', name: 'Groceries', parentId: 'food' }, { id: 'rest', name: 'Restaurants', parentId: 'food' },
    { id: 'home', name: 'Home' }, { id: 'furn', name: 'Furniture', parentId: 'home' }, { id: 'sau', name: 'Saúde' },
  ];
  const ids = (q, ex) => searchCategories(cats, q, ex).map((c) => c.id);
  assert.deepEqual(ids(''), ['food', 'gro', 'rest', 'home', 'furn', 'sau']);
  assert.deepEqual(ids('food'), ['food', 'gro', 'rest']);
  assert.deepEqual(ids('food gro'), ['gro']);
  assert.deepEqual(ids('saude'), ['sau']);
  assert.deepEqual(ids('f'), ['food', 'furn', 'gro', 'rest']);
  assert.deepEqual(ids('food', ['gro']), ['food', 'rest']);
  assert.deepEqual(ids('nothing'), []);
});

test('duplicates: same account, day, type, amount and description; the best one kept first', () => {
  const tx = [
    { id: 'a', accountId: 'bank', date: '2026-10-01', description: 'CONTINENTE 1234', amount: -2599, categoryIds: [] },
    { id: 'b', accountId: 'bank', date: '2026-10-01', description: 'Continente 9876', amount: -2599, categoryIds: ['food'] },
    { id: 'c', accountId: 'bank', date: '2026-10-02', description: 'Continente', amount: -2599, categoryIds: [] }, // the next day
    { id: 'd', accountId: 'card', date: '2026-10-01', description: 'Continente 1234', amount: -2599, categoryIds: [] }, // other account
    { id: 'e', accountId: 'bank', date: '2026-10-01', description: 'Continente', amount: -2600, categoryIds: [] }, // other amount
    { id: 'r', accountId: 'bank', date: '2026-10-01', description: 'Continente', amount: -2599, kind: 'refund', categoryIds: [] }, // other type
    { id: 't', accountId: 'bank', date: '2026-10-01', description: 'Continente', amount: -2599, transferId: 'x', categoryIds: [] }, // a transfer
    { id: 'f', accountId: 'bank', date: '2026-09-05', description: 'Netflix', amount: -1399, categoryIds: [] },
    { id: 'g', accountId: 'bank', date: '2026-09-05', description: 'netflix', amount: -1399, memo: 'shared', categoryIds: [] },
    { id: 'h', accountId: 'bank', date: '2026-09-05', description: 'Netflix', amount: -1399, categoryIds: [] },
  ];
  const groups = findDuplicates(tx);
  assert.deepEqual(groups.map((g) => g.items.map((t) => t.id)), [['b', 'a'], ['g', 'f', 'h']]);
  assert.equal(groups[0].key, 'dup|a,b');
  // Answered "Not duplicates": gone, until another copy turns up.
  assert.deepEqual(findDuplicates(tx, { dismissed: ['dup|a,b'] }).map((g) => g.key), ['dup|f,g,h']);
  const more = [...tx, { id: 'i', accountId: 'bank', date: '2026-10-01', description: 'Continente', amount: -2599, categoryIds: [] }];
  assert.deepEqual(findDuplicates(more, { dismissed: ['dup|a,b'] })[0].items.map((t) => t.id), ['b', 'a', 'i']);
  // An IOU linked to a copy makes it the one to keep.
  assert.equal(findDuplicates(tx, { linked: new Set(['h']) })[1].items[0].id, 'g'); // the memo still counts for as much
  assert.equal(findDuplicates(tx, { linked: new Set(['f']) })[1].items[0].id, 'f');
});

test('assets: valued from the latest valuation (or the purchase), estimated at a yearly change', () => {
  const home = { kind: 'home', currency: 'EUR', purchasePrice: 20000000, boughtOn: '2020-01-01', valuations: [] };
  assert.equal(assetValue(home, '2019-12-31'), null); // not bought yet
  assert.deepEqual(assetValue(home, '2020-01-01'), { value: 20000000, from: { date: '2020-01-01', value: 20000000, bought: true }, estimated: false });
  // The kind's usual +2% a year, compounding.
  assert.equal(assetValue(home, '2022-01-01').value, Math.round(20000000 * 1.02 ** (731 / 365.25)));
  // A valuation takes over from its day; the estimate goes on from it.
  const valued = { ...home, valueChange: 0, valuations: [{ date: '2024-06-01', value: 31000000 }] };
  assert.equal(assetValue(valued, '2024-05-31').value, 20000000);
  assert.equal(assetValue(valued, '2026-01-01').value, 31000000);
  assert.equal(assetValue(valued, '2026-01-01').estimated, false);
  // A vehicle loses 15% a year by default, down to its floor.
  const car = { kind: 'vehicle', currency: 'EUR', valuations: [{ date: '2020-01-01', value: 3000000 }], valueFloor: 500000 };
  assert.equal(assetValue(car, '2021-01-01').value, Math.round(3000000 * 0.85 ** (366 / 365.25)));
  assert.equal(assetValue(car, '2035-01-01').value, 500000);
  assert.equal(assetValue(car, '2021-01-01').estimated, true);
  // Once sold, it's worth nothing to you.
  assert.equal(assetValue({ ...car, soldOn: '2022-06-01' }, '2022-06-01'), null);
  assert.ok(assetValue({ ...car, soldOn: '2022-06-01' }, '2022-05-31').value > 0);
  // A valuation on the day of purchase wins over the purchase price.
  assert.equal(assetValuations({ ...home, valuations: [{ date: '2020-01-01', value: 21000000 }] }).at(-1).value, 21000000);
});

test('assets in net worth over time: each one valued on each date, apart and in the total', () => {
  const home = { id: 'h', kind: 'home', currency: 'EUR', valueChange: 0, valuations: [{ date: '2026-02-01', value: 10000000 }] };
  const { points } = netWorthHistory({ accounts: [], assets: [home] }, { from: '2026-01-01', to: '2026-03-31', today: '2026-03-31', holdingsValue: () => null, runs: new Map() });
  const at = (d) => points.find((p) => p.date >= d);
  assert.equal(points[0].assets, 0); // before its first valuation
  assert.equal(at('2026-03-01').assets, 10000000);
  assert.equal(points.at(-1).total, 10000000);
});

test('net worth history keeps pensions and assets apart, each counted once in the total', () => {
  const accounts = [{ id: 'bank', type: 'checking', currency: 'EUR' }, { id: 'ppr', type: 'investment', investmentKind: 'pension', currency: 'EUR' }];
  const transactions = [
    { id: 't1', accountId: 'bank', date: '2026-01-05', amount: 100000, rate: 1 },
    { id: 't2', accountId: 'ppr', date: '2026-01-05', amount: 50000, rate: 1 },
  ];
  const home = { id: 'h', kind: 'home', currency: 'EUR', valueChange: 0, valuations: [{ date: '2026-01-01', value: 300000 }] };
  const now = netWorthHistory({ accounts, transactions, assets: [home] }, { from: '2026-01-01', to: '2026-03-31', today: '2026-03-31', holdingsValue: () => null }).points.at(-1);
  assert.deepEqual([now.total, now.locked, now.assets], [450000, 50000, 300000]);
  assert.equal(now.total - now.locked - now.assets, 100000); // within reach: the bank account
});

test('loans: paid off month by month, sooner with extra payments, never when interest outgrows them', () => {
  // No interest: 10,000.00 at 1,000.00 a month is ten payments, the last on 1 Oct.
  const flat = loanPlan({ owed: 1000000, rate: 0, payment: 100000, first: '2027-01-01', start: '2026-12-15' });
  assert.deepEqual([flat.months, flat.interest, flat.paid, flat.end], [10, 0, 1000000, '2027-10-01']);
  assert.deepEqual(flat.points[0], { date: '2026-12-15', owed: 1000000 });
  assert.equal(flat.points.at(-1).owed, 0);
  // At 6% a year, the annuity payment for 12 months pays it off in 12 (the last a little smaller).
  const pay = annuityPayment(1000000, 6, 12);
  assert.ok(pay > 86000 && pay < 86100);
  // (A cent more, so each month's interest rounding to the cent can't leave a 13th payment of cents.)
  const plan = loanPlan({ owed: 1000000, rate: 6, payment: pay + 1, first: '2027-01-31' });
  assert.equal(plan.months, 12);
  assert.equal(plan.end, '2027-12-31'); // the 31st, or the month's last day
  assert.equal(plan.paid, 1000000 + plan.interest);
  assert.ok(plan.interest > 32000 && plan.interest < 33000);
  // Paying 2,000.00 now, or 100.00 more a month: fewer payments and less interest.
  const lump = loanPlan({ owed: 1000000, rate: 6, payment: pay, lump: 200000, first: '2027-01-31' });
  assert.ok(lump.months < plan.months && lump.interest < plan.interest);
  const extra = loanPlan({ owed: 1000000, rate: 6, payment: pay, extra: 10000, first: '2027-01-31' });
  assert.ok(extra.months < plan.months && extra.interest < plan.interest);
  // A payment below a month's interest (50.00 on 10,000.00 at 6%) never ends it.
  assert.deepEqual(loanPlan({ owed: 1000000, rate: 6, payment: 4000, first: '2027-01-01' }), { never: true, due: 5000 });
});

test('loans: interest so far, from what was owed at the start of each whole month', () => {
  const txs = [
    { date: '2026-01-15', amount: -1200000 }, // borrowed
    { date: '2026-02-01', amount: 100000 }, // payments, on the 1st (after the month's start)
    { date: '2026-03-01', amount: 100000 },
  ];
  // February and March have ended by 10 April: 12,000.00 then 11,000.00 owed at their start (the
  // payment on the 1st comes after it), at 12% a year.
  assert.equal(loanInterestSoFar(txs, 12, '2026-04-10'), 12000 + 11000);
  assert.equal(loanInterestSoFar(txs, 12, '2026-02-20'), 0); // February hasn't ended
  assert.equal(loanInterestSoFar([], 12, '2026-04-10'), 0);
});

test('loans: the agreed term, payments made and left, reset by a change', () => {
  const loan = { loanPayments: 60, loanFirst: '2026-01-05', interestRate: 3 };
  // Five due by 10 May (Jan to May): 55 left, the next on 5 June, the last on 5 Dec 2030.
  assert.deepEqual(loanTerm(loan, '2026-05-10'), { made: 5, left: 55, next: '2026-06-05', end: '2030-12-05' });
  assert.deepEqual(loanTerm(loan, '2026-01-04'), { made: 0, left: 60, next: '2026-01-05', end: '2030-12-05' });
  assert.equal(loanTerm({ interestRate: 3 }, '2026-05-10'), null);
  // Paid early on 20 May and shortened: 40 left from then on, counting the June one.
  const shorter = { ...loan, loanChanges: [{ date: '2026-05-20', payments: 40 }] };
  assert.deepEqual(loanTerm(shorter, '2026-05-25'), { made: 5, left: 40, next: '2026-06-05', end: '2029-09-05' });
  assert.deepEqual(loanTerm(shorter, '2026-07-10'), { made: 7, left: 38, next: '2026-08-05', end: '2029-09-05' });
  assert.deepEqual(loanTerm({ ...loan, loanPayments: 2 }, '2026-05-10'), { made: 2, left: 0, next: null, end: null });
});

test('loans: the rate on a date follows the changes that set one', () => {
  const loan = { interestRate: 3, loanChanges: [{ date: '2026-07-01', rate: 3.5 }, { date: '2026-03-01', payments: 40 }, { date: '2027-01-01', rate: 2.9 }] };
  assert.equal(loanRateAt(loan, '2026-06-30'), 3);
  assert.equal(loanRateAt(loan, '2026-07-01'), 3.5);
  assert.equal(loanRateAt(loan, '2027-05-01'), 2.9);
  // A plan with the rate changing on the way costs more than at the old rate throughout.
  const flat = loanPlan({ owed: 1000000, rate: 3, payment: 50000, first: '2026-06-01' });
  const rising = loanPlan({ owed: 1000000, rate: (d) => loanRateAt(loan, d), payment: 50000, first: '2026-06-01' });
  assert.ok(rising.interest > flat.interest);
});

test('loans: the interest added with a payment, at the rate of its date, on what was owed', () => {
  const loan = { id: 'l', name: 'Car loan', interestRate: 6, loanChanges: [{ date: '2026-06-01', rate: 12 }] };
  let n = 0;
  const row = loanInterestRow(loan, -1000000, '2026-05-05', [], () => `i${++n}`);
  assert.deepEqual(row, { id: 'i1', accountId: 'l', date: '2026-05-05', description: 'Car loan interest', amount: -5000, categoryIds: [], memo: '' });
  assert.equal(loanInterestRow(loan, -1000000, '2026-06-05', []).amount, -10000);
  assert.equal(loanInterestRow(loan, 0, '2026-06-05', []), null);
});

test('goals: how far along, when reached at the pace, what a target date takes', () => {
  const g = goalProgress({ saved: 300000, target: 1000000, monthly: 50000, targetDate: '2027-06-30' }, '2026-11-05');
  assert.equal(g.share, 0.3);
  assert.equal(g.left, 700000);
  assert.equal(g.reachBy, '2028-01-05'); // 14 months of 500.00
  assert.equal(g.needed, 100000); // 7,000.00 over the 7 months to June
  assert.equal(g.onTrack, false);
  assert.equal(goalProgress({ saved: 1200000, target: 1000000 }, '2026-11-05').share, 1);
  assert.equal(goalProgress({ saved: 0, target: 1000000 }, '2026-11-05').reachBy, null);
});

test('bank statements: OFX (SGML and XML) and CAMT become import rows', () => {
  const sgml = [
    'OFXHEADER:100', 'DATA:OFXSGML', 'CHARSET:1252', '',
    '<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>EUR',
    '<BANKACCTFROM><BANKID>0035<ACCTID>PT50003500001234567891234<ACCTTYPE>CHECKING</BANKACCTFROM>',
    '<BANKTRANLIST>',
    '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261103120000[0:GMT]<TRNAMT>-12,50<FITID>1<NAME>Pingo Doce<MEMO>Compra 1234</STMTTRN>',
    '<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261101<TRNAMT>1500.00<FITID>2<MEMO>Salário &amp; prémio</STMTTRN>',
    '</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>',
  ].join('\r\n');
  const ofx = parseStatement(sgml);
  assert.equal(ofx.format, 'OFX');
  assert.equal(ofx.currency, 'EUR');
  assert.equal(ofx.accountNumber, 'PT50003500001234567891234');
  assert.deepEqual(ofx.body, [
    ['2026-11-03', 'Pingo Doce', '-12.50', 'Compra 1234', 'EUR'],
    ['2026-11-01', 'Salário & prémio', '1500.00', '', 'EUR'],
  ]);
  const xml = '<?xml version="1.0"?><OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CURDEF>USD</CURDEF><CCACCTFROM><ACCTID>4111</ACCTID></CCACCTFROM><BANKTRANLIST><STMTTRN><DTPOSTED>20260215</DTPOSTED><TRNAMT>-9.99</TRNAMT><NAME>Netflix</NAME></STMTTRN></BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>';
  assert.deepEqual(parseStatement(xml).body, [['2026-02-15', 'Netflix', '-9.99', '', 'USD']]);

  const camt = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt><Stmt>
  <Acct><Id><IBAN>DE89370400440532013000</IBAN></Id><Ccy>EUR</Ccy></Acct>
  <Bal><Amt Ccy="EUR">100.00</Amt></Bal>
  <Ntry><Amt Ccy="EUR">42.10</Amt><CdtDbtInd>DBIT</CdtDbtInd><BookgDt><Dt>2026-10-30</Dt></BookgDt>
    <NtryDtls><TxDtls><AmtDtls><TxAmt><Amt Ccy="EUR">42.10</Amt></TxAmt></AmtDtls>
      <RltdPties><Cdtr><Pty><Nm>Stadtwerke</Nm></Pty></Cdtr><CdtrAcct><Id><IBAN>X</IBAN></Id></CdtrAcct></RltdPties>
      <RmtInf><Ustrd>Strom Oktober</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>
  <Ntry><Amt Ccy="EUR">2000</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><DtTm>2026-10-31T08:00:00</DtTm></BookgDt>
    <AddtlNtryInf>Gehalt</AddtlNtryInf></Ntry>
</Stmt></BkToCstmrStmt></Document>`;
  const c = parseStatement(camt);
  assert.equal(c.format, 'CAMT');
  assert.equal(c.accountNumber, 'DE89370400440532013000');
  assert.deepEqual(c.body, [
    ['2026-10-30', 'Stadtwerke', '-42.10', 'Strom Oktober', 'EUR'],
    ['2026-10-31', 'Gehalt', '2000', '', 'EUR'],
  ]);
  // Namespace prefixes (camt.052) read the same.
  assert.equal(parseStatement(camt.replace(/<(\/?)(?!\?)/g, '<$1ns2:').replace('BkToCstmrStmt', 'BkToCstmrAcctRpt').replace('</ns2:BkToCstmrStmt', '</ns2:BkToCstmrAcctRpt')).body.length, 2);
  assert.equal(parseStatement('Date,Amount\n2026-01-01,1'), null);

  // Imported like a CSV: rules, duplicates skipped on a second import.
  const accounts = [{ id: 'a', name: 'Bank', currency: 'EUR', lastFour: '3000' }, { id: 'b', name: 'Other', currency: 'EUR', lastFour: '9999' }];
  assert.equal(statementAccount(accounts, c.accountNumber).id, 'a');
  assert.equal(statementAccount(accounts, '12'), null);
  let n = 0;
  const opts = { mapping: c.mapping, dateFormat: 'ymd', decimal: '.', defaultAccountId: 'a' };
  const ctx = { id: () => `t${++n}`, accounts, categories: [], rules: [], transactions: [], people: [] };
  const first = importRows(c.body, opts, ctx);
  assert.deepEqual(first.transactions.map((t) => [t.date, t.amount, t.description, t.memo]), [
    ['2026-10-30', -4210, 'Stadtwerke', 'Strom Oktober'], ['2026-10-31', 200000, 'Gehalt', ''],
  ]);
  assert.equal(importRows(c.body, opts, { ...ctx, transactions: first.transactions }).duplicates, 2);
});

test('budgets: envelopes, month by month, carry-over, what is left to budget', () => {
  const categories = [{ id: 'food', parentId: null }, { id: 'groc', parentId: 'food' }, { id: 'eat', parentId: 'food' }, { id: 'fun', parentId: null }];
  const spend = [{ cat: 'food', amount: 1000 }, { cat: 'groc', amount: 20000 }, { cat: 'eat', amount: -500 }, { cat: 'fun', amount: 3000 }, { cat: null, amount: 700 }];
  assert.equal(spentIn('food', spend, categories), 20500);
  // A child with its own envelope isn't counted in its parent's.
  assert.equal(spentIn('food', spend, categories, new Set(['food', 'groc'])), 500);
  assert.equal(spentIn('groc', spend, categories), 20000);
  assert.equal(unbudgeted([{ categoryId: 'food' }], spend, categories), 3700);
  assert.equal(unbudgeted([{ categoryId: 'groc' }], spend, categories), 4200);

  assert.equal(monthsBetween('2026-11', '2027-01'), 3);
  assert.equal(monthsBetween('2026-11', '2026-10'), 0);
  assert.equal(addMonths('2026-11', 2), '2027-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');

  // Assigned: the default, a month set otherwise, nothing before it started.
  const b = { amount: 30000, rollover: false, startMonth: '2026-09', assigned: { '2026-10': 10000 } };
  assert.equal(assignedIn(b, '2026-08'), 0);
  assert.equal(assignedIn(b, '2026-09'), 30000);
  assert.equal(assignedIn(b, '2026-10'), 10000);
  assert.equal(assignedThrough(b, '2026-11'), 70000);
  // A new default keeps the past as it was.
  assert.deepEqual(freezePast(b, '2026-11'), { '2026-09': 30000, '2026-10': 10000 });

  assert.deepEqual(budgetProgress(b, { month: '2026-11', spent: 10000, before: 99999, dayShare: 0.5 }),
    { assigned: 30000, spent: 10000, carry: 0, available: 30000, left: 20000, share: 1 / 3, over: false, ahead: false });
  assert.equal(budgetProgress(b, { month: '2026-11', spent: 20000, dayShare: 0.5 }).ahead, true);
  assert.equal(budgetProgress(b, { month: '2026-11', spent: 20000 }).ahead, false); // a month that's over
  const over = budgetProgress(b, { month: '2026-11', spent: 35000 });
  assert.equal(over.over, true);
  assert.equal(over.share, 1);
  assert.equal(over.left, -5000);

  // Carry-over: 400.00 assigned in September and October, 350.00 spent: November has 350.00.
  const roll = { ...b, rollover: true };
  assert.equal(budgetProgress(roll, { month: '2026-11', spent: 0, before: 35000 }).available, 35000);
  // Overspent before: less this month, possibly nothing.
  assert.equal(budgetProgress(roll, { month: '2026-11', spent: 0, before: 60000 }).carry, -20000);
  assert.equal(budgetProgress(roll, { month: '2026-11', spent: 100, before: 100000 }).share, 1);
  // Its first month carries nothing.
  assert.equal(budgetProgress(roll, { month: '2026-09', spent: 0, before: 0 }).carry, 0);

  // To budget: the money there less what the envelopes hold; an overspent envelope holds less than nothing.
  assert.equal(toBudget(100000, [{ left: 20000 }, { left: 5000 }]), 75000);
  assert.equal(toBudget(100000, [{ left: -5000 }]), 105000);
  assert.equal(toBudget(10000, [{ left: 30000 }]), -20000);
});

test('xlsx: the first sheet as rows, with shared and inline strings, dates and numbers', async () => {
  const workbook = '<workbook xmlns:r="r"><sheets><sheet name="Movimentos" sheetId="1" r:id="rId3"/></sheets></workbook>';
  const rels = '<Relationships><Relationship Id="rId3" Type="worksheet" Target="worksheets/mov.xml"/></Relationships>';
  const strings = '<sst><si><t>Conta: 123</t></si><si><t>Data Mov.</t></si><si><t>Descrição</t></si><si><r><t>Mont</t></r><r><t>ante</t></r></si><si><t>Café &amp; Bolo_x000D_</t></si></sst>';
  // Style 1 is a built-in date (14), style 2 a custom one, style 3 a time alone.
  const styles = '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy"/><numFmt numFmtId="165" formatCode="[h]:mm"/></numFmts>'
    + '<cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs>'
    // Further down, another list reuses 164 and 165 for other things (as some banks' exports do).
    + '<dxfs><dxf><numFmt numFmtId="164" formatCode="@"/><numFmt numFmtId="165" formatCode="yyyy"/></dxf></dxfs></styleSheet>';
  const sheet = '<worksheet><sheetData>'
    + '<row r="1"><c r="A1" t="s"><v>0</v></c></row>'
    + '<row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" t="s"><v>2</v></c><c r="D3" t="s"><v>3</v></c></row>'
    + '<row r="4"><c r="A4" s="1"><v>46331</v></c><c r="B4" t="s"><v>4</v></c><c r="D4"><v>-12.300000000000001</v></c></row>'
    + '<row r="5"><c r="A5" s="2"><v>46332.75</v></c><c r="B5" t="inlineStr"><is><t>Salário</t></is></c><c r="C5" s="3"><v>0.5</v></c><c r="D5"><v>1500</v></c></row>'
    + '</sheetData></worksheet>';
  const zip = makeZip([
    { name: 'xl/workbook.xml', data: workbook }, { name: 'xl/_rels/workbook.xml.rels', data: rels },
    { name: 'xl/sharedStrings.xml', data: strings }, { name: 'xl/styles.xml', data: styles },
    { name: 'xl/worksheets/mov.xml', data: sheet },
  ]);
  const rows = await readXlsx(zip);
  assert.deepEqual(rows, [
    ['Conta: 123'],
    ['Data Mov.', 'Descrição', '', 'Montante'],
    ['2026-11-05', 'Café & Bolo\r', '', '-12.3'],
    ['2026-11-06', 'Salário', '0.5', '1500'],
  ]);
  assert.equal(await readXlsx(new TextEncoder().encode('Date,Amount\n2026-01-01,1')), null);
  assert.equal(await readXlsx(makeZip([{ name: 'a.txt', data: 'not a workbook' }])), null);
});

test('xlsx: namespace-prefixed tags and a workbook found through the package relationships', async () => {
  const zip = makeZip([
    { name: '_rels/.rels', data: '<Relationships><Relationship Id="r1" Type="http://x/officeDocument" Target="/book/wb.xml"/></Relationships>' },
    { name: 'book/wb.xml', data: '<x:workbook xmlns:x="x" xmlns:r="r"><x:sheets><x:sheet name="S" r:id="R9"/></x:sheets></x:workbook>' },
    { name: 'book/_rels/wb.xml.rels', data: '<Relationships><Relationship Id="R9" Type="http://x/worksheet" Target="sheets/one.xml"/></Relationships>' },
    { name: 'book/sheets/one.xml', data: '<x:worksheet xmlns:x="x"><x:sheetData><x:row><x:c r="A1" t="inlineStr"><x:is><x:t>Date</x:t></x:is></x:c><x:c r="B1"><x:v>5</x:v></x:c></x:row></x:sheetData></x:worksheet>' },
  ]);
  assert.deepEqual(await readXlsx(zip), [['Date', '5']]);
});

test('findHeaderRow: skips the lines about the account above the column names', () => {
  assert.equal(findHeaderRow([['Date', 'Description', 'Amount'], ['2026-01-01', 'x', '1']]), 0);
  assert.equal(findHeaderRow([['Conta: 123'], ['Saldo', '10'], ['Data', 'Descricao', 'Valor'], ['1', '2', '3']]), 2);
  // Names it doesn't know: the first row about as wide as the rest.
  assert.equal(findHeaderRow([['Banco X'], [], ['Dia', 'Texto', '', 'Euros'], ['1', 'a', 'b', '3']]), 2);
  assert.equal(findHeaderRow([]), 0);
  assert.equal(guessMapping(['Data Lanc.', 'Valor']).date, 0);
  assert.deepEqual(Object.values(guessMapping(['Data Mov.', 'Data Valor', 'Descrição', 'Montante (EUR)', 'Saldo'])).slice(0, 3), [0, 2, 3]);
});

// A minimal .xls: a Compound File (512-byte sectors: the FAT, the directory, then the "Workbook"
// stream, kept over 4096 bytes so it isn't in the mini stream) holding the given BIFF8 records.
function makeXls(sheetRecords, globalRecords) {
  const rec = (type, bytes) => { const b = new Uint8Array(4 + bytes.length); new DataView(b.buffer).setUint16(0, type, true); new DataView(b.buffer).setUint16(2, bytes.length, true); b.set(bytes, 4); return b; };
  const le = (...parts) => new Uint8Array(parts.flatMap(([n, size]) => Array.from({ length: size }, (_, i) => Number((BigInt(n) >> BigInt(8 * i)) & 0xFFn))));
  const bof = rec(0x0809, le([0x0600, 2], [0x10, 2], [0, 12]));
  const eof = rec(0x000A, new Uint8Array());
  const globalsWith = (sheetAt) => [bof, ...globalRecords, rec(0x0085, new Uint8Array([...le([sheetAt, 4], [0, 1], [0, 1]), 1, 0, 83])), eof];
  const size = (list) => list.reduce((n, r) => n + r.length, 0);
  const sheetAt = size(globalsWith(0));
  const parts = [...globalsWith(sheetAt), bof, ...sheetRecords, eof];
  parts.push(rec(0x1234, new Uint8Array(Math.max(0, 4200 - size(parts))))); // padding past the mini-stream cutoff
  const stream = new Uint8Array(size(parts));
  parts.reduce((at, r) => { stream.set(r, at); return at + r.length; }, 0);

  const sectors = Math.ceil(stream.length / 512);
  const file = new Uint8Array(512 * (3 + sectors));
  const v = new DataView(file.buffer);
  file.set([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]);
  v.setUint16(0x1A, 0x3E, true); v.setUint16(0x1C, 3, true); v.setUint16(0x1E, 9, true); v.setUint16(0x20, 6, true);
  v.setUint32(0x2C, 1, true); v.setUint32(0x30, 1, true); v.setUint32(0x38, 4096, true);
  v.setUint32(0x3C, 0xFFFFFFFE, true); v.setUint32(0x44, 0xFFFFFFFE, true);
  for (let i = 0; i < 109; i += 1) v.setUint32(0x4C + i * 4, i === 0 ? 0 : 0xFFFFFFFF, true);
  const fat = 512; // sector 0
  for (let i = 0; i < 128; i += 1) v.setUint32(fat + i * 4, 0xFFFFFFFF, true);
  v.setUint32(fat, 0xFFFFFFFD, true);
  v.setUint32(fat + 4, 0xFFFFFFFE, true);
  for (let i = 0; i < sectors; i += 1) v.setUint32(fat + (2 + i) * 4, i === sectors - 1 ? 0xFFFFFFFE : 3 + i, true);
  const dirEntry = (at, name, type, start, len) => {
    [...name].forEach((ch, i) => v.setUint16(at + i * 2, ch.charCodeAt(0), true));
    v.setUint16(at + 0x40, (name.length + 1) * 2, true);
    file[at + 0x42] = type;
    v.setUint32(at + 0x74, start, true);
    v.setUint32(at + 0x78, len, true);
  };
  dirEntry(1024, 'Root Entry', 5, 0xFFFFFFFE, 0); // sector 1
  dirEntry(1024 + 128, 'Workbook', 2, 2, stream.length);
  file.set(stream, 512 * 3);
  return file;
}

test('xls: the first sheet of an Excel 97–2003 workbook, strings across CONTINUE, dates and RK numbers', () => {
  const rec = (type, bytes) => { const b = new Uint8Array(4 + bytes.length); new DataView(b.buffer).setUint16(0, type, true); new DataView(b.buffer).setUint16(2, bytes.length, true); b.set(bytes, 4); return b; };
  const u16 = (n) => [n & 0xFF, n >> 8];
  const u32 = (n) => [n & 0xFF, (n >> 8) & 0xFF, (n >> 16) & 0xFF, n >>> 24];
  const ascii = (t) => [...t].map((c) => c.charCodeAt(0));
  const cell = (row, col, xf) => [...u16(row), ...u16(col), ...u16(xf)];
  const f64 = (n) => { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, n, true); return [...new Uint8Array(b.buffer)]; };
  const format = rec(0x041E, new Uint8Array([...u16(164), ...u16(10), 0, ...ascii('dd/mm/yyyy')]));
  const xf = (fmt) => rec(0x00E0, new Uint8Array([0, 0, ...u16(fmt), ...new Array(16).fill(0)]));
  // Two strings; the second ("Descrição") breaks off after "Descri" and goes on, 2 bytes a character, in a CONTINUE.
  const sst = rec(0x00FC, new Uint8Array([...u32(2), ...u32(2), ...u16(4), 0, ...ascii('Data'), ...u16(9), 0, ...ascii('Descri')]));
  const more = rec(0x003C, new Uint8Array([1, ...[...'ção'].flatMap((c) => u16(c.charCodeAt(0)))]));
  const sheet = [
    rec(0x00FD, new Uint8Array([...cell(0, 0, 0), ...u32(0)])),
    rec(0x00FD, new Uint8Array([...cell(0, 1, 0), ...u32(1)])),
    rec(0x0203, new Uint8Array([...cell(1, 0, 2), ...f64(46331)])),
    rec(0x0204, new Uint8Array([...cell(1, 1, 0), ...u16(4), 0, ...ascii('Caf'), 0xE9])),
    // -12.50 as an RK: the integer -1250, marked as divided by 100.
    rec(0x027E, new Uint8Array([...cell(1, 3, 0), ...u32(((-1250 << 2) | 0x03) >>> 0)])),
  ];
  const rows = readXls(makeXls(sheet, [format, xf(0), xf(0), xf(164), sst, more]));
  assert.deepEqual(rows, [['Data', 'Descrição'], ['2026-11-05', 'Café', '', '-12.5']]);
  assert.equal(readXls(new TextEncoder().encode('Date\tAmount')), null);
});

test('mergeCategory moves everything to the other category and deletes it', () => {
  const data = {
    categories: [
      { id: 'food', name: 'Food', parentId: null }, { id: 'groc', name: 'Groceries', parentId: 'food' },
      { id: 'super', name: 'Supermarket', parentId: null }, { id: 'lidl', name: 'Lidl', parentId: 'super' },
      { id: 'fun', name: 'Fun', parentId: null },
    ],
    transactions: [
      { id: '1', categoryIds: ['super'] },
      { id: '2', categoryIds: ['super', 'food'] },
      { id: '3', categoryIds: ['fun', 'super'], splits: [{ categoryId: 'fun', amount: -5 }, { categoryId: 'super', amount: -5 }] },
      { id: '4', categoryId: 'super' }, // an older row
      { id: '5', categoryIds: ['fun'] },
    ],
    schedules: [{ id: 's', categoryIds: ['super'] }],
    rules: [{ id: 'r', categoryId: 'super' }],
    budgets: [{ id: 'b1', categoryId: 'super' }, { id: 'b2', categoryId: 'food' }],
  };
  assert.equal(mergeCategory(data, 'super', 'groc'), null); // has children: only into a top-level one
  assert.equal(mergeCategory(data, 'super', 'super'), null);
  assert.equal(mergeCategory(data, 'super', 'food'), 4);
  assert.deepEqual(data.transactions.map((t) => t.categoryIds), [['food'], ['food'], ['fun', 'food'], ['food'], ['fun']]);
  assert.deepEqual(data.transactions[2].splits.map((p) => p.categoryId), ['fun', 'food']);
  assert.equal('categoryId' in data.transactions[3], false);
  assert.deepEqual(data.schedules[0].categoryIds, ['food']);
  assert.equal(data.rules[0].categoryId, 'food');
  assert.deepEqual(data.budgets.map((b) => b.id), ['b2']); // Food's envelope is kept
  assert.equal(data.categories.find((c) => c.id === 'lidl').parentId, 'food');
  assert.equal(data.categories.some((c) => c.id === 'super'), false);
  // An envelope moves when the other category has none.
  const d2 = { categories: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], transactions: [], schedules: [], rules: [], budgets: [{ id: 'x', categoryId: 'a' }] };
  assert.equal(mergeCategory(d2, 'a', 'b'), 0);
  assert.equal(d2.budgets[0].categoryId, 'b');
});

test('isLocked: pensions and retirement savings until they are available', () => {
  const ppr = { type: 'investment', investmentKind: 'retirement', unlocksOn: '2050-01-01' };
  assert.equal(isLocked(ppr, '2049-12-31'), true);
  assert.equal(isLocked(ppr, '2050-01-01'), false);
  assert.equal(isLocked({ type: 'investment', investmentKind: 'pension' }, '2099-01-01'), true);
  assert.equal(isLocked({ type: 'investment', investmentKind: 'brokerage' }, '2026-01-01'), false);
});

test('afterTax taxes gains only, at the account rate or 28%', () => {
  const broker = { type: 'investment', investmentKind: 'brokerage' };
  assert.deepEqual(afterTax(broker, 150000, 50000), { rate: 28, tax: 14000, value: 136000 });
  assert.deepEqual(afterTax(broker, 80000, -20000), { rate: 28, tax: 0, value: 80000 });
  assert.equal(afterTax({ ...broker, gainsTax: 0 }, 150000, 50000).value, 150000);
  assert.equal(afterTax({ type: 'investment', investmentKind: 'retirement' }, 1, 1), null);
  assert.equal(afterTax(broker, 1, null), null);
});

test('pprDeduction: 20% of what goes in, limited by age', () => {
  assert.deepEqual(pprDeduction(100000, 2026, 1995), { paid: 100000, limit: 40000, full: 200000, deduction: 20000, left: 100000, age: 31, guessed: false });
  assert.equal(pprDeduction(300000, 2026, 1980).deduction, 35000); // 46: €350
  assert.equal(pprDeduction(300000, 2026, 1970).deduction, 30000); // 56: €300
  assert.equal(pprDeduction(300000, 2026, 1976).limit, 35000); // 50 still €350
  assert.equal(pprDeduction(0, 2026).guessed, true);
});

test('paidInBetween: buys when every holding has them, else money moved in', () => {
  const acc = { id: 'p', currency: 'EUR' };
  const holdings = [{ id: 'h', accountId: 'p', currency: 'EUR' }];
  const lots = [
    { holdingId: 'h', kind: 'buy', date: '2025-12-31', quantity: 1, price: 100 },
    { holdingId: 'h', kind: 'buy', date: '2026-03-01', quantity: 2, price: 50, fees: 1 },
    { holdingId: 'h', kind: 'sell', date: '2026-04-01', quantity: 1, price: 60 },
  ];
  assert.equal(paidInBetween(acc, { holdings, lots }, '2026-01-01', '2026-12-31'), 10100);
  const transactions = [
    { accountId: 'p', date: '2026-01-05', amount: 50000, kind: 'opening' },
    { accountId: 'p', date: '2026-02-01', amount: 10000, transferId: 't' },
    { accountId: 'p', date: '2026-03-01', amount: 2000, kind: 'dividend' },
    { accountId: 'p', date: '2026-04-01', amount: -3000 },
    { accountId: 'x', date: '2026-04-01', amount: 9999 },
  ];
  assert.equal(paidInBetween(acc, { transactions, holdings: [], lots: [] }, '2026-01-01', '2026-12-31'), 10000);
});

test('projectValue grows the value and what goes in each year', () => {
  assert.equal(projectValue(100000, 0, 0.05, 2), 110250);
  assert.equal(projectValue(0, 120000, 0, 10), 1200000); // no growth: just what goes in
  assert.equal(projectValue(100000, 0, null, 5), 100000);
  assert.equal(projectValue(100000, 10000, 0.05, 0), 100000);
});

test('cashflowFlows: income into the cash flow, out to spending, subcategories and what was saved', () => {
  const r = {
    earning: [{ id: 'sal', amount: 300000, children: [] }, { id: 'free', amount: 50000, children: [] }],
    spending: [
      { id: 'home', amount: 150000, children: [{ id: 'rent', amount: 100000 }, { id: 'util', amount: 30000 }] },
      { id: 'food', amount: 60000, children: [] },
      { id: 'gone', amount: -5000, children: [] }, // refunds only: left out
    ],
  };
  const f = cashflowFlows(r);
  const node = (key) => f.nodes.find((n) => n.key === key);
  assert.equal(node('cash').value, 350000);
  assert.equal(node('saved').value, 140000);
  assert.equal(node('deficit'), undefined);
  assert.equal(node('out:home').slot, '0');
  assert.equal(node('sub:rent').slot, '0');
  assert.equal(node('out:gone'), undefined);
  // What goes into and out of the cash flow balances.
  const into = f.links.filter((l) => l.to === 'cash').reduce((s, l) => s + l.value, 0);
  const out = f.links.filter((l) => l.from === 'cash').reduce((s, l) => s + l.value, 0);
  assert.equal(into, out);

  // More spending than income: the rest comes from savings; small categories join Other.
  const g = cashflowFlows({ earning: [{ id: 'sal', amount: 1000, children: [] }], spending: [3, 2, 1].map((i) => ({ id: `c${i}`, amount: 1000 * i, children: [] })) }, { top: 2 });
  assert.equal(g.nodes.find((n) => n.key === 'deficit').value, 5000);
  assert.equal(g.nodes.find((n) => n.key === 'out:other').value, 1000);
  assert.equal(g.nodes.find((n) => n.key === 'saved'), undefined);
  assert.equal(cashflowFlows({ earning: [], spending: [] }), null);
});

test('previousPeriod: whole months go back by calendar months, other ranges by days', () => {
  assert.deepEqual(previousPeriod({ from: '2026-12-01', to: '2026-12-31' }), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(previousPeriod({ from: '2026-01-01', to: '2026-12-31' }), { from: '2025-01-01', to: '2025-12-31' });
  assert.deepEqual(previousPeriod({ from: '2026-03-01', to: '2026-03-31' }), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(previousPeriod({ from: '2026-11-07', to: '2026-12-06' }), { from: '2026-10-08', to: '2026-11-06' });
});

test('runningSpending adds up each day, refunds taking away', () => {
  const daily = [{ date: '2026-12-01', expenses: 1000 }, { date: '2026-12-03', expenses: 500 }, { date: '2026-12-04', expenses: -200 }, { date: '2026-11-30', expenses: 9 }];
  assert.deepEqual(runningSpending(daily, '2026-12-01', '2026-12-05'), [1000, 1000, 1500, 1300, 1300]);
});

test('goalProjection: investments grow at their rate, cash only by what goes in', () => {
  // No growth: the same as goalProgress (14 months of 500.00 to cover 7,000.00).
  const flat = goalProjection({ cash: 300000, cashMonthly: 50000, target: 1000000, targetDate: '2027-06-30' }, '2026-11-05');
  assert.equal(flat.reachBy, '2028-01-05');
  assert.equal(flat.expected, 300000 + 7 * 50000);
  assert.deepEqual(flat.path.slice(0, 2), [350000, 400000]);
  assert.equal(flat.path.length, 14); // until it's reached, in January 2028
  // 10,000.00 invested at 12% a year with nothing going in: about 10,000 × 1.12 a year on.
  const grown = goalProjection({ cash: 0, investments: [{ value: 1000000, rate: 0.12, monthly: 0 }], target: 1120000, targetDate: '2027-11-30' }, '2026-11-05');
  assert.equal(grown.expected, 1120000);
  assert.equal(grown.reachBy, '2027-11-05');
  assert.equal(goalProjection({ cash: 0, target: 100 }, '2026-11-05').reachBy, null);
  assert.equal(goalProjection({ cash: 200, target: 100 }, '2026-11-05').reachBy, '2026-11-05');
});

test('lastMonthEnds and monthlyAverage: what went in a month over the last whole months', () => {
  const dates = lastMonthEnds('2026-12-26', 6);
  assert.deepEqual(dates, ['2026-05-31', '2026-06-30', '2026-07-31', '2026-08-31', '2026-09-30', '2026-10-31', '2026-11-30']);
  assert.deepEqual(lastMonthEnds('2026-01-10', 1), ['2025-11-30', '2025-12-31']);
  const values = [1000, 1500, 1200, 2000, 2600, 2600, 4000];
  assert.equal(monthlyAverage(values, dates, '2020-01-01'), 500); // 3,000 over 6 months
  assert.equal(monthlyAverage(values, dates, '2026-09-15'), 700); // started in September: October and November, 1,400 over 2
  assert.equal(monthlyAverage(values, dates, '2026-11-15'), null); // no whole month yet
  assert.equal(monthlyAverage(values, dates, null), null);
});

test('subscriptionCharges: the charges of active subscriptions in a month', () => {
  const subs = [
    { id: 'a', status: 'active', amount: 1099, every: 1, unit: 'month', lastDate: '2026-11-30', nextDate: '2026-12-30' },
    { id: 'b', status: 'active', amount: 500, every: 1, unit: 'week', lastDate: '2026-12-14', nextDate: '2026-12-21' },
    { id: 'c', status: 'active', amount: 9000, every: 1, unit: 'year', lastDate: '2026-03-05', nextDate: '2027-03-05' },
    { id: 'd', status: 'stopped', amount: 700, every: 1, unit: 'month', lastDate: '2026-06-02', nextDate: '2026-07-02' },
    { id: 'e', status: 'active', amount: 300, every: 1, unit: 'month', nextDate: '2027-01-31', marked: true, scheduleId: 's1' },
  ];
  const dec = subscriptionCharges(subs, '2026-12').map((c) => `${c.date} ${c.sub.id}`);
  assert.deepEqual(dec, ['2026-12-07 b', '2026-12-14 b', '2026-12-21 b', '2026-12-28 b', '2026-12-30 a', '2026-12-31 e']);
  const feb = subscriptionCharges(subs, '2027-02').map((c) => `${c.date} ${c.sub.id}`);
  assert.ok(feb.includes('2027-02-28 e'), 'the 31st falls on the month’s last day');
  assert.ok(feb.includes('2027-02-28 a'), 'one charged on the 30th too');
  assert.deepEqual(subscriptionCharges(subs, '2027-03').filter((c) => c.sub.id === 'c').map((c) => c.date), ['2027-03-05']);
  const ended = subscriptionCharges(subs, '2027-02', [{ id: 's1', endDate: '2027-01-31' }]);
  assert.equal(ended.some((c) => c.sub.id === 'e'), false);
});

test('subscriptionDomain: a subscription’s website, for its logo', () => {
  assert.equal(subscriptionDomain('NETFLIX.COM'), 'netflix.com');
  assert.equal(subscriptionDomain('Spotify P2A1B3C4'), 'spotify.com');
  assert.equal(subscriptionDomain('GOOGLE *YouTubePremium'), 'youtube.com');
  assert.equal(subscriptionDomain('Google One'), 'google.com');
  assert.equal(subscriptionDomain('AMZN Prime Video'), 'primevideo.com');
  assert.equal(subscriptionDomain('Disney Plus'), 'disneyplus.com');
  assert.equal(subscriptionDomain('www.publico.pt assinatura'), 'publico.pt');
  assert.equal(subscriptionDomain('Ginásio Holmes Place'), null);
  assert.equal(subscriptionDomain('Renda casa'), null);
});

test('cleanWebsite and logoDomain: a typed website, and the one a logo uses', () => {
  assert.equal(cleanWebsite('https://www.Netflix.com/browse?x=1'), 'netflix.com');
  assert.equal(cleanWebsite(' publico.pt '), 'publico.pt');
  assert.equal(cleanWebsite('holmesplace.com:443'), 'holmesplace.com');
  assert.equal(cleanWebsite(''), '');
  assert.equal(cleanWebsite('not a site'), null);
  assert.equal(cleanWebsite('localhost'), null);
  assert.equal(logoDomain({ description: 'NETFLIX.COM' }), 'netflix.com');
  assert.equal(logoDomain({ description: 'Ginásio', website: 'holmesplace.com' }), 'holmesplace.com');
  assert.equal(logoDomain({ description: 'Claude Monet', website: '' }), null);
});

test('withMarkedSchedules: a subscription takes its schedule’s website', () => {
  const found = [{ id: 'sub|a|gym', accountId: 'a', description: 'Ginasio', status: 'active', monthly: 3000, amount: 3000 }];
  const schedules = [
    { id: 's1', accountId: 'a', description: 'Ginásio', kind: 'expense', amount: 3000, every: 1, unit: 'month', nextDate: '2027-01-05', website: 'holmesplace.com' },
    { id: 's2', accountId: 'a', description: 'Claude', kind: 'expense', amount: 500, every: 1, unit: 'month', nextDate: '2027-01-09', subscription: true, website: '' },
  ];
  const all = withMarkedSchedules(found, schedules, '2026-12-28');
  assert.equal(all.find((x) => x.scheduleId === 's1').website, 'holmesplace.com');
  assert.equal(all.find((x) => x.scheduleId === 's2').website, '');
});

test('guessCategoryIcon: an icon from a category’s name, in English or Portuguese', () => {
  const cases = {
    Groceries: 'groceries', Supermercado: 'groceries', Mercearia: 'groceries', 'Alimentação': 'groceries',
    Restaurantes: 'dining', 'Eating out': 'dining', 'Fast food': 'dining', Café: 'coffee',
    Combustível: 'fuel', Taxi: 'transport', Taxes: 'taxes', Impostos: 'taxes', IRS: 'taxes',
    Renda: 'home', Casa: 'home', Luz: 'utilities', Água: 'water', Internet: 'internet', Telemóvel: 'phone',
    Saúde: 'health', Farmácia: 'pharmacy', Ginásio: 'sport', Roupa: 'clothes', Lazer: 'leisure',
    Viagens: 'travel', Educação: 'education', Animais: 'pets', Presentes: 'gifts', Seguros: 'insurance',
    Salário: 'salary', Juros: 'interest', Investimentos: 'investments', Poupança: 'savings',
    Levantamentos: 'cash', Outros: 'other', Spotify: 'music', Netflix: 'streaming', Estacionamento: 'car',
  };
  for (const [name, key] of Object.entries(cases)) assert.equal(guessCategoryIcon(name), key, name);
  assert.equal(guessCategoryIcon('Zorblax'), null);
});

test('categoryIcon: picked, else guessed, else the parent’s, else other', () => {
  const cats = [
    { id: 'p', name: 'Casa' },
    { id: 'c1', name: 'Zorblax', parentId: 'p' },
    { id: 'c2', name: 'Luz', parentId: 'p' },
    { id: 'c3', name: 'Casa', icon: 'gifts' },
    { id: 'c4', name: 'Zorblax' },
    { id: 'c5', name: 'Casa', icon: 'not-an-icon' },
  ];
  const of = (id) => categoryIcon(cats.find((c) => c.id === id), cats);
  assert.equal(of('p'), 'home');
  assert.equal(of('c1'), 'home');
  assert.equal(of('c2'), 'utilities');
  assert.equal(of('c3'), 'gifts');
  assert.equal(of('c4'), 'other');
  assert.equal(of('c5'), 'home');
  assert.equal(categoryIcon(undefined, cats), 'other');
});

test('overviewLayout, interleaveLayout and moveCard: arranging the Overview’s cards', () => {
  const defaults = { left: ['a', 'b', 'c'], right: ['x', 'y', 'z'] };
  assert.deepEqual(overviewLayout(null, defaults), defaults);
  // Unknown and repeated cards go; new ones join where the default has them.
  assert.deepEqual(overviewLayout({ left: ['x', 'gone', 'a', 'a'], right: ['b'] }, defaults),
    { left: ['x', 'a', 'c'], right: ['b', 'y', 'z'] });
  assert.deepEqual(interleaveLayout({ left: ['a', 'b', 'c'], right: ['x'] }), ['a', 'x', 'b', 'c']);
  // Up and down within a column; nothing at either end.
  assert.deepEqual(moveCard(defaults, 'b', 'up'), { left: ['b', 'a', 'c'], right: ['x', 'y', 'z'] });
  assert.deepEqual(moveCard(defaults, 'c', 'down'), defaults);
  assert.deepEqual(moveCard(defaults, 'a', 'up'), defaults);
  // To the other column at the same height, or its end.
  assert.deepEqual(moveCard(defaults, 'b', 'right'), { left: ['a', 'c'], right: ['x', 'b', 'y', 'z'] });
  assert.deepEqual(moveCard({ left: ['a', 'b', 'c'], right: [] }, 'c', 'right'), { left: ['a', 'b'], right: ['c'] });
  assert.deepEqual(moveCard(defaults, 'x', 'right'), defaults);
  // In one column: through the one list, the columns dealt again.
  assert.deepEqual(moveCard(defaults, 'x', 'up', { single: true }), { left: ['x', 'b', 'c'], right: ['a', 'y', 'z'] });
  assert.deepEqual(interleaveLayout(moveCard(defaults, 'y', 'down', { single: true })), ['a', 'x', 'b', 'c', 'y', 'z']);
});
