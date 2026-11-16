import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadDomainModule } from './domain-modules.mjs';

const MODULE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/action-permissions.ts',
);

const plan = {
  policies: [
    { kind: 'role', id: 'editor', definition: { entities: { Task: { read: true, update: true } } } },
    { kind: 'role', id: 'reviewer', definition: { entities: { Task: { read: true, actions: ['archive'] } } } },
    { kind: 'role', id: 'manager', definition: { entities: { Task: { read: true, actions: true } } } },
    { kind: 'role', id: 'publisher', definition: { entities: { Task: { read: true, transitions: ['Published'] } } } },
    { kind: 'role', id: 'not-admin', definition: { access: true } },
    { kind: 'role', id: 'admin', definition: { access: '*' } },
  ],
  actions: [
    { id: 'archive', entity: 'Task', definition: { workflowId: 'wf-archive' }, workflows: ['wf-archive'] },
    { id: 'publish', entity: 'Task', definition: { statusField: 'state', statusValue: 'Published' }, workflows: [] },
  ],
  stateMachines: [{
    id: 'Task.state', entity: 'Task', field: 'state', states: ['Draft', 'Published'],
    transitions: [{ from: ['Draft'], to: 'Published', label: 'Publish' }],
  }],
};

test('CRUD update does not project authority to run named record commands', async () => {
  const { actionPermissionsFor } = await loadDomainModule('action-permissions');
  assert.deepEqual(
    actionPermissionsFor(plan, 'Task', { id: 'editor-1', role: 'editor' }, []),
    [],
    'the client would draw archive for an editor and the server would answer 403',
  );
  assert.deepEqual(
    actionPermissionsFor(plan, 'Task', { id: 'reviewer-1', role: 'reviewer' }, []),
    ['archive'],
  );
  // `manager` holds `actions: true` and no `transitions`, and this fixture is the reason
  // the difference matters: it declares a separate `publisher` whose whole grant is
  // `transitions: ['Published']`. `publish` moves `Draft -> Published`, so projecting it for
  // `manager` hands one role the authority the contract spent another role saying. It used
  // to read `true` here — every command — and `applyStateMove` now refuses that edge, so the
  // projection would have been advertising a 403. `archive` moves no state and is untouched.
  assert.deepEqual(
    actionPermissionsFor(plan, 'Task', { id: 'manager-1', role: 'manager' }, []),
    ['archive'],
  );
  // The same role, once the contract grants it the transition too: `true` again, because
  // nothing is excluded. A blanket grant that agrees with itself keeps its blanket answer.
  const managerWithTransitions = {
    ...plan,
    policies: plan.policies.map(policy => (policy.id === 'manager'
      ? { ...policy, definition: { entities: { Task: { read: true, actions: true, transitions: true } } } }
      : policy)),
  };
  assert.equal(
    actionPermissionsFor(managerWithTransitions, 'Task', { id: 'manager-1', role: 'manager' }, true),
    true,
  );
  assert.equal(actionPermissionsFor(plan, 'Task', { id: 'admin-1', role: 'admin' }, []), true);
  assert.deepEqual(actionPermissionsFor(plan, 'Task', { id: 'not-admin-1', role: 'not-admin' }, []), [],
    'only the wildcard spelling the action endpoint accepts may project global authority');
});

test('a direct status action keeps the transition grant the server already accepts', async () => {
  const { actionPermissionsFor } = await loadDomainModule('action-permissions');
  assert.deepEqual(
    actionPermissionsFor(plan, 'Task', { id: 'publisher-1', role: 'publisher' }, ['Published']),
    ['publish'],
  );
  // A workflow command is not implicitly granted by a transition. This matches
  // `recordActionAllowed`; it needs its own `actions` grant.
  assert.ok(!actionPermissionsFor(
    plan,
    'Task',
    { id: 'publisher-1', role: 'publisher' },
    ['Published'],
  ).includes('archive'));
});

// A transition that names its roles refuses even an actor whose grant is `true`.
// `recordTransitionAllowed` checks `allowedRoles` before it consults the grant list, and
// the actor's role is in hand in the projection too -- so this is the one narrowing the
// endpoint applies that a record-independent projection can apply as well. 27 transitions
// across 7 packs declare `allowedRoles`; on today's catalog every role holding the
// matching grant is also listed, so this changes no current verdict and stops the next
// pack that separates them from drawing a button whose only outcome is 403.
const rolesPlan = {
  policies: [
    { kind: 'role', id: 'approver', definition: { entities: { Task: { read: true, transitions: ['Published'] } } } },
    { kind: 'role', id: 'writer', definition: { entities: { Task: { read: true, transitions: ['Published'] } } } },
  ],
  actions: [
    { id: 'publish', entity: 'Task', definition: { statusField: 'state', statusValue: 'Published' }, workflows: [] },
  ],
  stateMachines: [{
    id: 'Task.state',
    entity: 'Task',
    field: 'state',
    states: ['Draft', 'Published'],
    transitions: [{ from: ['Draft'], to: 'Published', label: 'Publish', allowedRoles: ['approver'] }],
  }],
};

