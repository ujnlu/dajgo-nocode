// 投影契约把状态列上的 `transitions` 整个拿走，`terminalStates` 只能按最后一个选项
// 猜终态，于是「完成时间」写在了已取消的记录上、从已完成的记录上扣掉；`sourceType` 也
// 被投影扔了，非主字段的自动编号落回词表（`GBJD-021`）或「待补充」。
import assert from 'node:assert/strict';
import test from 'node:test';

import { stampedFieldStates, withDroppedDeclarations, terminalStates } from '../scripts/fixtures.mjs';

const status = {
  name: 'status',
  type: 'status',
  options: [{ value: '待处理' }, { value: '处理中' }, { value: '已完成' }, { value: '已取消' }],
  transitions: [
    { from: '待处理', to: '处理中', label: '开始', sideEffects: { startedAt: '{{ $now }}' } },
    { from: '处理中', to: '已完成', label: '完成', requireFields: ['details'], sideEffects: { completedAt: '{{ $now }}' } },
    { from: '待处理', to: '已取消', label: '取消', requireFields: ['cancelReason'] },
  ],
};

test('withDroppedDeclarations puts back sourceType and the transitions the projection dropped', () => {
  const definition = { app: { entities: [{
    name: 'Reparatur',
    fields: [
      { name: 'orderNo', type: 'text', sourceType: 'autonumber', autonumberFormat: { prefix: 'R', padding: 4 } },
      status,
      { name: 'plain', type: 'text' },
    ],
  }] } };
  const projected = new Map([['Reparatur', [
    { name: 'orderNo', type: 'text' },
    { name: 'status', type: 'status', options: status.options },
    { name: 'plain', type: 'text' },
  ]]]);
  const merged = withDroppedDeclarations(projected, definition);
  const fields = merged.get('Reparatur');
  assert.equal(fields[0].sourceType, 'autonumber');
  assert.deepEqual(fields[0].autonumberFormat, { prefix: 'R', padding: 4 });
  assert.equal(fields[1].transitions.length, 3);
  assert.deepEqual(fields[1].transitions[0].sideEffects, { startedAt: '{{ $now }}' });
  // With the edges back, the terminal states are the real leaves, not the last option.
  assert.deepEqual([...terminalStates(fields[1])].sort(), ['已取消', '已完成']);
  // `stampedFieldStates` reads the same edges: without the restore it sees none and stamps
  // every row, which is the defect this repo measured on a 设备台账 (停用时间 on 在用 rows).
  assert.equal(stampedFieldStates(projected.get('Reparatur')[1]).size, 0);
  assert.deepEqual([...stampedFieldStates(fields[1]).get('completedAt')], ['已完成']);
  assert.equal(fields[2], projected.get('Reparatur')[2], 'an untouched field is the same object');
  // Edges the projection kept (from/to/requireFields) only gain their sideEffects.
  const kept = withDroppedDeclarations(new Map([['Reparatur', [
    { name: 'status', type: 'status', transitions: status.transitions.map(({ sideEffects, ...rest }) => rest) },
  ]]]), definition).get('Reparatur')[0];
  assert.deepEqual(kept.transitions[1].requireFields, ['details']);
  assert.deepEqual(kept.transitions[1].sideEffects, { completedAt: '{{ $now }}' });
  assert.equal(kept.transitions[2].sideEffects, undefined);
});
