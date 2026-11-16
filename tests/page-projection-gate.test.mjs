// The three browser-QA categories that a measured 85-minute run discovered 49 minutes
// in, on all twelve of its pages, from a pass over an app that had already typechecked
// and built. Each case below is one of that run's own failure strings.
import assert from 'node:assert/strict';
import test from 'node:test';

const { pageProjectionProblems, headersIn, fieldNameTokensIn } = await import(
  '../packages/forge/scripts/page-projection.mjs'
);

const MONTHLY_EXPENSE = {
  name: 'MonthlyExpense',
  label: '月度费用',
  fields: [
    { name: 'month', label: '月份', type: 'text' },
    { name: 'headcount', label: '在职人数', type: 'number' },
    { name: 'beverageTotal', label: '饮料总价', type: 'number' },
    { name: 'grandTotal', label: '总计', type: 'number' },
    { name: 'perCapita', label: '总人均', type: 'number' },
    { name: 'createdAt', label: '创建时间', type: 'createdTime' },
  ],
};

function view(overrides = {}) {
  return {
    id: 'monthlyexpense-list',
    type: 'EntityList',
    entity: 'MonthlyExpense',
    __projectedColumns: ['month', 'grandTotal'],
    __requiresUpdateForm: false,
    __hasCreate: false,
    __mutationFields: [],
    ...overrides,
  };
}

function run(source, overrides = {}) {
  return pageProjectionProblems({
    view: view(overrides),
    entity: MONTHLY_EXPENSE,
    form: null,
    // Page-shaped. Every `EntityList` owes a `data-empty-state` region and these fixtures
    // are fragments, each about one other check; appended rather than prepended so the
    // line numbers the header cases assert on do not move. The rule has its own test at
    // the end of this file.
    source: `${source}\n<div data-empty-state>暂无记录</div>`,
    file: 'client/src/pages/views/monthlyexpense-list.tsx',
  });
}

test('a header whose label matches no declared column is the pass\'s "unexpected visible fields"', () => {
  // The run's own page: it rendered every field of the entity, and the View declared two.
  const problems = run(`
    <tr><TH>月份</TH><TH>在职人数</TH><TH>饮料总价</TH><TH>总计</TH></tr>
  `);
  const unexpected = problems.filter(problem => problem.check === 'unexpected visible fields');
  assert.equal(unexpected.length, 2, '在职人数 and 饮料总价 are not declared columns');
  assert.match(unexpected[0].problem, /在职人数/u);
  assert.ok(unexpected[0].line > 0, 'a header problem carries the line it is on');
});

test('the declared columns themselves pass, by name or by label', () => {
  assert.deepEqual(run('<tr><TH>月份</TH><TH>总计</TH></tr>'), []);
  assert.deepEqual(run('<tr><TH data-column="month">x</TH><TH data-column="grandTotal">y</TH></tr>'), []);
});

test('a label containing the declared one still matches, as it does in the browser', () => {
  assert.deepEqual(run('<tr><TH>月份</TH><TH>总计 (元)</TH></tr>'), []);
});

test('row-number and action headings are chrome, not business fields', () => {
  assert.deepEqual(run('<tr><TH>序号</TH><TH>月份</TH><TH>总计</TH><TH>操作</TH></tr>'), []);
  assert.deepEqual(
    run('<tr><TH>月份</TH><TH>总计</TH><TH data-column-role="actions">随便写</TH></tr>'),
    [],
  );
});

test('a computed header is unreadable, and reports nothing rather than guessing', () => {
  // Every check here is one-directional on purpose: a page that builds its columns at
  // runtime is checked by the browser pass, as before.
  assert.deepEqual(run('{cols.map(c => <TH key={c.name}>{c.label}</TH>)}'), []);
});

test('a declared column the file never mentions is the pass\'s "did not render declared field"', () => {
  const problems = run('<tr><TH>月份</TH></tr>');
  const missing = problems.filter(problem => problem.check === 'did not render declared field');
  assert.equal(missing.length, 1);
  assert.match(missing[0].problem, /grandTotal|总计/u);
});

test('only an EntityList is held to an exact projection', () => {
  assert.deepEqual(run('<tr><TH>在职人数</TH></tr>', { type: 'DashboardView' }), []);
});

test('an update field absent from the whole file is "missing update fields"', () => {
  // The run's string: `monthlyexpense-list:missing update fields:month,beverageTotal,…`
  const problems = run(
    "const FORM_FIELDS = [{ name: 'month', label: '月份' }];",
    {
      __projectedColumns: [],
      __requiresUpdateForm: true,
      __mutationFields: ['month', 'headcount', 'grandTotal'],
    },
  );
  const missing = problems.filter(problem => problem.check === 'missing update fields');
  assert.equal(missing.length, 1);
  assert.match(missing[0].problem, /headcount/u);
  assert.doesNotMatch(missing[0].problem, /month,/u, 'month is present and is not reported');
});

