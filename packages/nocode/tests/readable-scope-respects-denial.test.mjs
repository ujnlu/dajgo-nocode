// 「这一列谁读得到」这道判据，不该把产品推去违反它自己的授权需求。
//
// 实测（号码生成产品，`light-web-b-only-01`）：请求第 5 节写着「用户管理模块（仅管理员）」，
// 而判据点名 `role:user` + `field:AppUser.role`，唯一关掉它的办法是给普通用户开账号表的
// 读权限。评分标准同时逐条要求「普通用户不能看到用户管理界面」——两边直接对撞。
//
// 边界写在这里，两个方向各一条，外加口令列那一条。
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticProofLedger } from '../scripts/lib/semantic-proof.mjs';

const caseDefinition = () => ({ app: {
  entities: [{ name: 'AppUser', fields: [
    { name: 'username', label: '用户名', type: 'text' },
    { name: 'role', label: '角色', type: 'text' },
    { name: 'initialPassword', label: '初始密码', type: 'text' },
  ] }],
  views: [{ id: 'users', entity: 'AppUser', columns: ['username', 'role'] }],
  roles: { roles: {
    admin: { entities: { AppUser: { read: true, create: true, update: true, delete: true,
      readFields: ['username', 'role'] } } },
    user: { entities: { PhoneNumber: { read: true } } },
  } },
} });

test('an entity a role is denied outright is not a readable-scope gap for that role', () => {
  const requirement = [{ id: 'roles-named', source: 'user', text: '普通用户由管理员创建并分配角色',
    contractKeys: ['role:user', 'entity:AppUser', 'field:AppUser.role'] }];
  const row = buildSemanticProofLedger(requirement, caseDefinition()).requirements[0];
  assert.ok(!/readable field scope/u.test(row.reason ?? ''),
    `entity-level denial must not read as a missing projection: ${row.reason}`);
});

test('a role holding the entity with the field narrowed away is still a gap', () => {
  const definition = caseDefinition();
  // 普通用户**有**账号表的读授权，只是 `readFields` 不含 `role`：那是需求与授权对不上。
  definition.app.roles.roles.user.entities.AppUser = { read: true, readFields: ['username'] };
  const requirement = [{ id: 'roles-named', source: 'user', text: '普通用户由管理员创建并分配角色',
    contractKeys: ['role:user', 'entity:AppUser', 'field:AppUser.role'] }];
  assert.match(buildSemanticProofLedger(requirement, definition).requirements[0].reason,
    /readable field scope/u);
});

test('a field no role at all can read is still a gap', () => {
  const definition = caseDefinition();
  definition.app.roles.roles.admin.entities.AppUser.readFields = ['username'];
  const requirement = [{ id: 'roles-named', source: 'user', text: '普通用户由管理员创建并分配角色',
    contractKeys: ['role:user', 'entity:AppUser', 'field:AppUser.role'] }];
  assert.match(buildSemanticProofLedger(requirement, definition).requirements[0].reason,
    /readable field scope/u);
});

test('a credential column is never required to be readable', () => {
  const definition = caseDefinition();
  const requirement = [{ id: 'passcode-rule', source: 'user', text: '管理员初始密码为 Fmg12345',
    contractKeys: ['role:admin', 'entity:AppUser', 'field:AppUser.initialPassword'] }];
  const row = buildSemanticProofLedger(requirement, definition).requirements[0];
  assert.ok(!/readable field scope/u.test(row.reason ?? ''),
    `a passcode column must not be pushed onto a page to close a proof row: ${row.reason}`);
});
