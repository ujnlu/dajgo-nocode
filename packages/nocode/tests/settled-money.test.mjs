// 「8/8 账单的已缴金额大于应收金额，其中两条还是待缴」——一份养老控制台交付后的验收评审，
// 与「示例数据违反业务常识」列在一起。成因不是版式：一张账单的两列钱各自独立抽，
// `moneyAt` 的阶梯又是递增的，于是后声明的那一列在每一行上都比前一列大。
//
// 折扣（会员价）和押金（保证金）早就有这条减法，只是名单里没有「已缴」。这份测试钉住的是
// 两件事：结算列跟着基数走，以及跟着**同一行的状态**走——不然 8 条超收只会变成 8 条
// 「待缴却缴了六成」，数字自洽了，账单还是在自说自话。
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  discountedMoneySlots, isSettledMoney, settledMoneyFactor, settledMoneyOverride,
  valueForField, varianceSlots,
} from '../scripts/fixtures.mjs';

const BILL = [
  { name: 'amount', label: '金额', type: 'currency' },
  { name: 'paidAmount', label: '已缴金额', type: 'currency' },
];
const STATES = ['待缴', '部分缴纳', '已缴', '已退费'];

// 循环怎么拼这一列，这里就怎么拼：先拿 slot，再拿 baseMoneySlot，最后叠上按行状态算出来的
// 那一份。任何一环没接上，下面的断言都会亮。
function bill(index, state) {
  const slots = varianceSlots(BILL);
  const derived = discountedMoneySlots(BILL, slots);
  const draw = field => valueForField(
    {
      ...field,
      ...(derived.has(field.name) ? { baseMoneySlot: derived.get(field.name) } : {}),
      ...(settledMoneyOverride(
        { ...field, ...(derived.has(field.name) ? { baseMoneySlot: derived.get(field.name) } : {}) },
        state,
      ) ?? {}),
    },
    index, true, new Map(), `缴费账单${index + 1}号`, slots.get(field.name) ?? 0,
  );
  return { amount: draw(BILL[0]), paid: draw(BILL[1]) };
}

test('已缴金额永远不超过它那一行的应收金额', () => {
  for (let index = 0; index < 8; index += 1) {
    const state = STATES[index % STATES.length];
    const { amount, paid } = bill(index, state);
    assert.ok(paid <= amount, `第 ${index + 1} 行（${state}）已缴 ${paid} > 应收 ${amount}`);
  }
});

test('待缴那一行的已缴金额是 0，已缴那一行才是全额', () => {
  for (let index = 0; index < 4; index += 1) {
    assert.equal(bill(index, '待缴').paid, 0, '状态说没缴，金额不能说缴了');
    const settled = bill(index, '已缴');
    assert.equal(settled.paid, settled.amount, '已缴就是收齐了');
    const partial = bill(index, '部分缴纳');
    assert.ok(partial.paid > 0 && partial.paid < partial.amount, '部分缴纳要落在中间');
  }
});

test('没有基数可比的孤列，行状态不动它', () => {
  const lone = [{ name: 'paidAmount', label: '已付金额', type: 'currency' }];
  assert.equal(discountedMoneySlots(lone, varianceSlots(lone)).size, 0);
  assert.equal(settledMoneyOverride({ ...lone[0] }, '待缴'), null,
    '没有 baseMoneySlot 就没有减法，否则一列钱会被清成 0 而没人知道它是相对谁的');
});

test('折扣和押金不受行状态影响——它们跟走到哪一步无关', () => {
  const fields = [
    { name: 'price', label: '价格', type: 'currency' },
    { name: 'memberPrice', label: '会员价', type: 'currency' },
    { name: 'deposit', label: '押金', type: 'currency' },
  ];
  const derived = discountedMoneySlots(fields, varianceSlots(fields));
  for (const name of ['memberPrice', 'deposit']) {
    const field = { ...fields.find(entry => entry.name === name), baseMoneySlot: derived.get(name) };
    assert.equal(settledMoneyOverride(field, '待缴'), null, name);
  }
});

test('结算列认的是词，不是类型', () => {
  for (const label of ['已缴金额', '实收金额', '实付金额', 'Amount Paid', 'Settled Amount']) {
    assert.equal(isSettledMoney({ label, name: 'x', type: 'currency' }), true, label);
  }
  assert.equal(isSettledMoney({ label: '已缴金额', name: 'x', type: 'text' }), false,
    '只有钱才有「收到多少」这回事');
  assert.equal(isSettledMoney({ label: '应收金额', name: 'x', type: 'currency' }), false);
});

test('状态认不出来时按已结清算，不凭空把一列钱清零', () => {
  assert.equal(settledMoneyFactor(''), 1);
  assert.equal(settledMoneyFactor(undefined), 1);
  assert.equal(settledMoneyFactor('已完成'), 1);
  assert.equal(settledMoneyFactor('待支付'), 0);
  assert.equal(settledMoneyFactor('unpaid'), 0);
});