test('allowedRoles narrows the projection the way it narrows the endpoint', async () => {
  const { actionPermissionsFor } = await loadDomainModule('action-permissions');
  assert.deepEqual(
    actionPermissionsFor(rolesPlan, 'Task', { id: 'a-1', role: 'approver' }, ['Published']),
    ['publish'],
  );
  assert.deepEqual(
    actionPermissionsFor(rolesPlan, 'Task', { id: 'w-1', role: 'writer' }, ['Published']),
    [],
    'the writer holds the grant and is not in allowedRoles; the endpoint refuses it',
  );
  // Checked before the grant, exactly as the endpoint does: a wildcard transition
  // projection does not buy past a transition that names its roles.
  assert.deepEqual(
    actionPermissionsFor(rolesPlan, 'Task', { id: 'w-1', role: 'writer' }, true),
    [],
  );
  assert.deepEqual(
    actionPermissionsFor(rolesPlan, 'Task', { id: 'a-1', role: 'approver' }, true),
    ['publish'],
  );
});

// One rule, one spelling. `recordActionAllowed` selects the machine with
// `field === undefined || item.field === field`; this side used `!statusField ||`, and the
// two disagree on exactly one input -- `statusField: ''` matched any machine here and no
// machine there, so the projection offered the command and the endpoint refused it.
// No pack writes an empty `statusField` today; the point is that the two doors cannot be
// read as different rules.
test('an empty statusField denies in the projection the way it denies at the endpoint', async () => {
  const { actionPermissionsFor } = await loadDomainModule('action-permissions');
  const emptyFieldPlan = {
    ...rolesPlan,
    actions: [
      { id: 'publish', entity: 'Task', definition: { statusField: '', statusValue: 'Published' }, workflows: [] },
    ],
    stateMachines: [{
      id: 'Task.state',
      entity: 'Task',
      field: 'state',
      states: ['Draft', 'Published'],
      transitions: [{ from: ['Draft'], to: 'Published', label: 'Publish' }],
    }],
    policies: [
      { kind: 'role', id: 'approver', definition: { entities: { Task: { read: true, transitions: ['Published'] } } } },
    ],
  };
  assert.deepEqual(
    actionPermissionsFor(emptyFieldPlan, 'Task', { id: 'a-1', role: 'approver' }, ['Published']),
    [],
    'no machine has an empty field name, so neither door may grant this action',
  );
});

// The projection is an upper bound and stays one. `ownerOnly` and a `read` scoped by
// expression are decided from a record; a record-independent projection cannot evaluate
// them and must not pretend to. Guessing either way is a defect: hiding a command the
// actor may run on some records, or advertising one it may run on none.
test('record-dependent rules are left to the endpoint rather than guessed', async () => {
  const { actionPermissionsFor } = await loadDomainModule('action-permissions');
  const ownerPlan = {
    ...rolesPlan,
    policies: [
      {
        kind: 'role',
        id: 'author',
        definition: { entities: { Task: { read: 'record.ownerId == user.id', transitions: ['Published'] } } },
      },
    ],
    stateMachines: [{
      id: 'Task.state',
      entity: 'Task',
      field: 'state',
      states: ['Draft', 'Published'],
      transitions: [{ from: ['Draft'], to: 'Published', label: 'Publish', ownerOnly: true }],
    }],
  };
  assert.deepEqual(
    actionPermissionsFor(ownerPlan, 'Task', { id: 'author-1', role: 'author' }, ['Published']),
    ['publish'],
    'the actor may run this on records it owns; the endpoint decides which ones',
  );
  const source = await readFile(MODULE, 'utf8');
  assert.ok(!/\bownerOnly\b/u.test(source.replace(/\/\/.*$/gmu, '')),
    'ownerOnly must not be evaluated where there is no record to evaluate it against');
  assert.ok(!/_ownerId|_tenantId/u.test(source),
    'a record-independent projection has no record fields to read');
});
