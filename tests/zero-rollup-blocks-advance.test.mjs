// 「子行一条都没有的父记录不许往前走」—— `requireChildren` 这一族。
//
// 评测 frappe-complex-03(Final 0.026,D0=0.10)的第二个 blocker 逐字:「以 Developer 创建
// JUDGE-R1-001 时未录入任何商品或支付,界面显示 Eklendi;详情显示 Sale total ₺0、
// Payment total ₺0,随后交付动作仍成功并回读为 delivered」。一笔没有商品、没有付款的销售
// 被创建,然后被**交付**出去。
//
// 判据的钩子就在证据里:详情页**能显示** Sale total 和 Payment total,说明那个实体已经声明了
// 对子行的 rollup。一个声明了「这些子行的合计」的父记录,在合计为 0 时等于说「一条子行都没有」
// —— 而契约已经把那句话写在载荷里了,不需要作者再说一遍。
//
// 这一族是 `requireParentState` 的**镜像那一半**:那一族是「父记录的状态挡子记录的写入」
// (门店停业时不能开台),这一族是「子行的存在挡父记录的推进」(没有商品的销售不能交付)。
//
// 纯函数那一半在这里测,边界条件在这里说得清楚。
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const rules = await import(pathToFileURL(path.join(
  HERE,
  '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/record-invariants.ts',
)).href);

const plan = (policies, entities) => ({ policies, entities });
const rule = (id, entity, effect) => ({
  kind: 'rule',
  group: 'validation',
  id: `validation.${id}`,
  definition: { type: 'validation', entity, effect },
});

// ---------------------------------------------------------------------------------------
// 声明形态。

const SALE_NEEDS_ITEMS = rule('sale-needs-items', 'Sale', {
  requireChildren: { rollup: 'saleTotal' },
  message: '没有商品的销售不能推进',
});

test('requireChildren:合计为 0 时拒,有子行放行', () => {
  const [requirement] = rules.childRequirementsOf(plan([SALE_NEEDS_ITEMS]));
  assert.equal(requirement.entity, 'Sale');
  assert.equal(requirement.rollup, 'saleTotal');
  // 离开初态那一次推进:合计 0 = 一条子行都没有。
  assert.equal(
    rules.emptyRollupProblem(requirement, { saleTotal: 0 }, true),
    '没有商品的销售不能推进',
  );
  assert.equal(rules.emptyRollupProblem(requirement, { saleTotal: 1400 }, true), null);
});

test('requireChildren:只在离开初态那一次推进上判', () => {
  const [requirement] = rules.childRequirementsOf(plan([SALE_NEEDS_ITEMS]));
  // 后续状态间的流转不判 —— 一笔已经推进过的单子必须还能被收尾/取消,否则这道门是一个
  // 没有出口的房间。和 `required-children.ts` 的「关闭态例外」同一条理由。
  assert.equal(rules.emptyRollupProblem(requirement, { saleTotal: 0 }, false), null);
});

test('requireChildren:比不出来一律放行', () => {
  const [requirement] = rules.childRequirementsOf(plan([SALE_NEEDS_ITEMS]));
  // 那一列根本没送来、或者读不出数:这是「比不出来」,不是「不合法」。本文件反复出现的原则。
  for (const row of [{}, { saleTotal: null }, { saleTotal: '' }, { saleTotal: 'abc' }, { saleTotal: undefined }]) {
    assert.equal(rules.emptyRollupProblem(requirement, row, true), null);
  }
});

test('requireChildren:负数与非零一律放行 —— 判的是「一条都没有」,不是「金额不够」', () => {
  const [requirement] = rules.childRequirementsOf(plan([SALE_NEEDS_ITEMS]));
  // 一张全额折让的红单合计是负数,它有子行。这道门问的是存在性,不是金额的正负。
  assert.equal(rules.emptyRollupProblem(requirement, { saleTotal: -50 }, true), null);
  // 字符串形态的数同样是数 —— 表单 post 上来的是 "0" / "1400"。
  assert.equal(rules.emptyRollupProblem(requirement, { saleTotal: '1400' }, true), null);
  assert.equal(
    rules.emptyRollupProblem(requirement, { saleTotal: '0' }, true),
    '没有商品的销售不能推进',
  );
});

