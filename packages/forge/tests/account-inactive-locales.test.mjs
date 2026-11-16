import assert from 'node:assert/strict';
import test from 'node:test';
import { accountRecordActive, accountActorActive, resolveAccountSignIn } from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts';
const entity = { name: 'Person', stateField: 'status', primaryField: 'name', fields: [
  { name: 'email', label: '邮箱', sourceType: 'email' },
  { name: 'password', label: '密码', sourceType: 'text' },
  { name: 'status', label: '状态', sourceType: 'status' },
] };
const plan = { entities: [entity], policies: [{ kind: 'role', id: 'member', definition: { subject: { entity: 'Person' } } }] };
for (const status of ['不活跃', '非活跃', '不活躍', '未激活', 'inactive']) {
  test(`inactive account ${status} cannot sign in or continue a previous session`, () => {
    const row = { id: 'p1', email: 'member@example.test', password: 'test-only', status };
    assert.equal(accountRecordActive(entity, row), false);
    assert.equal(resolveAccountSignIn(plan, row.email, row.password, () => [row]), null);
    assert.equal(accountActorActive(plan, { role: 'member', subjectId: 'p1' }, () => [row]), false);
  });
}
test('active and undeclared legacy states remain compatible', () => {
  assert.equal(accountRecordActive(entity, { status: '活跃' }), true);
  assert.equal(accountRecordActive(entity, {}), true);
});
