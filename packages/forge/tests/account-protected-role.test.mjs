import assert from 'node:assert/strict';
import test from 'node:test';
import * as accounts from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts';
const entity = { name: 'Operator', stateField: 'status', fields: [] };
const plan = { entities: [entity], policies: [{ kind: 'role', id: 'manager', definition: { subject: { entity: 'Operator', roleField: 'level', protectLastActive: true } } }] };
const current = { id: 'a', level: 'manager', status: 'active' };
const other = { id: 'b', level: 'manager', status: 'active' };
const self = { role: 'manager', subjectId: 'a', subjectEntity: 'Operator' };
const actor = { role: 'manager', subjectId: 'b', subjectEntity: 'Operator' };
const refusal = (...args) => accounts.accountMutationRefusal(...args);
test('protected-role holders cannot disable or demote themselves', () => {
  for (const next of [{ ...current, status: 'inactive' }, { ...current, level: 'assistant' }]) {
    assert.ok(refusal(plan, entity, current, next, self, () => [current, other]));
  }
});
test('last active protected role cannot be deleted or demoted, regardless of actor', () => {
  for (const next of [null, { ...current, level: 'assistant' }, { ...current, status: 'inactive' }]) {
    assert.ok(refusal(plan, entity, current, next, actor, () => [current]));
  }
});
test('other protected role can be removed when an active holder remains', () => {
  assert.equal(refusal(plan, entity, current, null, actor, () => [current, other]), null);
});
test('ordinary edits and contracts without protection remain permitted', () => {
  assert.equal(refusal(plan, entity, current, { ...current, name: 'changed' }, self, () => [current]), null);
  assert.equal(refusal({ ...plan, policies: [] }, entity, current, null, actor, () => [current]), null);
});
