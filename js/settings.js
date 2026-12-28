// Settings: its pages and navigation, category management, and the smaller settings sections.

import {
  categoriesOf, categorize, defaultState, findDuplicates, findTransferPairs, mergeCategory, newId, normalize,
  sortedCategories, splitsOf,
  CATEGORY_ICONS, categoryIcon,
} from './model.js';
import { today } from './market.js';
import { clearTables, persist, transactionsComplete } from './store.js';
import {
  avatar, deleteTransactions, profile, refreshPrices, render, setEditingTxId, setHideAmounts, setTxPage,
  setView, signOutNow, state, totalsOf, undoable, view,
} from './app.js';
import { backupSection, exportSection } from './backups.js';
import { decimal2, importKind, importPage, importTabs, setBuxferDraft, setImportDraft } from './imports.js';
import { pageLink } from './overview.js';
import { accountName, catChips, needEverything } from './transactions.js';
import {
  NUMBER_FORMATS, button, isPhone, catLabel, catOptions, category, field, h, hideAmounts, icon, input,
  numberFormat, say, select, setNumberFormat, shortDate, signed, writePref,
  catIcon, hueOf, infoNote,
} from './ui.js';

// ── main: settings ───────────────────────────────────────────────────────────

// Settings are split into pages; while in Settings the left panel lists them instead of the accounts.
export const SETTINGS_PAGES = [
  { key: 'categories', icon: 'tag', label: 'Categories', group: 'Organise', needsAll: true, render: () => categoriesSection() },
  { key: 'rules', icon: 'bolt', label: 'Category rules', group: 'Organise', needsAll: true, render: () => rulesSection() },
  { key: 'market', icon: 'type-investment', label: 'Market data', group: 'Prices', render: () => marketSection() },
  { key: 'backup', icon: 'cloud-up', label: 'Backup and restore', group: 'Data', needsAll: true, render: () => backupSection() },
  // One page for every import, with the kind picked at the top (holdings don't need every transaction).
  { key: 'import', icon: 'import', label: 'Import', group: 'Data', needsAll: () => importKind() !== 'holdings', render: () => importPage() },
  { key: 'link', icon: 'link', label: 'Link transfers', group: 'Data', needsAll: true, render: () => linkTransfersSection() },
  { key: 'duplicates', icon: 'copy', label: 'Duplicates', group: 'Data', needsAll: true, render: () => duplicatesSection() },
  { key: 'export', icon: 'export', label: 'Export', group: 'Data', needsAll: true, render: () => exportSection() },
  { key: 'delete', icon: 'trash', label: 'Delete all data', group: 'Data', render: () => deleteAllSection() },
  { key: 'display', icon: 'monitor', label: 'Display', group: 'Account', render: () => displaySection() },
  { key: 'account', icon: 'person', label: 'Your account', group: 'Account', render: () => accountSection() },
];
export let settingsPage = 'categories'; // remembered while the page stays open

export function settingsPageOf() {
  return SETTINGS_PAGES.find((p) => p.key === (view.section ?? settingsPage)) ?? SETTINGS_PAGES[0];
}

// On a phone, Settings opens on its list of pages (like Accounts), and a page has a way back to it.
export function renderSettings() {
  if (isPhone() && !view.section) {
    return h('div', {},
      h('div', { class: 'fin-account-head' }, h('h2', { class: 'fin-title', id: 'settings-h', tabindex: '-1', 'data-key': 'settings-h' }, 'Settings')),
      h('div', { class: 'fin-side-list' }, renderSettingsNav({ list: true })));
  }
  const page = settingsPageOf();
  return h('div', { class: 'fin-settings-page' },
    h('button', {
      type: 'button', class: 'fin-back', 'data-key': 'back-settings',
      onclick: () => { setView({ name: 'settings' }); render('settings-h'); window.scrollTo(0, 0); },
    }, h('span', { 'aria-hidden': 'true' }, '‹ '), 'Settings'),
    h('p', { class: 'fin-meta' }, `Settings · ${page.group}`),
    h('h2', { class: 'fin-title', id: 'settings-h', tabindex: '-1', 'data-key': 'settings-h' }, page.label),
    // Pages that work on every transaction load them the first time they're opened.
    (typeof page.needsAll === 'function' ? page.needsAll() : page.needsAll) && !transactionsComplete()
      ? [page.key === 'import' && importTabs(), needEverything()] : page.render());
}

