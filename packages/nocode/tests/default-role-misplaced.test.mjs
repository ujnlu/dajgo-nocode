// 顶层 defaultRole 在按 id 的 roles 映射旁边没有读者;默认角色静默变成第一个角色。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { derivePrecheck, misplacedDefaultRole } from '../scripts/derive-precheck.mjs';

async function root() {
  const dir = await scratchDir('nocode-defaultrole-');
  await mkdir(path.join(dir, 'forge'), { recursive: true });
  await writeFile(path.join(dir, 'forge/user-prompt.md'), '一家网店,顾客下单,管理员管理。');
  return dir;
}
const base = { name: '网店', entities: [{ name: 'Product', label: '商品', primaryField: 'name', fields: [{ name: 'name', label: '名称', type: 'text', required: true }] }] };

test('顶层 defaultRole 配着按 id 的 roles 映射时被拒,并说出会落到哪个角色', async () => {
  const payload = { ...base, defaultRole: 'customer', roles: { admin: { access: '*' }, customer: { entities: { Product: { read: true } } } } };
  const found = (await derivePrecheck(await root(), JSON.stringify(payload))).find(row => row.code === 'NOCODE_DEFAULT_ROLE_MISPLACED');
  assert.ok(found, 'reported');
  assert.equal(found.severity, 'block');
  assert.match(found.detail, /admin/u);
  assert.match(found.fix, /"roles": \{ "defaultRole": "customer"/u);
});

test('包装形 { defaultRole, roles }、没有 defaultRole、或 defaultRole 不是任何角色时不报', () => {
  assert.equal(misplacedDefaultRole({ roles: { defaultRole: 'customer', roles: { admin: {}, customer: {} } } }), null);
  assert.equal(misplacedDefaultRole({ roles: { admin: {}, customer: {} } }), null);
  assert.equal(misplacedDefaultRole({ defaultRole: 'guest', roles: { admin: {}, customer: {} } }), null);
  assert.deepEqual(misplacedDefaultRole({ defaultRole: 'customer', roles: { admin: {}, customer: {} } }), { declared: 'customer', fallsBackTo: 'admin' });
});
