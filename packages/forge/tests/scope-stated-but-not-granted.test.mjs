import test from 'node:test';
import assert from 'node:assert/strict';
import { unscopedGrantDegrade } from '../scripts/derive-domain.mjs';

// 请求把数据按「各自的」划开了，而授权一条范围都没有。
//
// 这条是**请求条件式**的，而不是结构式的，因为结构侧量过没有信息量：417 个语料包里带「门店」类
// 列的只有 4 个，4 个全都被某个非全权角色无范围读着，而其中至少两个命中的是门店登记表本身
// （`bank-branch-operations` 的 `Branch`、`restaurant-management` 的 `RestaurantStore`）——
// 审计员读门店名录是对的。载荷分不清「门店名录」和「按门店隔离的数据」，请求分得清。
const roles = {
  admin: { label: '管理员', access: '*' },
  manager: { label: 'Yönetici', entities: { Sale: { read: true, update: true } } },
  staff: { label: 'Personel', entities: { Sale: { read: true, create: true } } },
};
const payload = { entities: [{ name: 'Sale', label: '销售', fields: [{ name: 'branch', label: '门店', type: 'text' }] }] };

test('请求写了限定语而授权全无范围时才开口', () => {
  const fired = unscopedGrantDegrade(payload, '每个门店只能看到自己门店的销售记录。', roles);
  assert.equal(fired?.rule, 'scope-stated-but-not-granted');
  assert.deepEqual(fired.unscoped, ['manager.Sale', 'staff.Sale']);
  assert.match(fired.decide, /user\.tenantId/u);
});

test('只出现名词、没有限定语的请求不算', () => {
  // 「门店」两个字本身不是一条规则。这是把结构判据的误报挡在外面的那道线：一个产品可以到处
  // 提到门店，而它的每个角色本来就该看全部。
  assert.equal(unscopedGrantDegrade(payload, '系统需要管理多个门店的销售与库存。', roles), null);
});

test('已经写了范围的载荷不再被提醒', () => {
  const scoped = {
    ...roles,
    manager: { label: 'Yönetici', entities: { Sale: { read: 'record.branch == user.tenantId' } } },
    staff: { label: 'Personel', entities: { Sale: { read: 'record.ownerId == user.id', create: true } } },
  };
  assert.equal(unscopedGrantDegrade(payload, '每个门店只能看到自己门店的销售记录。', scoped), null);
});

test('单角色产品没有可分的对象', () => {
  const single = { staff: { entities: { Sale: { read: true } } } };
  assert.equal(unscopedGrantDegrade(payload, '每个门店只能看到自己门店的销售。', single), null);
  // 全权角色不是这条规则的对象：它本来就该看全部。
  assert.equal(
    unscopedGrantDegrade(payload, '每个门店只能看到自己门店的销售。', { admin: { access: '*' }, root: { access: '*' } }),
    null,
  );
});

test('英语和土耳其语的同一句话同样命中', () => {
  assert.ok(unscopedGrantDegrade(payload, 'Staff may only see their own branch records.', roles));
  assert.ok(unscopedGrantDegrade(payload, 'Personel sadece kendi şubesini görebilir.', roles));
});