// `list`: as the phone's Settings page (its own heading above, no page marked as open).
export function renderSettingsNav({ list = false } = {}) {
  const current = list ? null : settingsPageOf().key;
  const groups = [...new Set(SETTINGS_PAGES.map((p) => p.group))];
  return [
    !list && h('div', { class: 'fin-side-head' }, h('h2', { class: 'fin-side-title' }, 'Settings')),
    h('nav', { 'aria-label': 'Settings pages' }, groups.map((g) => h('div', { class: 'fin-group' },
      h('h3', { class: 'fin-group-head fin-group-static' }, g),
      h('ul', { class: 'fin-accounts' }, SETTINGS_PAGES.filter((p) => p.group === g).map((p) => h('li', {},
        h('button', {
          type: 'button', class: `fin-account${p.key === 'delete' ? ' fin-account-danger' : ''}`,
          'data-key': `set-${p.key}`, 'aria-current': p.key === current ? 'page' : null,
          onclick: () => openSettings(p.key, `set-${p.key}`),
        }, h('span', { class: 'fin-account-name' }, h('span', { class: 'fin-set-icon' }, icon(p.icon)), p.label)))))))),
  ];
}

export function openSettings(key, focusKey) {
  settingsPage = key;
  setView({ name: 'settings', section: key });
  render(focusKey);
  if (isPhone()) window.scrollTo(0, 0); // from the list: start at the top of the page
  say(`${settingsPageOf().label} settings.`);
}

export function accountSection() {
  const p = profile();
  return h('section', { class: 'fin-card fin-pad', 'aria-labelledby': 'settings-h' },
    h('div', { class: 'fin-me-who fin-me-who--page' }, avatar(p, 48),
      h('div', { class: 'fin-me-names' }, p.name && h('strong', {}, p.name), h('span', { class: p.name ? 'fin-sub' : '' }, p.email ? ['Signed in as ', p.email] : 'Signed in'))),
    h('p', { class: 'fin-hint' }, 'Saved to your account: sign in with this email, or with Google on the same address, to see it on any device.'),
    // Saved as it's changed; the PPR deduction's limit goes by age.
    h('div', { class: 'fin-grid fin-mt' }, field('Year you were born', input({
      type: 'number', min: '1900', max: today().slice(0, 4), step: '1', inputmode: 'numeric', 'data-key': 'birth-year',
      value: state.settings.birthYear != null ? String(state.settings.birthYear) : null,
      onchange: (e) => {
        const y = Math.round(Number(e.target.value));
        state.settings.birthYear = e.target.value && y >= 1900 ? y : null;
        persist(); say(state.settings.birthYear ? `Saved ${state.settings.birthYear}.` : 'Year of birth cleared.');
      },
    }), 'For the PPR tax deduction: its limit depends on your age.')),
    h('div', { class: 'fin-actions fin-mt' }, button('Sign out', () => signOutNow(), 'secondary', { 'data-key': 'sign-out' })));
}

export let editingRuleId = null; // the rule being edited in its row

