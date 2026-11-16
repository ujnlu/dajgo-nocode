// A person's name in the column headed 姓名, and nothing else in it.
//
// 「理发师名称还是 Barber No. 1/2」 — an acceptance review of a delivered barbershop, reading
// the staff page's first column. `identityFor` falls back to `${label} No. ${n}` whenever no
// family in `IDENTITY_FAMILIES` claims the entity, and the families are keyed by industry
// noun: 菜品, 套餐, 客户, staff, patient. A trade the table does not name — a barber, a
// 技师, a 教练, a 监考员 — has nothing to fall through to, and the identity is the single
// most visible string in the product.
//
// Two keys were added for it, and they are asymmetric on purpose because the two languages
// give different evidence:
//
//   zh — the identity *field*'s own label. Measured over the 416-pack corpus, 116 entities
//        have a primary field whose label contains 姓名 or 名字, and 107 of them fall through
//        every family and ship 「技师1号」. All 116 were read rather than sampled: every one
//        is a person. The rule needs no industry list because 姓名 is not ambiguous.
//
//   en — the entity label naming a trade. `name` is the primary field of a Service and a
//        Product too, so the field cannot decide anything here and a word list is the only
//        available signal.
//
// The English half matches on a word boundary rather than by substring, which is what every
// other family in that file uses. Three candidates matched only words they are spelled
// inside — Vel*vet*BookingRequest, Re*agent*, SameDay*Courier*Offering — and a family that
// answers "who is this person" wrongly is worse than one that declines, because it is the
// last one in the list and nothing follows it to correct the answer.
//
// What these hold is the seam, not the tables: the names in either pool may be edited. What
// must not come back is a counter in a column headed 姓名, a more specific family losing its
// first refusal, or a substring match reaching a word that is not a trade.

import assert from 'node:assert/strict';
import test from 'node:test';
import { identityFor } from '../scripts/fixtures.mjs';
import { identityCapacity, identityValue } from '../scripts/value-vocabulary.mjs';

const COUNTER_ZH = /\d+号$/u;
const COUNTER_EN = /No\. \d+$/u;

test('a Chinese identity field labelled 姓名 holds a person, not a counter', () => {
  // The seven trades the corpus names that no industry family claims. Each reaches the rule
  // through `identityFor`'s first argument pair — the identity field's own label wins over
  // the entity's, which is what makes one key cover all of them.
  for (const [entity, idLabel] of [
    ['技师', '姓名'], ['教练', '教练姓名'], ['技术员', '姓名'], ['开方医生', '医生姓名'],
    ['候选人', '姓名'], ['监考员', '姓名'], ['传承人', '姓名'], ['项目线索', '姓名'],
  ]) {
    const value = identityFor(entity, 0, true, 'zh', { label: idLabel, name: 'name' }, entity);
    assert.doesNotMatch(value, COUNTER_ZH, `${entity} 的身份值仍是计数器：${value}`);
  }
});

test('an English entity naming a trade holds a person', () => {
  for (const entity of ['Barber', 'Personal trainer', 'Massage therapist', 'Driver', 'Invigilator']) {
    const value = identityFor(entity, 0, false, 'en', { label: 'Name', name: 'name' }, entity);
    assert.doesNotMatch(value, COUNTER_EN, `${entity} 的身份值仍是计数器：${value}`);
  }
});

test('the trade list matches whole words, not fragments of longer ones', () => {
  // The three the corpus actually produced. Each is a real entity in a shipped pack and each
  // would draw a person's name under substring matching. Asserted as "not a person" rather
  // than "no value": `Velvet booking request` is a booking and the booking family answers it
  // correctly, which is a different question from whether it is somebody.
  const people = new Set(Array.from(
    { length: identityCapacity('Barber', 'en') }, (_, i) => identityValue('Barber', i, 'en'),
  ));
  for (const label of [
    'Reagent', 'Velvet booking request', 'Same-day courier offering',
    // And the ordinary case a trade list must not swallow: the product's own catalogue.
    'Service', 'Product', 'Treatment room',
  ]) {
    for (let index = 0; index < people.size; index++) {
      assert.ok(!people.has(identityValue(label, index, 'en')), `${label} 被读成了人`);
    }
  }
});

test('a more specific family keeps first refusal over the person rule', () => {
  // Both haystacks contain a person-rule key. The family above it in the list answers first,
  // and that ordering is the whole reason the rule is safe to state as broadly as it is.
  //
  // Same *pool*, not same value: `seedFor` offsets where each entity starts in its family's
  // list, so 客户姓名 and 客户 draw different names out of the one customer pool by design.
  const poolOf = (label, language) => new Set(Array.from(
    { length: identityCapacity(label, language) }, (_, i) => identityValue(label, i, language),
  ));
  for (const [specific, general] of [['客户姓名 name', '客户'], ['保洁套餐名称 name', '套餐']]) {
    assert.deepEqual(poolOf(specific, 'zh'), poolOf(general, 'zh'),
      `${specific} 没有落在 ${general} 家族里`);
  }
});

test('the person rule is a supply, and reports its own size', () => {
  // `recordCountFor` asks `identityCapacity` how many records it may seed before the
  // identity repeats. A rule that produced names without declaring a capacity would seed
  // past its own pool and hand two records one identity, which is a defect where a dull
  // identity is only dull.
  for (const [label, language] of [['姓名 name', 'zh'], ['Barber', 'en']]) {
    const capacity = identityCapacity(label, language);
    assert.ok(capacity > 0, `${label} 未申报供给`);
    assert.equal(identityValue(label, capacity, language), undefined,
      `${label} 在第 ${capacity} 条越过了自己申报的供给`);
    const drawn = Array.from({ length: capacity }, (_, i) => identityValue(label, i, language));
    assert.equal(new Set(drawn).size, capacity, `${label} 在自己的池内重复了身份`);
  }
});
