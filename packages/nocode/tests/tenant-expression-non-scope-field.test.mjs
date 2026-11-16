// `record.name == user.tenantId`：演员那侧是租户哈希，非作用域列的字面比较恒假。
// 实测（2026-09-07 Masader）让 charityAdmin 读不到任何 Tenant，付了一次 redomain。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { derivePrecheck, tenantExpressionsOnNonScopeFields } from '../scripts/derive-precheck.mjs';

async function root() {
  const dir = await scratchDir('nocode-tenantexpr-');
  await mkdir(path.join(dir, 'forge'), { recursive: true });
  await writeFile(path.join(dir, 'forge/user-prompt.md'), '多租户捐赠平台，每个慈善机构只看自己的数据。');
  return dir;
}
const payload = grants => ({
  name: '捐赠', entities: [
    { name: 'Tenant', label: '机构', primaryField: 'name', fields: [{ name: 'name', label: '名称', type: 'text', required: true }] },
    { name: 'Donor', label: '捐赠人', primaryField: 'name', fields: [
      { name: 'charity', label: '机构', type: 'relation', relationEntity: 'Tenant', required: true },
      { name: 'tenant', label: '作用域', type: 'text' },
      { name: 'name', label: '姓名', type: 'text', required: true },
    ] },
  ],
  roles: { defaultRole: 'visitor', roles: {
    superadmin: { access: '*' },
    charityAdmin: { entities: grants },
    visitor: { entities: { Tenant: { read: true } } },
  } },
});

test('拿 Tenant.name 比 user.tenantId 被判 block，并指向 read:true 或 subject.tenantField', async () => {
  const grants = {
    Tenant: { read: 'record.name == user.tenantId' },
    Donor: { read: 'record.tenant == user.tenantId', create: true },
  };
  assert.deepEqual(tenantExpressionsOnNonScopeFields(payload(grants)),
    [{ role: 'charityAdmin', entity: 'Tenant', verb: 'read', field: 'name' }]);
  const found = (await derivePrecheck(await root(), JSON.stringify(payload(grants))))
    .find(row => row.code === 'NOCODE_TENANT_EXPRESSION_ON_NON_SCOPE_FIELD');
  assert.ok(found);
  assert.equal(found.severity, 'block');
  assert.match(found.fix, /read: true/u);
});

test('tenant / tenantId 列、以及 subject.tenantField 点名的列都不报', async () => {
  const fine = payload({
    Tenant: { read: true },
    Donor: { read: 'record.tenant == user.tenantId || record.charity == user.id', update: 'record.tenantId == user.tenantId' },
  });
  assert.deepEqual(tenantExpressionsOnNonScopeFields(fine), []);
  const declared = payload({ Donor: { read: 'record.charity == user.tenantId' } });
  declared.roles.roles.charityAdmin.subject = { entity: 'Staff', tenantField: 'charity' };
  assert.deepEqual(tenantExpressionsOnNonScopeFields(declared), []);
  const findings = await derivePrecheck(await root(), JSON.stringify(fine));
  assert.equal(findings.find(row => row.code === 'NOCODE_TENANT_EXPRESSION_ON_NON_SCOPE_FIELD'), undefined);
});
