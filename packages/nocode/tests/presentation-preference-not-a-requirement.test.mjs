import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticProofLedger, describesPresentationOnly } from '../scripts/lib/semantic-proof.mjs';

// 一句说「界面要长成这样」的话不是一条可执行的业务需求,而契约里没有一个键能指向它 ——
// 于是它永远停在 needs-ai,而 `requestSemanticRepairNeeded` 逢 needsAi > 0 即 disqualified。
// 实测 NightPOS:`judge --business` 72 分 disqualified,两条待证需求里有一条正是
// 「必须提供高密度 Retool 风格的中文运营界面」。
//
// 两个方向都钉在这里:风格陈述不许再当一条待证需求,而**任何还点名了可执行构件的从句**不许
// 被这条豁免带走 —— 剪风格那半,不剪整句。中英两种措辞各一条:`family-patterns-are-chinese-only`
// 那条教训是英文需求静默落回默认分支、门从未被查。

const contract = {
  app: {
    entities: [{
      name: 'Order',
      label: '订单',
      fields: [
        { name: 'total', label: '总额', type: 'number' },
        { name: 'status', label: '状态', type: 'text' },
      ],
    }],
    views: [{ id: 'order-list', type: 'EntityList', entity: 'Order', columns: ['total', 'status'] }],
  },
};

const rowFor = requirement => buildSemanticProofLedger([{
  id: 'r1', source: 'user', ...requirement,
}], contract, {}).requirements[0];

test('a Chinese style-only sentence is proved as a presentation preference', () => {
  const row = rowFor({ text: '必须提供高密度 Retool 风格的中文运营界面', contractKeys: [] });
  assert.equal(row.state, 'proved');
  assert.match(row.reason, /presentation preference/iu);
  assert.deepEqual(row.presentationClauses, ['必须提供高密度 Retool 风格的中文运营界面']);
});

test('an English style-only sentence is proved by the same rule', () => {
  const row = rowFor({
    text: 'The console must ship a high-density Retool-style operations UI.',
    contractKeys: [],
  });
  assert.equal(row.state, 'proved');
  assert.match(row.reason, /presentation preference/iu);
});

test('a mixed sentence loses only its style half', () => {
  // 「表格支持高密度扫描,但移动端切换为列表/详情」的形状:风格形容与可执行构件同在一句。
  // 整句免责会把可执行那半一起丢掉 —— 那半必须留在原家族里继续要证据。
  const row = rowFor({
    text: '必须提供高密度 Retool 风格的中文运营界面，订单列表支持状态筛选与空态提示',
    contractKeys: ['view:order-status-board'],
  });
  assert.notEqual(row.state, 'proved');
  assert.doesNotMatch(row.reason, /presentation preference/iu);
  assert.match(row.reason, /view:order-status-board/u,
    '可执行那半照旧按契约键判定');
  assert.equal(row.presentationClauses, undefined);
});

test('a mixed English sentence loses only its style half', () => {
  const row = rowFor({
    text: 'The UI style must be Retool-like, and the orders list must support status filters.',
    contractKeys: ['view:order-status-board'],
  });
  assert.notEqual(row.state, 'proved');
  assert.match(row.reason, /view:order-status-board/u);
});

test('a real business rule is never excused as a style preference', () => {
  const row = rowFor({
    text: '结账时账单总额必须等于各明细金额之和，否则拒绝结账',
    contractKeys: ['view:order-status-board'],
  });
  assert.notEqual(row.state, 'proved');
  assert.doesNotMatch(row.reason, /presentation preference/iu);
});

test('a UI-language demand is a real requirement, not a taste', () => {
  // 标定时自己现的形:把「界面语言」写进风格表之后,`界面语言为意大利语` 独立成句直接翻成
  // proved —— 而 `translations` 有 13 个槽落地它,一个交付成英文的产品会被这条豁免放过。
  // NightPOS 那句照旧命中,靠的是 `高密度` 与 `Retool 风格`,不是靠「中文」。
  for (const clause of ['界面语言为意大利语', '阿拉伯语界面', '所有文案使用土耳其语']) {
    assert.equal(describesPresentationOnly(clause), false, clause);
  }
  assert.equal(describesPresentationOnly('必须提供高密度 Retool 风格的中文运营界面'), true);
});

test('the pt-comex mixed row keeps both halves it can act on', () => {
  // 语料里的原句。风格词与构件同在一条从句里,整条都必须留下。
  const text = '表格支持高密度扫描，但移动端切换为列表/详情和固定底部动作';
  for (const clause of text.split('，')) {
    assert.equal(describesPresentationOnly(clause), false, clause);
  }
});

test('the clause predicate reads both wordings and stops at executable constructs', () => {
  for (const clause of [
    '必须提供高密度 Retool 风格的中文运营界面',
    '视觉风格：极简奢华',
    '交付形态为响应式 Web 页面',
    '支持桌面和移动端访问',
    'The console must ship a high-density Retool-style operations UI',
    'Deliver a clean, modern interface',
    'responsive design across desktop and mobile',
    'the look and feel should match Retool',
  ]) assert.equal(describesPresentationOnly(clause), true, clause);

  for (const clause of [
    // 风格词在场,但这条从句点名了可执行的构件 —— 它还是一条需求。
    '表格支持高密度扫描',
    '订单列表支持状态筛选与空态提示',
    '移动端配送员必须扫码签收并上传回单照片',
    '结账时账单总额必须等于各明细金额之和',
    'the orders list must support status filters and an empty state',
    'export the responsive dashboard to PDF',
  ]) assert.equal(describesPresentationOnly(clause), false, clause);
});
