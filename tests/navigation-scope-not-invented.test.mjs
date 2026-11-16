import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ensureOperationalManagementNavigation,
  ensureRequiredViewNavigation,
} from '../packages/shared/scripts/create-vite-app.mjs';

// `navigation[].roles` and a role's entity grants are two statements about the same thing,
// and `viewReachableBy` reads the first as a whitelist *before* it looks at the second. So an
// entry that names roles is a narrowing however it was arrived at, and the compiler was
// arriving at one on its own: measured across the eight PRDs of an acceptance run, six `tob`
// products had a role list written onto a navigation entry that the payload, the pack and
// `derive` had all left unscoped, and twice it took a page away from a role the contract
// grants.
//
// The clinic is the sharpest of the two and is the shape below: `doctor` holds `read` on
// Patient, the API returns the rows, and 患者管理 was gone from the doctor's product because
// `doctor` cannot *create* a patient.
const CLINIC = {
  audience: 'tob',
  app: {
    entities: [{ name: 'Patient', fields: [{ name: 'fullName', type: 'text' }] }],
    roles: {
      defaultRole: 'admin',
      roles: {
        admin: { entities: { Patient: { read: true, create: true, update: true, delete: true } } },
        technician: { entities: { Patient: { read: true, create: true, update: true } } },
        doctor: { entities: { Patient: { read: true } } },
      },
    },
    views: [{
      id: 'patient-list',
      type: 'EntityList',
      entity: 'Patient',
      title: '患者管理',
      actions: ['create', 'update'],
      columns: ['fullName'],
    }],
    navigation: [{ label: '患者管理', view: 'patient-list' }],
  },
};

const scopeOf = (definition, viewId) =>
  (definition.app.navigation ?? []).find(entry => (entry.view ?? entry.viewId) === viewId)?.roles;

test('an entry the contract left unscoped is not given a scope it never asked for', () => {
  const upgraded = ensureOperationalManagementNavigation(CLINIC);
  assert.equal(scopeOf(upgraded, 'patient-list'), undefined,
    'reachable by everybody is what an absent `roles` means, and this function had nothing to add');
  // The guarantee this function exists for still holds: a tob product has a management
  // destination somebody can open. It had one before the call and it has the same one after.
  assert.equal((upgraded.app.navigation ?? []).length, 1);
});

test('a scope the contract did write is widened, because widening was the point of the union', () => {
  const scoped = structuredClone(CLINIC);
  scoped.app.navigation[0].roles = ['admin'];
  const upgraded = ensureOperationalManagementNavigation(scoped);
  assert.deepEqual(scopeOf(upgraded, 'patient-list'), ['admin', 'technician'],
    'a role authorised to run the surface is added to a list somebody wrote');
  assert.ok(!scopeOf(upgraded, 'patient-list').includes('doctor'),
    'and a narrowing an author wrote is still a narrowing');
});

// The other half of the same rule, on the branch that appends an entry instead of editing
// one. A submission surface is `read: false, create: true` by design and 38% of the shipped
// packs declare at least one such role/entity pair, so a list of readers excludes the exact
// role the form was built for -- and `viewReachableBy` checks that list before any grant.
test('a synthesized entry names the roles the router would let in, not only the readers', () => {
  const definition = {
    app: {
      entities: [{ name: 'Booking', fields: [{ name: 'guest', type: 'text' }] }],
      roles: {
        defaultRole: 'visitor',
        roles: {
          visitor: { entities: { Booking: { read: false, create: true } } },
          owner: { entities: { Booking: { read: true, create: true, update: true } } },
          auditor: { entities: { Booking: { read: 'record.ownerId == user.id' } } },
        },
      },
      views: [{ id: 'booking-form', type: 'EntityForm', entity: 'Booking', title: '预约' }],
      navigation: [],
    },
  };
  const upgraded = ensureRequiredViewNavigation(definition, [
    { decision: 'accepted', contractKeys: ['view:booking-form'] },
  ]);
  const roles = scopeOf(upgraded, 'booking-form');
  assert.ok(roles.includes('visitor'), 'the role the form exists for reaches it');
  assert.ok(roles.includes('owner'));
  // An `EntityForm` is the create operation itself, so a read-only role in it can only
  // refuse -- the same narrowing `viewReachableBy` makes for this archetype and no other.
  assert.ok(!roles.includes('auditor'), 'a read grant is not a reason to be handed a create form');
});

// A second address the compiler was inventing, in the pass that reads the product rather
// than the one that writes it.
//
// The mutation audit built `/<viewId>` and navigated to it. That is not an address: a
// derived contract answers its payload's own `route` verbatim, so `client-list` lives at
// `/admin/clients` and `/client-list` renders the router's nothing. Measured across an
// eight-PRD acceptance run, **four of the eight** declare routes that differ from their ids
// — 22 of 22 views on a clinic console, 19 of 20 on a sales one, 12 of 12 on a fitness one —
// and on every one of them this loop reported `<view>:missing mutation surface` for every
// View and never opened a single create or update form. Reproduced end to end on a
// scaffolded product: 8 of 8 views before, 0 after, with 24 mutation flows observed where
// there had been none. Silence that reads as coverage.
test('a mutation expectation carries the route its View is actually at', async () => {
  const { mkdir, mkdtemp, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const path = (await import('node:path')).default;
  const { loadContractExpectations } = await import(
    '../packages/shared/scripts/browser-qa-collector.mjs');

  const appRoot = await mkdtemp(path.join(tmpdir(), 'mutation-route-'));
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await writeFile(path.join(appRoot, 'industry/final-app-definition.json'), JSON.stringify({
    app: {
      name: 'Clinic',
      locale: 'zh-CN',
      entities: [{
        name: 'Patient',
        primaryField: 'fullName',
        fields: [{ name: 'fullName', label: '姓名', type: 'text' }],
      }],
      roles: { defaultRole: 'admin', roles: { admin: { label: '管理员', access: '*' } } },
      views: [
        {
          id: 'patient-list',
          type: 'EntityList',
          entity: 'Patient',
          title: '患者管理',
          route: '/admin/patients',
          actions: ['create', 'update'],
          columns: ['fullName'],
        },
        {
          id: 'unrouted-list',
          type: 'EntityList',
          entity: 'Patient',
          title: '未声明路由',
          actions: ['create'],
          columns: ['fullName'],
        },
      ],
      navigation: [
        { label: '患者管理', view: 'patient-list' },
        { label: '未声明路由', view: 'unrouted-list' },
      ],
    },
  }));

  const { mutationViews } = await loadContractExpectations(appRoot);
  const routed = mutationViews.find(item => item.viewId === 'patient-list');
  assert.equal(routed.routePath, '/admin/patients',
    'the View says where it is; the audit must go there rather than to its id');
  // The fallback is the old behaviour, so a contract that declares no route is unchanged.
  assert.equal(mutationViews.find(item => item.viewId === 'unrouted-list').routePath, '/unrouted-list');
});
