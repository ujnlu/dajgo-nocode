import { forgeFile } from './paths.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { appTsx } from '../scripts/render-app.mjs';
import { authorizedSignInDestination } from '../template-fragment/structures/view-destinations.ts';

const navigationSource = readFileSync(await forgeFile('templates/web-db-user/client/src/business/ViewNav.tsx'), 'utf8');
const navigationFunctions = ['viewReachableBy', 'navigationRolesFor'].map(name => {
  const start = navigationSource.indexOf(`export function ${name}(`);
  assert.ok(start >= 0, `${name} remains available to generated sign-in`);
  const declaration = navigationSource.slice(start, navigationSource.indexOf('\n}', start) + 2);
  return declaration.replace(/^export /u, '');
}).join('\n');

function loginFunctions() {
  const contract = {
    app: { name: 'Example', locale: 'en' }, entities: [], roles: [], navigation: [],
    views: [{ id: 'overview', label: 'Overview', route: '/office/overview', kind: 'Dashboard' }],
  };
  const rendered = appTsx(contract, 'tob');
  const source = rendered.slice(rendered.indexOf('const SIGN_IN_PATHS'), rendered.indexOf('function HomeRedirect'));
  const context = vm.createContext({
    URLSearchParams, window: { location: { search: '' } }, authorizedSignInDestination,
    CONTRACT: {
      roles: [{ id: 'staff', entityPermissions: { Activity: { read: true } } }],
      navigation: [{ view: 'overview', roles: ['staff'] }],
      views: [{ id: 'overview', path: '/office/overview', entities: ['Activity'] }],
    },
  });
  vm.runInContext(stripTypeScriptTypes(`${navigationFunctions}\n${source}`), context);
  return context;
}

test('a declared route namespace answers its login aliases without treating record routes as doors', () => {
  const c = loginFunctions();
  assert.equal(c.isSignInPath('/office/login'), true);
  assert.equal(c.isSignInPath('/office/SIGN-IN/'), true);
  assert.equal(c.isSignInPath('/login'), true);
  assert.equal(c.isSignInPath('/unknown/login'), false);
  assert.equal(c.isSignInPath('/office/overview'), false);
});

test('returning from login never loops back to another login alias', () => {
  const c = loginFunctions();
  for (const next of ['/office/login', '/login?next=/office/overview', '//external.example', '/\\external.example']) {
    c.window.location.search = '?next=' + encodeURIComponent(next);
    assert.equal(c.signInDestination('staff'), '/');
  }
  c.window.location.search = '?next=%2Foffice%2Foverview';
  assert.equal(c.signInDestination('staff'), '/office/overview');
  assert.equal(c.signInDestination('unlisted-role'), '/');
});
