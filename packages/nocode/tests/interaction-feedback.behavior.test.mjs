// Run with NOCODE_TSX_RUNTIME=/path/to/installed/app node --test this-file.
// Execute the real TSX handlers, LoadFailure, filtering and command-outcome helpers.
// Only hook state, UI boundaries and network/toast services are substituted. This is
// a component/handler harness, not a browser or a React lifecycle/layout test.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';
import { forgeFile, templateFile, tsxRuntimeTypeScript } from './paths.mjs';

// 真模块，不是替身。原先这四个函数在下面的 `externals` 里是手写近似，而近似的那一处恰好
// 比真实现**宽**：`dayKey: value => String(value).slice(0, 10)` 会开心地把区间标量
// `2026-08-15/2026-08-19` 切成 `2026-08-15`，于是「日历读不懂日期区间」这个真缺陷在这套
// harness 里永远是绿的。那正是 R12「契约带了、像素没动」的同一个形状：一个比被测对象更
// 宽容的替身。这四个是纯函数——没有 DOM、没有网络、没有时钟以外的外部依赖——替身本来就
// 没有存在的理由。加载方式抄 `reminder-window.test.mjs`：Node 自己剥类型，直接 import。
const recurrence = await import(await forgeFile('templates/web-db-user/shared/recurrence.ts'));

const structures = fileURLToPath(new URL('../template-fragment/structures/', import.meta.url));
const templateStructures = await templateFile('client/src/components/structures');
const ts = tsxRuntimeTypeScript();
const needsRuntime = ts ? {} : { skip: 'TSX behavior not verified: set NOCODE_TSX_RUNTIME to an installed app (typescript required).' };
const jsx = (type, props) => ({ type, props: props ?? {} });
const boundary = type => props => jsx(type, props);
const flush = async () => { await new Promise(resolve => setImmediate(resolve)); };
const plain = value => JSON.parse(JSON.stringify(value));