export function rulesSection() {
  const pattern = input({ type: 'text', required: true, autocomplete: 'off', 'data-key': 'rule-add' });
  const match = select([['contains', 'contains'], ['starts', 'starts with'], ['equals', 'is exactly']], 'contains');
  const ruleCat = select(catOptions(), sortedCategories(state.categories)[0]?.id);
  const MATCHES = [['contains', 'contains'], ['starts', 'starts with'], ['equals', 'is exactly']];
  const matchLabel = Object.fromEntries(MATCHES);
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= state.rules.length) return;
    [state.rules[i], state.rules[j]] = [state.rules[j], state.rules[i]];
    persist(); render();
  };
  // A rule's row as a form, like a category's: Save, or Cancel (also Escape).
  const editRow = (r) => {
    const how = select(MATCHES, r.match, { 'data-key': 'rule-edit-match' });
    const text = input({ type: 'text', required: true, autocomplete: 'off', value: r.pattern, 'data-key': 'rule-edit-text' });
    const cat = select(catOptions(), r.categoryId);
    const cancel = () => { editingRuleId = null; render(`rule-edit-${r.id}`); };
    return h('li', { class: 'fin-cat-editing' }, h('form', {
      class: 'fin-cat-form',
      onkeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); cancel(); } },
      onsubmit: (e) => {
        e.preventDefault();
        Object.assign(r, { match: how.value, pattern: text.value.trim(), categoryId: cat.value });
        editingRuleId = null;
        persist(); render(`rule-edit-${r.id}`); say('Rule saved.');
      },
    },
      field('Description', how), field('Text', text), field('Category', cat),
      h('div', { class: 'fin-actions' },
        h('button', { type: 'submit', class: 'fin-btn btn-primary fin-btn-sm' }, 'Save'),
        button('Cancel', cancel, 'secondary fin-btn-sm'))));
  };
  const addForm = h('section', { class: 'fin-card fin-pad fin-manage-add', 'aria-labelledby': 'rule-add-h' },
    h('h3', { id: 'rule-add-h', class: 'fin-label' }, 'New rule'),
    h('form', {
      onsubmit: (e) => {
        e.preventDefault();
        state.rules.push({ id: newId(), pattern: pattern.value.trim(), match: match.value, categoryId: ruleCat.value });
        persist(); render('rule-add'); say('Rule added.');
      },
    },
      h('div', { class: 'fin-grid' }, field('Description', match), field('Text', pattern), field('Category', ruleCat)),
      h('button', { type: 'submit', class: 'fin-btn btn-primary' }, 'Add rule')));
  return manageLayout(addForm, h('section', { class: 'fin-card fin-pad', 'aria-labelledby': 'rules-h' },
    h('h3', { id: 'rules-h', class: 'fin-label' }, `Rules (${state.rules.length})`),
    h('p', { class: 'fin-hint' }, 'Checked top to bottom: the first match sets the category. Case and accents don’t matter.'),
    state.rules.length === 0 ? h('p', { class: 'fin-empty' }, 'No rules yet.') :
      h('ol', { class: 'fin-rules' }, state.rules.map((r, i) => (editingRuleId === r.id ? editRow(r) : h('li', {},
        h('span', {}, `If description ${matchLabel[r.match]} `, h('strong', {}, `“${r.pattern}”`), ' → ', catLabel(r.categoryId) || 'Unknown'),
        h('span', { class: 'fin-actions' },
          button('Edit', () => { editingRuleId = r.id; render('rule-edit-text'); }, 'secondary fin-btn-sm',
            { 'aria-label': `Edit rule ${r.pattern}`, 'data-key': `rule-edit-${r.id}` }),
          button('↑', () => move(i, -1), 'secondary fin-btn-sm', { 'aria-label': `Move rule ${r.pattern} up`, disabled: i === 0 }),
          button('↓', () => move(i, 1), 'secondary fin-btn-sm', { 'aria-label': `Move rule ${r.pattern} down`, disabled: i === state.rules.length - 1 }),
          button('Delete', () => { state.rules = state.rules.filter((x) => x.id !== r.id); persist(); render('rule-add'); }, 'danger fin-btn-sm', { 'aria-label': `Delete rule ${r.pattern}` })))))),
    button('Re-apply to uncategorized', () => {
      let n = 0;
      for (const t of state.transactions) {
        if (t.transferId || categoriesOf(t).length) continue;
        const id = categorize(t.description, state.rules);
        if (id) { t.categoryIds = [id]; n += 1; }
      }
      persist(); render(); say(`Categorized ${n} transaction(s).`);
    })));
}

// A list with its "add" form: the form first (on top), and beside the list, on its right, where
// there's room for both.
const manageLayout = (form, list) => h('div', { class: 'fin-manage' }, h('div', { class: 'fin-manage-grid' }, form, list));

export function marketSection() {
  const key = input({ type: 'password', autocomplete: 'off', value: state.settings.quoteApiKey });
  const avKey = input({ type: 'password', autocomplete: 'off', value: state.settings.avApiKey });
  const eodKey = input({ type: 'password', autocomplete: 'off', value: state.settings.eodhdApiKey });
  return h('section', { class: 'fin-card fin-pad', 'aria-labelledby': 'settings-h' },
    h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        state.settings.quoteApiKey = key.value.trim();
        state.settings.avApiKey = avKey.value.trim();
        state.settings.eodhdApiKey = eodKey.value.trim();
        persist();
        say('API keys saved. Fetching prices…');
        await refreshPrices(state.holdings.filter((x) => !x.manual));
      },
    },
      h('p', { class: 'fin-hint' }, 'Free, and saved with your account. Prices refresh once a day.'),
      h('div', { class: 'fin-grid' },
        field('Twelve Data API key', key, 'From twelvedata.com. Search, and prices for US listings.'),
        field('Alpha Vantage API key', avKey, 'From alphavantage.co. Prices for Xetra, London and other non-US listings, which Twelve Data’s free plan excludes. 25 lookups a day.'),
        field('EODHD API key', eodKey, 'From eodhd.com. Prices for funds, found by their ISIN (e.g. LU0109981661). The database fetches them, as EODHD can’t be reached from a web page. The free plan allows about 20 lookups a day.')),
      h('button', { type: 'submit', class: 'fin-btn btn-primary' }, 'Save keys')));
}

