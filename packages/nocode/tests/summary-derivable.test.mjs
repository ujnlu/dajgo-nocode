// 汇总数能不能从同页可见行推出来 —— D1.5 那条 0.3。
//
// 实测现象:一张台账视图顶上印一个合计,而同页可见的列里既没有对手方、也没有状态、更没有那条
// 被求和的金额列本身。读者看见「结算总额 ¥217,899」却没有任何一行能加出这个数,于是那条要求
// 只能记成 unverified —— 与没做同分。
//
// 数字本身是对的(服务端按声明的 aggregate 在整个实体上算),坏的是**可核对性**。所以没有任何
// 一条数值断言抓得到它:数字错了会有人算出不一致,数字对但无从下手时全绿。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import {
  pageNodes, summaryDerivabilityProblems, visibleFieldNames,
} from '../scripts/summary-derivable.mjs';
import { sharedFile } from './paths.mjs';

/** 一页:数字在上、表在下,那是 `dashboard-view.tsx` 第 881 行画出来的形状。 */
const ledger = ({ columns, field = 'amount', aggregate = 'sum' } = {}) => [{
  id: 'settlement-ledger',
  type: 'CompositeView',
  children: [
    { inline: { id: 'kpi', type: 'StatsGridView', entity: 'Settlement', stats: [{ label: '结算总额', field, aggregation: aggregate }] } },
    { inline: { id: 'table', type: 'EntityList', entity: 'Settlement', columns } },
  ],
}];

test('合计依赖的那一列同页不可见时报出来 —— 读者加不出这个数', () => {
  const problems = summaryDerivabilityProblems(
    ledger({ columns: ['settlementNo', 'serviceCase', 'status'] }));
  assert.equal(problems.length, 1);
  assert.equal(problems[0].view, 'settlement-ledger');
  assert.equal(problems[0].field, 'amount');
  assert.equal(problems[0].aggregate, 'sum');
  assert.match(problems[0].what, /cannot be checked against anything visible on its own page/u);
  // 报文要把「同页看得见什么」摊开,作者才知道差的是哪一列而不是整页都不对。
  assert.match(problems[0].detail, /settlementNo, serviceCase, status/u);
  // 三条出路都要写出来 —— 这三条都是产品决定,所以只能报不能补。
  assert.match(problems[0].detail, /`columns` of a list on this page/u);
  assert.match(problems[0].detail, /`dashboardTables`/u);
  assert.match(problems[0].detail, /that entity's own list View/u);
});

test('那一列在同页某张表的 columns 里就不报 —— 声明得对的样子长这样', () => {
  assert.deepEqual(
    summaryDerivabilityProblems(ledger({ columns: ['settlementNo', 'serviceCase', 'amount', 'status'] })),
    [],
  );
});

test('可见性按整页取并集,不按声明它的那个节点 —— 数字在上、表在下是同一个 ViewRoot', () => {
  // 汇总挂在 StatsGridView 上,列在隔壁的 EntityList 上:读者一次滚动之内两者都看得见。
  const problems = summaryDerivabilityProblems([{
    id: 'hub',
    type: 'CompositeView',
    children: [
      { inline: { id: 'kpi', type: 'StatsGridView', stats: [{ label: '营业额', field: 'totalAmount', aggregation: 'sum' }] } },
      { inline: { id: 'orders', type: 'EntityList', entity: 'Order', columns: ['orderNo', 'totalAmount'] } },
    ],
  }]);
  assert.deepEqual(problems, []);
});

test('跨页不算 —— 要翻另一张页面才核对得了的合计已经不是自解释的', () => {
  const problems = summaryDerivabilityProblems([
    { id: 'hub', type: 'StatsGridView', stats: [{ label: '营业额', field: 'totalAmount', aggregation: 'sum' }] },
    { id: 'orders', type: 'EntityList', entity: 'Order', columns: ['orderNo', 'totalAmount'] },
  ]);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].view, 'hub');
});

