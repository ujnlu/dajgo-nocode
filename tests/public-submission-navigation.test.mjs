// A synthesized page and the file that describes the product must not disagree.
//
// `ensurePublicSubmissionSurfaces` invents an EntityForm for every entity a visitor or
// member may create but no form covers. It used to invent the page and not the way to
// reach it, and the consequence was measured on a real 15-View ToC app:
//
//   final-app-definition.json   18 views, 15 navigation entries
//   client/src/contract.ts      18 views, 18 navigation entries
//
// because `open-shell.mjs`'s `navigationFor` appends any un-navigated View — deliberately,
// "a page the product ships is a page a person can reach". The browser then rendered 18
// and the QA collector, which reads `final-app-definition.json`, expected 15: one
// `navigation count does not match authorized contract leaves` finding plus three
// `unexpected reachable navigation`, none of which named a real defect in a page.
//
// The second half is the roles. `navigationFor` appends with `roles: []`, reachable by
// everyone, so a `member` was offered submission forms for entities they cannot create.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ensurePublicSubmissionSurfaces,
  missingPublicSubmissionForms,
} from '../packages/shared/scripts/create-vite-app.mjs';
import { navigationViewIdsForRole } from '../packages/shared/scripts/browser-qa-collector.mjs';

function definition() {
  return {
    audience: 'toc',
    app: {
      locale: 'zh-CN',
      entities: [
        { name: 'CoffeeBean', label: '咖啡豆', fields: [{ name: 'name', type: 'text' }] },
        { name: 'Order', label: '订单', fields: [{ name: 'code', type: 'text' }, { name: 'phone', type: 'phone' }] },
        { name: 'StoreVisit', label: '门店预约', fields: [{ name: 'slot', type: 'datetime' }] },
      ],
      roles: {
        defaultRole: 'admin',
        roles: {
          admin: { access: '*' },
          storeManager: { entities: { StoreVisit: { read: true, create: true, update: true } } },
          member: { entities: { Order: { read: true, create: true }, CoffeeBean: { read: true } } },
          visitor: { entities: { CoffeeBean: { read: true }, StoreVisit: { create: true } } },
        },
      },
      views: [
        { id: 'bean-catalog', type: 'EntityList', title: '咖啡豆', entity: 'CoffeeBean' },
      ],
      navigation: [
        { view: 'bean-catalog', label: '咖啡豆', roles: ['visitor', 'member', 'storeManager', 'admin'] },
      ],
    },
  };
}

test('every synthesized submission form arrives with its navigation entry', () => {
  const before = definition();
  assert.deepEqual(missingPublicSubmissionForms(before), ['Order', 'StoreVisit']);
  const after = ensurePublicSubmissionSurfaces(before);
  const views = after.app.views.map(view => view.id);
  const navigated = new Set(after.app.navigation.map(item => item.view));
  assert.equal(after.app.views.length, 3);
  // The invariant, stated as the artefact disagreement it exists to prevent: no View
  // the product ships is missing from the navigation the product declares.
  assert.deepEqual(
    views.filter(id => !navigated.has(id)),
    [],
    'a shipped view with no navigation entry is one open-shell will append and the collector will not expect',
  );
  assert.equal(after.app.navigation.length, after.app.views.length);
});

test('navigation roles come from `create`, not from `read`', () => {
  const after = ensurePublicSubmissionSurfaces(definition());
  const byView = new Map(after.app.navigation.map(item => [item.view, item.roles]));
  // `member` may create an Order and may only read CoffeeBean. `storeManager` may create
  // a StoreVisit and has no Order grant at all. `admin` holds `access: '*'`.
  assert.deepEqual(byView.get('order-submission-form'), ['admin', 'member']);
  assert.deepEqual(byView.get('store-visit-submission-form'), ['admin', 'storeManager', 'visitor']);
});

test('the collector agrees with the contract about who reaches each form', () => {
  // The check that matters is not the shape of the array but whether the two sides
  // compute the same set. `navigationViewIdsForRole` is what browser QA asks; asking it
  // here is what makes this a regression test rather than a restatement of the code.
  const after = ensurePublicSubmissionSurfaces(definition());
  const roleContract = after.app.roles;
  const navigation = after.app.navigation.map(item => {
    const view = after.app.views.find(candidate => candidate.id === item.view);
    return {
      viewId: item.view,
      roles: item.roles ?? [],
      entityName: view?.entity,
      entityCapability: view?.type === 'EntityForm' ? 'create' : 'read',
    };
  });
  const reachable = role => navigationViewIdsForRole(navigation, role, roleContract);
  assert.ok(reachable('member').includes('order-submission-form'));
  assert.ok(!reachable('member').includes('store-visit-submission-form'),
    'a member who cannot create a store visit must not be offered the form for one');
  assert.ok(reachable('storeManager').includes('store-visit-submission-form'));
  assert.ok(!reachable('storeManager').includes('order-submission-form'));
});

test('an app that already navigates a form is left alone', () => {
  // Idempotence, and specifically: a second pass must not append a duplicate leaf. The
  // count mismatch this whole file is about is a count mismatch in either direction.
  const once = ensurePublicSubmissionSurfaces(definition());
  const twice = ensurePublicSubmissionSurfaces(once);
  assert.equal(twice.app.views.length, once.app.views.length);
  assert.equal(twice.app.navigation.length, once.app.navigation.length);
});

test('a toB app with no public create grants gains nothing', () => {
  const tob = definition();
  tob.audience = 'tob';
  delete tob.app.roles.roles.member;
  delete tob.app.roles.roles.visitor;
  const after = ensurePublicSubmissionSurfaces(tob);
  assert.equal(after.app.views.length, 1);
  assert.equal(after.app.navigation.length, 1);
});
