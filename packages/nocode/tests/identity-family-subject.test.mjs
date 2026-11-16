import test from 'node:test';
import assert from 'node:assert/strict';
import { identityValue } from '../scripts/value-vocabulary.mjs';

// The identity is the most visible generated string in a product, and two families were
// handing it values from a different reading of the same word.
//
// Both were filed against one delivered fitness console as 「演示数据严重污染」: its six
// 客户 came out 宏图科技 / 徐女士 / 锦程贸易 / 王先生 / 海通置业 / 刘女士, and its
// 客户留言与咨询 titled its messages 现金结算 / 对公转账 / 会员储值 / 第三方支付. Neither is
// a one-product accident -- measured over the 416-pack corpus, 33 entities reach the
// customer family through an identity field that already says person (预约人, 家长称呼,
// Contact name) and 8 reach the settlement family through a `主题 / subject` field.

const zh = (hay, n = 6) => Array.from({ length: n }, (_, i) => identityValue(hay, i, 'zh'));
const en = (hay, n = 6) => Array.from({ length: n }, (_, i) => identityValue(hay, i, 'en'));

// `identityFor` lowercases the field's label and identifier together, so in a Chinese
// product the English half of the shape is always present -- which is how a bare `subject`
// key meaning an accounting 科目 was tested against a message's 主题.
test('a subject line is a topic, never an accounting account', () => {
  const settlement = ['现金结算', '对公转账', '会员储值', '第三方支付'];
  for (const value of zh('主题 subject')) {
    assert.ok(value, 'a 主题/subject identity field falls through to no family at all');
    assert.ok(!settlement.includes(value), `a message topic reads ${value}`);
  }
  // And it must not fall through to the entity's own family either: the label that reaches
  // this after a `subject` miss is 客户留言与咨询, which matches 客户 and titles the message
  // with a person's name. Two of the six delivered titles were 王先生 and 海通置业 for
  // exactly that reason.
  const topics = zh('主题 subject');
  for (const value of topics) assert.doesNotMatch(value, /先生|女士/u, `a message topic reads ${value}`);
  assert.equal(new Set(topics).size, topics.length, 'a topic repeats within one entity');
});

// The word means an organisation in one product and a person in the next, and a list that
// alternates them does not serve both -- it gives each of them a wrong answer on every
// other row. People are the safe default: a sole trader is a plausible customer of a
// wholesaler, and 宏图科技 is not a plausible client of a personal trainer.
test('a customer is a person unless the words say organisation', () => {
  // A two-way discriminator: a customer must not match it, an organisation must. So it has
  // to name every industry word the organisation families actually use — when those families
  // grew from 4-6 values to 12 (see `seedFloorFor`: a 4-name supply is what capped every
  // board at one card per column), 恒泰能源 / Redwood Energy were organisations this regex
  // called people. It is a whitelist on purpose: adding a *person's* name to an organisation
  // family should fail here rather than pass quietly.
  const orgish = /科技|贸易|置业|建材|物流|能源|医疗|教育|电子|食品|装饰|化工/u;
  const orgishEn = /Trading|Group|Estates|Works|Holdings|Systems|Media|Foods|Energy|Health|Labs|Partners/u;
  for (const hay of ['客户 name', '预约人 customername', '会员姓名 name', '顾客 customer']) {
    for (const value of zh(hay)) {
      assert.ok(value, `${hay} matches no family`);
      assert.doesNotMatch(value, orgish, `${hay} is given the organisation ${value}`);
    }
  }
  for (const hay of ['contact name customername', 'client name customername', 'member name']) {
    for (const value of en(hay)) {
      assert.ok(value, `${hay} matches no family`);
      assert.doesNotMatch(value, orgishEn, `${hay} is given the organisation ${value}`);
    }
  }
  // The organisation reading still has somewhere to go, and it is checked first so
  // 客户单位 does not take the customer family on its leading key.
  for (const hay of ['公司名称 name', '企业名称 companyname', '商户 merchant']) {
    const values = zh(hay).filter(Boolean);
    assert.ok(values.length >= 4, `${hay} matches no organisation family`);
    for (const value of values) assert.match(value, orgish, `${hay} is given the person ${value}`);
  }
  for (const value of en('company name companyname').filter(Boolean)) {
    assert.match(value, orgishEn, `an English company is given the person ${value}`);
  }
});

// The regression this family caused on its first cut, kept as a test because the fix is
// one key wide and nothing else would notice it coming back: `留言` matched the *entity*
// 悼念留言, whose identity field is 留言人姓名, so a commenter's name slot was filled with
// 「资料补充说明」 -- this family's own defect, pointing the other way.
test('a commenter is named, not given a topic', () => {
  for (const value of zh('留言人姓名 submittername')) {
    if (value === undefined) continue;
    assert.doesNotMatch(value, /咨询|反馈|调整|询问|说明/u, `a person's name reads ${value}`);
  }
});

// The counter fallback is honest and it is not an answer: a delivered fitness console
// titled every row of the client's own training plan 「练习1号」/「每日训练项1号」 and printed
// 待补充 down its 次数 column -- the two things that column exists to say.
test('the domain the product is about has names, and a rep count is a number', async () => {
  const { identityFor, valueForField } = await import('../scripts/fixtures.mjs');
  for (const [label, field] of [['练习', { label: '练习名称', name: 'name' }],
    ['每日训练项', { label: '训练日', name: 'dayLabel' }]]) {
    const named = identityFor(label, 0, true, 'zh', field, 'Exercise');
    assert.doesNotMatch(named, /\d号$/u, `${label} still falls back to the counter: ${named}`);
  }
  const reps = [0, 1, 2].map(index => valueForField(
    { label: '次数', name: 'repetitions', type: 'text', ownerEntity: 'RoutineItem' },
    index, true, new Map(), 'X', 0,
  ));
  for (const value of reps) assert.match(value, /^\d+$/u, `a 次数 column reads ${value}`);
});

// Both keys were in this family for one round and the corpus threw them out: 动作 matched
// `处置动作` on an IT incident runbook, and `movement` is what an `InventoryMovement` is
// called. A generic word for "a thing that was done" is not a key for this domain.
test('a generic word for an action is not a gym movement', () => {
  for (const hay of ['处置动作 action', 'inventory movement movementno', 'stock movement']) {
    for (const value of [...zh(hay, 3), ...en(hay, 3)]) {
      if (value === undefined) continue;
      assert.doesNotMatch(value, /深蹲|卧推|硬拉|引体|肩推|划船|squat|Bench press|Deadlift/u,
        `${hay} is given the gym movement ${value}`);
    }
  }
});
