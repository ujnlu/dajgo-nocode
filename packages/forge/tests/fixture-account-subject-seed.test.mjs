// 账号表要有种子,不管它的名字说什么、不管访客看不看得见。
//
// 实测:一份配送平台声明 `toc`,`Shop · 店铺客户`(标签带「客户」)按私有名规则、`Courier · 配送员`
// 按「访客读不到」规则,双双被钉成 `empty-state`;而两个角色 *就是* 这两张表的一行
// (`subject.entity`),评测账号按 `initial-shop-1` / `initial-courier-1` 绑定 —— 绑到了不存在的行,
// 门谁也进不去,静态门全绿。(同一份契约里唯一的后台角色是 `access: '*'` 的管理员;那条
// 「后台角色驱动生命周期 → 必播种」的规则刻意不认 `*`,`fixture-operator-managed-seed` 钉着,
// 所以救账号表的只能是「它是谁的 subject」这一条。)
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const scripts = path.join(fileURLToPath(new URL('../../..', import.meta.url)), 'packages/shared/scripts');
const {
  accountSubjectEntityNames, fixtureModeConstraint, providerBlocksDemoFixtures, validateFixturePlan,
} = await import(path.join(scripts, 'generation-governance.mjs'));

const APPROVAL = {
  name: 'status', label: '审批状态', type: 'status', required: true,
  options: [{ value: '待审批' }, { value: '已批准' }, { value: '已拒绝' }],
  transitions: [
    { from: '待审批', to: '已批准', label: '批准', allowedRoles: ['admin'] },
    { from: '待审批', to: '已拒绝', label: '拒绝', allowedRoles: ['admin'] },
  ],
};
function definition({ adminShape = 'star' } = {}) {
  return {
    audience: 'toc',
    app: {
      locale: 'zh-CN',
      entities: [
        { name: 'Shop', label: '店铺客户', primaryField: 'name', stateField: 'status',
          fields: [{ name: 'name', label: '店铺名称', type: 'text', required: true }, { name: 'loginEmail', label: '登录邮箱', type: 'email' }, { name: 'passcode', label: '登录密码', type: 'text' }, APPROVAL] },
        { name: 'Courier', label: '配送员', primaryField: 'name', stateField: 'status',
          fields: [{ name: 'name', label: '姓名', type: 'text', required: true }, APPROVAL] },
        { name: 'Notice', label: '公告', primaryField: 'title',
          fields: [{ name: 'title', label: '标题', type: 'text', required: true }] },
      ],
      views: [
        { id: 'courier-register', type: 'EntityForm', entity: 'Courier' },
        { id: 'courier-approvals', type: 'EntityList', entity: 'Courier' },
        { id: 'shop-approvals', type: 'EntityList', entity: 'Shop' },
      ],
      navigation: [{ view: 'courier-register' }, { view: 'courier-approvals' }, { view: 'shop-approvals' }],
      roles: {
        defaultRole: 'visitor',
        roles: {
          visitor: { label: '访客', entities: { Courier: { create: true }, Shop: { create: true } } },
          shop: { label: '店铺客户', subject: { entity: 'Shop', activeWhen: { field: 'status', values: ['已批准'] } }, entities: {} },
          courier: { label: '配送员', subject: { entity: 'Courier', activeWhen: { field: 'status', values: ['已批准'] } }, entities: {} },
          admin: adminShape === 'star'
            ? { label: '管理员', access: '*' }
            : { label: '管理员', entities: { Shop: { read: true, transitions: true }, Courier: { read: true, transitions: true }, Notice: { read: true, create: true } } },
        },
      },
    },
  };
}
const entity = (def, name) => def.app.entities.find(item => item.name === name);

test('a role\'s subject entity is an account table, named from the roles alone', () => {
  assert.deepEqual([...accountSubjectEntityNames(definition())].sort(), ['Courier', 'Shop']);
});

test('an account table seeds even when its label reads as a private party and the visitor cannot read it', () => {
  const def = definition();
  for (const name of ['Shop', 'Courier']) {
    assert.equal(providerBlocksDemoFixtures(def, entity(def, name)), false, `${name} is the product's own identities`);
    const constraint = fixtureModeConstraint(def, entity(def, name));
    assert.equal(constraint?.mode, 'initial-data', `${name} must seed`);
    assert.match(constraint.why, /account table/u);
  }
});

test('the validator refuses an empty-state account table, naming why', () => {
  const def = definition();
  const plan = { mode: 'ai-authored-data', entities: [
    { entity: 'Shop', mode: 'empty-state', reason: 'x', records: [] },
    { entity: 'Courier', mode: 'initial-data', records: [{ name: '王强', status: '已批准' }, { name: '李丽', status: '待审批' }, { name: '张伟', status: '已拒绝' }] },
    { entity: 'Notice', mode: 'initial-data', records: [{ title: '平台上线' }] },
  ] };
  assert.throws(() => validateFixturePlan(plan, def), /account table Shop requires initial records/u);
});
