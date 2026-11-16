// Two numbers a generated product prints that nothing decided: what time of day it is, and
// how much something costs.
//
// Both come from one acceptance review of a delivered barbershop:
//
//   「部分时段横跨数小时，周六排班出现 21:00-07:00」
//   「预约价格达到 R$2,830-9,380，与服务价格 R$45-65 明显矛盾」
//
// Reproduced against the generator before either was touched. An `AvailabilitySlot` with
// 开始时间/结束时间, run at 14:11:
//
//     开始时间 2026-09-05 14:11   结束时间 2026-09-05 20:11     6 hours
//     开始时间 2026-09-06 15:11   结束时间 2026-09-07 02:11     11 hours, next day
//     开始时间 2026-09-08 17:11   结束时间 2026-09-09 02:11     9 hours, next day
//
// Three causes, all of them the absence of a decision rather than a wrong one:
//
//   1. A datetime was `new Date()` plus a whole number of hours, so its minute and second
//      were the build clock's (:11, on every record, because the run started at 14:11) and
//      its hour was whenever the generator happened to run. The same contract scaffolded
//      twice produced two different products.
//   2. A range's span was `1 + ((index + slot) * 5) % 12` hours — a duration nothing in the
//      domain asked for — and nothing bounded it against the start, so a late start ran
//      into the next day.
//   3. Currency was refused at `numericScale`'s type gate, so a `min`/`max` the contract
//      declares and a band the label writes down were both read for a quantity and thrown
//      away for a price. Every currency column in every product fell to one band, 1200 to
//      19200 — for a haircut, a coffee and a house alike. 2830 is `moneyAt(1, 0)`.
//
// These assert the properties, not the constants: opening hours, ladder step and span table
// are all editable. What must not come back is a time of day that depends on when the
// generator ran, a range that ends on a different day from the one it starts on, or a stated
// price band that the generator ignores.

import assert from 'node:assert/strict';
import test from 'node:test';
import { dateRangePairs, numericScale, valueForField } from '../scripts/fixtures.mjs';

const RECORDS = 6;

// One entity's start/end pair, resolved the way `planFixtures` resolves it.
function range(ownerLabel, ownerEntity, type = 'datetime') {
  const owner = { ownerLabel, ownerEntity };
  const fields = [
    { name: 'startAt', label: '开始时间', type, ...owner },
    { name: 'endAt', label: '结束时间', type, ...owner },
  ];
  const slots = new Map([['startAt', 0], ['endAt', 1]]);
  const pairs = dateRangePairs(fields, slots);
  return Array.from({ length: RECORDS }, (_, index) => fields.map(field => valueForField(
    { ...field, rangeStart: pairs.get(field.name) }, index, true, null, '记录', slots.get(field.name),
  )));
}

test('a datetime lands on the business day, not on the build clock', () => {
  for (const [start, end] of range('可预约时段', 'AvailabilitySlot')) {
    for (const value of [start, end]) {
      const at = new Date(value);
      assert.equal(at.getSeconds(), 0, `${value} 带着构建时钟的秒`);
      assert.equal(at.getMilliseconds(), 0, `${value} 带着构建时钟的毫秒`);
      const hour = at.getHours() + at.getMinutes() / 60;
      assert.ok(hour >= 9 && hour <= 19, `${value} 落在营业时间外`);
    }
    // The half-hour ladder is the *start*'s. An end is its start plus the span, so a
    // 45-minute appointment closing at 09:45 is the arithmetic working, not a stray minute.
    assert.ok([0, 30].includes(new Date(start).getMinutes()), `${start} 不在半点刻度上`);
    assert.equal(new Date(end).getMinutes() % 15, 0, `${end} 不落在一刻钟上`);
  }
});

test('the same contract generates the same instants whatever time it is run', () => {
  // The property the old formula could not have: `new Date()` was in the answer. Two draws
  // in one process are separated in wall-clock time by the first draw's own work.
  assert.deepEqual(range('可预约时段', 'AvailabilitySlot'), range('可预约时段', 'AvailabilitySlot'));
});

test('a range ends after it starts, on the day it started', () => {
  for (const owner of [['可预约时段', 'AvailabilitySlot'], ['周六排班', 'WeeklyShift'], ['创建记录', 'AuditLog']]) {
    for (const [start, end] of range(...owner)) {
      const [from, to] = [new Date(start), new Date(end)];
      assert.ok(to > from, `${owner[0]}：${end} 不晚于 ${start}`);
      assert.equal(to.toDateString(), from.toDateString(), `${owner[0]}：${start} → ${end} 跨了天`);
    }
  }
});

test('a shift is a working day and an appointment is not', () => {
  const minutes = ([start, end]) => (new Date(end) - new Date(start)) / 60000;
  for (const span of range('周六排班', 'WeeklyShift').map(minutes)) {
    assert.equal(span, 8 * 60, `排班跨度 ${span} 分钟`);
  }
  for (const span of range('可预约时段', 'AvailabilitySlot').map(minutes)) {
    assert.ok(span > 0 && span <= 120, `预约跨度 ${span} 分钟`);
  }
});

test('a date-typed range still spans days, and still opens before it closes', () => {
  for (const [start, end] of range('出行安排', 'TripPlan', 'date')) {
    assert.match(start, /^\d{4}-\d{2}-\d{2}$/u);
    assert.ok(new Date(end) > new Date(start), `${end} 不晚于 ${start}`);
  }
});

test('money reads a band the contract declares, or the label writes down', () => {
  const money = (field, records = 4) => Array.from(
    { length: records }, (_, index) => valueForField(field, index, true, null, '记录', 0),
  );
  for (const field of [
    { label: '价格', name: 'price', type: 'currency', min: 45, max: 65 },
    { label: '服务价格（45-65）', name: 'price', type: 'currency' },
  ]) {
    for (const value of money(field)) {
      assert.ok(value >= 45 && value <= 65, `${field.label} 画出了 ${value}`);
    }
  }
  // A band far wider than a rating scale is still a band when it is money — 「客单价 200-800
  // 元」 states a span of 600 and means it, where the same span in a `number` label is a year
  // or a product code.
  for (const value of money({ label: '客单价 200-800 元', name: 'avgTicket', type: 'currency' })) {
    assert.ok(value >= 200 && value <= 800, `客单价画出了 ${value}`);
  }
});

test('money declines the scales that are not amounts of money', () => {
  // 评分/完成率/名额 each give `numericScale` a family answer for a `number`. None of them is
  // a price, and 「价格 3」 would be a worse answer than the generic draw.
  for (const label of ['评分', '完成率', '剩余名额']) {
    assert.equal(numericScale({ label, name: 'n', type: 'currency' }), null, `${label} 被当成了标度`);
    assert.notEqual(numericScale({ label, name: 'n', type: 'number' }), null, `${label} 丢了自己的标度`);
  }
  // And an unstated money column keeps the generic band rather than inventing one.
  assert.equal(numericScale({ label: '金额', name: 'amount', type: 'currency' }), null);
});
