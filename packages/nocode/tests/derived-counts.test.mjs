import test from 'node:test';
import assert from 'node:assert/strict';

import { derivedCountSlots, valueForField, varianceSlots } from '../scripts/fixtures.mjs';

// 一行里的数字互相矛盾,是这个仓库已经答过一次的问题——`discountedMoneySlots` 把「会员价」
// 变成「原价的一部分」,把「保证金」变成「起拍价的一小块」。那次的答案只认 `currency`。
//
// 出处是一份交付的车辆控制台:CSV 批次表八行,每一行的 `已导入 11 / 错误 12` 都大于
// `总行数 10`,验收判「明显逻辑错误」。三列都是 `number`,金额那条规则一眼都没看过它们。
const dealt = (fields) => {
  const slots = varianceSlots(fields);
  const derived = derivedCountSlots(fields, slots);
  const pool = new Map();
  return (index) => Object.fromEntries(fields.map((field) => {
    const extra = derived.has(field.name)
      ? {
        baseCountSlot: derived.get(field.name).slot,
        baseCountField: derived.get(field.name).base,
        ...(derived.get(field.name).complementOf
          ? { countComplementOf: derived.get(field.name).complementOf }
          : { countRatio: derived.get(field.name).ratio }),
      }
      : {};
    return [field.name, valueForField(
      { ownerEntity: 'Batch', ...field, ...extra }, index, true, pool, 'B', slots.get(field.name),
    )];
  }));
};

test('a part of a count is drawn out of the whole, not out of the next slot up', () => {
  const fields = [
    { name: 'fileName', label: '파일명', type: 'text' },
    { name: 'totalRows', label: '전체 행', type: 'number' },
    { name: 'importedRows', label: '등록 행', type: 'number' },
    { name: 'errorRows', label: '오류 행', type: 'number' },
  ];
  const row = dealt(fields);
  for (let index = 0; index < 8; index += 1) {
    const { totalRows, importedRows, errorRows } = row(index);
    assert.ok(importedRows <= totalRows, `已导入 ${importedRows} > 总数 ${totalRows}(第 ${index} 行)`);
    assert.ok(errorRows <= totalRows, `错误 ${errorRows} > 总数 ${totalRows}(第 ${index} 行)`);
    // 余数列是减出来的,所以两列的情形正好加成整体,而不只是各自小于它。
    assert.equal(importedRows + errorRows, totalRows, `第 ${index} 行加不起来`);
    assert.ok(Number.isInteger(importedRows) && importedRows >= 0);
  }
});

test('the base must say it is the whole; two unrelated numbers stay unrelated', () => {
  // 金额那一侧默认「第一列就是基数」是安全的:一行里的两个金额通常有关系。数字不是。
  // `房间数` 和 `楼层` 谁也不是谁的一部分,把后者算成前者的六成是编出来的关系。
  assert.equal(derivedCountSlots(
    [{ name: 'rooms', label: '房间数', type: 'number' }, { name: 'floor', label: '楼层', type: 'number' }],
    varianceSlots([{ name: 'rooms' }, { name: 'floor' }]),
  ).size, 0);

  // 先声明的部分不是后声明的整体的一部分:那是载荷从没说过的关系,和金额那条一样。
  const leading = [
    { name: 'done', label: '已完成数', type: 'number' },
    { name: 'total', label: '总数', type: 'number' },
  ];
  assert.equal(derivedCountSlots(leading, varianceSlots(leading)).size, 0);
});

test('the two shapes the shipped corpus actually declares', () => {
  // 416 个包、277 个含两个以上数字字段的实体,这条规则只命中这两个,两个都是真阳性。
  // 钉在这里是为了下一次放宽词表时,先看见它对语料的影响。
  const capacity = [
    { name: 'total', label: '总容量', type: 'number' },
    { name: 'booked', label: '已预订人数', type: 'number' },
    { name: 'left', label: '剩余容量', type: 'number' },
  ];
  const capacityRow = dealt(capacity)(3);
  assert.equal(capacityRow.booked + capacityRow.left, capacityRow.total, '已预订 + 剩余 = 总容量');

  const budget = [
    { name: 'amount', label: '预算总额', type: 'number' },
    { name: 'used', label: '已使用', type: 'number' },
  ];
  const budgetRow = dealt(budget)(2);
  assert.ok(budgetRow.used < budgetRow.amount, '已使用要低于预算总额');
  assert.ok(budgetRow.used > 0, '一条全 0 的预算不是一个能看的示例');
});

test('a lone remainder column is a minority, not the ladder\'s first rung', () => {
  // 一行里只有「总登记数」和「错误行数」时,错误列没有前面几列可减,于是落回阶梯——而阶梯的
  // 第一档是 0.6。每一行都写着「六成是错的」读起来就是一份坏掉的演示数据,而这条规则本来
  // 就是为了不让数字自相矛盾。
  const row = dealt([
    { name: 'totalRows', label: '总登记数', type: 'number' },
    { name: 'errorRows', label: '错误行数', type: 'number' },
  ]);
  for (let index = 0; index < 6; index += 1) {
    const { totalRows, errorRows } = row(index);
    assert.ok(errorRows <= totalRows * 0.3, `错误 ${errorRows} 占 ${totalRows} 的比重读起来不像错误`);
    assert.ok(errorRows >= 1, '全 0 的一列什么也没演示');
  }
});

test('a currency column keeps the money rule; this one never touches it', () => {
  // 两条规则的定义域不重叠:金额有自己的基数选法(第一列非派生)和自己的比例
  // (折扣 0.8 / 押金 0.1 / 已结算按行状态)。这里只管 number。
  const money = [
    { name: 'price', label: '价格', type: 'currency' },
    { name: 'memberPrice', label: '会员价', type: 'currency' },
  ];
  assert.equal(derivedCountSlots(money, varianceSlots(money)).size, 0);
});