function harness() {
  const state = [], modules = new Map(), notifications = [];
  let cursor = 0;
  const queries = new Map();
  const permission = { canRead: true, canCreate: true, canUpdate: true, canDelete: true };
  const fields = [{ name: 'date', type: 'date', label: 'Date' }, { name: 'status', type: 'enum', label: 'Status' }];
  const calls = { update: [], remove: [], confirm: [], run: [], email: [] };
  const h = { queries, permission, fields, notifications, calls, failUpdate: false, removeFailures: 0, confirmed: true };
  const emptyQuery = { data: [], isError: false, isPending: false, refetch: async () => {} };
  h.query = (entity, data = [], isError = false) => {
    const q = { data, isError, isPending: false, retries: 0, refetch: async () => { q.retries++; q.isError = false; } };
    queries.set(entity, q);
    return q;
  };
  const update = async (record, values) => {
    calls.update.push(plain({ record, values }));
    if (h.failUpdate) throw new Error('offline save');
    // Mutate the same cached object to verify undo captures values BEFORE saving.
    Object.assign(record, values, { version: (record.version ?? 0) + 1 });
    return record;
  };
  const business = {
    usePermissions: () => permission,
    readableEntityFields: () => fields,
    useRecords: entity => queries.get(entity) ?? emptyQuery,
    useRecord: entity => queries.get(entity) ?? emptyQuery,
    useRelationLabels: () => ({ rowOf: () => null, labelOf: (_field, value) => String(value) }),
    useRelationOptions: () => ({}), useRelationStates: () => ({}),
    useUpdateRecord: () => ({ update, isPending: false }),
    useCreateRecord: () => ({ create: async value => value, isPending: false }),
    useRemoveRecord: () => ({ remove: async row => {
      calls.remove.push(row.id);
      if (h.removeFailures-- > 0) throw new Error('offline delete');
    } }),
    useRunAction: () => ({ run: async (row, action) => { calls.run.push([row.id, action]); return {}; } }),
    viewPath: id => id,
    entityContract: () => ({ primaryField: 'name' }), fieldContract: () => null,
    recordCan: () => true,
    ActionButton: boundary('action'), ReadGate: boundary('read-gate'), ViewRoot: boundary('view-root'),
  };
  const externals = {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
        return [state[index], next => { state[index] = typeof next === 'function' ? next(state[index]) : next; }];
      },
      useMemo: work => work(), useEffect() {}, useLayoutEffect() {}, useRef: () => ({ current: null }),
      createContext(value) {
        const context = { value };
        context.Provider = props => { context.value = props.value; return props.children; };
        return context;
      },
      useContext: context => context.value,
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: boundary('fragment') },
    '@/business': business,
    '@/business/domain-error-copy': { domainErrorCopy: error => error.message },
    '@/lib/utils': { cn: (...classes) => classes.filter(Boolean).join(' ') },
    '@/lib/trpc': { trpc: { manusDomain: { integrationTest: { useMutation: () => ({
      isPending: false, mutateAsync: async input => { calls.email.push(plain(input)); },
    }) } } } },
    '@/components/ui/button': { Button: boundary('button') },
    '@/components/ui/empty': Object.fromEntries(['Empty', 'EmptyContent', 'EmptyDescription', 'EmptyHeader', 'EmptyTitle'].map(name => [name, boundary(name)])),
    '@/components/ui/dialog': {
      Dialog: props => props.open ? jsx('dialog', props) : null,
      ...Object.fromEntries(['DialogContent', 'DialogHeader', 'DialogTitle', 'DialogDescription'].map(name => [name, boundary(name)])),
    },
    '@/components/structures': { formatFieldValue: value => String(value) },
    // 图标是叶子节点,渲染成一个有名字的边界就够 —— 这套判据数的是控件与文案,不是图形。
    // `record-agenda.tsx` 的行内编辑/删除按钮引了 `Pencil` / `Trash2`,替换表少一个键
    // 这里就是 `Unsubstituted external`,而错误落在 vm 里,读起来像日历坏了。
    'lucide-react': new Proxy({}, { get: (_target, name) => boundary(String(name)) }),
    '@shared/recurrence': recurrence,
    './contract-i18n': { CONTRACT: { locale: 'en-US', currency: 'USD', entities: [{ name: 'items', label: 'Items', fields }], actions: [] } },
    './copy': { pick: copy => copy.en },
    './option-copy': { optionCopy: (_field, value) => value },
    './field-render': {
      isDateField: type => type === 'date',
      useRelationResolver: () => (_field, value) => value,
      // `record-agenda.tsx` 现在从这里取字段投影。这几个替身保的是**选择语义**,不是画法:
      // `declaredSummaryFields` 没有声明时必须还 `null`(不是 `[]`),因为 `agendaFieldsFor`
      // 用 `?? ` 分辨「作者没选,你自己排」和「作者选了但一个都解析不出来」—— 还 `[]` 会让
      // 排序那条路永不执行,金额列也就不会出现在行上,而本文件有两条判据正是数它。
      declaredSummaryFields: (view, _entity) => {
        const declared = view.columns?.length ? view.columns
          : view.summaryFields?.length ? view.summaryFields
            : null;
        if (!declared) return null;
        return declared.map(name => fields.find(field => field.name === name)).filter(Boolean);
      },
      summaryFieldsFor: (all, { exclude = [], limit = 3 } = {}) => all
        .filter(field => !exclude.includes(field.name))
        .slice(0, limit),
      isNumericField: type => type === 'number' || type === 'currency',
      NUMERIC_CELL_CLASS: 'text-end tabular-nums',
      FieldValue: boundary('field-value'),
    },
    './action-utils': { viewAllows: () => true },
    './record-form-dialog': { RecordFormDialog: boundary('record-form') },
    './record-detail-dialog': { RecordDetailDialog: boundary('record-detail') },
    './reminder-inbox': { ReminderInbox: boundary('reminders') },
    './confirm': { requestConfirm: async (...args) => { calls.confirm.push(args); return h.confirmed; } },
    sonner: { toast: Object.fromEntries(['success', 'error', 'info'].map(kind => [kind, (message, options) => notifications.push({ kind, message, ...options })])) },
    wouter: { useLocation: () => ['', () => {}] },
  };
  const context = vm.createContext({ console, Intl, Date, window: { matchMedia: () => ({ matches: false }) } });
  function load(name) {
    if (Object.hasOwn(externals, name)) return externals[name];
    if (name.endsWith('.css')) return {};
    assert.ok(name.startsWith('./'), `Unsubstituted external: ${name}`);
    // 两棵树,不是一棵。`template-fragment/structures/` 是 nocode 自己那一层覆盖件;
    // 它没有的兄弟模块(`signature-pad`、`upload-signature` 这些)在模板树里 —— 装配之后
    // 两者落在同一个目录,所以渲染器写 `./signature-pad` 是对的,只有这个桩需要认两处。
    const filename = [structures, templateStructures]
      .flatMap(root => ['.tsx', '.ts'].map(ext => path.join(root, name) + ext))
      .find(existsSync);
    assert.ok(filename, `Missing source ${name}`);
    if (modules.has(filename)) return modules.get(filename);
    const result = ts.transpileModule(readFileSync(filename, 'utf8'), {
      fileName: filename, reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    });
    assert.deepEqual(result.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error), [], filename);
    const module = { exports: {} };
    modules.set(filename, module.exports);
    vm.runInContext(`(function(require,module,exports){${result.outputText}\n})`, context, { filename })(load, module, module.exports);
    return module.exports;
  }
  function expand(node) {
    if (Array.isArray(node)) return node.flatMap(item => expand(item));
    if (node == null || typeof node === 'boolean') return [];
    if (typeof node !== 'object') return [node];
    if (typeof node.type === 'function') return expand(node.type(node.props));
    return [{ ...node, props: { ...node.props, children: expand(node.props.children) } }];
  }
  h.render = (file, name, props) => { cursor = 0; return expand(load('./' + file)[name](props)); };
  h.load = load;
  return h;
}
function nodes(tree, predicate) {
  return tree.flatMap(node => typeof node !== 'object' ? [] : [
    ...(predicate(node) ? [node] : []), ...nodes(node.props.children ?? [], predicate),
  ]);
}
const one = (tree, predicate) => { const result = nodes(tree, predicate); assert.equal(result.length, 1, 'expected one matching control'); return result[0]; };
const failure = tree => one(tree, node => node.props['data-load-failure'] === 'true');
const retry = tree => one([failure(tree)], node => node.type === 'button').props.onClick();
const assertFocus = node => assert.match(node.props.className ?? '', /focus-visible:ring-ring\/50/, `${node.type} has no semantic keyboard focus`);
const view = { id: 'calendar', title: 'Calendar', entities: ['items'], schedule: { dateField: 'date', amountField: 'amount' } };

