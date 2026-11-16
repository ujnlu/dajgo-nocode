import assert from 'node:assert/strict';
import test from 'node:test';
import { sharedFile, allPacks } from './paths.mjs';

// 「这一叠里一共多少钱」是父记录上最常见的一列，而这个栈里没有任何字段级公式——
// `derive` 自己的 `derived-field-nothing-writes` 就是这么说的。它说的是「对本记录自身列
// 求值」，而 总金额/应发合计/假期余额 从来不是那个形状：它们都是对**指向本记录的行**求和。
const { rollupsOf, rollupValuesFor } = await import(
  await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/rollup-fields.ts'));

const SUM = { entity: 'ClaimLine', via: 'claim', aggregate: 'sum', field: 'amount' };

test('声明不完整的 rollup 被忽略，而不是抛错', () => {
  const found = rollupsOf({ fields: [
    { name: 'ok', rollup: SUM },
    { name: 'noEntity', rollup: { via: 'claim', aggregate: 'sum', field: 'amount' } },
    { name: 'badAggregate', rollup: { ...SUM, aggregate: 'median' } },
    // sum 少了被求和的列，就是一个披着金额标签的计数
    { name: 'sumWithoutField', rollup: { entity: 'ClaimLine', via: 'claim', aggregate: 'sum' } },
    { name: 'plain' },
  ] });
  assert.deepEqual(found.map(item => item.name), ['ok']);
});

test('count 不需要被求和的列', () => {
  const found = rollupsOf({ fields: [
    { name: 'lines', rollup: { entity: 'ClaimLine', via: 'claim', aggregate: 'count' } },
  ] });
  assert.equal(found.length, 1);
  assert.equal(found[0].spec.field, undefined);
});

// 表单存目标的 id，`fixtures --apply` 存目标的身份串。只认一种的匹配器会在「种子行」和
// 「人手录入的行」之间挑一边算对，另一边恒为 0。
test('两种关系写法都算得上', () => {
  const parents = [{ id: 'p-1', claimNo: 'BX-0001' }];
  const values = rollupValuesFor(SUM, parents, 'claimNo', [
    { claim: 'p-1', amount: 100 },
    { claim: 'BX-0001', amount: 50 },
    { claim: 'p-2', amount: 999 },
  ]);
  assert.equal(values.get('p-1'), 150);
});

test('字符串金额也参与求和，非数字被跳过', () => {
  const values = rollupValuesFor(SUM, [{ id: 'p-1', claimNo: 'A' }], 'claimNo', [
    { claim: 'p-1', amount: '12.5' }, { claim: 'p-1', amount: '' },
    { claim: 'p-1', amount: null }, { claim: 'p-1', amount: 7 },
  ]);
  assert.equal(values.get('p-1'), 19.5);
});

test('汇总采用与字段校验一致的数字表示，跨领域不丢掉合法千分位或空白', () => {
  for (const [entity, via, field] of [['SalaryItem', 'employee', 'pay'], ['StockMovement', 'warehouse', 'quantity']]) {
    const spec = { entity, via, field, aggregate: 'sum' };
    const parents = [{ id: 'parent', title: 'Parent' }];
    const numbers = [1234.5, -250, 0, 17.25];
    const formatted = ['1,234.50', '- 250', '0', ' 17.25 '];
    for (const aggregate of ['sum', 'average', 'min', 'max', 'count']) {
      const numericRows = numbers.map(value => ({ [via]: 'parent', [field]: value }));
      const textRows = formatted.map(value => ({ [via]: 'parent', [field]: value }));
      assert.deepEqual(
        rollupValuesFor({ ...spec, aggregate }, parents, 'title', textRows),
        rollupValuesFor({ ...spec, aggregate }, parents, 'title', numericRows),
        `${entity}.${field} ${aggregate}`,
      );
    }
    const invalid = ['', ' ', 'not-money', '1x', null, undefined, NaN, Infinity, {}, [], true];
    const rows = invalid.map(value => ({ [via]: 'parent', [field]: value }));
    assert.equal(rollupValuesFor(spec, parents, 'title', rows).get('parent'), 0);
    assert.equal(rollupValuesFor({ ...spec, aggregate: 'min' }, parents, 'title', rows).get('parent'), null);
  }
});

// 没有明细时，「合计 0」和「计数 0」都是真话；「均值 0」不是——那是一个没人算过的数字。
test('空集合上 sum/count 是 0，average/min/max 是空', () => {
  const parents = [{ id: 'p-1', claimNo: 'A' }];
  const of = aggregate => rollupValuesFor(
    { ...SUM, aggregate }, parents, 'claimNo', []).get('p-1');
  assert.equal(of('sum'), 0);
  assert.equal(of('count'), 0);
  assert.equal(of('average'), null);
  assert.equal(of('min'), null);
  assert.equal(of('max'), null);
});

test('average / min / max', () => {
  const rows = [{ claim: 'p-1', amount: 10 }, { claim: 'p-1', amount: 20 }, { claim: 'p-1', amount: 30 }];
  const of = aggregate => rollupValuesFor(
    { ...SUM, aggregate }, [{ id: 'p-1', claimNo: 'A' }], 'claimNo', rows).get('p-1');
  assert.equal(of('average'), 20);
  assert.equal(of('min'), 10);
  assert.equal(of('max'), 30);
});

// 一行同时按 id 和身份串命中同一个父记录时不能被数两次。
test('同一子行不会被重复计入', () => {
  const values = rollupValuesFor(SUM, [{ id: 'X', claimNo: 'X' }], 'claimNo', [
    { claim: 'X', amount: 100 },
  ]);
  assert.equal(values.get('X'), 100);
});

// 这条能力值不值得做，钉在语料上：结构到处都是，只是以前没有办法声明它。
//
// 143/388 -> 144/398：`tob__smart-eldercare-platform` 原本 78 个实体里只有 8 个被任何关系
// 提到（10%，417 个包里的离群，基线 73.7%），32 张按老人存的记录表补上了指向 `Resident`
// 的关系列，于是它也成了「父—带金额的子」的一员。抬这个数的唯一正当理由是语料真的变了，
// 而不是判据被放宽 —— 判据一个字没改。
test('语料标定：144 个包、398 对「父—带金额的子」', async () => {
  const packs = await allPacks();
  const MONEY = new Set(['currency', 'number', 'percent']);
  let packsWith = 0; let pairs = 0;
  for (const pack of packs) {
    const entities = pack.entities ?? [];
    const byName = new Map(entities.map(entity => [entity.name, entity]));
    let hit = false;
    for (const child of entities) {
      for (const field of child.fields ?? []) {
        if (field.type !== 'relation' || !field.relationEntity) continue;
        const parent = byName.get(field.relationEntity);
        if (!parent || parent.name === child.name) continue;
        if (!(child.fields ?? []).some(item => MONEY.has(item.type))) continue;
        pairs += 1; hit = true;
      }
    }
    if (hit) packsWith += 1;
  }
  assert.equal(packsWith, 144);
  assert.equal(pairs, 398);
});
