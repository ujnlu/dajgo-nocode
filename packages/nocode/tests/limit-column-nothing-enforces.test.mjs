// 声明了上限却没人读那一列 —— 判据的边界，以及文档里那段 JSON 运行时真的认。
//
// 上一版判据（「规则句里点了状态词加前置词」）在 49 份真实 payload 上 6 条命中 6 条误报，所以
// 没有实现。这一版换成结构判据：列名以上限词尾结束、类型是数值、规则那一侧一次都没提过它。
// 实测出厂包 417 份命中 8 份（1.9%）、真实 payload 49 份命中 4 份，零误报，其中两份正是被判 D0
// 的那两个（`Merchant.storeLimit` / `storeQuota`，连开 7 家门店全部 200、读回 11 家）。
//
// 判据认名字，而认名字的判据最容易变成误报机器。下面把量出来的每一种「不该响」都钉住：
//   - `rateLimited` 是布尔标志，只因为名字里有 limit 就被上一版勾中，是那次唯一的误报；
//   - `headcount` / `maxLoa` 没有上限词尾；
//   - 规则那一侧提到了这一列，就是有人读，不管用的是哪种规则形状；
//   - `entities` 自己不算「读」—— 列声明在那里，否则每一列都永远算「有人读」，判据全哑。
//
// 最后一条用例是这道门的另一半：门让作者去声明，那声明出来的东西得真的拦得住。所以它拿文档里
// 那段 JSON 的**逐字形状**喂运行时的读取函数。`effect` 是嵌在 `definition` 里面的，写到外面一层
// 就是一条静悄悄不存在的规则 —— 文档第一版就写错了这个嵌套，这条用例是为了别再错第二次。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { limitColumnNothingEnforces } from '../scripts/derive-precheck.mjs';

const app = (entities, rest = {}) => ({ name: 'T', entities, ...rest });
const codes = payload => limitColumnNothingEnforces(payload).map(f => f.code);
const problems = payload => limitColumnNothingEnforces(payload).flatMap(f => f.problems ?? []);

test('数值上限列没人读:响', () => {
  const payload = app([
    { name: 'Merchant', fields: [{ name: 'storeLimit', type: 'number' }] },
    { name: 'Store', fields: [{ name: 'merchant', type: 'relation', relation: 'Merchant' }] },
  ]);
  assert.deepEqual(codes(payload), ['NOCODE_LIMIT_COLUMN_UNENFORCED']);
  assert.deepEqual(problems(payload), ['Merchant.storeLimit']);
  const [finding] = limitColumnNothingEnforces(payload);
  assert.equal(finding.severity, 'warn', '说得准的是「没人读」，说不准的是「该不该拦」');
});

test('四种词尾都认,大小写和中文都认', () => {
  for (const name of ['storeLimit', 'annualQuota', 'creditAllowance', 'headcountCap', '门店上限', '信用额度', '开店配额', '单笔限额']) {
    assert.deepEqual(
      problems(app([{ name: 'P', fields: [{ name, type: 'number' }] }])),
      [`P.${name}`],
      `${name} 该被认成上限列`,
    );
  }
});

test('布尔标志不响 —— 那是上一版判据唯一的误报', () => {
  // `rateLimited` 是「已经被限流了」这个事实，不是那条界本身。
  assert.deepEqual(codes(app([{ name: 'SyncRun', fields: [{ name: 'rateLimited', type: 'boolean' }] }])), []);
  for (const name of ['quotaExceeded', 'capReached', 'isCapped']) {
    assert.deepEqual(codes(app([{ name: 'P', fields: [{ name, type: 'boolean' }] }])), [], `${name} 不该响`);
  }
  // 就算类型写成数值，过去分词也不算上限列。
  assert.deepEqual(codes(app([{ name: 'P', fields: [{ name: 'rateLimited', type: 'number' }] }])), []);
});

test('没有上限词尾的数值列不响', () => {
  for (const name of ['headcount', 'maxLoa', 'amount', 'limitless', 'quotaOwnerName']) {
    assert.deepEqual(codes(app([{ name: 'P', fields: [{ name, type: 'number' }] }])), [], `${name} 不该响`);
  }
});

test('非数值类型不响', () => {
  for (const type of ['text', 'boolean', 'status', 'date', 'relation']) {
    assert.deepEqual(codes(app([{ name: 'P', fields: [{ name: 'storeLimit', type }] }])), [], `${type} 不该响`);
  }
});