test('integration query failure offers its own retry; recovery sends the saved settings id', needsRuntime, async () => {
  const h = harness(), query = h.query('settings', undefined, true);
  const props = { view: { entities: ['settings'], integrationSettings: 'email' } };
  let tree = h.render('integration-settings-panel', 'IntegrationSettingsPanel', props);
  failure(tree);
  assert.equal(nodes(tree, node => node.type === 'button' && node.props.disabled !== undefined).length, 0);
  retry(tree);
  assert.equal(query.retries, 1);
  query.data = [{ id: 'smtp-7' }];
  tree = h.render('integration-settings-panel', 'IntegrationSettingsPanel', props);
  await one(tree, node => node.type === 'button').props.onClick();
  assert.deepEqual(h.calls.email, [{ integration: 'email', settingsRecord: 'smtp-7' }]);
  h.permission.canRead = false;
  query.isError = true;
  assert.deepEqual(h.render('integration-settings-panel', 'IntegrationSettingsPanel', props), []);
});

test('filter failure replaces empty controls; retry retains filters and clear restores records', needsRuntime, () => {
  const h = harness(), rows = [{ id: 'a', status: 'open', date: '2026-09-03' }, { id: 'b', status: 'closed', date: '2026-09-04' }];
  const query = h.query('items', rows);
  const scope = h.load('./record-filter-controls');
  const props = { view: { entities: ['items'], filterFields: ['date', 'status'] }, children: jsx(scope.RecordScopeControls, {}) };
  let tree = h.render('record-filter-controls', 'RecordFilterScope', props);
  one(tree, node => node.type === 'select').props.onChange({ target: { value: 'open' } });
  tree = h.render('record-filter-controls', 'RecordFilterScope', props);
  assert.deepEqual(plain(scope.useScopedRecordFilters('items', rows)).map(row => row.id), ['a']);
  query.isError = true;
  tree = h.render('record-filter-controls', 'RecordFilterScope', props);
  failure(tree);
  assert.equal(nodes(tree, node => ['input', 'select'].includes(node.type)).length, 0);
  retry(tree);
  assert.equal(query.retries, 1);
  tree = h.render('record-filter-controls', 'RecordFilterScope', props);
  assert.equal(one(tree, node => node.type === 'select').props.value, 'open');
  one(tree, node => node.type === 'button').props.onClick();
  h.render('record-filter-controls', 'RecordFilterScope', props);
  assert.deepEqual(plain(scope.useScopedRecordFilters('items', rows)), rows);
});

