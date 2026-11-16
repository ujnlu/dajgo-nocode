import test from 'node:test';
import assert from 'node:assert/strict';
import { projectContract } from '../scripts/open-shell.mjs';

// A View nobody listed still gets a navigation entry, which is right. The entry it used
// to get carried `roles: []`, and this file's own `resolveRoles` says what that means:
// "an entry scoped to nobody is reachable by everybody, and stays that way".
//
// So in a contract whose every declared entry is role-scoped, the synthesized entry is
// the one destination every persona can open. Measured on a delivered fitness console:
// 23 of 24 Views listed and scoped, `client-detail` not listed, and 客户详情与计划分配
// appeared in the *client's* sidebar -- from which a client read all six clients, their
// states, renewal dates and the coach's private notes. The acceptance review opened on
// it: 「客户越权访问」.
const contract = (views, navigation) => ({
  app: {
    entities: [
      { name: 'Client', label: '客户', fields: [{ name: 'fullName', label: '姓名', type: 'text' }] },
      { name: 'Routine', label: '训练计划', fields: [{ name: 'title', label: '标题', type: 'text' }] },
    ],
    roles: {
      defaultRole: 'super',
      roles: {
        super: { entities: { Client: { read: true }, Routine: { read: true } } },
        staff: { entities: { Client: { read: true }, Routine: { read: true } } },
        client: { entities: { Client: { read: true }, Routine: { read: true } } },
      },
    },
    views,
    navigation,
  },
});
const entryFor = (projected, view) => projected.navigation.find(entry => entry.view === view);

test('a synthesized entry inherits the scope of the entries over its entity', () => {
  const projected = projectContract(contract(
    [
      { id: 'clients', type: 'EntityList', title: '客户管理', entity: 'Client' },
      { id: 'client-detail', type: 'Dashboard', title: '客户详情与计划分配', entity: 'Client' },
      { id: 'my-training', type: 'EntityList', title: '我的训练', entity: 'Routine' },
    ],
    [
      { label: '客户管理', view: 'clients', roles: ['super', 'staff'] },
      { label: '我的训练', view: 'my-training', roles: ['client'] },
    ],
  ));
  const synthesized = entryFor(projected, 'client-detail');
  assert.ok(synthesized, 'the unlisted View lost its navigation entry entirely');
  assert.deepEqual([...synthesized.roles].sort(), ['staff', 'super'],
    'the synthesized entry is scoped to nobody, which is scoped to everybody');
  assert.ok(!synthesized.roles.includes('client'),
    'a client reaches the page the contract scoped to super and staff');
  // The declared entries are untouched.
  assert.deepEqual([...entryFor(projected, 'clients').roles].sort(), ['staff', 'super']);
});

// The other half of the same loop, pinned because it is what keeps a detail page out of
// the navigation entirely: a `*Detail` over an entity some entry already navigates is
// reached from that entry's own rows, so it is skipped rather than scoped.
test('a detail page over a navigated entity is not listed at all', () => {
  const projected = projectContract(contract(
    [
      { id: 'clients', type: 'EntityList', title: '客户管理', entity: 'Client' },
      { id: 'client-detail', type: 'EntityDetail', title: '客户详情', entity: 'Client' },
    ],
    [{ label: '客户管理', view: 'clients', roles: ['super', 'staff'] }],
  ));
  assert.equal(entryFor(projected, 'client-detail'), undefined);
});

// The union, never the intersection: a page must not vanish from a role that already
// reaches a sibling over the same entity, and an intersection of disjoint lists is `[]`,
// which lands back on "everybody" while reading as a narrowing.
test('the inherited scope is the union of the entity’s own entries', () => {
  const projected = projectContract(contract(
    [
      { id: 'clients', type: 'EntityList', title: '客户管理', entity: 'Client' },
      { id: 'client-board', type: 'KanbanBoard', title: '客户看板', entity: 'Client' },
      { id: 'client-report', type: 'Dashboard', title: '客户报表', entity: 'Client' },
    ],
    [
      { label: '客户管理', view: 'clients', roles: ['super'] },
      { label: '客户看板', view: 'client-board', roles: ['staff'] },
    ],
  ));
  assert.deepEqual([...entryFor(projected, 'client-report').roles].sort(), ['staff', 'super']);
});

// One unscoped sibling means the entity is already navigable by everyone, so there is
// nothing to leak and nothing to inherit -- and inventing a narrowing there would hide a
// page the contract deliberately left open.
test('an entity anyone can already navigate leaves the synthesized entry open', () => {
  const projected = projectContract(contract(
    [
      { id: 'clients', type: 'EntityList', title: '客户管理', entity: 'Client' },
      { id: 'client-detail', type: 'EntityDetail', title: '客户详情', entity: 'Client' },
      { id: 'client-report', type: 'Dashboard', title: '客户报表', entity: 'Client' },
    ],
    [{ label: '客户管理', view: 'clients', roles: [] }],
  ));
  assert.deepEqual(entryFor(projected, 'client-report').roles, []);
});

// An entity with no listed sibling has nothing to say about who may reach it, so the
// entry stays as wide as it was -- narrowing on no evidence would drop the page for
// everyone.
test('an entity no entry navigates keeps the entry it had', () => {
  const projected = projectContract(contract(
    [
      { id: 'clients', type: 'EntityList', title: '客户管理', entity: 'Client' },
      { id: 'routines', type: 'EntityList', title: '训练计划', entity: 'Routine' },
    ],
    [{ label: '客户管理', view: 'clients', roles: ['super'] }],
  ));
  assert.deepEqual(entryFor(projected, 'routines').roles, []);
});

// A derived View carries `type` and no `archetype`. The detail-beside-its-list rule has to
// read the shape from either key, or every derived product's standalone Detail lands in
// the sidebar of every persona.
test('a derived EntityDetail beside its own list is not appended to navigation', () => {
  const projected = projectContract(contract(
    [
      { id: 'clients', type: 'EntityList', title: '客户管理', entity: 'Client' },
      { id: 'client-detail', type: 'EntityDetail', title: '客户详情', entity: 'Client' },
    ],
    [{ view: 'clients', label: '客户管理' }],
  ));
  assert.equal(entryFor(projected, 'client-detail'), undefined);
  assert.ok(entryFor(projected, 'clients'));
});
