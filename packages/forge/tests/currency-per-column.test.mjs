import assert from 'node:assert/strict';
import test from 'node:test';

// 一份产品里不止一种钱,而契约以前只能说一种。
//
// `CONTRACT.currency` 是整个产品一个答案,`payload-help` 甚至写着「一个产品一种货币 —— 有两种
// 的把代码写进列名,把这个键留空」。一家巴格达实验室照做了,验收记的是:
//
//   「金额虽标注 USD/IQD,却普遍显示沙特里亚尔符号」
//
// 列名写着 USD 和 IQD,locale 是 `ar-SA`,地区惯例推出了第三种货币,屏幕上全是里亚尔。标签
// 不是格式,读的人没法从一个数字看出它是哪一种钱 —— 所以那条建议被这一列级的键取代了。
import { currencyLabelDisagreement } from '../scripts/derive-domain.mjs';

const lab = (fields, extra = {}) => ({
  locale: 'ar-SA', ...extra,
  entities: [{ name: 'Payment', fields }],
});
const money = (name, label, extra = {}) => ({ name, label, type: 'currency', ...extra });

test('两种货币写在列名里,而产品级的键只能印出一种', () => {
  const found = currencyLabelDisagreement(lab([
    money('amountUsd', 'Amount (USD)'), money('amountIqd', 'المبلغ (IQD)'),
  ]));
  assert.deepEqual(found.codes, ['IQD', 'USD']);
  assert.deepEqual(found.columns, { USD: ['Payment.amountUsd'], IQD: ['Payment.amountIqd'] });
  assert.match(found.decide, /currency-typed field takes its\s+own ISO 4217 code|own ISO 4217 code/u);
});

test('一种货币而产品声明的是另一种,也说', () => {
  const found = currencyLabelDisagreement(lab([money('total', '总额(USD)')], { currency: 'IQD' }));
  assert.match(found.reason, /labels name USD .*declares `currency: "IQD"`/u);
});

test('一种货币而什么都没声明:地区会替它做主', () => {
  const found = currencyLabelDisagreement(lab([money('total', 'Amount (USD)')]));
  assert.match(found.reason, /declares no `currency`/u);
  assert.match(found.reason, /ar-SA/u);
});

test('对上了就不说,按列声明过的也不说', () => {
  assert.equal(currencyLabelDisagreement(lab([money('total', 'Amount (USD)')], { currency: 'USD' })), null);
  // 作者已经在这一列上答过了,不用问第二遍。
  assert.equal(currencyLabelDisagreement(lab([money('total', 'Amount (USD)', { currency: 'USD' })])), null);
  // 列名里没有任何货币字样 —— 这是绝大多数产品,一个字都不该多说。
  assert.equal(currencyLabelDisagreement(lab([money('total', '总额')])), null);
  // 非金额列里出现的代码不算:「USD 汇率」是一列汇率。
  assert.equal(currencyLabelDisagreement(lab([{ name: 'rate', label: 'USD 汇率', type: 'number' }])), null);
});

test('契约类型和三层投影都带得动列级货币', async () => {
  const { projectContract } = await import('../scripts/open-shell.mjs');
  const { compileDomainPlan } = await import('../../shared/scripts/domain-plan.mjs');
  const app = {
    app: {
      id: 'lab', name: 'Lab', locale: 'ar-SA',
      entities: [{
        name: 'Payment', label: 'Payment', primaryField: 'ref',
        fields: [
          { name: 'ref', label: 'Ref', type: 'text' },
          { name: 'amountUsd', label: 'Amount (USD)', type: 'currency', currency: 'USD' },
          { name: 'amountIqd', label: 'Amount (IQD)', type: 'currency', currency: 'IQD' },
          { name: 'bogus', label: 'Bad', type: 'currency', currency: 'dollars' },
        ],
      }],
      views: [{ id: 'payments', type: 'EntityList', entity: 'Payment', columns: ['ref'] }],
      navigation: [{ view: 'payments', label: 'Payments' }],
      roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
    },
  };
  const fields = projectContract(app).entities[0].fields;
  const byName = new Map(fields.map(field => [field.name, field]));
  assert.equal(byName.get('amountUsd').currency, 'USD');
  assert.equal(byName.get('amountIqd').currency, 'IQD');
  assert.equal(byName.get('bogus').currency, undefined, '不是 ISO 4217 三字码的不放行');
  assert.equal(byName.get('ref').currency, undefined, '不是金额列的不多带一个键');

  const planFields = new Map(
    compileDomainPlan(app).entities[0].fields.map(field => [field.name, field]));
  assert.equal(planFields.get('amountUsd').currency, 'USD',
    '服务端 plan 也要带 —— 它是下一次 forge extend 重编译时的来源');
  assert.equal(planFields.get('bogus').currency, undefined);

  // 而且要**穿过契约层投影**再编译一次。scaffold 走的是这条路,不是上面那条:
  // `createContractLayerProjections(app).domain` 才是 `compileDomainPlan` 真正吃到的东西。
  // 上一个跨层键就是在这一层丢的 —— 单测全绿,scaffold 出来的 plan.ts 是空的。
  const { createContractLayerProjections } = await import(
    '../../shared/scripts/contract-layer-projections.mjs');
  const throughLayer = new Map(
    compileDomainPlan(createContractLayerProjections(app).domain)
      .entities[0].fields.map(field => [field.name, field]));
  assert.equal(throughLayer.get('amountUsd').currency, 'USD', 'scaffold 走的是这条路');
  assert.equal(throughLayer.get('amountIqd').currency, 'IQD');
});
