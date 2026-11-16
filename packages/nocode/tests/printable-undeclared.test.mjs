import test from 'node:test';
import assert from 'node:assert/strict';
import { printableGapFinding } from '../scripts/lib/printable-coverage.mjs';

// 列表页的 导出 CSV / Excel / PDF 是渲染器出厂就有的，它带走的是一页表格；
// 请求要的「PDF 收据 / 借款合同 / 报价单」是一条记录的排版，由 `documents` 声明。
// 轮次文档里这一类反复记成 D1 0.3–0.7：「PDF 是列表级导出，不是单张带 logo 的排版报价单」。
const payload = { entities: [{ name: 'Payment', fields: [{ name: 'amount', type: 'currency' }] }] };

test('请求要单据 PDF 而 documents 为空时报出来', () => {
  const finding = printableGapFinding('2. 球员缴费时，管理员记录支付，系统自动生成PDF收据。', payload);
  assert.equal(finding?.code, 'NOCODE_PRINTABLE_UNDECLARED');
  assert.equal(finding.severity, 'warn');
});

test('声明了 documents 就不再说话', () => {
  assert.equal(printableGapFinding('系统自动生成PDF收据。', { ...payload, documents: [{ id: 'r', entity: 'Payment' }] }), null);
});

test('声明了 reports 也算已答', () => {
  assert.equal(printableGapFinding('普通用户登录后生成PDF报告。', { ...payload, reports: [{ id: 'r' }] }), null);
});

test('否定句不是需求', () => {
  assert.equal(printableGapFinding('- 不自动执行银行付款、自动生成完整会计总账或巴西税务发票。', payload), null);
  assert.equal(printableGapFinding('- 一期不提供合同 PDF 导出。', payload), null);
});

test('只说列表导出不触发', () => {
  assert.equal(printableGapFinding('- 支持把订单列表导出为 Excel。', payload), null);
});