test('count 不问 —— 它数的是行,不读任何一列,那条依赖根本不存在', () => {
  // 契约自己说的:`business/types.ts` 里 `field` is present only for `sum` and `average`。
  assert.deepEqual(summaryDerivabilityProblems([{
    id: 'kpi', type: 'StatsGridView', entity: 'Task',
    stats: [{ label: '任务数', aggregation: 'count' }],
  }]), []);
  // 就算有人给 count 写了 field,也不问:count 那一支读的是 `records.length`。
  assert.deepEqual(summaryDerivabilityProblems([{
    id: 'kpi', type: 'StatsGridView', entity: 'Task',
    stats: [{ label: '任务数', field: 'amount', aggregation: 'count' }],
  }]), []);
});

test('min / max 不问 —— 它们指着某一行,可核对性由那一行自己承担', () => {
  for (const aggregate of ['min', 'max']) {
    assert.deepEqual(
      summaryDerivabilityProblems(ledger({ columns: ['settlementNo'], aggregate })),
      [],
      `${aggregate} 被问了 —— 它只指一行,不需要整页的行都在`,
    );
  }
});

test('average 与 avg 两种拼法都问 —— 它们和 sum 一样把每一行都读进去', () => {
  for (const aggregate of ['average', 'avg']) {
    const problems = summaryDerivabilityProblems(ledger({ columns: ['settlementNo'], aggregate }));
    assert.equal(problems.length, 1, `${aggregate} 没被问`);
    assert.equal(problems[0].aggregate, aggregate);
  }
});

test('metrics 和 stats 是同一件事的两种写法,两边都问', () => {
  const problems = summaryDerivabilityProblems([{
    id: 'dash', type: 'Dashboard', entity: 'Invoice',
    columns: ['invoiceNo'],
    metrics: [{ label: '账单总额', entity: 'Invoice', field: 'amount', aggregate: 'sum' }],
  }]);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].field, 'amount');
});

test('没指名 field 的汇总不问 —— 没有依赖可查', () => {
  assert.deepEqual(summaryDerivabilityProblems([{
    id: 'kpi', type: 'StatsGridView', stats: [{ label: '合计', aggregation: 'sum' }],
  }]), []);
  assert.deepEqual(summaryDerivabilityProblems([{
    id: 'kpi', type: 'StatsGridView', stats: [{ label: '合计', field: '   ', aggregation: 'sum' }],
  }]), []);
});

test('四个可见性键都算 —— 它们都会把值印到读者眼前', () => {
  for (const key of ['columns', 'summaryFields', 'fields', 'inlineFields']) {
    assert.deepEqual(
      summaryDerivabilityProblems(ledger({ columns: undefined })
        .map(page => ({
          ...page,
          children: [page.children[0], { inline: { id: 'table', type: 'EntityList', [key]: ['amount'] } }],
        }))),
      [],
      `${key} 没被当成可见列`,
    );
  }
});

test('columns: 3 这种栅格数不当字段名 —— CatalogView 用它表示列数', () => {
  const names = visibleFieldNames({ type: 'CatalogView', columns: 3, summaryFields: ['flavor'] });
  assert.deepEqual([...names], ['flavor']);
});

test('对象形态的列声明按 field / name 取名字', () => {
  const names = visibleFieldNames({ columns: [{ field: 'amount' }, { name: 'status' }, 'plain'] });
  assert.deepEqual([...names].sort(), ['amount', 'plain', 'status']);
});

test('空与畸形输入不炸,也不无中生有', () => {
  assert.deepEqual(summaryDerivabilityProblems(undefined), []);
  assert.deepEqual(summaryDerivabilityProblems([]), []);
  assert.deepEqual(summaryDerivabilityProblems([null, 'x', 42]), []);
  assert.deepEqual(summaryDerivabilityProblems([{ id: 'a', type: 'EntityList' }]), []);
  assert.deepEqual(pageNodes(undefined), []);
  assert.deepEqual([...visibleFieldNames(undefined)], []);
  assert.deepEqual([...visibleFieldNames({ columns: 'amount' })], []);
});

// ---------------------------------------------------------------------------------------
// 语料标定。命中率是这条判据的说服力本身:低了说明在问一个不存在的问题,高到接近全部说明判据
// 退化成了「凡是有汇总都报」。