test('a form whose fields come from the contract is not read as an empty form', () => {
  assert.deepEqual(
    run('<EntityForm fields={entityFields(MonthlyExpense)} />', {
      __projectedColumns: [],
      __requiresUpdateForm: true,
      __mutationFields: ['month', 'headcount'],
    }),
    [],
  );
  assert.deepEqual(
    run('<EntityForm fields={FORM_FIELDS} />', {
      __projectedColumns: [],
      __requiresUpdateForm: true,
      __mutationFields: ['month', 'headcount'],
    }),
    [],
  );
});

test('a create action with no clickable entry is "missing create entry"', () => {
  const problems = run('<div>只是一个表格</div>', { __projectedColumns: [], __hasCreate: true });
  assert.equal(problems.length, 1);
  assert.equal(problems[0].check, 'missing create entry');

  for (const authored of [
    '<Button data-business-action="create">x</Button>',
    '<Dialog><DialogContent><EntityForm data-view="EntityForm" mode="create" /></DialogContent></Dialog>',
    '<Button>新建合同</Button>',
  ]) {
    assert.deepEqual(
      run(authored, { __projectedColumns: [], __hasCreate: true }),
      [],
      `${authored} is an entry the pass can find`,
    );
  }
});

test('a create form rendered inside a list page is reported before the browser opens', () => {
  // A create-mode form *is* an entry the pass can find, and on a list View it is also
  // the placement that keeps getting reported: 新建要弹出组件，非得给我塞到当前页面里.
  // The form appears where the records are and pushes them down the page.
  const inline = run('<EntityForm data-view="EntityForm" mode="create" />', {
    __projectedColumns: [], __hasCreate: true,
  });
  assert.deepEqual(inline.map(problem => problem.check), ['create form not in an overlay']);
  assert.match(inline[0].problem, /Dialog`\/`DialogContent`/u);

  // An overlay anywhere in the file is enough to stay quiet here: this gate reports an
  // absence, and a page that opens a Dialog and puts the form outside it belongs to the
  // browser pass, which reads the form's own ancestors.
  assert.deepEqual(
    run('<Sheet><SheetContent><EntityForm data-view="EntityForm" data-mode="create" /></SheetContent></Sheet>', {
      __projectedColumns: [], __hasCreate: true,
    }),
    [],
  );

  // A View that is not a list has nothing to cover, and keeps its form on the route.
  assert.deepEqual(
    run('<EntityForm data-view="EntityForm" mode="create" />', {
      type: 'EntityForm', __projectedColumns: [], __hasCreate: true,
    }),
    [],
  );
});

test('a commented-out header is not a header', () => {
  assert.deepEqual(run('// <TH>在职人数</TH>\n<tr><TH>月份</TH><TH>总计</TH></tr>'), []);
});

test('the two source readers see the literal forms and nothing else', () => {
  assert.deepEqual(
    headersIn('<TH data-column="a">A</TH><th>B</th>').map(header => header.field ?? header.label),
    ['a', 'B'],
  );
  assert.deepEqual(
    [...fieldNameTokensIn("{ name: 'month' } data-qa-field=\"headcount\" fieldProps('grandTotal')")].sort(),
    ['grandTotal', 'headcount', 'month'],
  );
});

// The screen a new product shows most and designs least. `forge fixtures` seeds a few
// records, every page is built against those, and the first filter that matches nothing
// renders a table head over white space. The collector reads `[data-empty-state]` only to
// fingerprint a result, so a product that never had an empty list was never asked for one.
test('a list that renders no empty state is reported before the browser opens', () => {
  const problems = pageProjectionProblems({
    view: view(),
    entity: MONTHLY_EXPENSE,
    form: null,
    source: '<tr><TH>月份</TH><TH>总计</TH></tr>',
    file: 'client/src/pages/views/monthlyexpense-list.tsx',
  });
  assert.deepEqual(problems.map(problem => problem.check), ['missing empty state']);
  assert.match(problems[0].problem, /draw it rather than typing it/u);

  // Only a list owes one, and the marker is the whole test — what is inside it is a
  // judgement this file cannot make.
  assert.deepEqual(
    pageProjectionProblems({
      view: view({ type: 'EntityDetail' }),
      entity: MONTHLY_EXPENSE,
      form: null,
      source: '<dl><dt>月份</dt><dd>2025-09</dd></dl>',
      file: 'client/src/pages/views/monthlyexpense-detail.tsx',
    }),
    [],
  );
});
