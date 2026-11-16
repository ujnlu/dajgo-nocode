// 一条迁移的 `sideEffects` 盖哪一列,那一列就只在到达那个状态的行上有值。
//
// 实测一份律所种子:`completedAt: {{ $now }}` 声明在「待处理 → 已完成」的边上,播出来的六行里
// 两行「已取消」带着完成时间、两行「已完成」反而没有 —— 可选列按槽位稀疏地填,而
// `withheldUntilTerminal` 管不到它,因为已取消也是终态。契约已经把答案写在边上了。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stampedFieldStates } from '../scripts/fixtures.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const status = {
  name: 'status', type: 'status',
  options: [{ value: '待处理' }, { value: '已完成' }, { value: '已取消' }],
  transitions: [
    { from: '待处理', to: '已完成', label: '标记完成', sideEffects: { completedAt: '{{ $now }}' } },
    { from: '待处理', to: '已取消', label: '取消', requireFields: ['note'] },
    { from: '已完成', to: '已归档', label: '归档', sideEffects: { archivedAt: '{{$now}}', note: '归档' } },
  ],
};

test('a `{{ $now }}` side effect names the states that own the stamped column', () => {
  const map = stampedFieldStates(status);
  assert.deepEqual([...map.get('completedAt')], ['已完成']);
  assert.deepEqual([...map.get('archivedAt')], ['已归档']);
  // 字面量不是时刻戳,不进表。
  assert.equal(map.has('note'), false);
});

test('a machine with no side effects, or no transitions, stamps nothing', () => {
  assert.equal(stampedFieldStates({ options: ['a', 'b'] }).size, 0);
  assert.equal(stampedFieldStates(null).size, 0);
  assert.equal(stampedFieldStates({ transitions: [{ from: 'a', to: 'b' }] }).size, 0);
});

test('the seeding loop consults the map before the sparse-fill ladder', async () => {
  const source = await readFile(path.join(ROOT, 'scripts/fixtures.mjs'), 'utf8');
  // 声明从定义里取,投影出来的 contract.ts 不带 sideEffects。
  assert.match(source, /const stampedBy = stampedFieldStates\(declaredState \?\? stateDeclaration\);/u);
  assert.match(source, /\?\.find\(field => field\?\.name === pending\.stateField\) \?\? null;/u);
  // 不在盖章状态上的行跳过这一列;在盖章状态上的行按必填取值。
  assert.match(source, /const stampStates = stampedBy\.get\(field\.name\);\s*\n\s*if \(stampStates && !stampStates\.has\(String\(record\[pending\.stateField\] \?\? ''\)\)\) continue;/u);
  assert.match(source, /owesFilledBy\(field, record\[pending\.stateField\], pastStart\) \|\| Boolean\(stampStates\)/u);
  // 终态回撤只管没被边盖的列 —— 被边盖的列由边说了算。
  assert.match(source, /if \(!stampStates && withheldUntilTerminal\(/u);
});
