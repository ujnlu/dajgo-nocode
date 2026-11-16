// 租户比较两边都走 demoTenantIdentity —— 评测账号的 actor.tenantId 是员工行上的原值（租户名字），
// 记录上的 _tenantId 是 demo-tenant-<hash>；裸比较让 agencyadmin 一条都看不到。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { demoTenantIdentity, sameTenant } from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/actor-subject.ts';

test('sameTenant matches a tenant name against its demo-tenant hash and itself', () => {
  const name = 'وكالة النيل للسفر';
  const hashed = demoTenantIdentity(name);
  assert.match(String(hashed), /^demo-tenant-/u);
  assert.equal(sameTenant(name, hashed), true);
  assert.equal(sameTenant(hashed, name), true);
  assert.equal(sameTenant(name, name), true);
  assert.equal(sameTenant(name, 'وكالة أخرى'), false);
  assert.equal(sameTenant(undefined, name), false);
  assert.equal(sameTenant('', ''), false);
});

test('the four read/account-side tenant comparisons all go through sameTenant', async () => {
  const dir = new URL('../../shared/ProviderAdapters/local-sqlite/server/manus-domain/', import.meta.url);
  const subject = await readFile(new URL('actor-subject.ts', dir), 'utf8');
  const account = await readFile(new URL('account-sign-in.ts', dir), 'utf8');
  assert.match(subject, /typeof tenant === 'string' && sameTenant\(tenant, actor\.tenantId\)/u);
  assert.match(subject, /sameTenant\(actual, tenant\) \|\| sameTenant\(record\._tenantId, tenant\)/u);
  assert.match(account, /!sameTenant\(current\[tenantField\], actor\.tenantId\)/u);
  assert.match(account, /sameTenant\(record\[binding\.tenantField\], actor\.tenantId\)/u);
});