test('requireChildren:空声明不编译', () => {
  // 一个没写 rollup 名字的声明什么也没说,而把它读成「随便挑一列」会让这道门判在一个
  // 作者没指的列上。和 `uniqueConstraintsOf` 拒绝空数组同一条理由。
  assert.deepEqual(
    rules.childRequirementsOf(plan([
      rule('a', 'Sale', { requireChildren: {} }),
      rule('b', 'Sale', { requireChildren: { rollup: '' } }),
      rule('c', 'Sale', { requireChildren: { rollup: 42 } }),
      rule('d', 'Sale', { requireChildren: null }),
      rule('e', undefined, { requireChildren: { rollup: 'saleTotal' } }),
    ])),
    [],
  );
});

test('requireChildren:没写 message 时有一句默认的', () => {
  const [requirement] = rules.childRequirementsOf(plan([
    rule('f', 'Sale', { requireChildren: { rollup: 'saleTotal' } }),
  ]));
  assert.equal(requirement.message, 'Sale has no saleTotal rows yet');
});

// ---------------------------------------------------------------------------------------
// 合成形态 —— 这一族的全部意义所在。
//
// 文件里第 487-507 行那段注释记着为什么:round-32 NightPOS 五条手写服务端规则把 Final 从
// 0.6449 抬到 0.7468,而同一批 14 份交付里 9 份的 `business-rules.ts` 与模板逐字节相同。
// 一条要靠作者额外声明才存在的规则,在批量生成里等于不存在。所以判据必须能从契约里**已经有的
// 东西**机械地推出来。
//
// 量出来的:73 份载荷里 52 份声明过 rollup,而声明过 `requiresChildren` 的只有 4 份。

const composed = (fields, rollupName = 'saleTotal') => ({
  name: 'Sale',
  stateField: 'status',
  fields,
});

const ITEM_ROLLUP = {
  name: 'saleTotal',
  type: 'currency',
  rollup: { entity: 'SaleItem', via: 'sale', aggregate: 'sum', field: 'lineTotal' },
};
const LIFECYCLE = {
  name: 'status',
  type: 'status',
  transitions: [
    { from: 'draft', to: 'delivered', label: '交付', terminalType: 'completed' },
  ],
};

test('合成:一个带生命周期的实体上的无过滤 sum rollup,自己就是一条 requireChildren', () => {
  // 这是那 4 份声明过 `requiresChildren` 的载荷里**每一份**的形状:被要求的子行集合,恰好
  // 就是一条无过滤 rollup 聚合的那一批。所以推导不是猜的,是从既有声明里读出来的。
  const found = rules.childRequirementsOf(plan([], [composed([ITEM_ROLLUP, LIFECYCLE])]));
  assert.equal(found.length, 1, '合成出一条');
  assert.equal(found[0].entity, 'Sale');
  assert.equal(found[0].rollup, 'saleTotal');
  assert.equal(
    rules.emptyRollupProblem(found[0], { saleTotal: 0 }, true),
    found[0].message,
  );
});

test('合成:没有生命周期就不合成 —— 没有「推进」可判', () => {
  // 这一族判的是「离开初态那一次推进」。一个没有状态机的实体没有那一次,合成一条规则出来
  // 只会让它在每一次普通更新上说话。
  assert.deepEqual(rules.childRequirementsOf(plan([], [composed([ITEM_ROLLUP])])), []);
});

test('合成:带 where 的条件聚合不合成', () => {
  // `where` 说的是「哪些行算数」,于是它的 0 有第二种读法:子行有,但都被过滤掉了(全部已取消)。
  // 那是「金额为 0」而不是「一条都没有」,两句话在这道门上给相反的答案。
  const filtered = {
    name: 'saleTotal',
    type: 'currency',
    rollup: {
      entity: 'SaleItem', via: 'sale', aggregate: 'sum', field: 'lineTotal',
      where: { field: 'status', notIn: ['已取消'] },
    },
  };
  assert.deepEqual(rules.childRequirementsOf(plan([], [composed([filtered, LIFECYCLE])])), []);
});

