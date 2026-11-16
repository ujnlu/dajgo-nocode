// 「付款这一步 Personel 走不通，可 smoke 拿 admin 按了同一个按钮」—— `frappe-complex-03`
// 丢的 blocker 之一是 `core.payment.personel-create-forbidden`：黄金流程的付款由 Personel
// 记录，而 Personel 写不进去。
//
// smoke 当时全绿，因为每个 (动词, 实体, 页面) 只留一个候选，驱动它的角色挑的是「能登录、且
// 读得回结果」的第一个 —— 在带 admin 的产品上那几乎总是 admin。于是这一段问的是「这个写口
// 通不通」，不是「黄金流程里那个角色写不写得进去」。两者差一个 blocker。
//
// 换角色再按一次不能无上限：范围收在有生命周期的实体上（被当作黄金流程验收的就是那几张
// 表），上限 2 条，并且要像边界流程一样预留名额 —— 捡剩下的名额在五条以上写流程的契约上
// 永远排不进来，那正是边界流程当年踩过的坑。
import assert from 'node:assert/strict';
import test from 'node:test';
import { smokeFlows } from '../scripts/smoke.mjs';

// 销售有状态机（黄金流程那张表），商品目录没有。付款动作两个角色都被授予。
const contract = ({ personelCreates = true, machine = true } = {}) => ({
  app: {
    audience: 'tob',
    entities: [
      { name: 'Sale', fields: [{ name: 'total', type: 'number' }] },
      { name: 'Product', fields: [{ name: 'title', type: 'text' }] },
    ],
    ...(machine
      ? { stateMachines: [{ entity: 'Sale', transitions: [{ from: 'draft', to: 'delivered' }] }] }
      : {}),
    roles: {
      defaultRole: 'admin',
      roles: {
        admin: {
          entities: {
            Sale: { read: true, create: true, update: true },
            Product: { read: true, create: true },
          },
        },
        personel: {
          entities: {
            Sale: { read: true, ...(personelCreates ? { create: true } : {}) },
            Product: { read: true, create: true },
          },
        },
      },
    },
    views: [
      { id: 'sales', type: 'List', entity: 'Sale', route: '/sales', actions: ['create', 'update'] },
      { id: 'products', type: 'List', entity: 'Product', route: '/products', actions: ['create'] },
    ],
  },
});

test('同一个写动作换第二个被授权的角色再按一次', () => {
  const { flows } = smokeFlows(contract(), { max: 8 });
  const sales = flows.filter(flow => flow.entity === 'Sale' && flow.verb === 'create');
  assert.equal(sales.length, 2, `期望 admin 与 personel 各一条，拿到 ${JSON.stringify(sales.map(f => f.role))}`);
  assert.deepEqual(sales.map(flow => flow.role).sort(), ['admin', 'personel']);
  const second = sales.find(flow => flow.goldenWrite);
  assert.ok(second, '第二条要带 goldenWrite 标记，好在报告里说清它问的是哪件事');
  // kind 仍是 mutation：期望结果与普通写流程一致（按下去、落库、读得回），换 kind 只会让
  // `runner` 退回同一个 `runMutationFlow`，却让下游按 kind 分类的地方漏掉它。
  assert.equal(second.kind, 'mutation');
});

test('没有生命周期的实体不换角色 —— 那不是被当作黄金流程验收的表', () => {
  const { flows } = smokeFlows(contract(), { max: 8 });
  const products = flows.filter(flow => flow.entity === 'Product' && flow.verb === 'create');
  assert.equal(products.length, 1, `目录表不该重按：${JSON.stringify(products.map(f => f.role))}`);
});

test('只有一个角色被授予这个动作时不造这条流程', () => {
  const { flows } = smokeFlows(contract({ personelCreates: false }), { max: 8 });
  // 只看写流程。收走 personel 的 create 之后，它变成「读得到、但没被授予这个动词」的那个
  // 角色，于是边界探针会拿它在同一格上按一次 —— 那条问的是「该被拒绝的有没有被拒绝」，
  // 和这道门问的「该通过的通不通」正好相反，混在一起数就看不出这道门有没有多造流程。
  const sales = flows.filter(flow => flow.kind === 'mutation' && flow.entity === 'Sale' && flow.verb === 'create');
  assert.equal(sales.length, 1, `拿到 ${JSON.stringify(sales.map(f => f.role))}`);
  assert.equal(sales[0].role, 'admin');
  assert.ok(!sales[0].goldenWrite);
});

test('预留名额，不捡剩下的 —— 写流程多到填满预算时它仍在', () => {
  // max 恰好等于「普通写流程 + 边界流程」的条数：不预留名额的话，换角色那条会被挤掉。
  const { flows } = smokeFlows(contract(), { max: 4 });
  assert.ok(flows.some(flow => flow.goldenWrite),
    `换角色那条被挤掉了：${JSON.stringify(flows.map(f => `${f.kind}:${f.verb}:${f.entity}:${f.role}`))}`);
  assert.ok(flows.length <= 4, '预留名额不能把总数顶出预算');
});

test('上限 2 条 —— 换角色不能把预算吃光', () => {
  const many = contract();
  // 再给三张有状态机的表，每张都有第二个被授权的角色。
  for (const name of ['Refund', 'Shipment', 'Invoice']) {
    many.app.entities.push({ name, fields: [{ name: 'amount', type: 'number' }] });
    many.app.stateMachines.push({ entity: name, transitions: [{ from: 'draft', to: 'done' }] });
    many.app.roles.roles.admin.entities[name] = { read: true, create: true };
    many.app.roles.roles.personel.entities[name] = { read: true, create: true };
    many.app.views.push({ id: name.toLowerCase(), type: 'List', entity: name, route: `/${name.toLowerCase()}`, actions: ['create'] });
  }
  const { flows } = smokeFlows(many, { max: 12 });
  assert.equal(flows.filter(flow => flow.goldenWrite).length, 2);
});
