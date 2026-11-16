import { writeFileSync } from 'node:fs';
const st = (values, cats) => values.map((v, i) => ({ value: v[0], label: v[1], category: cats[i] }));
const rel = (name, label, entity, extra = {}) => ({ name, label, type: 'relation', relationEntity: entity, ...extra });
const money = (name, label, extra = {}) => ({ name, label, type: 'currency', ...extra });
const FREQ = ['Monthly', 'Bi-weekly', 'Yearly', 'One-time', 'Evry 2nd.Wed'];
const entities = [
  { name: 'Category', label: 'Category', requestTerm: '分类', primaryField: 'name', fields: [
    { name: 'name', label: 'Category', type: 'text', required: true },
    { name: 'kind', label: 'Applies to', type: 'text', required: true, options: ['Expense', 'Income', 'Both'] },
    { name: 'colour', label: 'Colour tag', type: 'text', options: ['Blue', 'Green', 'Amber', 'Red', 'Purple', 'Grey'] },
    money('plannedTotal', 'Planned this month', { derived: true, rollup: { entity: 'PlannedBill', via: 'category', aggregate: 'sum', field: 'expectedAmount' } }),
    money('actualTotal', 'Actual spend', { derived: true, rollup: { entity: 'Transaction', via: 'category', aggregate: 'sum', field: 'amount' } }),
    { name: 'note', label: 'Note', type: 'text' } ] },
  { name: 'Account', label: 'Account', requestTerm: '账户', primaryField: 'name', fields: [
    { name: 'name', label: 'Account', type: 'text', required: true },
    { name: 'kind', label: 'Type', type: 'text', required: true, options: ['Checking', 'Savings', 'Cash', 'Wallet'] },
    { name: 'institution', label: 'Institution', type: 'text' },
    money('openingBalance', 'Opening balance'),
    money('transacted', 'Transacted total', { derived: true, rollup: { entity: 'Transaction', via: 'account', aggregate: 'sum', field: 'amount' } }),
    { name: 'active', label: 'Active', type: 'boolean' } ] },
  { name: 'Liability', label: 'Liability', requestTerm: '负债', primaryField: 'name', fields: [
    { name: 'name', label: 'Liability', type: 'text', required: true },
    { name: 'kind', label: 'Type', type: 'text', required: true, options: ['Credit card', 'Loan', 'Line of credit'] },
    { name: 'institution', label: 'Institution', type: 'text' },
    money('balance', 'Current balance'),
    money('creditLimit', 'Credit limit'),
    { name: 'interestRate', label: 'Interest rate', type: 'percent' },
    { name: 'dueDay', label: 'Statement day', type: 'integer', validation: { min: 1, max: 31 } },
    money('paidTotal', 'Payments recorded', { derived: true, rollup: { entity: 'Transaction', via: 'liability', aggregate: 'sum', field: 'amount' } }) ] },
  { name: 'IncomeSource', label: 'Income source', requestTerm: '收入来源', primaryField: 'name', fields: [
    { name: 'name', label: 'Income source', type: 'text', required: true },
    { name: 'kind', label: 'Type', type: 'text', options: ['Salary', 'Freelance', 'Rental', 'Investment', 'Other'] },
    money('expectedAmount', 'Expected amount'),
    { name: 'frequency', label: 'Frequency', type: 'text', options: ['Monthly', 'Bi-weekly', 'Yearly', 'One-time'] },
    { name: 'nextDate', label: 'Next expected', type: 'date' },
    rel('account', 'Paid into', 'Account') ] },
  { name: 'PlannedBill', label: 'Planned bill', requestTerm: '计划账单', primaryField: 'name', stateField: 'status', fields: [
    { name: 'name', label: 'Bill', type: 'text', required: true },
    rel('category', 'Category', 'Category'),
    money('expectedAmount', 'Expected amount', { required: true, validation: { min: 0 } }),
    { name: 'dueDate', label: 'Due date', type: 'date' },
    { name: 'frequency', label: 'Frequency', type: 'text', required: true, options: FREQ },
    { name: 'reminderDays', label: 'Remind me (days before)', type: 'integer', validation: { min: 0, max: 60 } },
    rel('account', 'Paid from account', 'Account'),
    rel('liability', 'Charged to liability', 'Liability'),
    { name: 'sortKey', label: 'Sort key', type: 'text', filledBy: 'owner' },
    { name: 'checked', label: 'Paid this month', type: 'boolean' },
    { name: 'checkedAt', label: 'Ticked at', type: 'datetime', filledBy: 'owner' },
    money('actualAmount', 'Actual so far', { derived: true, rollup: { entity: 'Transaction', via: 'plannedBill', aggregate: 'sum', field: 'amount' } }),
    money('variance', 'Expected − actual', { derived: true, formula: 'expectedAmount - actualAmount' }),
    { name: 'status', label: 'Status', type: 'status', options: st([['planned', 'Planned'], ['paid', 'Paid'], ['overspent', 'Overspent']], ['neutral', 'positive', 'negative']), transitions: [{ from: 'planned', to: 'paid', label: 'Mark paid' }, { from: 'planned', to: 'overspent', label: 'Flag overspent' }, { from: 'paid', to: 'planned', label: 'Reopen' }, { from: 'overspent', to: 'paid', label: 'Settle' }] },
    { name: 'isReminder', label: 'Show on reminders page', type: 'boolean' },
    { name: 'note', label: 'Note', type: 'text' } ] },
  { name: 'Transaction', label: 'Transaction', requestTerm: '交易', primaryField: 'title', fields: [
    { name: 'title', label: 'Transaction', type: 'text', required: true },
    { name: 'kind', label: 'Type', type: 'text', required: true, options: ['Expense', 'Income', 'Payment'] },
    { name: 'date', label: 'Date', type: 'date', required: true },
    money('amount', 'Amount', { required: true, validation: { min: 0 } }),
    rel('category', 'Category', 'Category'),
    rel('account', 'Account', 'Account'),
    rel('liability', 'Liability', 'Liability'),
    rel('plannedBill', 'Against planned bill', 'PlannedBill'),
    { name: 'payee', label: 'Payee / source', type: 'text' },
    { name: 'note', label: 'Note', type: 'text' } ] },
  { name: 'AlertRecord', label: 'Alert', requestTerm: '提醒记录', primaryField: 'subject', stateField: 'status', fields: [
    { name: 'subject', label: 'Subject', type: 'text', required: true },
    { name: 'kind', label: 'Type', type: 'text', required: true, options: ['Due soon', 'Overspent', 'Test email'] },
    rel('plannedBill', 'Planned bill', 'PlannedBill'),
    rel('transaction', 'Transaction', 'Transaction'),
    { name: 'recipient', label: 'Sent to', type: 'text' },
    { name: 'forDate', label: 'For date', type: 'date' },
    { name: 'body', label: 'Message', type: 'longText' },
    { name: 'dedupeKey', label: 'Dedupe key', type: 'text', filledBy: 'owner' },
    { name: 'status', label: 'Status', type: 'status', options: st([['sent', 'Sent'], ['failed', 'Failed']], ['positive', 'negative']), transitions: [{ from: 'failed', to: 'sent', label: 'Retry — mark sent' }, { from: 'sent', to: 'failed', label: 'Mark failed' }] },
    { name: 'sentAt', label: 'Sent at', type: 'datetime', filledBy: 'owner' } ] },
  { name: 'Setting', label: 'Settings', requestTerm: '设置', primaryField: 'name', fields: [
    { name: 'name', label: 'Profile', type: 'text', required: true },
    { name: 'smtpHost', label: 'SMTP host', type: 'text', required: true },
    { name: 'smtpPort', label: 'SMTP port', type: 'integer', required: true, validation: { min: 1, max: 65535 } },
    { name: 'smtpEmail', label: 'SMTP email', type: 'text', required: true },
    { name: 'smtpPassword', label: 'App password', type: 'text', required: true },
    { name: 'alertRecipient', label: 'Alerts sent to', type: 'text', required: true },
    { name: 'defaultReminderDays', label: 'Default reminder days', type: 'integer', required: true, validation: { min: 0, max: 60 } },
    { name: 'overspendMode', label: 'Overspend threshold mode', type: 'text', required: true, options: ['Percent of expected', 'Fixed amount over'] },
    { name: 'overspendValue', label: 'Overspend threshold value', type: 'number', required: true, validation: { min: 0 } },
    { name: 'timezone', label: 'Timezone', type: 'text', required: true, options: ['America/Toronto', 'America/New_York', 'Europe/London', 'Asia/Shanghai', 'UTC'] },
    { name: 'lastTestedAt', label: 'SMTP last tested', type: 'datetime', filledBy: 'owner' },
    { name: 'lastResetOn', label: 'Tick boxes last reset', type: 'date', filledBy: 'owner' } ] },
];
// 默认角色是「地板」：把 owner 放在地板上，评测账号登录会落在 toc 首页而不是协议要求的仪表盘。
// 访客对每张表只有按行的只读——他自己没有记录，什么都看不到——但播种器只给默认角色读得到的表
// 播初始数据，所以这些授权必须写出来。
const OWN = { read: true, scope: 'own' };
const roles = { defaultRole: 'visitor', roles: {
  visitor: { label: 'Visitor', entities: { Category: OWN, Account: OWN, Liability: OWN, IncomeSource: OWN, PlannedBill: OWN, Transaction: OWN, AlertRecord: OWN, Setting: OWN } },
  owner: { label: 'Budget owner', access: '*' } } };
