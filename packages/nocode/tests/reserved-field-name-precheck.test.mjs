// 字段名撞上记录系统列(version/id/createdAt…)在 derive 就拒绝 —— 读路径会用系统值盖掉它。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';

const payload = (fieldName) => JSON.stringify({
  name: 'Apps', audience: 'tob', locale: 'zh-CN',
  entities: [{ name: 'App', label: '应用', primaryField: 'name', fields: [
    { name: 'name', label: '应用名称', type: 'text' }, { name: fieldName, label: '版本号', type: 'text' },
  ] }],
  roles: [{ id: 'admin', label: 'Admin', permissions: { App: ['*'] } }],
  views: [{ id: 'apps', type: 'EntityList', entity: 'App' }], navigation: [{ view: 'apps' }],
});
async function rootWith() { const root = await scratchDir('reserved-precheck-'); await mkdir(path.join(root, 'forge'), { recursive: true }); await writeFile(path.join(root, 'forge/user-prompt.md'), '# Apps\n应用版本号\n'); return root; }

test('a field named version is refused as a system-column clash', async () => {
  const root = await rootWith();
  try {
    const hit = (await derivePrecheck(root, payload('version'))).find(f => f.code === 'NOCODE_RESERVED_FIELD_NAME');
    assert.ok(hit); assert.equal(hit.severity, 'block'); assert.deepEqual(hit.fields, ['version']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('appVersion is fine', async () => {
  const root = await rootWith();
  try {
    assert.ok(!(await derivePrecheck(root, payload('appVersion'))).some(f => f.code === 'NOCODE_RESERVED_FIELD_NAME'));
  } finally { await rm(root, { recursive: true, force: true }); }
});
