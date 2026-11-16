// `stated-rules` 的报告要逐条带上契约类别，并且不能把标题和字段清单算成规则。
//
// 为什么：「这条该进契约还是该手写」是写业务规则时最费时间的决定，而 `classifyRules` 早就
// 在了——只喂给 `semantic-repair` 的 AI packet，读 verify 报告的人拿到的一直是二十句没有
// 分类的话。接上之后它变成看一眼的事。
//
// 同时钉住抽取的噪声：一章里除了规则还有小节标题、代码围栏和「X 字段：a、b、c」这种列名
// 清单，它们进不了任何类别、于是全部落进 `unclassified`，那个数就会撒谎。实测 PT COMEX
// 的 70k PRD：不滤 233 条，滤后 171 条。
import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyRules, statedRules, statedRulesReport } from '../scripts/lib/stated-rules.mjs';

const chapter = body => `## 5. 前一章\n略\n\n## 6. 状态、规则、权限与异常\n${body}\n\n## 7. 下一章\n`;
const TEMPLATE = 'export const businessRules: BusinessRules = {};';

test('小节标题、代码围栏、表格线都不算规则', () => {
  const rules = statedRules(chapter([
    '### 6.1 商户生命周期',
    '```text',
    '待开通 → 正常服务 ⇄ 暂停服务',
    '```',
    '| 领域 | 状态 |',
    '| --- | --- |',
    '订单结账后不得修改金额。',
  ].join('\n')));
  assert.deepEqual(rules, ['待开通 → 正常服务 ⇄ 暂停服务', '订单结账后不得修改金额。']);
});

test('纯列名清单不算规则，带约束的同类句子要留下', () => {
  const dropped = statedRules(chapter('客户字段：企业名称、CNPJ、联系人、电话、邮箱、地址。'));
  assert.deepEqual(dropped, []);
  // 同样是列了一堆名词，但它说了「必须」——这是规则。
  const kept = statedRules(chapter('客户字段必须包含 CNPJ、联系人和电话，且 CNPJ 唯一。'));
  assert.equal(kept.length, 1);
});

test('报告逐条带 kinds，并给出按类别的计数', () => {
  const request = chapter([
    '订单结账后不得修改金额。',
    '同一手机号只能注册一次。',
    '完工后自动创建结算单。',
  ].join('\n'));
  const report = statedRulesReport(request, TEMPLATE, TEMPLATE);
  assert.equal(report.status, 'warn');
  // `statedRules` 仍是字符串数组——它是最早的字段，改类型会弄坏已有的读者；
  // 分类走 `ruleKinds`，两者行对行对应。
  assert.ok(report.statedRules.every(row => typeof row === 'string'));
  assert.equal(report.ruleKinds.length, report.statedRules.length);
  assert.ok(report.ruleKinds.some(kinds => kinds.includes('terminalLock')));
  assert.ok(report.ruleKinds.some(kinds => kinds.includes('unique')));
  assert.ok(report.ruleKinds.some(kinds => kinds.includes('workflow')));
  assert.equal(typeof report.rulesByKind, 'object');
  assert.equal(report.rulesByKind.unique, 1);
});

test('`unclassified` 的含义写进了 decide —— 它不是「不用做」的清单', () => {
  const report = statedRulesReport(chapter('人工覆盖必须填写依据并保留覆盖前后值。'), TEMPLATE, TEMPLATE);
  assert.match(report.decide, /不是「不用做」/u);
  assert.match(report.decide, /要读懂才知道往哪放/u);
});

test('产品写了自己的规则时照旧 pass，不因为分类而改判', () => {
  const written = `${TEMPLATE.replace('{}', '{ beforeCreate() {} }')}`;
  const report = statedRulesReport(chapter('订单结账后不得修改金额。'), written, TEMPLATE);
  assert.equal(report.status, 'pass');
});

test('classifyRules 的空 kinds 用缺席表示，不是空数组', () => {
  const [withKind, without] = classifyRules(['订单结账后不得修改金额。', '本条需要人读。']);
  assert.ok(Array.isArray(withKind.kinds));
  assert.equal('kinds' in without, false);
});
