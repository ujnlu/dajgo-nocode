import assert from 'node:assert/strict';
import test from 'node:test';
import { identityFamilyKey, identityValue, vocabularyValue } from '../scripts/value-vocabulary.mjs';

// 货品是这个词表里唯一缺席的通用商业记录 —— 客户、订单、员工、供应商、任务都在，产品不在。
// 代价有两处，而且是同一处的两面：实体的标识回落成 `产品1号`，字段 `产品名称` 走
// `NAME_SUFFIX` 委派给 head「产品」，族不存在，委派落空，`required` 的自由文本于是拿到
// 「待补充」并逐字渲染到卡片标题、详情页和编辑表单里。
test('a goods entity has an identity family, and its 名称 column draws from it', () => {
  for (const label of ['产品', '商品', '货品', '物料', 'Product', 'Item']) {
    assert.ok(identityFamilyKey(label, 'zh'), `${label} resolves no identity family`);
    assert.ok(identityValue(label, 0, 'zh'), `${label} produces no identity value`);
  }
  const named = vocabularyValue({ name: 'name', label: '产品名称', type: 'text' }, 0, 'zh');
  assert.ok(named && !/待补充|待补/u.test(named), `产品名称 seeded as ${named}`);
});

// 匹配整个标签，不是子串。子串版本在语料上认到 `产品服务申请` / `商品购买请求` /
// `物料领用` / `Item Grant`，并把 `产品报价与订单任务` 从任务族抢走 —— 一个商品名安在
// 一条申请上比留着 `产品服务申请1号` 更糟：后者只是无趣，前者是错的。
test('a label that merely contains the word is not a goods record', () => {
  for (const label of ['产品服务申请', '商品购买请求', '物料领用', 'Item Grant', '金融产品等待名单']) {
    const family = identityFamilyKey(label, 'zh');
    assert.ok(
      !family || !/单品|merchandise/u.test(family.key),
      `${label} was routed into the goods family`,
    );
  }
});
