import assert from 'node:assert/strict';
import test from 'node:test';

import { unprojectedNavigation } from '../scripts/contract-defects.mjs';

// "首页呢" — the home page. The request named four navigation items, the contract
// declared all four, `app.navigation` listed all four, `App.tsx` routed all four, and
// every static gate passed. The browser pass then reported the page for offering more
// than the contract grants, and the cheapest way to clear that is to delete the entry.
// The product shipped without the page it was asked for.
const CONTRACT = {
  app: {
    roles: {
      roles: {
        visitor: { entities: { MenuItem: { read: true }, Reservation: { create: true } } },
        member: { entities: { MenuItem: { read: true }, Reservation: { read: true, create: true } } },
      },
      defaultRole: 'visitor',
    },
    views: [
      { id: 'restaurant-home', entity: 'StoreProfile' },
      { id: 'restaurant-menu', entity: 'MenuItem' },
      { id: 'restaurant-reserve', entity: 'Reservation' },
      { id: 'restaurant-mine', entity: 'Reservation' },
    ],
    navigation: [
      { view: 'restaurant-home', label: '首页' },
      { view: 'restaurant-menu', label: '今晚菜单' },
      { view: 'restaurant-reserve', label: '我要订座' },
      { view: 'restaurant-mine', label: '我的订座' },
    ],
  },
};

test('a navigation entry no role can read is named before the browser sees it', () => {
  const orphans = unprojectedNavigation(CONTRACT);
  assert.equal(orphans.length, 1, JSON.stringify(orphans));
  assert.equal(orphans[0].view, 'restaurant-home');
  assert.equal(orphans[0].label, '首页');
  // The fix is a grant, so the entity that needs one is named.
  assert.deepEqual(orphans[0].needsReadOn, ['StoreProfile']);
});

test('granting read to one role is enough to project it', () => {
  const granted = structuredClone(CONTRACT);
  granted.app.roles.roles.visitor.entities.StoreProfile = { read: true };
  assert.deepEqual(unprojectedNavigation(granted), []);
});

// An entry scoped to a role that does not exist is the same defect wearing different
// clothes: nobody is admitted, and the reason is the scoping rather than the grant.
test('an entry scoped to nobody is caught, and says it was the scoping', () => {
  const scoped = structuredClone(CONTRACT);
  scoped.app.roles.roles.visitor.entities.StoreProfile = { read: true };
  scoped.app.navigation[0].roles = ['owner'];
  const orphans = unprojectedNavigation(scoped);
  assert.equal(orphans.length, 1);
  assert.deepEqual(orphans[0].scopedToRoles, ['owner']);
});

// Inheritance and wildcards are how most contracts grant, so neither may read as absent.
test('a grant reached through inheritance or a wildcard still projects', () => {
  const inherited = structuredClone(CONTRACT);
  inherited.app.roles.roles.base = { entities: { StoreProfile: { read: true } } };
  inherited.app.roles.roles.visitor.inherits = ['base'];
  assert.deepEqual(unprojectedNavigation(inherited), []);

  const wildcard = structuredClone(CONTRACT);
  wildcard.app.roles.roles.admin = { access: '*' };
  assert.deepEqual(unprojectedNavigation(wildcard), []);
});

// Chrome with no entity behind it is reachable by everyone, exactly as `ViewNav` treats
// it — reporting it would refuse a legitimate contract.
test('an entity-less navigation entry is not an orphan', () => {
  const chrome = structuredClone(CONTRACT);
  chrome.app.views[0] = { id: 'restaurant-home' };
  assert.deepEqual(unprojectedNavigation(chrome), []);
});

test('a contract with no roles or no navigation is not judged', () => {
  assert.deepEqual(unprojectedNavigation({ app: { navigation: [], roles: {} } }), []);
  assert.deepEqual(unprojectedNavigation({}), []);
  assert.deepEqual(unprojectedNavigation(null), []);
});

test('a create-only form is projected to the role that may create, with or without read', () => {
  const contract = {
    app: {
      roles: { roles: {
        candidate: { entities: { JobOpening: { read: true }, JobApplication: { create: true } } },
        'hr-user': { entities: { JobApplication: { read: true, create: true } } },
      }, defaultRole: 'candidate' },
      views: [
        { id: 'candidate-portal', type: 'EntityForm', entity: 'JobApplication', actions: ['create'] },
        { id: 'applications', type: 'EntityList', entity: 'JobApplication', actions: ['create', 'update'] },
        { id: 'secret-list', type: 'EntityList', entity: 'Secret', actions: ['create'] },
      ],
      navigation: [
        { view: 'candidate-portal', label: '自助投递', roles: ['candidate'] },
        { view: 'applications', label: '全部投递' },
        { view: 'secret-list', label: '机密', roles: ['candidate'] },
      ],
    },
  };
  const orphans = unprojectedNavigation(contract);
  // 候选人门户:candidate 有 create 没有 read,表单页照样是它的。
  assert.ok(!orphans.some(row => row.view === 'candidate-portal'));
  // 一张列表页只授了 create 且没人能读:仍是孤儿,并说出两条出路。
  const secret = orphans.find(row => row.view === 'secret-list');
  assert.deepEqual(secret.needsReadOn, ['Secret']);
  assert.deepEqual(secret.orCreateOn, ['Secret']);
});
