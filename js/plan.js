// Plan: what's ahead, and what you're aiming for. Schedules (recurring transactions), Subscriptions,
// Budgets (envelopes) and Goals, as tabs of one page. They were Scheduled's two tabs and two of
// Insights'; old links land on the right tab (app.js viewFromUrl).

import { PLAN_TABS, render, setView, view } from './app.js';
import { renderBudgets } from './budgets.js';
import { renderGoals } from './goals.js';
import { openScheduleDialog, schedulesTab, subscriptionsPanel } from './schedules.js';
import { button, h, icon } from './ui.js';

const TABS = [
  ['schedules', 'Schedules', 'clock'],
  ['subscriptions', 'Subscriptions', 'subscription'],
  ['budgets', 'Budgets', 'envelope'],
  ['goals', 'Goals', 'goal'],
];

export function renderPlan() {
  const tab = PLAN_TABS.includes(view.tab) ? view.tab : 'schedules';
  const pick = (t) => { setView({ name: 'plan', ...(t !== 'schedules' && { tab: t }) }); render(`plan-tab-${t}`); };
  // Schedules and subscriptions add a schedule from the page's head; budgets and goals have their
  // own Add button by what they list.
  const scheduling = tab === 'schedules' || tab === 'subscriptions';
  return h('div', {},
    h('div', { class: 'fin-account-head' },
      h('div', {}, h('h2', { class: 'fin-title', id: 'plan-h', tabindex: '-1' }, 'Plan')),
      scheduling && button('Schedule a transaction', () => openScheduleDialog(), 'primary', { 'data-key': 'sched-add', 'aria-haspopup': 'dialog' })),
    h('div', { class: 'fin-tabs', role: 'group', 'aria-label': 'Plan view' },
      TABS.map(([t, label, ic]) => h('button', {
        type: 'button', class: 'fin-tab', 'aria-pressed': String(tab === t), 'data-key': `plan-tab-${t}`, onclick: () => pick(t),
      }, icon(ic), label))),
    tab === 'schedules' ? schedulesTab()
      : tab === 'subscriptions' ? h('div', { class: 'fin-insights' }, subscriptionsPanel())
        : tab === 'budgets' ? renderBudgets()
          : renderGoals());
}
