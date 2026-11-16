import test from 'node:test';
import assert from 'node:assert/strict';
import { extractExplicitRequirements } from '../../shared/scripts/requirement-baseline.mjs';

// 一张表的表头是列名,不是需求。markdown 自己说了哪一行是表头 —— 分隔行(`|---|---|`)
// 紧跟着的那一行 —— 而在这之前判据只认一份词表(功能模块/说明/feature…),于是
// 「术语 | 定义」「导航域 | 核心页面」「层级 | 建议 | 要点」都成了 explicit PRD leaf,
// 而 explicit leaf 欠一个领域键,列名永远给不出来:scaffold 因此永远拒绝。
// 98 份语料标定:6089 条叶子剪掉 116 条(1.9%),逐条核对全部是表头行。
const PRD = `# 系统

## 2. 统一业务术语

| 术语 | 定义 |
|---|---|
| 客户 | 委托本公司提供进口报价与清关服务的企业。 |

## 14. 信息架构

| 导航域 | 核心页面 |
|---|---|
| 财务 | 应收、应付、收款、结算 |
`;

test('表头行不进需求基线,同一张表的数据行照进', () => {
  const texts = extractExplicitRequirements(PRD).map(requirement => requirement.text);
  assert.ok(!texts.includes('术语：定义'), texts.join(' / '));
  assert.ok(!texts.includes('导航域：核心页面'), texts.join(' / '));
  assert.ok(texts.some(text => text.startsWith('客户：')), texts.join(' / '));
  assert.ok(texts.some(text => text.startsWith('财务：')), texts.join(' / '));
});

test('没有分隔行的表格行不受影响', () => {
  const texts = extractExplicitRequirements('| 角色 | 职责 |\n| 老板 | 审批报价 |\n').map(r => r.text);
  assert.ok(texts.includes('角色：职责'), texts.join(' / '));
});

// 作者自己划出的「一期不做 / 后续阶段」整节,和免责语是同一件事:已经决定不验收。
// 之前它们照样是 explicit PRD leaf,scaffold 于是要求「PDF/OCR 自动识别」给出领域映射,
// 而正确的产品恰恰不该有那个面。98 份语料里只有 1 份划了这样的章节,剪掉它自己的 41 条。
test('一期不做 / 后续阶段整节不进需求基线,同级标题之后恢复', () => {
  const texts = extractExplicitRequirements(`## 1. 范围

### 1.4 一期必须覆盖

- 客户建档与清单接收。

### 1.5 一期不做或不自动化

- 不自动执行银行付款。

### 4.2 后续阶段

- 任意格式 Excel 和复杂 PDF/OCR 自动识别。

## 5. 流程

- 报价审批通过后才能发送客户。
`).map(requirement => requirement.text);
  assert.ok(texts.some(text => text.includes('客户建档与清单接收')), texts.join(' / '));
  assert.ok(texts.some(text => text.includes('报价审批通过后才能发送客户')), texts.join(' / '));
  assert.ok(!texts.some(text => text.includes('银行付款')), texts.join(' / '));
  assert.ok(!texts.some(text => text.includes('OCR')), texts.join(' / '));
});

// 「后续可增加英文」是一句延后,不是这一期的需求;而「后续…必须…」带着义务动词,是真需求。
// 98 份语料 5935 条叶子里,这条判据只剪掉 2 条,两条都是延后声明。
test('句级延后声明不进基线,带义务动词的「后续…」照进', () => {
  const texts = extractExplicitRequirements([
    '- 一期以手动分配为主；后续可根据业务员能力、客户规模自动推荐。',
    '- 内部员工端中文；后续可增加英文。',
    '- 后续领取、归还或取消寄存时，必须按照合法状态顺序处理。',
    '- 后续客户门户启用时，账号必须绑定客户档案并由服务端严格隔离。',
  ].join('\n')).map(requirement => requirement.text);
  assert.ok(!texts.some(text => text.startsWith('后续可根据')), texts.join(' / '));
  assert.ok(!texts.some(text => text.startsWith('后续可增加英文')), texts.join(' / '));
  assert.ok(texts.some(text => text.includes('必须按照合法状态顺序处理')), texts.join(' / '));
  assert.ok(texts.some(text => text.includes('账号必须绑定客户档案')), texts.join(' / '));
});

// 讲文档自己的那几节 —— 编写目的、来源追踪矩阵、完整性检查 —— 描述的是文件不是产品。
// 没有实体、字段或动作能兑现「Markdown 表格：列数一致」,而 explicit leaf 欠一个领域键。
// 98 份语料里只有 1 份带这些章节,剪掉它自己的 87 条,其余 97 份零变化。
test('文档自述章节不进需求基线', () => {
  const texts = extractExplicitRequirements(`## 0. 文档说明

### 0.4 源文件与可追溯性

- S1：\`PRD_V1.5.docx\`：原始产品、流程与验收基线。

## 6. 功能需求

- 报价必须绑定清单、NCM、码头、汇率和费用快照。

## 22. 完整性检查记录

### 22.3 Check 3：文档机械一致性

- Markdown 表格：列数一致，未发现断裂表格。
`).map(requirement => requirement.text);
  assert.ok(texts.some(text => text.includes('报价必须绑定清单')), texts.join(' / '));
  assert.ok(!texts.some(text => text.includes('PRD_V1.5.docx')), texts.join(' / '));
  assert.ok(!texts.some(text => text.includes('Markdown 表格')), texts.join(' / '));
});
