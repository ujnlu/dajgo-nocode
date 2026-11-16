import assert from 'node:assert/strict';
import test from 'node:test';

// 一条按行授权都没有,而这个产品看起来正需要一条。
//
// `row-visibility` 此前在这种情形下只说「无行可算」—— 恰好在最该说话的时候沉默。一份 nocode
// 产物被判的 blocker 是 `authz.sale-branch-scope-bypass`:员工在列表里读到了别的城市门店的单。
// 服务端有强制,`payload-help` 也把写法教得很细,契约里就是没人写。
//
// 语料标定(417 个包):命中 3 个(0.7%),315 个本来就声明了按行授权 —— 所以这是漏写不是缺能力。
const { unscopedSharedEntities, rolesOf } = await import('../scripts/row-visibility.mjs');

const entity = (name, ...fields) => ({ name, fields: fields.map(f => ({ name: f, label: f })) });
const mapRoles = grants => ({ defaultRole: 'staff', roles: grants });

test('两个角色都读一个带门店维度的实体,报出来', () => {
  const app = {
    entities: [entity('Sale', 'amount', 'branch')],
    roles: mapRoles({
      staff: { entities: { Sale: { read: true } } },
      manager: { entities: { Sale: { read: true, update: true } } },
    }),
  };
  assert.deepEqual(unscopedSharedEntities(app), ['Sale']);
});

test('已经有一条按行授权就不再猜——这道门本来就在量它们', () => {
  const app = {
    entities: [entity('Sale', 'branch')],
    roles: mapRoles({
      staff: { entities: { Sale: { read: 'record.branch == user.branch' } } },
      manager: { entities: { Sale: { read: true } } },
    }),
  };
  assert.deepEqual(unscopedSharedEntities(app), []);
});

test('只有一个角色读得到,没有「别人的行」这回事', () => {
  const app = {
    entities: [entity('Sale', 'branch')],
    roles: mapRoles({
      staff: { entities: { Sale: { read: true } } },
      guest: { entities: { Sale: { read: false } } },
    }),
  };
  assert.deepEqual(unscopedSharedEntities(app), []);
});

test('没有范围维度就无从收窄', () => {
  const app = {
    entities: [entity('Article', 'title', 'body')],
    roles: mapRoles({
      a: { entities: { Article: { read: true } } },
      b: { entities: { Article: { read: true } } },
    }),
  };
  assert.deepEqual(unscopedSharedEntities(app), []);
});

test('角色两种形状都认得——map 形和数组形', () => {
  const grants = { entities: { Sale: { read: true } } };
  assert.deepEqual(rolesOf(mapRoles({ a: grants, b: grants })).map(r => r.id), ['a', 'b']);
  assert.deepEqual(
    rolesOf({ roles: [{ id: 'a', ...grants }, { id: 'b', ...grants }] }).map(r => r.id),
    ['a', 'b'],
    'map 形和数组形都出现在真实契约里,只认一种会让判据静默失效');
});

test('判据只答「哪些实体」,不负责怎么印——上限在门那一层', () => {
  // 语料里 `smart-eldercare-platform` 命中 77 个实体(70 个是同一模板的 `CapabilityNNN`)。
  // 判据照实全给,是 `rowVisibilityGate` 把 notes 截到前 3 条再补一句还有多少 —— 两件事
  // 分开,才不会为了让提示好看而把判据改松。
  const many = Array.from({ length: 8 }, (_, i) => `E${i}`);
  const grants = Object.fromEntries(many.map(e => [e, { read: true }]));
  const app = {
    entities: many.map(name => entity(name, 'branch')),
    roles: mapRoles({ a: { entities: grants }, b: { entities: grants } }),
  };
  assert.equal(unscopedSharedEntities(app).length, 8, '判据不自己截断');
});
