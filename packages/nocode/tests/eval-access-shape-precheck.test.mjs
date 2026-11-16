// evalAccess 写错形状(id/password 而不是 identifier/passcode)会被编译器静默丢掉 —— derive 在这里拒绝。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';

const payload = (evalAccess) => JSON.stringify({
  name: 'Apps', audience: 'tob', locale: 'zh-CN',
  entities: [{ name: 'App', label: '应用', primaryField: 'name', fields: [{ name: 'name', label: '应用名称', type: 'text' }] }],
  roles: [{ id: 'admin', label: 'Admin', permissions: { App: ['*'] } }],
  views: [{ id: 'apps', type: 'EntityList', entity: 'App' }], navigation: [{ view: 'apps' }],
  evalAccess,
});
async function rootWith() { const root = await scratchDir('eval-access-precheck-'); await mkdir(path.join(root, 'forge'), { recursive: true }); await writeFile(path.join(root, 'forge/user-prompt.md'), '# Apps\n'); return root; }
const hits = async (root, access) => (await derivePrecheck(root, payload(access))).filter(f => f.code === 'NOCODE_EVAL_ACCESS_SHAPE');

test('accounts written as { id, password } are refused, naming the keys that were seen', async () => {
  const root = await rootWith();
  try {
    const [hit] = await hits(root, { accounts: [{ id: 'eval.role1@example.test', password: 'EvalOnly!2026', role: 'admin' }] });
    assert.ok(hit); assert.equal(hit.severity, 'block');
    assert.match(hit.detail, /identifier/u); assert.match(hit.fix, /passcode/u);
    assert.deepEqual(hit.dropped, [['id', 'password', 'role']]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('accounts with identifier + role but no passcode anywhere are refused', async () => {
  const root = await rootWith();
  try {
    const [hit] = await hits(root, { accounts: [{ identifier: 'eval.role1@example.test', role: 'admin' }] });
    assert.ok(hit); assert.match(hit.detail, /passcode/u);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the documented shape passes, shared or per-account passcode alike', async () => {
  const root = await rootWith();
  try {
    assert.equal((await hits(root, { passcode: 'EvalOnly!2026', accounts: [{ identifier: 'eval.role1@example.test', role: 'admin' }] })).length, 0);
    assert.equal((await hits(root, { accounts: [{ identifier: 'eval.role1@example.test', role: 'admin', passcode: 'x' }] })).length, 0);
    assert.equal((await hits(root, undefined)).length, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});