test('all native filter controls use the theme radius and semantic focus', needsRuntime, () => {
  const h = harness(), scope = h.load('./record-filter-controls');
  const tree = h.render('record-filter-controls', 'RecordFilterScope', {
    view: { entities: ['items'], filterFields: ['date', 'status'] }, children: jsx(scope.RecordScopeControls, {}),
  });
  const controls = nodes(tree, node => ['input', 'select', 'button'].includes(node.type));
  assert.equal(controls.length, 4);
  controls.forEach(node => { assertFocus(node); assert.match(node.props.className, /\brounded-md\b/); assert.doesNotMatch(node.props.className, /(?:^|\s)rounded(?:\s|$)/); });
});

test('completion settings failure does not expose a UTC-based checkbox; retry restores the action', needsRuntime, async () => {
  const h = harness(), query = h.query('settings', undefined, true);
  const props = { entity: 'items', record: { id: 'a', name: 'Rent' }, completion: { field: 'completed', settingsEntity: 'settings', timezoneField: 'timezone', setAction: 'complete', clearAction: 'clear' } };
  let tree = h.render('schedule-controls', 'CompletionToggle', props);
  failure(tree);
  assert.equal(nodes(tree, node => node.type === 'input').length, 0);
  retry(tree);
  assert.equal(query.retries, 1);
  query.data = [{ timezone: 'Asia/Shanghai' }];
  tree = h.render('schedule-controls', 'CompletionToggle', props);
  const checkbox = one(tree, node => node.type === 'input');
  assertFocus(checkbox);
  await checkbox.props.onChange();
  assert.deepEqual(h.calls.run, [['a', 'complete']]);
});

test('optional disabled filter/settings queries do not block unrelated controls', needsRuntime, () => {
  const h = harness(); h.query('', undefined, true);
  const tree = h.render('schedule-controls', 'CompletionToggle', { entity: 'items', record: { id: 'a' }, completion: { field: 'completed', setAction: 'complete' } });
  assert.equal(nodes(tree, node => node.type === 'input').length, 1);
  const other = harness(); other.query('', undefined, true);
  const scope = other.load('./record-filter-controls');
  assert.deepEqual(other.render('record-filter-controls', 'RecordFilterScope', { view: { entities: ['items'] }, children: jsx(scope.RecordScopeControls, {}) }), []);
});

function calendar() {
  const h = harness(), date = new Date().toISOString().slice(0, 7) + '-03';
  const row = { id: 'a', name: 'Rent', date, amount: 100, version: 1 };
  h.query('items', [row]);
  h.openDay = () => {
    const tree = h.render('temporal-calendar-view', 'TemporalCalendarView', { view });
    one(tree, node => node.props['data-date'] === date).props.onClick();
    return h.render('temporal-calendar-view', 'TemporalCalendarView', { view });
  };
  return { h, row };
}

