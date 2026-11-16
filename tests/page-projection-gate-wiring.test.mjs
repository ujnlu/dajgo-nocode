// The gate runs inside `forge verify`, where an exception is not a failed check — it
// takes the whole command down before the browser pass it exists to save. So: it reads
// a real app-shaped directory, and every absent input is a `skip` rather than a throw.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const { pageProjectionGate } = await import('../packages/forge/scripts/page-projection.mjs');

const CONTRACT = {
  app: {
    entities: [{
      name: 'Contract',
      label: '合同',
      primaryField: 'title',
      fields: [
        { name: 'title', label: '合同名称', type: 'text' },
        { name: 'amount', label: '金额', type: 'number' },
        { name: 'createdAt', label: '创建时间', type: 'createdTime' },
      ],
    }],
    views: [{
      id: 'contract-list',
      type: 'EntityList',
      entity: 'Contract',
      columns: ['title'],
      actions: ['create', 'update'],
    }],
    navigation: [{ view: 'contract-list', label: '合同' }],
    roles: { defaultRole: 'staff', roles: { staff: { entities: { Contract: { read: true } } } } },
  },
};

async function appWith(page) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-projection-'));
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await mkdir(path.join(root, 'client/src/pages/views'), { recursive: true });
  await writeFile(
    path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify(CONTRACT),
  );
  if (page !== null) {
    await writeFile(path.join(root, 'client/src/pages/views/contract-list.tsx'), page);
  }
  return root;
}

test('an empty directory skips instead of throwing', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-projection-empty-'));
  try {
    const result = await pageProjectionGate(root);
    assert.equal(result.gate, 'projection');
    assert.equal(result.status, 'skip');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a scaffolded app whose pages are still stubs skips', async () => {
  const root = await appWith('<div data-forge-placeholder="contract-list" />');
  try {
    assert.equal((await pageProjectionGate(root)).status, 'skip');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a page that satisfies the contract passes', async () => {
  const root = await appWith(`
    import { ViewRoot } from '@/business';
    const FORM_FIELDS = [
      { name: 'title', label: '合同名称' },
      { name: 'amount', label: '金额' },
    ];
    export default function ContractList() {
      return (
        <ViewRoot viewId="contract-list">
          <button data-business-action="create">新建合同</button>
          <table><thead><tr>
            <TH>合同名称</TH>
            <TH data-column-role="actions">操作</TH>
          </tr></thead></table>
          <div data-empty-state>还没有合同，从新建合同开始。</div>
        </ViewRoot>
      );
    }
  `);
  try {
    const result = await pageProjectionGate(root);
    assert.equal(result.status, 'pass', JSON.stringify(result.problems ?? []));
    assert.equal(result.checked, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the run\'s own defects are reported from the file, with no browser', async () => {
  // A column the View does not declare, a form missing a declared field, and no create
  // control: the three categories, on one page.
  const root = await appWith(`
    export default function ContractList() {
      return (
        <table><thead><tr><TH>合同名称</TH><TH>金额</TH></tr></thead></table>
      );
    }
  `);
  try {
    const result = await pageProjectionGate(root);
    assert.equal(result.status, 'fail');
    const checks = new Set(result.problems.map(problem => problem.check));
    assert.ok(checks.has('unexpected visible fields'), '金额 is not a declared column');
    // This View declares create and update, which project the identical field set; the
    // gate names it once, under create.
    assert.ok(checks.has('missing create fields'), 'the create form projects title and amount');
    assert.ok(checks.has('missing create entry'), 'the View declares create');
    assert.ok(result.decide.length > 0, 'a failing gate says what to change');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a View nothing routes to is not held to the pass\'s expectations', async () => {
  const root = await appWith('<table><thead><tr><TH>金额</TH></tr></thead></table>');
  try {
    const unrouted = JSON.parse(JSON.stringify(CONTRACT));
    unrouted.app.navigation = [{ view: 'somewhere-else' }];
    await writeFile(
      path.join(root, 'industry/final-app-definition.json'),
      JSON.stringify(unrouted),
    );
    assert.equal((await pageProjectionGate(root)).status, 'skip');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