// How numbers look, and amounts hidden or shown. Saved in this browser.
export function displaySection() {
  const sample = (key) => new Intl.NumberFormat(NUMBER_FORMATS[key].locale, { style: 'currency', currency: 'EUR' }).format(1234567.89);
  const fmt = h('div', { class: 'fin-choices', role: 'radiogroup', 'aria-labelledby': 'fmt-h' },
    Object.entries(NUMBER_FORMATS).map(([key, f]) => h('label', { class: 'fin-choice' },
      h('input', {
        type: 'radio', name: 'number-format', value: key, checked: key === numberFormat, 'data-key': `fmt-${key || 'auto'}`,
        onchange: () => {
          setNumberFormat(key);
          writePref('finance:number-format', key);
          render(`fmt-${key || 'auto'}`);
          say(`Numbers now look like ${sample(key)}.`);
        },
      }),
      h('span', {}, key ? f.label : f.label.split(' (')[0], h('span', { class: 'fin-sub' }, key ? sample(key) : `${sample(key)} here`)))));
  // Appearance: light, dark or the system's (theme.js applies it, before the page is drawn).
  const THEMES = { system: ['System', 'Follows your device'], light: ['Light', 'Always light'], dark: ['Dark', 'Always dark'] };
  const current = window.finTheme?.get() ?? 'system';
  const theme = h('div', { class: 'fin-choices', role: 'radiogroup', 'aria-labelledby': 'theme-h' },
    Object.entries(THEMES).map(([key, [label, note]]) => h('label', { class: 'fin-choice' },
      h('input', {
        type: 'radio', name: 'theme', value: key, checked: key === current, 'data-key': `theme-${key}`,
        onchange: () => {
          window.finTheme?.set(key);
          render(`theme-${key}`);
          say(key === 'system' ? 'Fin now follows your device’s light or dark setting.' : `Fin is now ${label.toLowerCase()}.`);
        },
      }),
      h('span', {}, label, h('span', { class: 'fin-sub' }, note)))));
  return h('section', { class: 'fin-card fin-pad', 'aria-labelledby': 'settings-h' },
    h('h3', { id: 'theme-h', class: 'fin-label' }, 'Appearance'),
    h('p', { class: 'fin-hint' }, 'Saved in this browser.'),
    theme,
    h('h3', { id: 'fmt-h', class: 'fin-label fin-mt' }, 'Number format'),
    h('p', { class: 'fin-hint' }, 'How numbers are written in Fin. Saved in this browser; exports keep plain numbers.'),
    fmt,
    h('h3', { class: 'fin-label fin-mt' }, 'Hide amounts'),
    h('p', { class: 'fin-hint' }, 'The eye in the header, or Alt+H (Option+H on a Mac).'),
    h('label', { class: 'fin-switch' },
      h('input', { type: 'checkbox', role: 'switch', checked: hideAmounts, 'data-key': 'hide-switch', onchange: (e) => setHideAmounts(e.target.checked) }),
      h('span', { class: 'fin-switch-track', 'aria-hidden': 'true' }), 'Hide amounts'));
}

// Start over: removes the data, keeps the sign-in and API keys. Needs DELETE typed to unlock.
export function deleteAllSection() {
  const counts = `${state.accounts.length} accounts, ${state.accounts.reduce((n, a) => n + totalsOf(a.id).count, 0)} transactions, ${state.holdings.length} holdings, ${state.schedules.length} schedules and ${state.people.length} people with their IOUs`;
  const alsoCats = h('input', { type: 'checkbox', id: 'del-cats' });
  const confirmIn = input({ type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'del-hint' });
  const go = button('Delete all data', async () => {
    const tables = ['accounts', 'transactions', 'holdings', 'lots', 'schedules', 'people', 'ious', 'snapshots', 'assets', ...(alsoCats.checked ? ['categories', 'rules'] : [])];
    go.disabled = true;
    say('Deleting…');
    try {
      await clearTables(tables);
    } catch (err) {
      say(`Couldn’t delete everything: ${err.message}. Nothing was lost that you didn’t ask to delete; try again.`);
      render('del-confirm');
      return;
    }
    if (alsoCats.checked) {
      // Start again from the defaults, like a new account.
      const base = defaultState();
      state.categories = base.categories;
      state.rules = base.rules;
      persist();
    }
    state.settings.lastAccountId = undefined;
    setEditingTxId(null); setImportDraft(null); setBuxferDraft(null); setTxPage(0);
    settingsPage = 'import';
    setView({ name: 'settings', section: 'import', kind: 'buxfer' });
    persist(); render('bux-file');
    say('All data deleted. You can import again now.');
  }, 'danger', { disabled: true, 'data-key': 'del-go' });
  confirmIn.setAttribute('data-key', 'del-confirm');
  confirmIn.addEventListener('input', () => { go.disabled = confirmIn.value.trim() !== 'DELETE'; });

  return h('section', { class: 'fin-card fin-pad fin-danger-zone', 'aria-labelledby': 'del-h' },
    h('h3', { id: 'del-h', class: 'fin-label' }, 'Delete all data'),
    h('p', {}, `Permanently deletes ${counts} from your account, so you can import from scratch. Your sign-in and API keys stay. This can’t be undone; export first if you might want any of it back.`),
    h('div', { class: 'fin-check' }, alsoCats,
      h('label', { for: 'del-cats' }, `Also delete categories (${state.categories.length}) and category rules (${state.rules.length}), and start again from the defaults`)),
    h('div', { class: 'fin-grid fin-mt' }, field('Type DELETE to confirm', confirmIn)),
    h('p', { id: 'del-hint', class: 'fin-sr' }, 'The delete button turns on once DELETE is typed.'),
    go);
}

