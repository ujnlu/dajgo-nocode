// 导航名单只补「有权却进不去」的那一类；同实体已有别的可达页面的（shadowed）不动，没 read 的不动。
// 口径与 navigation-access 门一致，否则门和补丁会对同一条目给出两个答案。
import assert from 'node:assert/strict';
import test from 'node:test';
import { widenedNavigation } from '../scripts/widen-navigation.mjs';
import { navigationAccess } from '../scripts/navigation-access.mjs';

const contract = () => ({
  defaultRole: 'admin',
  roles: [
    { id: 'admin', entityPermissions: { Bed: { read: true, create: true }, Plan: { read: true } } },
    { id: 'auditor', entityPermissions: { Bed: { read: true }, Plan: { read: true } } },
    { id: 'nurse', entityPermissions: { Plan: { read: true } } },
  ],
  views: [
    { id: 'bed-board', entities: ['Bed'] },
    { id: 'bed-list', entities: ['Bed'] },
    { id: 'plan-list', entities: ['Plan'] },
    { id: 'home', entities: [] },
  ],
  navigation: [
    { view: 'home' },
    { view: 'bed-board', roles: ['admin'] },
    { view: 'bed-list', roles: ['admin', 'auditor'] },
    { view: 'plan-list', roles: ['admin'] },
  ],
});
const definition = () => ({ app: { navigation: contract().navigation.map(entry => ({ ...entry })) } });

test('有 read、被名单挡住、且没有别的页面画这个实体的角色，被补进名单', () => {
  const def = definition();
  const { changes } = widenedNavigation(def, contract());
  const plan = def.app.navigation.find(entry => entry.view === 'plan-list');
  assert.deepEqual(plan.roles, ['admin', 'auditor', 'nurse']);
  assert.ok(changes.some(change => change.view === 'plan-list'
    && change.added.includes('auditor') && change.added.includes('nurse')));
});

test('同实体已有别的可达页面（shadowed）不补；没有 read 的角色不补；没名单的条目不动', () => {
  const def = definition();
  widenedNavigation(def, contract());
  const board = def.app.navigation.find(entry => entry.view === 'bed-board');
  assert.deepEqual(board.roles, ['admin'], 'auditor 已经从 bed-list 读到 Bed，bed-board 是视角不是缺口');
  assert.equal(def.app.navigation.find(entry => entry.view === 'home').roles, undefined);
  assert.ok(!board.roles.includes('nurse'), 'nurse 读不了 Bed');
});

test('补完再按 navigation-access 的口径量一遍，uncovered 归零，shadowed 仍在', () => {
  const def = definition();
  widenedNavigation(def, contract());
  const after = { ...contract(), navigation: def.app.navigation };
  const report = navigationAccess(after);
  for (const row of report.roles) assert.equal((row.uncovered ?? []).length, 0, row.role);
  const auditor = report.roles.find(row => row.role === 'auditor');
  assert.deepEqual(auditor.shadowed, ['bed-board']);
});

test('已被 visibility 规则显式放行的条目不重复补', () => {
  const def = definition();
  const { changes } = widenedNavigation(def, contract(), { 'plan-list': ['auditor'] });
  const plan = def.app.navigation.find(entry => entry.view === 'plan-list');
  assert.deepEqual(plan.roles, ['admin', 'nurse']);
  assert.ok(!changes.some(change => change.added.includes('auditor')));
});

test('无漂移的合同一条都不改', () => {
  const clean = contract();
  clean.navigation = clean.navigation.map(entry => ({ view: entry.view }));
  const def = { app: { navigation: clean.navigation.map(entry => ({ ...entry })) } };
  assert.deepEqual(widenedNavigation(def, clean).changes, []);
});
