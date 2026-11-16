import test from 'node:test';
import assert from 'node:assert/strict';
import { reminderGapFinding } from '../scripts/lib/reminder-coverage.mjs';

// 平台这一族早就齐了(`integrations` + `reminders` + 工作流 `notify` + 提醒收件箱面),
// 而 180 份轮次文档的扣分行里「通知」出现 26 次、「任务」13 次、「提醒」8 次,
// 多数是「产品里根本没有这一族」。98 份语料里 6 份点名日期看守,这道判据只对那几份说话。
const payload = { entities: [{ name: 'Payment', fields: [{ name: 'dueOn', type: 'date' }, { name: 'note', type: 'text' }] }] };

test('请求点名到期提醒而 reminders 为空时报出来', () => {
  const finding = reminderGapFinding('- 付款到期提醒：到期前 3 天通知客户。', payload);
  assert.equal(finding?.code, 'NOCODE_REMINDER_UNDECLARED');
  assert.equal(finding.severity, 'warn');
  assert.ok(finding.dateFields.includes('Payment.dueOn'), finding.dateFields.join(','));
});

test('声明了 reminders 就不再说话', () => {
  assert.equal(reminderGapFinding('- 付款到期提醒：到期前 3 天通知客户。', { ...payload, reminders: [{ id: 'due' }] }), null);
});

test('工作流有 notify 且声明了 integrations 也算已答', () => {
  assert.equal(reminderGapFinding('- 付款到期提醒：到期前 3 天通知客户。', {
    ...payload,
    integrations: [{ id: 'ops', kind: 'mock' }],
    workflows: [{ id: 'w', steps: [{ id: 's', type: 'notify', integration: 'ops', title: 'x' }] }],
  }), null);
});

test('请求自己写了不做的那一句不算', () => {
  assert.equal(reminderGapFinding('- 一期不做到期提醒，只出报表。', payload), null);
});

test('契约里没有日期列时不提', () => {
  assert.equal(reminderGapFinding('- 付款到期提醒：到期前 3 天通知客户。', { entities: [{ name: 'Note', fields: [{ name: 'text', type: 'text' }] }] }), null);
});

test('只泛泛说「通知」不触发 —— 那可以是页面上的一句话', () => {
  assert.equal(reminderGapFinding('- 提交后给用户一个通知。', payload), null);
});