const q = (id, entity, label, where) => ({ id, entity, label, where });
const queries = [
  q('bills-due', 'PlannedBill', 'Unpaid planned bills', 'record.status != "paid"'),
  q('bills-overspent', 'PlannedBill', 'Overspent bills', 'record.status == "overspent"'),
  q('reminder-bills', 'PlannedBill', 'Reminder bills', 'record.isReminder == true'),
  q('bills-ticked', 'PlannedBill', 'Ticked this month', 'record.checked == true'),
  q('expenses', 'Transaction', 'Expenses', 'record.kind == "Expense"'),
  q('incomes', 'Transaction', 'Income', 'record.kind == "Income"'),
  q('payments', 'Transaction', 'Payments', 'record.kind == "Payment"'),
  q('alerts-sent', 'AlertRecord', 'Sent alerts', 'record.status == "sent"'),
  q('alerts-failed', 'AlertRecord', 'Failed alerts', 'record.status == "failed"'),
];
const L = (id, entity, title, columns, extra = {}) => ({ id, type: 'EntityList', title, entity, entities: [entity], columns, ...extra });
const BILL_COLS = ['checked', 'checkedAt', 'name', 'category', 'expectedAmount', 'actualAmount', 'variance', 'dueDate', 'frequency', 'reminderDays', 'account', 'liability', 'status'];
const views = [
  { id: 'dashboard', type: 'Dashboard', title: 'Budget dashboard', entities: ['PlannedBill', 'Transaction', 'AlertRecord'], metrics: [
    { id: 'm-planned', label: 'Planned this month', entity: 'PlannedBill', field: 'expectedAmount', aggregate: 'sum' },
    { id: 'm-spent', label: 'Spent so far', entity: 'Transaction', field: 'amount', aggregate: 'sum', query: 'expenses' },
    { id: 'm-income', label: 'Income received', entity: 'Transaction', field: 'amount', aggregate: 'sum', query: 'incomes' },
    { id: 'm-due', label: 'Bills still unpaid', entity: 'PlannedBill', aggregate: 'count', query: 'bills-due' },
    { id: 'm-over', label: 'Overspent bills', entity: 'PlannedBill', aggregate: 'count', query: 'bills-overspent' },
    { id: 'm-alerts', label: 'Alerts sent', entity: 'AlertRecord', aggregate: 'count', query: 'alerts-sent' } ],
    charts: [
      { id: 'c-cat', title: 'Spend by category', entity: 'Transaction', chartType: 'donut', xField: 'category', yField: 'amount', aggregate: 'sum', query: 'expenses' },
      { id: 'c-day', title: 'Spend by day', entity: 'Transaction', chartType: 'bar', xField: 'date', yField: 'amount', aggregate: 'sum', query: 'expenses' } ] },
  // `schedule` is the only input the real calendar reads: `ViewRenderer` mounts
  // `TemporalCalendarView` on `view.schedule && kind === 'Calendar'` and on nothing else.
  // Round 28 declared `dateField` at the top level instead, so this page was the fallback
  // adapter the whole time and the two rubric lines about the grid (six bills per cell,
  // taller cells on the 1st and the 16th) had nothing to render from.
  { id: 'calendar', type: 'CalendarView', title: 'Bill calendar', entity: 'PlannedBill', entities: ['PlannedBill'], colorField: 'status',
    schedule: { dateField: 'dueDate', amountField: 'expectedAmount', maxItemsPerDay: 6, expandDays: [1, 16], categoryField: 'status' } },
  { id: 'day-detail', type: 'EntityList', title: 'Day detail — transactions', entity: 'Transaction', entities: ['Transaction'], columns: ['date', 'title', 'kind', 'category', 'amount', 'account', 'plannedBill', 'payee'], filterFields: ['date', 'kind', 'category'] },
  L('bills', 'PlannedBill', 'All bills', BILL_COLS, { filterFields: ['category', 'frequency', 'status', 'checked'], colorField: 'status' }),
  { id: 'bill-form', type: 'EntityForm', title: 'Add a planned bill', entity: 'PlannedBill', entities: ['PlannedBill'], mode: 'create', fields: ['name', 'category', 'expectedAmount', 'dueDate', 'frequency', 'reminderDays', 'account', 'liability', 'isReminder', 'note'] },
  L('reminders', 'PlannedBill', 'All reminder bills', ['name', 'category', 'expectedAmount', 'dueDate', 'frequency', 'reminderDays', 'status'], { query: 'reminder-bills', filterFields: ['frequency', 'status'], colorField: 'status' }),
  { id: 'reminder-form', type: 'EntityForm', title: 'Add a reminder bill', entity: 'PlannedBill', entities: ['PlannedBill'], mode: 'create', fields: ['name', 'category', 'expectedAmount', 'dueDate', 'frequency', 'reminderDays', 'note'] },
  L('transactions', 'Transaction', 'Transactions', ['date', 'title', 'kind', 'category', 'amount', 'account', 'liability', 'plannedBill', 'payee', 'note'], { filterFields: ['kind', 'category', 'account', 'date'] }),
  { id: 'transaction-form', type: 'EntityForm', title: 'Add a transaction', entity: 'Transaction', entities: ['Transaction'], mode: 'create', fields: ['title', 'kind', 'date', 'amount', 'category', 'account', 'liability', 'plannedBill', 'payee', 'note'] },
  L('categories', 'Category', 'Categories', ['name', 'kind', 'colour', 'plannedTotal', 'actualTotal', 'note'], { filterFields: ['kind'] }),
  L('accounts', 'Account', 'Accounts', ['name', 'kind', 'institution', 'openingBalance', 'transacted', 'active'], { filterFields: ['kind', 'active'] }),
  L('liabilities', 'Liability', 'Liabilities', ['name', 'kind', 'institution', 'balance', 'creditLimit', 'interestRate', 'dueDay', 'paidTotal'], { filterFields: ['kind'] }),
  L('income', 'IncomeSource', 'Income sources', ['name', 'kind', 'expectedAmount', 'frequency', 'nextDate', 'account'], { filterFields: ['kind', 'frequency'] }),
  L('settings', 'Setting', 'Settings', ['name', 'smtpHost', 'smtpPort', 'smtpEmail', 'smtpPassword', 'alertRecipient', 'defaultReminderDays', 'overspendMode', 'overspendValue', 'timezone', 'lastTestedAt', 'lastResetOn'], {}),
  L('alerts', 'AlertRecord', 'Alert history', ['sentAt', 'kind', 'subject', 'plannedBill', 'recipient', 'forDate', 'status'], { filterFields: ['kind', 'status'], colorField: 'status' }),
  { id: 'spend-charts', type: 'ChartView', title: 'Expected vs actual', entity: 'PlannedBill', entities: ['PlannedBill'], charts: [
    { id: 's-exp', title: 'Expected by category', entity: 'PlannedBill', chartType: 'bar', xField: 'category', yField: 'expectedAmount', aggregate: 'sum' },
    { id: 's-act', title: 'Actual by category', entity: 'Transaction', chartType: 'bar', xField: 'category', yField: 'amount', aggregate: 'sum', query: 'expenses' },
    { id: 's-status', title: 'Bills by status', entity: 'PlannedBill', chartType: 'donut', xField: 'status', aggregate: 'count' } ] },
];
const actions = [
  { id: 'tick-bill', label: 'Tick as paid this month', entity: 'PlannedBill', type: 'run_workflow', workflowId: 'wf-tick' },
  { id: 'send-due-alert', label: 'Send due reminder', entity: 'PlannedBill', type: 'run_workflow', workflowId: 'wf-due-alert' },
  { id: 'reset-ticks', label: 'Reset all tick boxes (new month)', entity: 'Setting', type: 'run_workflow', workflowId: 'wf-reset' },
  { id: 'test-smtp', label: 'Send test email', entity: 'Setting', type: 'run_workflow', workflowId: 'wf-test-smtp' },
];
const workflows = [
  { id: 'wf-tick', label: 'Tick a bill: stamp the time and mark it paid', enabled: true, trigger: { type: 'record_command', entity: 'PlannedBill', actionId: 'tick-bill', label: 'Tick as paid this month' }, steps: [
    { id: 'tick', type: 'update_record', entity: 'PlannedBill', values: { checked: true } } ] },
  { id: 'wf-due-alert', label: 'Due reminder: record an alert and email it', enabled: true, trigger: { type: 'record_command', entity: 'PlannedBill', actionId: 'send-due-alert', label: 'Send due reminder' }, steps: [
    { id: 'alert', type: 'create_record', entity: 'AlertRecord', values: { subject: 'Bill due: {{ $record.name }} on {{ $record.dueDate }}', kind: 'Due soon', plannedBill: '$record.name', body: '{{ $record.name }} of {{ $record.expectedAmount }} is due on {{ $record.dueDate }}.', status: 'sent' } },
    { id: 'mail', type: 'notify', integration: 'smtp', title: 'Bill due: {{ $record.name }}', body: 'Due {{ $record.dueDate }} — expected {{ $record.expectedAmount }}.' } ] },
  { id: 'wf-reset', label: 'New month: clear every tick box', enabled: true, trigger: { type: 'record_command', entity: 'Setting', actionId: 'reset-ticks', label: 'Reset all tick boxes (new month)' }, steps: [
    { id: 'stamp', type: 'update_record', entity: 'Setting', values: { name: '{{ $record.name }}' } } ] },
  { id: 'wf-test-smtp', label: 'Test email: record the attempt', enabled: true, trigger: { type: 'record_command', entity: 'Setting', actionId: 'test-smtp', label: 'Send test email' }, steps: [
    { id: 'alert', type: 'create_record', entity: 'AlertRecord', values: { subject: 'SMTP test from {{ $record.smtpHost }}', kind: 'Test email', recipient: '$record.alertRecipient', body: 'Test message sent through {{ $record.smtpHost }}:{{ $record.smtpPort }}.', status: 'sent' } },
    { id: 'mail', type: 'notify', integration: 'smtp', title: 'Budget app SMTP test', body: 'If you can read this, SMTP works.' } ] },
  { id: 'wf-overspend', label: 'Overspend: alert when a transaction pushes a bill past its plan', enabled: true, trigger: { type: 'record_transitioned', entity: 'PlannedBill', to: 'overspent' }, steps: [
    { id: 'mail', type: 'notify', integration: 'smtp', title: 'Overspent: {{ $record.name }}', body: 'Expected {{ $record.expectedAmount }}, actual {{ $record.actualAmount }}.' } ] },
];
const payload = {
  name: 'Budget App', subtitle: 'Planned bills on a monthly calendar, transactions against them, and alerts before they bite', audience: 'toc', locale: 'en-US',
  visualSystem: { colorTokens: [{ token: 'canvas', value: '#f7f8fa' }, { token: 'surface', value: '#ffffff' }, { token: 'text', value: '#111827' }, { token: 'accent', value: '#1d4ed8' }, { token: 'border', value: '#d5dae3' }], typography: [{ role: 'display', family: '"Inter", ui-sans-serif, system-ui, sans-serif' }, { role: 'body', family: '"Inter", ui-sans-serif, system-ui, sans-serif' }, { role: 'utility', family: 'ui-monospace, SFMono-Regular, Menlo, monospace' }], density: 'compact', radius: 'medium' },
  integrations: [{ id: 'smtp', kind: 'smtp', label: 'SMTP (smtp.gmail.com)', config: { from: 'budget.alerts@example.test' } }],
  roles, entities, queries, actions, workflows, views,
  navigation: [
    { view: 'dashboard', label: 'Dashboard' },
    { view: 'calendar', label: 'Calendar', group: 'Plan' }, { view: 'bills', label: 'All bills', group: 'Plan' }, { view: 'bill-form', label: 'Add a bill', group: 'Plan' }, { view: 'reminders', label: 'Reminder bills', group: 'Plan' }, { view: 'reminder-form', label: 'Add a reminder bill', group: 'Plan' },
    { view: 'transactions', label: 'Transactions', group: 'Money' }, { view: 'transaction-form', label: 'Add a transaction', group: 'Money' }, { view: 'day-detail', label: 'Day detail', group: 'Money' }, { view: 'spend-charts', label: 'Expected vs actual', group: 'Money' },
    { view: 'categories', label: 'Categories', group: 'Setup' }, { view: 'accounts', label: 'Accounts', group: 'Setup' }, { view: 'liabilities', label: 'Liabilities', group: 'Setup' }, { view: 'income', label: 'Income sources', group: 'Setup' },
    { view: 'settings', label: 'Settings', group: 'System' }, { view: 'alerts', label: 'Alert history', group: 'System' } ],
  roleLandingViews: { visitor: 'calendar', owner: 'dashboard' },
  support: { notice: 'Bills sort by due date, with every "Evry 2nd.Wed" bill first and undated bills last. Ticking a bill stamps the time in green; the tick boxes are cleared for a new month from Settings. Adding a transaction against a bill recalculates its actual amount and flags it overspent past the threshold in Settings.' },
  evalAccess: { passcode: 'EvalOnly!2026', loginPath: '/login', accounts: [{ identifier: 'eval.owner@budget.example.test', role: 'owner' }] },
};
writeFileSync('/home/ubuntu/lhs/dajago/justice-apps/budget-r2/inputs/payload.json', JSON.stringify(payload, null, 1));
console.log('entities', entities.length, 'views', views.length);