// The `view.schedule` above is written by hand, so these tests prove the component works
// when handed a schedule — never that anything hands it one. That gap is what shipped: the
// contract carried no `schedule` for any derived calendar page, `ViewRenderer`'s
// `view.schedule && kind === 'Calendar'` stayed false, and this whole component sat
// unreachable behind the fallback adapter. So render it once from the schedule
// `prdSchedule` actually derives, and check the specified behaviours against that.
test('the derived schedule drives the real calendar, not a hand-written fixture', needsRuntime, async () => {
  const { prdSchedule } = await import('../scripts/prd-payload.mjs');
  // Field *types* are the only input: `date` is the axis, `currency` the amount. Names match
  // the harness's own record shape so the component can read them back.
  const derived = prdSchedule({
    name: 'Bill',
    fields: [
      { name: 'name', type: 'text' },
      { name: 'date', type: 'date' },
      { name: 'amount', type: 'currency' },
      { name: 'paid', type: 'boolean' },
    ],
  });
  // No `completion`, even though a boolean column is right there: `CompletionToggle` is
  // dead without a `setAction`/`clearAction`, and this stage authors no domain commands to
  // name. Asserted rather than merely omitted, so a later "helpful" addition of a
  // command-less `completion` fails here instead of shipping a control that never draws.
  assert.deepEqual(derived, { dateField: 'date', amountField: 'amount' });

  // Twelve entries on one day, so the specified per-day cap is observable rather than
  // assumed: `maxItemsPerDay ?? 6` must show six of them.
  const h = harness(), day = `${new Date().toISOString().slice(0, 7)}-09`;
  h.query('items', Array.from({ length: 12 }, (_, index) => (
    { id: `b${index}`, name: `Bill ${index}`, date: day, amount: 100 + index, paid: false, version: 1 }
  )));
  const tree = h.render('temporal-calendar-view', 'TemporalCalendarView', {
    view: { id: 'calendar', title: '计划账单日历', entities: ['items'], schedule: derived },
  });

  const cell = one(tree, node => node.props['data-date'] === day);
  const shown = nodes([cell], node => node.props['data-calendar-record'] !== undefined);
  assert.equal(shown.length, 6, 'the derived schedule must reach `maxItemsPerDay ?? 6`');
  // `amountField` is read straight into the cell, so a missing derivation would leave every
  // entry a bare name.
  assert.ok(nodes([cell], node => /tabular-nums/u.test(node.props.className ?? '')).length > 0,
    'amountField came from the derived schedule, so the cell must render an amount');
});

for (const surface of ['after-create', 'temporal']) {
  test(`${surface}: save failure preserves draft; success closes and undo restores only changed fields at the saved version`, needsRuntime, async () => {
    const { h, row } = calendar();
    let closed = 0;
    const props = { entity: 'items', id: row.id, onClose: () => closed++ };
    const render = surface === 'after-create'
      ? () => h.render('after-create-form', 'AfterCreateForm', props)
      : () => h.render('temporal-calendar-view', 'TemporalCalendarView', { view });
    if (surface === 'after-create') h.query('items', row);
    else {
      // 日视图上现在有两个 update 控件:日格片自己的,和议程行里 `record-agenda.tsx` 画的
      // 那个(日视图传了 `onEdit`,`onRemove` 仍是 `null` —— 所以 delete 那条判据只数到一个)。
      // 两个都调 `setEditing(row)` 开同一个编辑器,所以这里按片上那个,并顺带钉住「两条路
      // 通向同一个表单」:议程行那个被接错到别的记录上,是 `one()` 数不出来的。
      const edits = nodes(h.openDay(), node => node.type === 'action' && node.props.action === 'update');
      assert.equal(edits.length, 2, 'the day view offers edit from the chip and from the agenda row');
      edits[0].props.onAction();
      const fromChip = one(h.render('temporal-calendar-view', 'TemporalCalendarView', { view }),
        node => node.type === 'record-form' && node.props.mode === 'update').props.values;
      edits[1].props.onAction();
      const fromRow = one(h.render('temporal-calendar-view', 'TemporalCalendarView', { view }),
        node => node.type === 'record-form' && node.props.mode === 'update').props.values;
      assert.deepEqual(fromRow, fromChip, 'the agenda row edits a different record than the chip it sits under');
      edits[0].props.onAction();
    }
    const form = tree => one(tree, node => node.type === 'record-form' && node.props.mode === 'update');
    form(render()).props.onChange('amount', 250);
    h.failUpdate = true;
    await assert.rejects(form(render()).props.onSubmit(), /offline save/);
    assert.equal(closed, 0);
    assert.equal(form(render()).props.open, true);
    assert.equal(form(render()).props.values.amount, 250);
    assert.equal(h.notifications.filter(item => item.kind === 'success').length, 0);
    h.failUpdate = false;
    await form(render()).props.onSubmit();
    await flush();
    if (surface === 'after-create') assert.equal(closed, 1);
    else assert.equal(form(render()).props.open, false);
    const saved = h.notifications.find(item => item.kind === 'success');
    assert.equal(saved?.action?.label, 'Undo', 'successful edit must offer undo');
    saved.action.onClick();
    await flush();
    const undo = h.calls.update.at(-1);
    assert.deepEqual(undo.values, { amount: 100 });
    assert.equal(undo.record.version, 2);
    assert.equal(row.amount, 100);
  });
}

