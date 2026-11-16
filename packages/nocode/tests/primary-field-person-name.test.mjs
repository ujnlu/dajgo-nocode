// The entity's `primaryField` is a person's name, and it shipped as a serial counter.
//
// Measured on a delivered 数字纪念馆 (digital memorial) product. The contract declares
// `MemorialDeceased.primaryField = "fullName"`, label 逝者全名, `logicalType: "text"`. All
// six seeded records came out as 逝者纪念档案1号 … 逝者纪念档案6号 — the entity's label plus
// a counter, which is `identityFor`'s last-resort fallback.
//
// Why this one is worse than an ordinary dull value. `primaryField` is what every surface
// names the record by, and on this product it is also the only search key the acceptance
// scenario has (「访客在首页搜索逝者姓名」). A counter in that column does not merely read
// as unfinished — it makes the product's golden path meaningless, because searching a
// template string is not searching a name. It also poisons everything derived from it: the
// pack computes `slug: "{{ $record.fullName | slug }}"`, so a counter identity yields a
// counter slug however correctly the slug filter works.
//
// The rule that was already here and the hole in it. `IDENTITIES_ZH`'s last family answers
// 「a column headed 姓名 holds a person」 — deliberately keyed on the identity *field*'s own
// label rather than on any industry, because 姓名 is unambiguous in a way no industry noun
// is. That family matches by substring, so 姓名 / 逝者姓名 / 教练姓名 all reach it. 全名 does
// not contain 姓名, so it reaches nothing, and neither does the `fullName` / `full name`
// spelling a `derive` payload written from a request reaches for far more often than a pack
// author reaches for 姓名.
//
// So this is the same rule, not a new one: the spellings below name a person as plainly as
// 姓名 does. What must not come back is a counter in the column a product searches by.

import assert from 'node:assert/strict';
import test from 'node:test';
import { identityFor } from '../scripts/fixtures.mjs';
import { identityCapacity, identityValue } from '../scripts/value-vocabulary.mjs';

const COUNTER_ZH = /\d+号$/u;
const COUNTER_EN = /No\. \d+$/u;

test('a primary field labelled 全名 holds a person, not the entity label plus a counter', () => {
  // The shape the memorial product actually declares, verbatim from its domain plan.
  const value = identityFor(
    '逝者纪念档案', 0, true, 'zh',
    { label: '逝者全名', name: 'fullName' }, 'MemorialDeceased',
  );
  assert.doesNotMatch(
    value, COUNTER_ZH,
    `primaryField 仍是计数器：${value}（它同时是这个产品唯一的搜索键）`,
  );
});

test('every 全名 spelling reaches the same family 姓名 already reaches', () => {
  // 全名 alone, and prefixed the way a domain qualifies it. Each is the *field's* label,
  // which is the half of the haystack this family is keyed on.
  for (const label of ['全名', '逝者全名', '会员全名', '法定全名']) {
    const value = identityFor('某档案', 0, true, 'zh', { label, name: 'fullName' }, 'Some');
    assert.doesNotMatch(value, COUNTER_ZH, `${label} 的身份值仍是计数器：${value}`);
  }
});

test('the English full-name spellings a derive payload writes reach it too', () => {
  // `fullName` is the name a payload written from a request reaches for, and unlike bare
  // `name` it cannot be a Service or a Product: a thing has a name, only a person has a
  // full name. Both the raw spelling and the camel-split one, because `identityFor` offers
  // the field's label and name and a pack may carry either.
  for (const field of [
    { label: 'Full name', name: 'fullName' },
    { label: 'Full Name', name: 'full_name' },
    { label: 'Legal name', name: 'legalName' },
  ]) {
    const value = identityFor('Archive record', 0, false, 'en', field, 'ArchiveRecord');
    assert.doesNotMatch(value, COUNTER_EN, `${field.label} 的身份值仍是计数器：${value}`);
  }
});

test('the supply a 全名 column reports is the supply it can actually deal', () => {
  // `recordCountFor` seeds an entity up to `identityCapacity`, so a family that answers
  // values but reports 0 capacity gets floored at its state count and its page stays thin.
  // The two have to agree, which is a property of the family and not of this spelling.
  const capacity = identityCapacity('逝者全名', 'zh');
  assert.ok(capacity > 0, `全名 报告的供给是 ${capacity}`);
  for (let index = 0; index < capacity; index += 1) {
    assert.ok(
      identityValue('逝者全名', index, 'zh') !== undefined,
      `报告了 ${capacity} 条供给，第 ${index} 条却答不出`,
    );
  }
});

test('a 全名 column never repeats a name across the records it is seeded for', () => {
  // A repeated identity is a defect forge's own gate refuses, and it is the reason
  // `identityValue` bounds rather than cycles. Asserted here because this spelling is the
  // one a product searches by: two records answering one search term is worse than dull.
  const capacity = identityCapacity('逝者全名', 'zh');
  const seen = new Set();
  for (let index = 0; index < capacity; index += 1) {
    const value = identityFor(
      '逝者纪念档案', index, true, 'zh',
      { label: '逝者全名', name: 'fullName' }, 'MemorialDeceased',
    );
    assert.ok(!seen.has(value), `第 ${index} 条重复了身份值 ${value}`);
    seen.add(value);
  }
});

test('a name that merely contains 名 is not read as a person', () => {
  // The guard on widening. 名 is inside 名称, 名单, 排名, 品名, 店名 — every one of which
  // names a thing, and a person's name in those columns is exactly the defect the 姓名
  // family was written to avoid, pointed the other way. Only the full-name spellings widen.
  for (const label of ['名称', '排名', '品名', '店名', '房间名称']) {
    const value = identityValue(label, 0, 'zh');
    if (value === undefined) continue;
    assert.ok(
      !['郑家怡', '何思远', '马若彤', '高振宇', '唐佩瑶', '冯文杰'].includes(value),
      `${label} 被当成了人名列：${value}`,
    );
  }
});
