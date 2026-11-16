// `where` 的两种拼法各自只认一种形状；错拼的那一种编译得过、页面上永远是 0。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { derivePrecheck, unreadableWhereClauses } from '../scripts/derive-precheck.mjs';

async function root() {
  const dir = await scratchDir('nocode-where-');
  await mkdir(path.join(dir, 'forge'), { recursive: true });
  await writeFile(path.join(dir, 'forge/user-prompt.md'), '洪水观测地图，只展示已发布的观测。');
  return dir;
}
const find = f => f.find(row => row.code === 'NOCODE_WHERE_CLAUSE_UNREADABLE');
const base = { name: '洪水观测', entities: [
  { name: 'Commune', label: '市镇', primaryField: 'name', fields: [{ name: 'name', label: '名称', type: 'text', required: true }] },
  { name: 'Observation', label: '观测', primaryField: 'title', fields: [
    { name: 'title', label: '标题', type: 'text', required: true },
    { name: 'commune', label: '市镇', type: 'relation', relationEntity: 'Commune' },
    { name: 'status', label: '状态', type: 'status', options: [{ value: 'pending', category: 'warning' }, { value: 'published', category: 'positive' }] } ] } ] };

test('对象形状的 queries[].where 与缺 field 的 rollup.where 一起被拒，并各自说明期望的形状', async () => {
  const payload = { ...base,
    queries: [{ id: 'published', label: '已发布', source: 'Observation', where: { status: 'published' } }],
    views: [{ id: 'list', type: 'EntityList', entity: 'Observation', query: 'published' }] };
  payload.entities[0].fields.push({ name: 'count', label: '已发布数', type: 'number', derived: true,
    rollup: { entity: 'Observation', via: 'commune', aggregate: 'count', where: { status: 'published' } } });
  const found = find(await derivePrecheck(await root(), JSON.stringify(payload)));
  assert.ok(found, 'reported');
  assert.equal(found.severity, 'block');
  assert.deepEqual(found.clauses.map(c => c.at), ['queries.published.where', 'Commune.count.rollup.where']);
  assert.equal(found.clauses[0].expects, 'expression string');
  assert.match(found.clauses[1].expects, /field, equals/);
});

test('表达式字符串的查询与带 field+判据的 rollup 子句不报；没写 where 也不报', () => {
  assert.deepEqual(unreadableWhereClauses({
    queries: [{ id: 'a', where: 'record.status == "published"' }, { id: 'b' }],
    entities: [{ name: 'E', fields: [
      { name: 'n', rollup: { entity: 'X', via: 'e', aggregate: 'count', where: { field: 'status', equals: 'published' } } },
      { name: 'm', rollup: { entity: 'X', via: 'e', aggregate: 'sum', field: 'amount', where: { field: 'qty', gte: 1 } } },
      { name: 'k', rollup: { entity: 'X', via: 'e', aggregate: 'count' } } ] }] }), []);
});

test('空字符串与只有 field 没有判据的 rollup 子句同样读不懂', () => {
  const found = unreadableWhereClauses({ queries: [{ id: 'a', where: '  ' }],
    entities: [{ name: 'E', fields: [{ name: 'n', rollup: { where: { field: 'status' } } }] }] });
  assert.deepEqual(found.map(c => c.at), ['queries.a.where', 'E.n.rollup.where']);
});
