import assert from 'node:assert/strict';
import test from 'node:test';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';
import { buildDemoFixtures } from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/demo-fixtures.ts';
import { accountActorActive, evaluationAccountActor } from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts';

const subject = { entity: 'Member', id: 'initial-member-1' };
const account = { identifier: 'reviewer@example.test', role: 'member', subject };
const contract = {
  audience: 'tob',
  app: {
    id: 'explicit-test-account',
    entities: [{ name: 'Member', label: 'Member', primaryField: 'name', stateField: 'status', fields: [
      { name: 'name', type: 'text' }, { name: 'email', type: 'email' },
      { name: 'phone', type: 'phone' }, { name: 'secret', type: 'text', sensitive: true },
      { name: 'status', type: 'status', options: ['active', 'inactive'] },
    ] }],
    roles: { defaultRole: 'member', roles: { member: { subject: { entity: 'Member' }, access: '*' } } },
    evalAccess: { passcode: 'test-only', accounts: [account] },
  },
};

test('explicit evaluation subject survives compilation without exposing private seed fields', () => {
  const plan = compileDomainPlan(contract);
  assert.deepEqual(plan.evalAccess.accounts[0].subject, subject);
  const fixtures = buildDemoFixtures(plan, undefined, { entities: [{ entity: 'Member', mode: 'initial-data', records: [
    { name: 'Synthetic A', email: account.identifier, phone: '123', secret: 'private', status: 'active' },
  ] }] });
  const row = { ...fixtures[0].data, id: fixtures[0].id };
  // 登录标识那一列现在**要**入库：`demo-fixtures.ts` 给剥离规则开了唯一一个例外。
  // 否则「按类型找登录标识（email 优先）」与「无条件剥掉 email/phone」是个死结 ——
  // 交付说明印给评审照着输的那个账号，库里根本没有这一行。例外只开给登录标识本身，
  // 同一行上的第二个联系渠道照旧剥掉，见 no-code 侧
  // `tests/seeder-workflow-coherence.test.mjs:241` 的同名判据。
  assert.equal(row.email, account.identifier);
  assert.equal(row.phone, undefined);
  assert.equal(row.secret, undefined);
  assert.equal(evaluationAccountActor(plan, plan.evalAccess.accounts[0], () => [row])?.subjectId, row.id);
});

test('explicit missing, disabled or wrong-entity subjects fail closed', () => {
  const plan = compileDomainPlan(contract);
  const row = { id: subject.id, name: 'Synthetic A', status: 'active' };
  assert.equal(evaluationAccountActor(plan, account, () => []) , null);
  assert.equal(evaluationAccountActor(plan, account, () => [{ ...row, status: 'inactive' }]), null);
  assert.equal(evaluationAccountActor(plan, { ...account, subject: { ...subject, entity: 'Other' } }, () => [row]), null);
  const actor = evaluationAccountActor(plan, account, () => [row]);
  assert.equal(actor?.subjectId, row.id);
  assert.equal(accountActorActive(plan, actor, () => [{ ...row, status: 'inactive' }]), false);
  assert.equal(accountActorActive(plan, actor, () => [row]), true);
});

test('different evaluation accounts retain separate subjects', () => {
  const plan = compileDomainPlan(contract);
  const rows = [{ id: subject.id, status: 'active' }, { id: 'initial-member-2', status: 'active' }];
  const second = { ...account, identifier: 'second@example.test', subject: { ...subject, id: rows[1].id } };
  assert.notEqual(evaluationAccountActor(plan, account, () => rows)?.subjectId,
    evaluationAccountActor(plan, second, () => rows)?.subjectId);
});

test('compiler refuses malformed or mismatched account subjects', () => {
  for (const invalid of [{ entity: 'Other', id: 'x' }, { entity: 'Member', id: '' }]) {
    assert.throws(() => compileDomainPlan({ ...contract, app: { ...contract.app,
      evalAccess: { passcode: 'test-only', accounts: [{ ...account, subject: invalid }] },
    } }), /EVAL_SUBJECT_INVALID/u);
  }
});

// `subject.id` 也可以是标识串(实体 `primaryField` 的值)—— 载荷作者在 derive 时手里只有种子
// 里的名字,行 id 是播种时才生成的。只认行 id 时这条绑定编译得过、门全绿、登录 401。
test('an evaluation subject named by its primaryField value binds when the name is unique', () => {
  const byName = { entity: 'Member', id: 'Maria Schneider' };
  const plan = compileDomainPlan({ ...contract, app: { ...contract.app,
    evalAccess: { passcode: 'test-only', accounts: [{ ...account, subject: byName }] } } });
  const rows = [
    { id: 'row-1', name: 'Maria Schneider', status: 'active' },
    { id: 'row-2', name: 'Peter Müller', status: 'active' },
  ];
  assert.equal(evaluationAccountActor(plan, plan.evalAccess.accounts[0], () => rows)?.subjectId, 'row-1');
  // 两位同名:名字决定不了登录成谁,照旧不可用。
  const twins = [...rows, { id: 'row-3', name: 'Maria Schneider', status: 'active' }];
  assert.equal(evaluationAccountActor(plan, plan.evalAccess.accounts[0], () => twins), null);
  // 行 id 仍然优先。
  assert.equal(evaluationAccountActor(plan, { ...account, subject: { entity: 'Member', id: 'row-2' } }, () => twins)?.subjectId, 'row-2');
});
