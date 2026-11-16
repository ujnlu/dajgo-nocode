import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDomainModule } from './domain-modules.mjs';

// `contract-runtime` resolves a rule's `set` values through `workflow-values`, so it is no
// longer a module a bare `import` of the `.ts` file can reach — see `domain-modules.mjs`.
const {
  applyCreatePolicyValues, visibleViewIdsForActor,
} = await loadDomainModule('contract-runtime');

// A rule condition's right-hand side used to be a literal and nothing else, so
// `record.tenant == user.tenantId` compared the row's tenant against the *string*
// `"user.tenantId"` and never matched anything.
//
// That is not an edge case. 1,059 of the 1,416 rule conditions in the 416 shipped packs are
// written that way -- so every `assignment` stamp they carry never fired, and every
// `visibility` grant beside them granted nothing, in every product built from those packs.
// A delivered fitness console wrote `record.email == user.email` and shipped a client that
// read every other client's record.
//
// Both groups that reach this evaluator are additive: `applyCreatePolicyValues` stamps
// fields onto a new record and `visibleViewIdsForActor` adds views to what a role may open.
// The read path answers from the role's own grant in `repository.ts` and never consults a
// rule, so nothing here can take access away -- a condition that starts matching grants
// what the contract already said it granted.
const actor = { id: 'u-1', role: 'operator', tenantId: 't-9' };
const rule = (group, definition) => ({ kind: 'rule', group, id: `${group}.x`, definition });

test('an actor reference on the right of a condition is resolved, not compared as text', () => {
  const policies = [rule('assignment', {
    type: 'assignment',
    entity: 'Task',
    roles: ['operator'],
    condition: 'record.tenant == user.tenantId',
    effect: { set: { owner: '$user.id' } },
  })];
  const stamped = applyCreatePolicyValues(policies, 'Task', { tenant: 't-9' }, actor);
  assert.equal(stamped.owner, 'u-1', 'the assignment the contract declares still never fires');

  // And it stays false when the row genuinely belongs to another tenant -- the fix must
  // make the condition *work*, not make it vacuous.
  const other = applyCreatePolicyValues(policies, 'Task', { tenant: 't-other' }, actor);
  assert.equal(other.owner, undefined, 'the condition now matches every row');
});

test('the same reference works for a visibility grant', () => {
  const policies = [rule('visibility', {
    type: 'visibility',
    roles: ['operator'],
    condition: 'user.tenantId == record.tenant',
    effect: { view: 'ops-console', visible: true },
  })];
  // `record` is empty for a visibility rule, so a reference into it is undefined and the
  // clause is false -- which is the honest answer, not a crash.
  assert.deepEqual(visibleViewIdsForActor(policies, actor), []);

  const onActor = [rule('visibility', {
    type: 'visibility',
    roles: ['operator'],
    condition: 'user.role == "operator"',
    effect: { view: 'ops-console', visible: true },
  })];
  assert.deepEqual(visibleViewIdsForActor(onActor, actor), ['ops-console']);
});

// A quoted or bare literal on the right keeps the behaviour it had: `status == "已确认"` is
// the ordinary case and must not start being read as a field reference.
test('a literal on the right is still a literal', () => {
  const policies = condition => [rule('assignment', {
    type: 'assignment', entity: 'Task', roles: ['operator'], condition,
    effect: { set: { owner: '$user.id' } },
  })];
  assert.equal(
    applyCreatePolicyValues(policies('record.status == "已确认"'), 'Task', { status: '已确认' }, actor).owner,
    'u-1',
  );
  assert.equal(
    applyCreatePolicyValues(policies('record.status == 已确认'), 'Task', { status: '已确认' }, actor).owner,
    'u-1',
  );
  // A dotted word that names neither side is not a reference and stays a literal.
  assert.equal(
    applyCreatePolicyValues(policies('record.kind == other.thing'), 'Task', { kind: 'other.thing' }, actor).owner,
    'u-1',
  );
});