// For transactions imported before transfers were recognised: find the two sides and link them,
// after showing what will change.
export function linkTransfersSection() {
  const pairs = findTransferPairs(state.transactions);
  const accName = (id) => state.accounts.find((a) => a.id === id)?.name ?? '';
  return h('section', { class: 'fin-card fin-pad', 'aria-labelledby': 'link-h' },
    h('h3', { id: 'link-h', class: 'fin-label', tabindex: '-1', 'data-key': 'link-h' }, 'Link transfers'),
    h('p', { class: 'fin-hint' }, 'Turns pairs of transactions in two accounts (same date and description, opposite amounts) into transfers.'),
    pairs.length === 0
      ? h('p', { class: 'fin-empty' }, 'No unlinked transfers found.')
      : [
        h('p', {}, h('strong', {}, `${pairs.length} likely transfer${pairs.length === 1 ? '' : 's'}`)),
        h('div', { class: 'fin-scroll' }, h('table', { class: 'fin-table' },
          h('caption', { class: 'fin-sr' }, 'Transfers that will be linked'),
          h('thead', {}, h('tr', {}, ['Date', 'Description', 'Amount', 'From', 'To'].map((t, i) =>
            h('th', { scope: 'col', class: i === 2 ? 'fin-r' : null }, t)))),
          h('tbody', {}, pairs.slice(0, 10).map(([out, inn]) => h('tr', {},
            h('td', { class: 'fin-nowrap' }, shortDate(out.date)), h('td', {}, out.description),
            h('td', { class: 'fin-r fin-num' }, decimal2(-out.amount)),
            h('td', {}, accName(out.accountId)), h('td', {}, accName(inn.accountId))))))),
        pairs.length > 10 && h('p', { class: 'fin-hint' }, `and ${pairs.length - 10} more.`),
        h('div', { class: 'fin-actions fin-mt' }, button(`Link ${pairs.length} transfer${pairs.length === 1 ? '' : 's'}`, () => {
          for (const [out, inn] of pairs) {
            const transferId = newId();
            for (const t of [out, inn]) { t.transferId = transferId; t.categoryIds = []; }
          }
          persist(); render('link-h');
          say(`Linked ${pairs.length} transfers.`);
        }, 'primary')),
      ]);
}

