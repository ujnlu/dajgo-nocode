// 关系列叫 `tenant`:derive 只警告,作者照旧往下走,第一次 verify 才红 —— 现在 payload-lint 就挡。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { derivePrecheck, tenantNamedRelationFields } from '../scripts/derive-precheck.mjs';

async function root() {
  const dir = await scratchDir('nocode-tenantnamed-');
  await mkdir(path.join(dir, 'forge'), { recursive: true });
  await writeFile(path.join(dir, 'forge/user-prompt.md'), '多租户捐赠平台，每个慈善机构只看自己的捐赠人。');
  return dir;
}
const payload = relationName => ({
  name: '捐赠', entities: [
    { name: 'Tenant', label: '机构', primaryField: 'name', fields: [{ name: 'name', label: '名称', type: 'text', required: true }] },
    { name: 'Donor', label: '捐赠人', primaryField: 'name', fields: [
      { name: relationName, label: '机构', type: 'relation', relationEntity: 'Tenant', required: true },
      { name: 'name', label: '姓名', type: 'text', required: true },
    ] },
  ],
});

test('relation 列叫 tenant / tenantId 被判 block，并给出改名 + text 作用域列的写法', async () => {
  assert.deepEqual(tenantNamedRelationFields(payload('tenant')), ['Donor.tenant']);
  assert.deepEqual(tenantNamedRelationFields(payload('tenantId')), ['Donor.tenantId']);
  const found = (await derivePrecheck(await root(), JSON.stringify(payload('tenant'))))
    .find(row => row.code === 'NOCODE_TENANT_NAMED_RELATION');
  assert.ok(found, '实测(2026-09-07 Masader)这条在 derive 只是 WARNING，第一次 verify 才红 `tenant: reference is unavailable`');
  assert.equal(found.severity, 'block');
  assert.deepEqual(found.fields, ['Donor.tenant']);
  assert.match(found.fix, /text/u);
  assert.match(found.fix, /record\.tenant == user\.tenantId/u);
});

test('改名之后的关系列，以及叫 tenant 的 text 作用域列，都不报', async () => {
  const renamed = payload('charity');
  renamed.entities[1].fields.push({ name: 'tenant', label: '作用域', type: 'text' });
  assert.deepEqual(tenantNamedRelationFields(renamed), []);
  const findings = await derivePrecheck(await root(), JSON.stringify(renamed));
  assert.equal(findings.find(row => row.code === 'NOCODE_TENANT_NAMED_RELATION'), undefined);
});
