import assert from 'node:assert/strict';
import test from 'node:test';
import { accountActorActive, resolveAccountSignIn } from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts';
const entity = { name: 'Operator', primaryField: 'name', fields: [
  { name: 'email', sourceType: 'email' }, { name: 'password', sourceType: 'text' }, { name: 'level', sourceType: 'text' },
] };
const plan = { entities: [entity], policies: ['manager','assistant'].map(id => ({
  kind: 'role', id, definition: { subject: { entity: 'Operator', roleField: 'level' } },
})) };
const row = { id: 'o1', email: 'operator@example.test', password: 'test-only', level: 'assistant' };
test('shared account entities resolve the declared role discriminator, never the first role', () => {
  assert.equal(resolveAccountSignIn(plan, row.email, row.password, () => [row])?.role, 'assistant');
});
test('invalid role values fail closed', () => {
  assert.equal(resolveAccountSignIn(plan, row.email, row.password, () => [{ ...row, level: 'unknown' }]), null);
});
test('role changes invalidate previously issued identities', () => {
  assert.equal(accountActorActive(plan, { role: 'manager', subjectId: 'o1', subjectEntity: 'Operator' }, () => [row]), false);
  assert.equal(accountActorActive(plan, { role: 'assistant', subjectId: 'o1', subjectEntity: 'Operator' }, () => [row]), true);
});

test('evaluation identities bind matching persisted accounts and their active state', async () => {
  const { evaluationAccountActor } = await import('../../shared/ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts');
  const account = { identifier: row.email, role: 'assistant' };
  const actor = evaluationAccountActor(plan, account, () => [row]);
  assert.equal(actor?.subjectId, row.id);
  assert.equal(actor?.role, 'assistant');
  assert.equal(evaluationAccountActor(plan, { ...account, role: 'manager' }, () => [row]), null);
  const inactivePlan = { ...plan, entities: [{...entity, stateField:'status'}] };
  assert.equal(evaluationAccountActor(inactivePlan, account, () => [{...row,status:'不活跃'}]), null);
});