// Likely duplicates (findDuplicates in model.js), as after importing the same file twice. Each group
// shows its copies with a choice of which to keep (the suggested one first); the others can be
// deleted, a group at a time or all at once (with Undo), or a group answered "Not duplicates"
// (remembered, like turned-down suggestions). `dupKeep` holds the choices made on this page.
const dupKeep = new Map();
export function duplicatesSection() {
  const linked = new Set(state.ious.map((e) => e.transactionId).filter(Boolean));
  const groups = findDuplicates(state.transactions, { dismissed: state.settings.hiddenSuggestions ?? [], linked });
  const keepOf = (g) => (g.items.some((t) => t.id === dupKeep.get(g.key)) ? dupKeep.get(g.key) : g.items[0].id);
  const extras = (g) => g.items.filter((t) => t.id !== keepOf(g)).map((t) => t.id);
  const total = groups.reduce((n, g) => n + g.items.length - 1, 0);
  const notDuplicates = (g) => {
    state.settings.hiddenSuggestions = [...(state.settings.hiddenSuggestions ?? []), g.key];
    persist(); render('dup-h');
    say(`“${g.items[0].description}” won’t be shown as a duplicate again.`);
  };
  const cur = (t) => state.accounts.find((a) => a.id === t.accountId)?.currency ?? 'EUR';
  const copy = (g, t, gi) => {
    const radio = h('input', { type: 'radio', name: `dup-${gi}`, value: t.id, checked: t.id === keepOf(g), 'data-key': `dup-${t.id}` });
    // The choice is kept here, not something to save, so leaving the page doesn't ask about it.
    radio.addEventListener('change', () => {
      dupKeep.set(g.key, t.id);
      for (const r of document.getElementsByName(radio.name)) r.defaultChecked = r.checked;
    });
    const tags = [t.transferId && 'transfer', linked.has(t.id) && 'IOU', splitsOf(t) && 'split'].filter(Boolean);
    return h('li', {}, h('label', { class: 'fin-check fin-dup-copy' }, radio,
      h('span', { class: 'fin-dup-main' },
        h('span', {}, h('time', { datetime: t.date }, shortDate(t.date)), ' · ', t.description,
          tags.length > 0 && h('span', { class: 'fin-muted' }, ` · ${tags.join(', ')}`)),
        t.memo && h('span', { class: 'fin-sub' }, t.memo),
        catChips(categoriesOf(t)))));
  };
  return h('section', { class: 'fin-card fin-pad', 'aria-labelledby': 'dup-h' },
    h('h3', { id: 'dup-h', class: 'fin-label', tabindex: '-1', 'data-key': 'dup-h' }, 'Duplicates'),
    h('p', { class: 'fin-hint' }, 'Transactions that look entered twice. Pick the copy to keep.'),
    infoNote('How they’re found', 'Same account, day, type, amount and description (numbers in it, like card or reference numbers, aside), as after importing a file again. The copy with categories, a memo or links comes first. Deleting one side of a transfer deletes its other side too.'),
    groups.length === 0
      ? h('p', { class: 'fin-empty' }, 'No duplicates found.')
      : [
        h('div', { class: 'fin-actions fin-mt' },
          h('p', { class: 'fin-dup-count' }, h('strong', {}, `${groups.length} group${groups.length === 1 ? '' : 's'}`), `, ${total} extra cop${total === 1 ? 'y' : 'ies'}`),
          button(`Delete ${total} extra cop${total === 1 ? 'y' : 'ies'}`, () => deleteTransactions(new Set(groups.flatMap(extras))), 'danger', { 'data-key': 'dup-all' })),
        h('ul', { class: 'fin-dups' }, groups.map((g, gi) => {
          const t0 = g.items[0];
          const legendId = `dup-l-${gi}`;
          return h('li', {}, h('fieldset', { class: 'fin-dup' },
            h('legend', { id: legendId }, h('strong', {}, t0.description), ' · ', accountName(t0.accountId), ' · ',
              h('span', { class: `fin-num ${t0.amount < 0 ? 'fin-neg' : 'fin-pos'}` }, signed(t0.amount, cur(t0)))),
            h('p', { class: 'fin-sr' }, 'Pick the one to keep.'),
            h('ul', { class: 'fin-dup-copies' }, g.items.map((t) => copy(g, t, gi))),
            h('div', { class: 'fin-actions' },
              button(g.items.length === 2 ? 'Delete the other copy' : `Delete the other ${g.items.length - 1}`, () => deleteTransactions(new Set(extras(g))), 'secondary fin-btn-sm',
                { 'aria-describedby': legendId }),
              button('Not duplicates', () => notDuplicates(g), 'secondary fin-btn-sm', { 'aria-describedby': legendId }),
              // That day in that account, in Search: the copies with what's around them, to check before deleting.
              pageLink(`See ${shortDate(t0.date)} in ${accountName(t0.accountId)} ›`, { name: 'search', accounts: [t0.accountId], from: t0.date, to: t0.date }, 'fin-link'))));
        })),
      ]);
}

// ── category management ──────────────────────────────────────────────────────

export let editingCatId = null;
let mergingCatId = null;