// 日历面上同一条记录有**两个**删除入口,而这是对的:议程列表里一行一个,点开某一天之后
// 日详情弹窗里再一个 —— 两个不同的面,弹窗打开时议程在它后面。下面两条断言写在两者共存
// 之前,用 `one()` 要求全树唯一,于是一直红着;而它们门在 `NOCODE_TSX_RUNTIME` 上,仓库形态
// 下是 skip,红了很久没人看见(一次打包把 163 条未验证的行为断言真跑了一遍才浮出来)。
//
// 实测两个删除都合规:`text-destructive`、无 `text-red-600`、带 `focus-visible:ring-ring/50`。
// 所以修的是断言的取法,不是产品:第一条要的是「点开的那一天里的那个删除」,第二条本来就
// 该问「每一个删除都合规吗」——按名字读它就是复数。
const dayDialogRow = tree => one(tree, node => node.props['data-record-id'] === 'a'
  && nodes([node], child => child.props['data-record-detail-target'] === 'a').length === 1);

test('calendar deletion confirms once; repeated failure retries only the same deletion', needsRuntime, async () => {
  const { h } = calendar();
  const remove = one([dayDialogRow(h.openDay())],
    node => node.type === 'action' && node.props.action === 'delete');
  h.confirmed = false;
  await remove.props.onAction();
  assert.equal(h.calls.remove.length, 0);
  assert.equal(h.notifications.length, 0);
  h.confirmed = true;
  h.removeFailures = 2;
  await remove.props.onAction();
  await flush();
  const confirmations = h.calls.confirm.length;
  assert.deepEqual(h.calls.remove, ['a']);
  for (let attempt = 0; attempt < 2; attempt++) {
    const error = h.notifications.at(-1);
    assert.equal(error.action.label, 'Try again');
    error.action.onClick();
    await flush();
    assert.equal(h.calls.confirm.length, confirmations, 'retry must not reopen confirmation');
  }
  assert.deepEqual(h.calls.remove, ['a', 'a', 'a']);
});

for (const owner of ['items', 'transactions']) {
  test(`calendar ${owner} failure hides misleading zero totals and retries the failed query`, needsRuntime, () => {
    const { h } = calendar();
    const activity = h.query('transactions', []);
    const broken = h.queries.get(owner); broken.isError = true;
    const props = { view: { ...view, schedule: { ...view.schedule, transactions: { entity: 'transactions', dateField: 'date', amountField: 'amount' } } } };
    const tree = h.render('temporal-calendar-view', 'TemporalCalendarView', props);
    failure(tree);
    assert.equal(nodes(tree, node => node.props.role === 'grid' || node.props['data-empty-state'] !== undefined).length, 0);
    retry(tree);
    assert.equal(broken.retries, 1);
    assert.equal((owner === 'items' ? activity : h.queries.get('items')).retries, 0);
    assert.equal(nodes(h.render('temporal-calendar-view', 'TemporalCalendarView', props), node => node.props.role === 'grid').length, 1);
  });
}

