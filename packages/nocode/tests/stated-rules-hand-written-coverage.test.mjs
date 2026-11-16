// 请求写下的规则里，有一部分词法路由不到契约 —— 那些只能手写在 `business-rules.ts`。这道报告
// 过去只问「写了没有」：与模板有一个字节不同就报 pass，并且对读的人说「产品也写了自己的
// business-rules」。于是声明二十条、手写一条的产品，和逐条写全的产品，在这份报告里读起来一模一样。
//
// 差距落在 D0 上，而 D0 是乘数。实测 pt-comex 那一份：报价未经客户确认就能生成已确认订单、带 31 个
// 未结 blocker 能归档、NCM 未录入就能定稿、报价人员点得动「老板资料复核通过」—— 四条一起触发
// 「两个以上 blocker」规则，D0=0.1，final 只剩 0.225。四条里有三条是跨记录前置：`transitions` 的
// `condition` 只读同一条记录的列，声明不出「上游那条记录必须先到某个状态」，所以它们只能写在这个
// 文件里。而这道门当时报的是 pass。
import assert from 'node:assert/strict';
import test from 'node:test';

import { businessRulesRefusals, statedRulesReport } from '../scripts/lib/stated-rules.mjs';

const TEMPLATE = 'export const businessRules: BusinessRules = {};\n';

// 「上游未确认不得下单」「未结异常不得归档」都路由不到契约 —— 正是只能手写的那一族。
const REQUEST = [
  '# PRD',
  '',
  '## 6. 状态、规则、权限与异常',
  '- 报价未经客户确认时，不得生成正式订单。',
  '- 存在未结异常时，不得归档进出口单。',
  '- 已交付订单不可更改。',
].join('\n');

// 真实产物是把模板那行空对象**替换**掉,不是在后面追加 —— 留着那一行的话
// `businessRulesUnwritten` 会先认出那个空对象,走的是「与模板相同」那一支。
const wrote = body => `export const businessRules = {\n${body}};\n`;
const refusal = (hook, why) => `  ${hook}(a, b) {\n`
  + `    if (!a) throw new DomainRepositoryError('BAD_REQUEST', '${why}');\n  },\n`;

test('数拒绝时把注释剥掉 —— 模板把示例整段放在 // 里', () => {
  const commented = [
    '// beforeCreate(input, context) {',
    "//   throw new DomainRepositoryError('BAD_REQUEST', '示例');",
    '// },',
    '/* beforeTransition(context) {',
    "     throw new DomainRepositoryError('BAD_REQUEST', '块注释里的示例');",
    '   } */',
    'export const businessRules = {};',
  ].join('\n');
  assert.deepEqual(businessRulesRefusals(commented), { refusals: 0, hooks: [] },
    '不剥注释的话每一份产物都白得几处拒绝,而这道门就又变成永远 pass');
});

test('数得出真写的拒绝和实现了的钩子', () => {
  const generated = wrote(refusal('beforeTransition', '上游未确认') + refusal('beforeRemove', '有未结异常'));
  assert.deepEqual(businessRulesRefusals(generated), {
    refusals: 2, hooks: ['beforeRemove', 'beforeTransition'],
  });
});

test('只能手写的比真拒绝的多时报出来,并把两个数都给读者', () => {
  const report = statedRulesReport(REQUEST, wrote(refusal('beforeTransition', '上游未确认')), TEMPLATE);
  assert.equal(report.status, 'warn');
  assert.equal(report.unclassified, 2, '两条跨记录前置都路由不到契约');
  assert.equal(report.refusals, 1);
  assert.deepEqual(report.hooks, ['beforeTransition']);
  assert.match(report.detail, /只能写在 `business-rules\.ts` 里/u);
  assert.match(report.detail, /只拒绝了 1 处/u);
  assert.match(report.why, /D0 是乘数/u);
  assert.match(report.decide, /beforeTransition/u);
});

test('补齐之后 pass,并且说清补到了几处', () => {
  const report = statedRulesReport(
    REQUEST,
    wrote(refusal('beforeTransition', '上游未确认') + refusal('beforeRemove', '有未结异常')),
    TEMPLATE,
  );
  assert.equal(report.status, 'pass');
  assert.match(report.detail, /其中 2 条只能手写/u);
  assert.match(report.detail, /拒绝了 2 处/u);
});

test('一条都路由不到契约之外时,写了就 pass —— 不新增无处可去的要求', () => {
  const allDeclarable = '## 6. 状态、规则、权限与异常\n- 已交付订单不可更改。\n- 序列号重复时给出警告。';
  const report = statedRulesReport(allDeclarable, wrote('  // 什么都不拒\n'), TEMPLATE);
  assert.equal(report.status, 'pass');
  assert.match(report.detail, /其中 0 条只能手写/u);
});

test('与模板字节相同那一支照旧,措辞不变', () => {
  const report = statedRulesReport(REQUEST, TEMPLATE, TEMPLATE);
  assert.equal(report.status, 'warn');
  assert.match(report.detail, /字节完全相同/u);
});

test('没有规则章节时照旧 skip', () => {
  assert.equal(statedRulesReport('没有第六章', wrote(''), TEMPLATE).status, 'skip');
});

test('形状缺失时不炸', () => {
  for (const generated of [undefined, null, 3, {}]) {
    assert.deepEqual(businessRulesRefusals(generated), { refusals: 0, hooks: [] });
  }
});
