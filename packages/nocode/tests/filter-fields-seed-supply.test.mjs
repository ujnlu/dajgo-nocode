// 列表画了筛选器，种子却填不满它的取值 —— 选中的那几个值返回空。
import test from 'node:test';
import assert from 'node:assert/strict';
import { queryPredicateFields, recordCountFor } from '../scripts/fixtures.mjs';

test('View 的 filterFields 和 queries 一样算谓词字段', () => {
  const definition = { app: {
    queries: [{ id: 'open', source: 'Incident', where: 'record.status == "بلاغ جديد"' }],
    views: [
      { id: 'employees', type: 'EntityList', entity: 'Employee', filterFields: ['role', 'department'] },
      { id: 'incidents', type: 'EntityList', entity: 'Incident', filterFields: ['severity'] },
      { id: 'dashboard', type: 'Dashboard' },
    ],
  } };
  const byEntity = queryPredicateFields(definition);
  assert.deepEqual([...byEntity.get('Employee')].sort(), ['department', 'role']);
  assert.deepEqual([...byEntity.get('Incident')].sort(), ['severity', 'status']);
});

test('四个取值的筛选列把两行的地板抬到四行', () => {
  const pending = { entity: 'Employee', label: 'المستخدمون', identityField: 'fullNameAr',
    stateField: 'accountStatus', expectedStates: ['نشط', 'موقوف'] };
  const fields = [
    { name: 'fullNameAr', label: 'الاسم', type: 'text' },
    { name: 'accountStatus', label: 'الحالة', type: 'status', options: ['نشط', 'موقوف'] },
    { name: 'role', label: 'الدور', type: 'status',
      options: ['admin', 'security', 'assignee', 'reporter'] },
  ];
  const withoutFilter = recordCountFor(pending, fields, new Set());
  const withFilter = recordCountFor(pending, fields, new Set(['role']));
  assert.equal(withoutFilter, 2, '没有谓词时仍然是状态数');
  assert.equal(withFilter, 4, '筛选器的每个取值都要有行');
});

test('没有 filterFields 的产品一行都不多种', () => {
  const definition = { app: { views: [{ id: 'plain', type: 'EntityList', entity: 'Incident' }] } };
  assert.equal(queryPredicateFields(definition).size, 0);
});
