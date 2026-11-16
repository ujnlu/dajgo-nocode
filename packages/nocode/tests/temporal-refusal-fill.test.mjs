// 表单填在被规则拒绝的那一侧 —— 产品守住了自己的规则，冒烟却把它记成缺陷。
import test from 'node:test';
import assert from 'node:assert/strict';
import { temporalRefusalBounds, boundedTemporalValue } from '../scripts/smoke.mjs';

const contract = { app: { rules: { validation: {
  'report-time-not-future': { type: 'validation', entity: 'Incident',
    effect: { refuse: 'record.reportedAt > $now', message: 'لا يمكن' } },
  'appointment-must-be-future': { type: 'validation', entity: 'Booking',
    effect: { refuse: 'record.appointmentDate < $today', message: 'no' } },
  'prose-only': { type: 'validation', entity: 'Incident', condition: '不许未来时间' },
} } } };

test('$now 的两个方向各自读出开着的那一侧', () => {
  assert.equal(temporalRefusalBounds(contract, 'Incident').get('reportedAt'), 'past');
  assert.equal(temporalRefusalBounds(contract, 'Booking').get('appointmentDate'), 'future');
});

test('没有规则约束的列一个字都不改', () => {
  assert.equal(temporalRefusalBounds(contract, 'Incident').get('closedAt'), undefined);
  assert.equal(temporalRefusalBounds(contract, 'Employee').size, 0);
  assert.equal(boundedTemporalValue(undefined, 'datetime-local'), null);
});

test('填出来的值真的落在开着的那一侧', () => {
  const past = boundedTemporalValue('past', 'datetime-local');
  const future = boundedTemporalValue('future', 'date');
  assert.ok(new Date(`${past}:00Z`).getTime() < Date.now());
  assert.ok(new Date(`${future}T00:00:00Z`).getTime() > Date.now() - 86_400_000);
  assert.match(past, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u);
  assert.match(future, /^\d{4}-\d{2}-\d{2}$/u);
});

// 字段自己声明的上下界，填表也要认 —— 否则浏览器在提交前就拦住，而产品是对的。
import { boundedNumericValue } from '../scripts/smoke.mjs';

test('声明了下界的数字列填在界内', () => {
  assert.equal(boundedNumericValue({ type: 'number', validation: { min: 15, max: 240 } }, 'number'), '15');
  assert.equal(boundedNumericValue({ type: 'number', validation: { max: 1 } }, 'number'), '1');
  assert.equal(boundedNumericValue({ type: 'number', validation: { min: 1 } }, 'number'), '2', '默认值已经在界内就不动它');
});

test('没有声明界的列，和不是数字的列，一个字不改', () => {
  assert.equal(boundedNumericValue({ type: 'number' }, 'number'), null);
  assert.equal(boundedNumericValue({ type: 'text', validation: { min: 15 } }, 'text'), null);
});
