// 查询 id 被改名，而引用它的视图不会跟着走 —— 下一层才报，代价是一次往返。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';

async function root() {
  const dir = await scratchDir('nocode-queryid-');
  await mkdir(path.join(dir, 'forge'), { recursive: true });
  await writeFile(path.join(dir, 'forge/user-prompt.md'), '想法池，未分析的想法要单独一页。');
  return dir;
}
const find = f => f.find(row => row.code === 'NOCODE_QUERY_ID_RENAMED_REFERENCE');

const base = { name: '想法池', entities: [{ name: 'Idea', label: '想法', primaryField: 'title',
  fields: [{ name: 'title', label: '标题', type: 'text', required: true }] }] };

test('中文 id 被引用时报出来，并点名是哪个视图', async () => {
  const payload = { ...base,
    queries: [{ id: '未分析想法', label: '未分析', source: 'Idea', where: 'record.title == "x"' }],
    views: [{ id: 'unanalysed', type: 'EntityList', entity: 'Idea', query: '未分析想法' },
            { id: 'dash', type: 'Dashboard', entities: ['Idea'],
              metrics: [{ id: 'm1', label: '未分析', entity: 'Idea', aggregate: 'count', query: '未分析想法' }] }] };
  const finding = find(await derivePrecheck(await root(), JSON.stringify(payload)));
  assert.ok(finding);
  assert.equal(finding.severity, 'block');
  assert.equal(finding.queries[0].query, '未分析想法');
  assert.deepEqual(finding.queries[0].referencedBy, ['unanalysed', 'dash (metric m1)']);
});

test('kebab-case ascii 的 id 不报', async () => {
  const payload = { ...base,
    queries: [{ id: 'unanalysed-ideas', label: '未分析', source: 'Idea', where: 'record.title == "x"' }],
    views: [{ id: 'unanalysed', type: 'EntityList', entity: 'Idea', query: 'unanalysed-ideas' }] };
  assert.equal(find(await derivePrecheck(await root(), JSON.stringify(payload))), undefined);
});

test('会被改名但没有人引用的查询不报 —— 改名本身不是缺陷', async () => {
  const payload = { ...base,
    queries: [{ id: '未分析想法', label: '未分析', source: 'Idea', where: 'record.title == "x"' }],
    views: [{ id: 'plain', type: 'EntityList', entity: 'Idea' }] };
  assert.equal(find(await derivePrecheck(await root(), JSON.stringify(payload))), undefined);
});
