// A derived domain shipped list Views with no `columns`. That is not "no opinion" to
// the browser pass — it turns on an exact field projection for every `EntityList`, so
// an empty declared set makes every rendered column unexpected and no page satisfies
// it. A measured run met it, diagnosed it correctly, and then hand-edited
// `industry/final-app-definition.json`, which desynchronised the compiled domain
// signature and cost five more browser passes at four minutes each.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { deriveDomain } = await import('../packages/forge/scripts/derive-domain.mjs');
const { listViewsWithoutColumns } = await import('../packages/forge/scripts/contract-defects.mjs');

// `derive` writes the pack it authored; the Views it wrote are read back from there.
async function derivedViews(payload) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-derive-'));
  try {
    const authored = await deriveDomain(root, payload, { prompt: '行政运营' });
    const definition = JSON.parse(
      await readFile(path.join(authored.packDir, 'app-definition.json'), 'utf8'),
    );
    return (definition.app ?? definition).views ?? [];
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const PAYLOAD = {
  name: '企业行政运营管理系统',
  audience: 'tob',
  entities: [
    {
      name: 'MonthlyExpense',
      label: '月度费用',
      primaryField: 'month',
      fields: [
        { name: 'headcount', label: '在职人数', type: 'number' },
        { name: 'month', label: '月份', type: 'text' },
        { name: 'grandTotal', label: '总计', type: 'number' },
        { name: 'note', label: '备注', type: 'richText' },
        { name: 'createdAt', label: '创建时间', type: 'createdTime' },
      ],
    },
    {
      name: 'Employee',
      label: '员工',
      primaryField: 'name',
      fields: [
        { name: 'name', label: '姓名', type: 'text' },
        { name: 'department', label: '部门', type: 'text' },
      ],
    },
  ],
};

test('every shipped pack already declares columns, so this is the derive path only', () => {
  // The claim the fix rests on. If a pack ever ships a column-less list, the gate below
  // starts blocking real products and this test says so first.
  const root = 'packages/shared/IndustryPacks';
  let lists = 0;
  const offenders = [];
  const walk = directory => {
    for (const entry of readdirSync(directory)) {
      const full = path.join(directory, entry);
      if (statSync(full).isDirectory()) { walk(full); continue; }
      if (entry !== 'app-definition.json') continue;
      let definition;
      try { definition = JSON.parse(readFileSync(full, 'utf8')); } catch { continue; }
      for (const view of (definition.app ?? definition).views ?? []) {
        if (view?.type !== 'EntityList') continue;
        lists += 1;
        const columns = Array.isArray(view.columns) ? view.columns : view.config?.columns ?? [];
        if (columns.length === 0) offenders.push(`${path.relative(root, path.dirname(full))}:${view.id}`);
      }
    }
  };
  walk(root);
  assert.ok(lists > 500, `only ${lists} list views scanned`);
  assert.deepEqual(offenders, []);
});

test('a derived domain synthesizes columns for the lists it invents', async () => {
  const views = await derivedViews(PAYLOAD);
  assert.ok(views.length >= 2, `expected synthesized views, got ${views.length}`);
  for (const view of views) {
    if (view.type !== 'EntityList') continue;
    assert.ok(Array.isArray(view.columns) && view.columns.length > 0, `${view.id} declares columns`);
  }
});

test('the identity field leads, and what a list cannot show is left out', async () => {
  const views = await derivedViews(PAYLOAD);
  const expense = views.find(view => view.entity === 'MonthlyExpense');
  assert.equal(expense.columns[0], 'month', 'primaryField leads, wherever it sits in the entity');
  assert.ok(!expense.columns.includes('note'), 'richText has no room in a list');
  assert.ok(!expense.columns.includes('createdAt'), 'a server-owned timestamp is not a column');
  assert.deepEqual(expense.columns, ['month', 'headcount', 'grandTotal']);
});

test('columns the caller declared are never overwritten', async () => {
  const views = await derivedViews({
    ...PAYLOAD,
    views: [{
      id: 'expense-list',
      type: 'EntityList',
      entity: 'MonthlyExpense',
      columns: ['grandTotal'],
      actions: ['create'],
    }, {
      id: 'employee-list',
      type: 'EntityList',
      entity: 'Employee',
      actions: ['create'],
    }],
  });
  assert.deepEqual(views.find(view => view.id === 'expense-list').columns, ['grandTotal']);
  assert.deepEqual(views.find(view => view.id === 'employee-list').columns, ['name', 'department']);
});

test('a column-less list is named as a contract defect, not left to the page', () => {
  const contract = {
    app: {
      views: [
        { id: 'a-list', type: 'EntityList', entity: 'A' },
        { id: 'b-list', type: 'EntityList', entity: 'B', columns: ['title'] },
        { id: 'c-board', type: 'KanbanBoard', entity: 'C' },
      ],
      navigation: [{ view: 'a-list' }, { view: 'b-list' }, { view: 'c-board' }],
    },
  };
  assert.deepEqual(listViewsWithoutColumns(contract), ['a-list']);
});

test('an unrouted View is not held to it, as the browser pass never opens one', () => {
  const contract = {
    app: {
      views: [{ id: 'a-list', type: 'EntityList', entity: 'A' }],
      navigation: [{ view: 'somewhere-else' }],
    },
  };
  assert.deepEqual(listViewsWithoutColumns(contract), []);
});