// Two levels, like Buxfer: a category is top-level or the child of a top-level one.
export function categoriesSection() {
  const uses = new Map();
  for (const t of state.transactions) for (const id of categoriesOf(t)) uses.set(id, (uses.get(id) ?? 0) + 1);
  const childrenOf = (id) => state.categories.filter((c) => c.parentId === id);
  const tops = sortedCategories(state.categories).filter((c) => !c.parentId || !category(c.parentId));
  const topOptions = (except) => [['', 'None (top level)'], ...tops.filter((c) => c.id !== except).map((c) => [c.id, c.name])];

  const remove = (c) => {
    const kids = childrenOf(c.id);
    const n = uses.get(c.id) ?? 0;
    const rules = state.rules.filter((r) => r.categoryId === c.id).length;
    const lines = [`Delete “${catLabel(c.id)}”?`];
    if (n) lines.push(`It will be removed from ${n} transaction${n === 1 ? '' : 's'} (they stay, without this category).`);
    if (rules) lines.push(`${rules} rule${rules === 1 ? '' : 's'} using it will be deleted.`);
    if (kids.length) lines.push(`Its ${kids.length} subcategor${kids.length === 1 ? 'y moves' : 'ies move'} to the top level.`);
    if (!confirm(lines.join('\n'))) return;
    undoable(`Deleted ${c.name}.`, ['transactions', 'categories', 'rules', 'schedules'], () => {
      for (const t of state.transactions) {
        if (categoriesOf(t).includes(c.id)) t.categoryIds = categoriesOf(t).filter((id) => id !== c.id);
        // A split keeps its parts; the part loses its category.
        if (splitsOf(t)?.some((p) => p.categoryId === c.id)) t.splits = t.splits.map((p) => (p.categoryId === c.id ? { ...p, categoryId: null } : p));
      }
      for (const k of state.categories) if (k.parentId === c.id) k.parentId = null;
      state.rules = state.rules.filter((r) => r.categoryId !== c.id);
      for (const x of state.schedules) if (categoriesOf(x).includes(c.id)) x.categoryIds = categoriesOf(x).filter((id) => id !== c.id);
      state.categories = state.categories.filter((x) => x.id !== c.id);
    });
  };

  const row = (c) => {
    const n = uses.get(c.id) ?? 0;
    if (mergingCatId === c.id) {
      // Into any other category, except that one with children only goes into a top-level one.
      const hasKids = childrenOf(c.id).length > 0;
      const targets = sortedCategories(state.categories).filter((x) => x.id !== c.id && x.parentId !== c.id && !(hasKids && x.parentId));
      const into = select(targets.map((x) => [x.id, catLabel(x.id)]), '', { 'data-key': 'cat-merge-into' });
      const cancel = () => { mergingCatId = null; render(`cat-merge-${c.id}`); };
      const note = [
        `Its ${n} transaction${n === 1 ? '' : 's'}, schedules and rules move to the one you pick, and ${c.name} is deleted.`,
        hasKids && 'Its subcategories move under it too.',
        state.budgets.some((b) => b.categoryId === c.id) && 'Its budget envelope moves too, unless that category has one already.',
      ].filter(Boolean).join(' ');
      return h('li', { class: 'fin-cat-row fin-cat-editing' }, h('form', {
        class: 'fin-cat-form',
        onkeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); cancel(); } },
        onsubmit: (e) => {
          e.preventDefault();
          const from = catLabel(c.id);
          const to = catLabel(into.value);
          mergingCatId = null;
          undoable(`Merged ${from} into ${to}.`, ['transactions', 'categories', 'rules', 'schedules', 'budgets'], () => mergeCategory(state, c.id, into.value));
        },
      },
        targets.length ? field(`Merge ${catLabel(c.id)} into`, into, note) : h('p', { class: 'fin-hint' }, 'There’s no other category to merge it into.'),
        h('div', { class: 'fin-actions' },
          targets.length > 0 && h('button', { type: 'submit', class: 'fin-btn btn-primary fin-btn-sm' }, 'Merge'),
          button('Cancel', cancel, 'secondary fin-btn-sm'))));
    }
    if (editingCatId === c.id) {
      const name = input({ type: 'text', required: true, value: c.name, 'data-key': 'cat-edit-name' });
      const hasKids = childrenOf(c.id).length > 0;
      const parent = select(topOptions(c.id), c.parentId ?? '', { disabled: hasKids });
      // Its icon: Auto (guessed from the name, else its parent's), or one picked. Radio buttons, as tiles.
      const auto = categoryIcon({ ...c, icon: null }, state.categories);
      const iconPick = h('fieldset', { class: 'fin-icon-pick' },
        h('legend', { class: 'fin-field-label' }, 'Icon'),
        h('div', { class: 'fin-icon-grid' },
          [['', `Auto (${CATEGORY_ICONS.find(([k]) => k === auto)?.[1] ?? 'Other'})`, auto], ...CATEGORY_ICONS.map(([k, label]) => [k, label, k])]
            .map(([value, label, k]) => h('label', { class: `fin-icon-opt${value ? '' : ' is-auto'}`, title: label },
              h('input', { type: 'radio', name: 'cat-icon', value, checked: (c.icon ?? '') === value }),
              h('span', { class: 'fin-cat-icon', 'data-hue': hueOf(c.id) }, icon(`cat-${k}`)),
              value ? h('span', { class: 'fin-sr' }, label) : h('span', { class: 'fin-icon-auto' }, 'Auto', h('span', { class: 'fin-sr' }, `: ${label.slice(6, -1)}`))))));
      const cancel = () => { editingCatId = null; render(`cat-edit-${c.id}`); };
      return h('li', { class: 'fin-cat-row fin-cat-editing' }, h('form', {
        class: 'fin-cat-form',
        onkeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); cancel(); } },
        onsubmit: (e) => {
          e.preventDefault();
          const clash = state.categories.find((x) => x.id !== c.id && (x.parentId ?? '') === parent.value && normalize(x.name) === normalize(name.value));
          if (clash) { say(`There's already a ${catLabel(clash.id)}.`); name.focus(); return; }
          const picked = iconPick.querySelector('input:checked')?.value || null;
          Object.assign(c, { name: name.value.trim(), parentId: parent.value || null, icon: picked });
          if (!picked) delete c.icon;
          editingCatId = null;
          persist(); render(`cat-edit-${c.id}`); say(`Saved ${catLabel(c.id)}.`);
        },
      },
        field('Name', name),
        field('Under', parent, hasKids ? 'It has subcategories, so it stays at the top level.' : null),
        iconPick,
        h('div', { class: 'fin-actions' },
          h('button', { type: 'submit', class: 'fin-btn btn-primary fin-btn-sm' }, 'Save'),
          button('Cancel', cancel, 'secondary fin-btn-sm'))));
    }
    return h('li', { class: `fin-cat-row${c.parentId ? ' fin-cat-child' : ''}` },
      // The name opens its transactions in Search (a parent's include its children's).
      h('span', { class: 'fin-cat-name' }, catIcon(c.id, { cls: 'fin-cat-icon fin-cat-icon--sm' }), pageLink(c.name, { name: 'search', cats: [c.id] }, 'fin-cat-link'), h('span', { class: 'fin-muted fin-num' }, ` ${n}`)),
      h('span', { class: 'fin-actions fin-row-actions' },
        button('Edit', () => { editingCatId = c.id; mergingCatId = null; render('cat-edit-name'); }, 'secondary fin-btn-sm',
          { 'aria-label': `Edit ${catLabel(c.id)}`, 'data-key': `cat-edit-${c.id}` }),
        button('Merge', () => { mergingCatId = c.id; editingCatId = null; render('cat-merge-into'); }, 'secondary fin-btn-sm',
          { 'aria-label': `Merge ${catLabel(c.id)} into another category`, 'data-key': `cat-merge-${c.id}` }),
        button('Delete', () => remove(c), 'danger fin-btn-sm', { 'aria-label': `Delete ${catLabel(c.id)}` })));
  };

  const newName = input({ type: 'text', required: true, autocomplete: 'off', 'data-key': 'cat-add' });
  const newParent = select(topOptions(), '');
  const addForm = h('section', { class: 'fin-card fin-pad fin-manage-add', 'aria-labelledby': 'cat-add-h' },
    h('h3', { id: 'cat-add-h', class: 'fin-label' }, 'New category'),
    h('form', {
      onsubmit: (e) => {
        e.preventDefault();
        const parentId = newParent.value || null;
        const clash = state.categories.find((x) => (x.parentId ?? null) === parentId && normalize(x.name) === normalize(newName.value));
        if (clash) { say(`There's already a ${catLabel(clash.id)}.`); return; }
        const cat = { id: newId(), name: newName.value.trim(), parentId };
        state.categories.push(cat);
        persist(); render('cat-add'); say(`Added ${catLabel(cat.id)}.`);
      },
    },
      h('div', { class: 'fin-grid' }, field('Name', newName), field('Under', newParent)),
      h('button', { type: 'submit', class: 'fin-btn btn-primary' }, 'Add category')));
  return manageLayout(addForm, h('section', { class: 'fin-card fin-pad', 'aria-labelledby': 'cats-h' },
    h('h3', { id: 'cats-h', class: 'fin-label' }, `Categories (${state.categories.length})`),
    h('p', { class: 'fin-hint' }, 'Subcategories go one level deep. The number is how many transactions use each; click a name to see them.'),
    h('ul', { class: 'fin-cat-tree' }, tops.map((p) => h('li', {},
      h('ul', { class: 'fin-cat-family' }, row(p), childrenOf(p.id).sort((a, b) => a.name.localeCompare(b.name)).map(row)))))));
}
