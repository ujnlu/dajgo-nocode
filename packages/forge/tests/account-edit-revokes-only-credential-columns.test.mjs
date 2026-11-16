// 改账号行只在凭证类列变化时撤销票据:管理员改自己的部门不该把自己登出。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';
import { accountSensitiveFields } from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts';

const contract = {
  audience: 'tob',
  app: {
    id: 'staff-table',
    entities: [{ name: 'Employee', label: '员工', primaryField: 'fullName', stateField: 'status', fields: [
      { name: 'fullName', type: 'text' }, { name: 'email', type: 'email' }, { name: 'department', type: 'text' },
      { name: 'role', type: 'select', options: ['admin', 'operator'] }, { name: 'branch', type: 'text' },
      { name: 'password', type: 'text' }, { name: 'note', type: 'longText' },
      { name: 'status', type: 'status', options: ['在职', '停用'] },
    ] }],
    roles: { defaultRole: 'operator', roles: {
      admin: { subject: { entity: 'Employee', roleField: 'role', tenantField: 'branch', activeWhen: { field: 'status', values: ['在职'] } }, access: '*' },
      operator: { subject: { entity: 'Employee', roleField: 'role', tenantField: 'branch', activeWhen: { field: 'status', values: ['在职'] } }, entities: { Employee: { read: true } } },
    } },
  },
};

test('the credential columns are role, active state, tenant, login identifier and passcode -- not department, note or name', () => {
  const plan = compileDomainPlan(contract);
  const entity = plan.entities.find(candidate => candidate.name === 'Employee');
  const sensitive = accountSensitiveFields(plan, entity);
  for (const name of ['role', 'status', 'branch', 'email', 'password']) assert.ok(sensitive.has(name), name);
  // The row's name is its identity label, not a credential: renaming keeps the ticket.
  for (const name of ['department', 'note', 'fullName']) assert.ok(!sensitive.has(name), name);
});

test('update and transition hand the previous row to the revocation, so an unrelated edit keeps the ticket', async () => {
  const source = await readFile(new URL('../../shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts', import.meta.url), 'utf8');
  assert.match(source, /revokeChangedAccountSessions\(entity, stored, current\)/u);
  assert.match(source, /if \(stored\) revokeChangedAccountSessions\(entity, stored, current\)/u);
  assert.match(source, /if \(before\) \{\s*const sensitive = accountSensitiveFields\(domainPlan, entity\);/u);
  // The action path has no previous row and revokes as before on a version mismatch.
  assert.match(source, /revokeChangedAccountSessions\(entityPlan\(entityName\), current\);/u);
});
