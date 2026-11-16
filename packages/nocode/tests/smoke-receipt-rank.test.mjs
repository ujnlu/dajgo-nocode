// 「同样三条流程,只要挑对实体就能入账」。
//
// NightPOS 那一跑:smoke 七项检查全绿,`receipts: { probed: 1, banked: 0, unbanked:
// ["Order.create: smoke 这一轮没有抓到(或没有抓通)这个动词,没有可入账的凭证"] }`,
// judge --business 因此在 72 分上 disqualified。三条流程全花在 Merchant 上 —— 商品目录
// 声明在最前,而排序的前四项(未覆盖的动词、未覆盖的实体、有生命周期、未覆盖的角色)在
// Merchant.* 与 Order.* 之间是平手,平手按声明顺序。
//
// 这里钉的是新加的第五项:能兑现一张待入账的收据加 4 分;它要能在同档之间起作用,但压不过
// 动词覆盖(16)也压不过实体覆盖(8);不传这个集合时,选出来的流程与改动前逐字相同。
//
// 2026-09-09 在一份复刻的 NightPOS 上双臂实测:A 臂(`NOCODE_SMOKE_RECEIPT_RANK=off`)
// banked 0 / judge --business 75 分 disqualified,B 臂 banked 1 / 100 分 good,两臂的
// ranMs 差 0.4%。
import assert from 'node:assert/strict';
import test from 'node:test';
import { smokeFlows } from '../scripts/smoke.mjs';

// NightPOS 的形状:目录实体(Merchant)声明在前,单据实体(Order)在后,两张表都由 admin
// 一个角色全权画出 create/update/delete,谁都没有状态机 —— 前四项因此完全平手。
const nightPos = () => ({
  app: {
    audience: 'tob',
    entities: [
      { name: 'Merchant', fields: [{ name: 'title', type: 'text' }] },
      { name: 'Order', fields: [{ name: 'code', type: 'text' }] },
    ],
    roles: {
      defaultRole: 'admin',
      roles: {
        admin: {
          entities: {
            Merchant: { read: true, create: true, update: true, delete: true },
            Order: { read: true, create: true, update: true, delete: true },
          },
        },
      },
    },
    views: [
      { id: 'merchant-list', type: 'List', entity: 'Merchant', route: '/merchants', actions: ['create', 'update', 'delete'] },
      { id: 'order-list', type: 'List', entity: 'Order', route: '/orders', actions: ['create', 'update', 'delete'] },
    ],
  },
});

const picked = flows => flows.filter(flow => flow.kind === 'mutation').map(flow => `${flow.entity}.${flow.verb}`);

test('不传 receiptWanted 时,选出来的流程与改动前逐字相同', () => {
  // 改动前的四项权重(8/4/2/1)在这份契约上给出的就是这三条:动词覆盖先要走遍
  // create/update/delete,实体覆盖把第二条挪到 Order,第三条 Merchant.delete 与
  // Order.delete 打平,平手按声明顺序。Order.create 一次也没被按过 —— 这正是欠着的那张。
  const { flows } = smokeFlows(nightPos(), { max: 3 });
  assert.deepEqual(picked(flows), ['Merchant.create', 'Order.update', 'Merchant.delete']);
  // 空集合与 null 是同一件事:没有欠着的收据,就没有第五项可加。
  assert.deepEqual(picked(smokeFlows(nightPos(), { max: 3, receiptWanted: new Set() }).flows), picked(flows));
});

test('欠着 Order.create 时,同一份预算把它按了', () => {
  const { flows } = smokeFlows(nightPos(), { max: 3, receiptWanted: new Set(['Order.create']) });
  assert.deepEqual(picked(flows), ['Order.create', 'Merchant.update', 'Merchant.delete']);
  // 预算没有被撑大:仍然是三条,只是第一条换了实体。
  assert.equal(flows.length, 3);
});

test('收据项压不过动词覆盖:第二张收据换不来一个没被按过的动词', () => {
  // 两张收据都欠在 Merchant 上。第一轮 Merchant.create 入选(25+4)之后,第二轮里
  // Merchant.update 得 16+0+0 = 16(收据没欠在它头上)、Order.update 得 16+8 = 24,而
  // 已经被按过的 Merchant.create 就算还欠着也只剩 0+8+4 = 12 —— 动词覆盖赢,选出来的
  // 三条与不传集合时一模一样。
  const { flows } = smokeFlows(nightPos(), {
    max: 3, receiptWanted: new Set(['Merchant.create', 'Merchant.update']),
  });
  assert.deepEqual(picked(flows), ['Merchant.create', 'Order.update', 'Merchant.delete']);
});

test('收据项压不过实体覆盖:同一个实体的第二张收据换不来一个没被采过的实体', () => {
  // 两张收据都欠在 Merchant 上,第一轮按声明顺序落在 Merchant.update。第二轮:
  // Merchant.delete 16+0+4 = 20,Order.create 16+8+0 = 24 —— 实体覆盖赢。
  const { flows } = smokeFlows(nightPos(), {
    max: 3, receiptWanted: new Set(['Merchant.update', 'Merchant.delete']),
  });
  assert.deepEqual(picked(flows).slice(0, 2), ['Merchant.update', 'Order.create']);
});

test('同一份契约每次跑出同一批流程', () => {
  const wanted = new Set(['Order.create', 'Order.update']);
  const once = picked(smokeFlows(nightPos(), { max: 3, receiptWanted: wanted }).flows);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.deepEqual(picked(smokeFlows(nightPos(), { max: 3, receiptWanted: wanted }).flows), once);
  }
});