test('合成:average / min / max 不合成 —— 它们的空集是 null,不是 0', () => {
  // `rollup-fields.ts` 自己写着:空集对 sum 和 count 是 0,而对 average/min/max 没有值。
  // 一个 null 在这道门上是「比不出来」,合成一条永远放行的规则只是噪音。
  for (const aggregate of ['average', 'min', 'max']) {
    const field = {
      name: 'saleAvg', type: 'currency',
      rollup: { entity: 'SaleItem', via: 'sale', aggregate, field: 'lineTotal' },
    };
    assert.deepEqual(
      rules.childRequirementsOf(plan([], [composed([field, LIFECYCLE])])),
      [],
      `${aggregate} 不该合成`,
    );
  }
});

test('合成:count 形态照样合成 —— 「有多少条」的 0 就是「一条都没有」', () => {
  const counting = {
    name: 'itemCount', type: 'number',
    rollup: { entity: 'SaleItem', via: 'sale', aggregate: 'count' },
  };
  const found = rules.childRequirementsOf(plan([], [composed([counting, LIFECYCLE])]));
  assert.equal(found.length, 1);
  assert.equal(found[0].rollup, 'itemCount');
});

test('合成:作者声明过的那一条压住合成的,他自己的话留下来', () => {
  // 和 `uniqueConstraintsOf` 同一条:作者写下的那一条带着 `effect.message`,那句话比默认
  // 句子对读者有用得多。
  const found = rules.childRequirementsOf(
    plan([SALE_NEEDS_ITEMS], [composed([ITEM_ROLLUP, LIFECYCLE])]),
  );
  assert.equal(found.length, 1, '同一个实体 + 同一列只留一条');
  assert.equal(found[0].message, '没有商品的销售不能推进');
});

test('合成:编译过的 plan 把状态机放在 stateMachines 上,那一份也要认', () => {
  // 同一件事在两种形状里各写了一遍:原始载荷把 `transitions` 挂在字段上,而**编译过的**
  // `DomainPlan`(运行时读的那一份)把状态机提到 `plan.stateMachines`。只认一种,这一族会在
  // 其中一条路上整体静默失效 —— 而静默失效正是这条缺陷本身的形状。
  const compiledPlan = {
    policies: [],
    entities: [composed([ITEM_ROLLUP, { name: 'status', type: 'status' }])],
    stateMachines: [{
      id: 'sale-status', entity: 'Sale', field: 'status',
      states: [{ value: 'draft' }, { value: 'delivered' }],
      transitions: [{ from: ['draft'], to: 'delivered', label: '交付' }],
    }],
  };
  const found = rules.childRequirementsOf(compiledPlan);
  assert.deepEqual(found.map(item => item.rollup), ['saleTotal']);
  // 状态机属于**另一个**实体时不算这个实体有生命周期。
  const other = { ...compiledPlan, stateMachines: [{ ...compiledPlan.stateMachines[0], entity: 'Invoice' }] };
  assert.deepEqual(rules.childRequirementsOf(other), []);
});

test('合成:显式开关能关掉整条 —— 免费订单、零余额账户、赠品单是合法的 0', () => {
  // rollup 为 0 有可能合法:一张全赠品的单、一个零余额的账户。所以这道合成必须留一个出口,
  // 和 `ParentStateRequirement.onAdvance` 留给「出库单要仓库在营业」那个出口同一个道理 ——
  // 默认值挑的是多数,而少数那一半要能一行关掉,不必改代码。
  const off = { ...composed([ITEM_ROLLUP, LIFECYCLE]), requireChildren: false };
  assert.deepEqual(rules.childRequirementsOf(plan([], [off])), []);
});

test('合成:关掉一列不影响同一个实体上另一列', () => {
  const second = {
    name: 'paymentTotal', type: 'currency',
    rollup: { entity: 'Payment', via: 'sale', aggregate: 'sum', field: 'amount' },
  };
  const entity = {
    ...composed([ITEM_ROLLUP, second, LIFECYCLE]),
    // 一份 PRD 说得出「未付款也能先发货」而说不出「没有商品也能发货」,所以关的是列,不是实体。
    requireChildren: { paymentTotal: false },
  };
  const found = rules.childRequirementsOf(plan([], [entity]));
  assert.deepEqual(found.map(item => item.rollup), ['saleTotal']);
});