test('calendar day/detail/edit/delete controls carry semantic focus and destructive color', needsRuntime, () => {
  const { h } = calendar();
  const tree = h.openDay();
  nodes(tree, node => ['button', 'action'].includes(node.type)).forEach(assertFocus);
  const removes = nodes(tree, node => node.type === 'action' && node.props.action === 'delete');
  assert.ok(removes.length > 0, '这个面上一个删除入口都没有');
  for (const remove of removes) {
    assert.match(remove.props.className, /text-destructive/);
    assert.doesNotMatch(remove.props.className, /text-red-600/);
  }
});

// 这个组件是从一个家庭记账的 pack 长出来的,而 `CalendarView` 是所有产品的日历。钱那一维
// 曾经是无条件的:标题写「计划账单」,格子里每条记录后面吊一个 `money(undefined)` —— ¥0.00,
// 抽屉里再印一遍「交易 (0)」「按类别比较:预期 / 实际」「合计预期 / 实际: ¥0.00 / ¥0.00」。
//
// 实测一份纹身预约交付:纹身师点开 9 月 11 日,读到的是「查看计划账单、实际交易与分类对比 ·
// APP-0001 · ¥0.00 · 交易 (0)」,而这个产品的契约里一个货币列都没有。静态门全绿 —— 金额是
// `Number(undefined ?? 0)`,永远算得出来,只是它断言的那件事(这天花了 0 元)在这个产品里
// 根本不成立。一个恒真的数字比没有数字更坏:读的人会把它当成算过的结果。
//
// 判据只读渲染树:声明了 `amountField` 的日历和从前逐字符相同,没声明的那一张不出现任何货币
// 与对账文案。两条一起断言 —— 只测后者的话,把钱整段删掉也是绿的。
const scheduleOnly = { id: 'calendar', title: 'Schedule', entities: ['items'], schedule: { dateField: 'date' } };
function calendarWithout(viewSpec) {
  const h = harness(), date = new Date().toISOString().slice(0, 7) + '-03';
  h.query('items', [{ id: 'a', name: 'APP-0001', date, version: 1 }]);
  const tree = h.render('temporal-calendar-view', 'TemporalCalendarView', { view: viewSpec });
  one(tree, node => node.props['data-date'] === date).props.onClick();
  return h.render('temporal-calendar-view', 'TemporalCalendarView', { view: viewSpec });
}
const textOf = tree => nodes(tree, () => true)
  .flatMap(node => (Array.isArray(node.props?.children) ? node.props.children : [node.props?.children]))
  .filter(child => typeof child === 'string' || typeof child === 'number')
  .join(' ');

test('a calendar declaring no amountField prints no money and no reconciliation copy', needsRuntime, () => {
  const tree = calendarWithout(scheduleOnly);
  const text = textOf(tree);
  assert.doesNotMatch(text, /[¥$€£]|\bUSD\b|\bCNY\b/u,
    '没有 amountField 的日历不该出现任何货币金额 —— ¥0.00 是一句恒真的假话');
  assert.doesNotMatch(text, /账单|交易|预期|实际/u,
    '没有声明钱的产品不该读到记账语汇:这是一张日程表,不是一页账本');
  assert.equal(nodes(tree, node => node.props['data-category-comparison'] !== undefined).length, 0,
    '分类对比是 amountField 的一部分,没有金额就没有可比的东西');
  // 记录本身还在:关掉的是钱那一维,不是这张日历。
  assert.ok(nodes(tree, node => node.props['data-record-id'] === 'a').length > 0,
    '这一天的记录仍旧要画出来');
});

test('a calendar declaring an amountField still prints its money exactly as before', needsRuntime, () => {
  const tree = calendarWithout(view);
  assert.ok(nodes(tree, node => /tabular-nums/u.test(node.props.className ?? '')).length > 0,
    '声明了 amountField 的日历必须照旧在格子里印金额');
  assert.match(textOf(tree), /账单|Scheduled/u,
    '声明了钱的产品保留原有的账单文案');
});