const packsRoot = async () => sharedFile('IndustryPacks');

const allDefinitions = async () => {
  const root = await packsRoot();
  const out = [];
  for (const tier of readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory())) {
    const tierDir = path.join(root, tier.name);
    for (const pack of readdirSync(tierDir, { withFileTypes: true }).filter(entry => entry.isDirectory())) {
      const file = path.join(tierDir, pack.name, 'app-definition.json');
      try {
        out.push({ pack: pack.name, definition: JSON.parse(readFileSync(file, 'utf8')) });
      } catch {
        // 不是每个目录都有 app-definition.json;缺的不是这条判据的账。
      }
    }
  }
  return out;
};

test('语料标定:417 个包里 114 条按行求和的汇总,64 条同页看不见被求和的那一列', async () => {
  const packs = await allDefinitions();
  // 读不全语料时报红而不是空扫描 —— 一次空扫描会把「读不到」印成「没问题」。
  assert.ok(packs.length >= 400, `只读到 ${packs.length} 个包,语料不完整,标定不能作数`);

  let asked = 0;
  let hit = 0;
  const byPack = new Map();
  for (const { pack, definition } of packs) {
    const views = definition?.app?.views ?? [];
    // 分母:声明了 sum/average 且指名 field 的汇总条数。
    for (const page of views) {
      for (const node of pageNodes(page)) {
        for (const summary of [...(node.stats ?? []), ...(node.metrics ?? [])]) {
          const aggregate = String(summary?.aggregation ?? summary?.aggregate ?? '').toLowerCase();
          if (!['sum', 'average', 'avg'].includes(aggregate)) continue;
          if (typeof summary?.field !== 'string' || summary.field.trim() === '') continue;
          asked += 1;
        }
      }
    }
    const problems = summaryDerivabilityProblems(views);
    hit += problems.length;
    if (problems.length > 0) byPack.set(pack, problems.length);
  }

  assert.equal(asked, 114, '按行求和的汇总条数变了 —— 语料动过,重新标定,别改阈值');
  assert.equal(hit, 64, '命中数变了 —— 语料动过,重新标定');
  // 过半,而且离「凡有汇总都报」还远:另外 50 条是声明得对的样子。
  assert.ok(hit / asked > 0.5 && hit / asked < 0.7, `命中率 ${(hit / asked * 100).toFixed(1)}% 落在标定之外`);

  // 实测那两条形状要在命中里,否则这道门没有在问实测的那个问题。
  assert.ok(byPack.has('funeral-service-operations'), 'funeral-service-operations 没被命中 —— 它正是实测那条台账');
  assert.ok(byPack.has('restaurant-management'), 'restaurant-management 没被命中');
});

test('语料反证:8 张 aggregations 台账一条都不报 —— 它们把被求和那一列写在自己的 columns 里', async () => {
  const packs = await allDefinitions();
  assert.ok(packs.length >= 400, `只读到 ${packs.length} 个包`);
  // 这几个包的台账视图声明了 `aggregations`,且每一张都把那一列列了出来。
  for (const name of [
    'booking-platform-admin-operations', 'community-meal-service', 'creator-campaign-management',
    'library-circulation-archive', 'multi-tenant-workforce-compliance', 'ai-credits-saas-portal',
  ]) {
    const found = packs.find(entry => entry.pack === name);
    assert.ok(found, `${name} 不在语料里了`);
    const ledgers = (found.definition?.app?.views ?? []).flatMap(page => pageNodes(page))
      .filter(node => Array.isArray(node.aggregations) && node.aggregations.length > 0);
    assert.ok(ledgers.length > 0, `${name} 里找不到声明 aggregations 的台账视图`);
    for (const node of ledgers) {
      const visible = visibleFieldNames(node);
      for (const aggregation of node.aggregations) {
        assert.ok(visible.has(aggregation.field),
          `${name} 的 ${node.id} 求和 ${aggregation.field} 却没列出来 —— 这条反证不成立了`);
      }
    }
  }
});
