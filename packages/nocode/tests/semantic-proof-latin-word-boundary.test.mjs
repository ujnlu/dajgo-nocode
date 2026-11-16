// 拉丁字母的字段名要按词界找 —— `at` 不该在 "Alle Status" 里命中。
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticProofLedger } from '../scripts/lib/semantic-proof.mjs';

const definition = (fields) => ({ app: {
  entities: [{ name: 'Order', label: 'Auftrag', fields }],
  views: [{ id: 'orders', type: 'EntityList', entity: 'Order', columns: ['code', 'status'] }],
} });
const rows = (text, def) => buildSemanticProofLedger(
  [{ id: 'r1', source: 'user', text, contractKeys: ['entity:Order', 'view:orders', 'field:Order.status'] }], def, {},
).requirements ?? [];

test('a two-letter field name is not found inside a Latin word', () => {
  const def = definition([
    { name: 'code', label: 'Code', type: 'text' }, { name: 'status', label: 'Status', type: 'status', options: ['a', 'b'] },
    { name: 'at', label: 'Zeitpunkt', type: 'datetime' },
  ]);
  const [row] = rows('订单列表可按“Alle Status”筛选', def);
  assert.doesNotMatch(String(row?.reason ?? ''), /Order\.at\b/u, JSON.stringify(row));
});

test('a Latin field name beside CJK text still counts as mentioned', () => {
  const def = definition([
    { name: 'code', label: 'Code', type: 'text' }, { name: 'status', label: 'Status', type: 'status', options: ['a', 'b'] },
    { name: 'owner', label: 'Owner', type: 'text' },
  ]);
  // `owner` 不在列上,按 owner 筛选就该报缺 —— 词界只挡拉丁字母,不挡汉字。
  const [row] = rows('订单列表可按owner筛选', def);
  assert.match(String(row?.reason ?? ''), /Order\.owner is not a filter/u, JSON.stringify(row));
});
