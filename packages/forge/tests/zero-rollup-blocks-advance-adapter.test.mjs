// 「子行一条都没有的父记录不许往前走」—— 在真的适配器上跑一遍。
//
// 纯函数那一半在 `tests/zero-rollup-blocks-advance.test.mjs`(判据与边界在那里说清楚);这里问的
// 是另一件事:`repository.ts` 有没有真的把**算过 rollup 的**那一行喂给它,并且真的抛 400。
// 这个仓库为「读源码断言一行还在」的检查付过不止一次代价,所以拒绝与放行两侧都由真的
// create / update 说。
//
// 由来是评测 frappe-complex-03 的 D0 blocker,逐字:「以 Developer 创建 JUDGE-R1-001 时未录入
// 任何商品或支付,界面显示 Eklendi;详情显示 Sale total ₺0、Payment total ₺0,随后交付动作仍
// 成功并回读为 delivered」。Final 0.026,D0=0.10 —— D0 是乘数,扣的是全部。
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DOMAIN = path.join(
  HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain',
);

process.env.VITEST = '1';
process.env.APP_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'forge-zero-rollup-'));
register('./adapter-resolver.mjs', import.meta.url);

const text = name => ({
  name, label: name, sourceType: 'text', logicalType: 'string', nullable: true,
});
const status = (name, options) => ({
  name, label: name, sourceType: 'status', logicalType: 'enum', nullable: false, options,
});
const money = name => ({
  name, label: name, sourceType: 'number', logicalType: 'number', nullable: true,
});

const { domainPlan } = await import(pathToFileURL(path.join(DOMAIN, 'plan.ts')).href);

// 一个销售单头 + 它的条目。单头上那一列 `saleTotal` 是对条目的无过滤 sum rollup ——
// 也就是那份交付的详情页上印着 ₺0 的那一列。
domainPlan.entities.push(
  {
    name: 'ZrSale',
    label: 'Sale',
    primaryField: 'code',
    stateField: 'status',
    fields: [
      { ...text('code'), nullable: false },
      {
        name: 'saleTotal', label: 'saleTotal', sourceType: 'number', logicalType: 'number',
        nullable: true,
        rollup: { entity: 'ZrSaleItem', via: 'sale', aggregate: 'sum', field: 'lineTotal' },
      },
      text('note'),
      status('status', ['draft', 'delivered', 'cancelled']),
    ],
  },
  {
    name: 'ZrSaleItem',
    label: 'Sale item',
    primaryField: 'sku',
    fields: [
      { ...text('sku'), nullable: false },
      {
        name: 'sale', label: 'sale', sourceType: 'relation', logicalType: 'relation',
        nullable: true, relation: 'ZrSale',
      },
      money('lineTotal'),
    ],
  },
  // 同一个形状,但产品把这道门显式关掉了 —— 免费订单、赠品单那一半。
  {
    name: 'ZrGift',
    label: 'Gift order',
    primaryField: 'code',
    stateField: 'status',
    requireChildren: false,
    fields: [
      { ...text('code'), nullable: false },
      {
        name: 'giftTotal', label: 'giftTotal', sourceType: 'number', logicalType: 'number',
        nullable: true,
        rollup: { entity: 'ZrSaleItem', via: 'sale', aggregate: 'sum', field: 'lineTotal' },
      },
      status('status', ['draft', 'delivered']),
    ],
  },
);
domainPlan.stateMachines.push(
  {
    id: 'zr-sale-status',
    entity: 'ZrSale',
    field: 'status',
    states: ['draft', 'delivered', 'cancelled'],
    transitions: [
      { from: ['draft'], to: 'delivered', label: '交付' },
      { from: ['draft', 'delivered'], to: 'cancelled', label: '取消', terminalType: 'cancelled' },
    ],
  },
  {
    id: 'zr-gift-status',
    entity: 'ZrGift',
    field: 'status',
    states: ['draft', 'delivered'],
    transitions: [{ from: ['draft'], to: 'delivered', label: '交付' }],
  },
);
domainPlan.policies.push({ kind: 'role', id: 'zrboss', definition: { label: 'boss', access: '*' } });

const { domainRepository: repo } = await import(pathToFileURL(path.join(DOMAIN, 'repository.ts')).href);
const boss = { id: 'zr-boss', role: 'zrboss' };