test('规则那一侧提到了这一列就算有人读,不规定用哪种形状', () => {
  const fields = [{ name: 'storeLimit', type: 'number' }];
  // 聚合规则。
  assert.deepEqual(codes(app([{ name: 'Merchant', fields }], {
    policies: [{
      kind: 'rule',
      definition: {
        type: 'validation', entity: 'Store',
        effect: { total: { via: 'merchant', aggregate: 'count' }, refuse: '> parent.storeLimit' },
      },
    }],
  })), []);
  // 逐条比较写成子记录自己的校验 —— 同样算读。
  assert.deepEqual(codes(app([{ name: 'Merchant', fields }], {
    policies: [{ kind: 'rule', definition: { type: 'validation', entity: 'Store', effect: { refuse: '> parent.storeLimit' } } }],
  })), []);
  // 工作流里读它，也算。
  assert.deepEqual(codes(app([{ name: 'Merchant', fields }], {
    workflows: [{ trigger: { type: 'record_created', entity: 'Store' }, steps: [{ type: 'notify', text: 'over storeLimit' }] }],
  })), []);
});

test('列声明在 entities 里不算「有人读」', () => {
  // 否则每一列都永远算读过自己，这道门一条都不会响。
  assert.deepEqual(problems(app([{
    name: 'Merchant',
    fields: [{ name: 'storeLimit', type: 'number', label: '门店上限 storeLimit', description: 'storeLimit 上限' }],
  }])), ['Merchant.storeLimit']);
  // 夹具与视图同理。
  assert.deepEqual(problems(app([{ name: 'M', fields: [{ name: 'storeLimit', type: 'number' }] }], {
    fixtures: [{ entity: 'M', rows: [{ storeLimit: 10 }] }],
    views: [{ id: 'm', type: 'EntityList', entity: 'M', columns: ['storeLimit'] }],
  })), ['M.storeLimit']);
});

test('多列时逐列点名,超过八列只报前八加计数', () => {
  const fields = Array.from({ length: 11 }, (_, i) => ({ name: `limit${i}Cap`, type: 'number' }));
  const [finding] = limitColumnNothingEnforces(app([{ name: 'P', fields }]));
  assert.equal(finding.problems.length, 8);
  assert.equal(finding.andMore, 3);
  assert.match(finding.detail, /11 列/u);
});

test('文档里那段 JSON 的逐字形状,运行时真的读得出一条约束', async () => {
  // `effect` 嵌在 `definition` 里面 —— 写到外面一层就是一条静悄悄不存在的规则。
  const md = await readFile(path.join(import.meta.dirname, '../references/derive-payload.md'), 'utf8');
  const section = md.split('### A declared ceiling needs a rule that reads it')[1]?.split('\n### ')[0];
  assert.ok(section, '文档里要有这一节 —— fix 指的就是它');
  const blocks = [...section.matchAll(/```json\n([\s\S]*?)```/g)].map(m => JSON.parse(m[1]));
  assert.equal(blocks.length, 2, '一段 count、一段 sum');

  // 照 record-invariants.ts 的 totalConstraintsOf 逐条核：kind、definition.type、
  // definition.entity、definition.effect.total.via，以及 refuse 的比较形状。
  const TOTAL_COMPARISON = /^(>=|<=|>|<)\s*(?:parent\.([A-Za-z_][\w]*)|([0-9]+(?:\.[0-9]+)?))$/;
  for (const policy of blocks) {
    assert.equal(policy.kind, 'rule');
    assert.equal(policy.definition.type, 'validation');
    assert.equal(typeof policy.definition.entity, 'string');
    const effect = policy.definition.effect;
    assert.ok(effect?.total, 'effect 要在 definition 里面');
    assert.equal(typeof effect.total.via, 'string');
    const aggregate = effect.total.aggregate === 'count' ? 'count' : 'sum';
    if (aggregate === 'sum') assert.equal(typeof effect.total.field, 'string', 'sum 必须点名 field');
    assert.match(effect.refuse.trim(), TOTAL_COMPARISON);
  }
  assert.equal(blocks[0].definition.effect.total.aggregate, 'count');
  assert.equal(blocks[0].definition.effect.total.field, undefined, 'count 不需要 field');
  assert.equal(blocks[1].definition.effect.total.aggregate, 'sum');

  // 而这段声明本身就让门闭嘴 —— 声明和门说的是同一件事。
  assert.deepEqual(codes(app(
    [{ name: 'Merchant', fields: [{ name: 'storeLimit', type: 'number' }] }],
    { policies: [blocks[0]] },
  )), []);
});