test('适配器:没有任何条目的销售交付不出去 —— 这正是那份交付放过去的那一步', () => {
  const sale = repo.create('ZrSale', { code: 'JUDGE-R1-001', status: 'draft' }, boss);
  // 建单本身要过:子记录要引用父记录,所以创建那一刻它们不可能存在。一张空草稿是对的。
  assert.equal(sale.code, 'JUDGE-R1-001');
  assert.throws(
    () => repo.update('ZrSale', sale.id, { status: 'delivered' }, sale.version, boss),
    /ZrSale has no saleTotal rows yet/u,
  );
});

test('适配器:补上一条条目之后,同一次交付就走得通', () => {
  const sale = repo.create('ZrSale', { code: 'JUDGE-R1-002', status: 'draft' }, boss);
  repo.create('ZrSaleItem', { sku: 'SKU-1', sale: sale.id, lineTotal: 1400 }, boss);
  const delivered = repo.update('ZrSale', sale.id, { status: 'delivered' }, sale.version, boss);
  assert.equal(delivered.status, 'delivered');
});

test('适配器:合计现算,客户端自己送一个非零值糊不过去', () => {
  // rollup 是读时计算、从不落库。拿 `merged` 上那一列判等于让被校验的一方自己报分。
  const sale = repo.create('ZrSale', { code: 'JUDGE-R1-003', status: 'draft' }, boss);
  assert.throws(
    () => repo.update('ZrSale', sale.id, { status: 'delivered', saleTotal: 999999 }, sale.version, boss),
    /ZrSale has no saleTotal rows yet/u,
  );
});

test('适配器:空草稿始终能作废 —— 这道门不能是一个没有出口的房间', () => {
  // 一张填错了的空草稿必须能取消,否则这道校验会把它永远锁在 draft 上:交付要先补条目,
  // 而作废也要先补条目,那这条记录就没有任何出路了。
  //
  // 放行靠的不是状态名,而是 `closed-record.ts` 已经算好的那一份「关闭态」——一个被终态边指到
  // 且没有任何出边的状态。`required-children.ts` 的关闭态例外解决的是同一个问题,两族用的是
  // 同一处定义,所以「往前」和「收摊」不会各说各话。
  const sale = repo.create('ZrSale', { code: 'JUDGE-R1-004', status: 'draft' }, boss);
  const cancelled = repo.update('ZrSale', sale.id, { status: 'cancelled' }, sale.version, boss);
  assert.equal(cancelled.status, 'cancelled');
});

test('适配器:后续状态间的流转不再问 —— 已交付的单子还改得动', () => {
  const sale = repo.create('ZrSale', { code: 'JUDGE-R1-005', status: 'draft' }, boss);
  const item = repo.create('ZrSaleItem', { sku: 'SKU-2', sale: sale.id, lineTotal: 200 }, boss);
  const delivered = repo.update('ZrSale', sale.id, { status: 'delivered' }, sale.version, boss);
  // 把条目删掉,合计回到 0 —— 然后走 delivered → cancelled。这一次不是「离开初态」,所以
  // 不判。一笔已经推进过的单子必须还能被收尾。
  repo.remove('ZrSaleItem', item.id, item.version, boss);
  const cancelled = repo.update('ZrSale', sale.id, { status: 'cancelled' }, delivered.version, boss);
  assert.equal(cancelled.status, 'cancelled');
});

test('适配器:普通编辑一句话都不说', () => {
  const sale = repo.create('ZrSale', { code: 'JUDGE-R1-006', status: 'draft' }, boss);
  // 没动状态列 —— 这道门只在推进时说话,不该把一张空草稿的备注也锁住。
  const noted = repo.update('ZrSale', sale.id, { note: '等客人确认' }, sale.version, boss);
  assert.equal(noted.note, '等客人确认');
});

test('适配器:显式关掉的实体照旧放行 —— 免费订单、赠品单那一半', () => {
  const gift = repo.create('ZrGift', { code: 'GIFT-1', status: 'draft' }, boss);
  const delivered = repo.update('ZrGift', gift.id, { status: 'delivered' }, gift.version, boss);
  assert.equal(delivered.status, 'delivered');
});
