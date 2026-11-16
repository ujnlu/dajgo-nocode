// 关系值有两种拼法 —— 种子写目标的 primaryField(名字),表单写目标的行 id —— 而按行授权表达式
// (`record.cidade == user.tenantId`、`record.id == user.tenantId`)曾只比原始字串。实测一份报价
// 系统:经理从表单建的报价对业务员不存在;一份客服平台:客户角色对 12 家公司一行都读不到。
// `allowed()` 现在在原始比较不成立时再比两次(身份形态、行 id 形态),`scopeConflict` 同样。
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
process.env.VITEST = '1'; register('./adapter-resolver.mjs', import.meta.url);
const dir = '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const { domainPlan: plan } = await import(dir + 'plan.ts');
plan.entities.push(
  { name: 'ScopeCompany', label: 'Company', primaryField: 'nome', fields: [
    { name: 'nome', label: 'nome', sourceType: 'text', logicalType: 'string', nullable: false } ] },
  { name: 'ScopePerson', label: 'Person', primaryField: 'email', fields: [
    { name: 'email', label: 'email', sourceType: 'text', logicalType: 'string', nullable: false },
    { name: 'company', label: 'company', sourceType: 'relation', logicalType: 'relation', nullable: false, relation: 'ScopeCompany' } ] },
  { name: 'ScopeDoc', label: 'Doc', primaryField: 'title', fields: [
    { name: 'title', label: 'title', sourceType: 'text', logicalType: 'string', nullable: false },
    { name: 'company', label: 'company', sourceType: 'relation', logicalType: 'relation', nullable: false, relation: 'ScopeCompany' } ] },
);
plan.policies.push(
  { kind: 'role', id: 'scopeadmin', definition: { label: 'admin', access: '*' } },
  { kind: 'role', id: 'scopeperson', definition: { label: 'person', subject: { entity: 'ScopePerson', tenantField: 'company' }, entities: {
    ScopeCompany: { read: 'record.id == user.tenantId' },
    ScopeDoc: { read: 'record.company == user.tenantId', create: true } } } },
);
const { domainRepository: repo } = await import(dir + 'repository.ts');
const admin = { id: 'scope-admin', role: 'scopeadmin' };
const acme = repo.create('ScopeCompany', { nome: 'Acme' }, admin);
const globex = repo.create('ScopeCompany', { nome: 'Globex' }, admin);
// 种子拼法:名字;表单拼法:id。同一家公司,两条文档各一种。
const byName = repo.create('ScopeDoc', { title: 'seeded', company: 'Acme' }, admin);
const byId = repo.create('ScopeDoc', { title: 'form', company: acme.id }, admin);
const other = repo.create('ScopeDoc', { title: 'theirs', company: globex.id }, admin);
const person = repo.create('ScopePerson', { email: 'p@acme', company: 'Acme' }, admin);
const nameTenant = { id: 'p1', role: 'scopeperson', tenantId: 'Acme', subjectId: person.id, subjectEntity: 'ScopePerson' };
const idTenant = { id: 'p2', role: 'scopeperson', tenantId: acme.id, subjectId: person.id, subjectEntity: 'ScopePerson' };

test('两种租户拼法都读到同一家公司的两条文档,读不到别家的', () => {
  for (const actor of [nameTenant, idTenant]) {
    const ids = repo.list('ScopeDoc', actor).map(row => row.id);
    assert.ok(ids.includes(byName.id), `${actor.tenantId}: seeded-name row visible`);
    assert.ok(ids.includes(byId.id), `${actor.tenantId}: form-id row visible`);
    assert.ok(!ids.includes(other.id), `${actor.tenantId}: other company hidden`);
  }
});

test('租户实体自己那一行(record.id == user.tenantId)对名字拼法的租户也可读', () => {
  assert.deepEqual(repo.list('ScopeCompany', nameTenant).map(row => row.id), [acme.id]);
  assert.deepEqual(repo.list('ScopeCompany', idTenant).map(row => row.id), [acme.id]);
  assert.throws(() => repo.get('ScopeCompany', globex.id, nameTenant));
});

test('按行授权的 create 在自己租户里成立,在别家被拒 —— 两种拼法一致', () => {
  const mine = repo.create('ScopeDoc', { title: 'mine', company: acme.id }, nameTenant);
  assert.equal(mine.title, 'mine');
  assert.throws(() => repo.create('ScopeDoc', { title: 'not mine', company: globex.id }, idTenant), /not allowed|FORBIDDEN|scope|unavailable/iu);
});

test('两行同名时身份形态不放行 —— 同名的另一家公司读不到这家的文档', () => {
  const twin = repo.create('ScopeCompany', { nome: 'Acme' }, admin);
  const twinPerson = repo.create('ScopePerson', { email: 'p@twin', company: twin.id }, admin);
  const twinTenant = { id: 'p3', role: 'scopeperson', tenantId: twin.id, subjectId: twinPerson.id, subjectEntity: 'ScopePerson' };
  const ids = repo.list('ScopeDoc', twinTenant).map(row => row.id);
  assert.ok(!ids.includes(byId.id), 'the form-id row of the other Acme stays hidden');
  assert.ok(!ids.includes(byName.id), 'the seeded-name row is ambiguous between two Acmes and is not admitted by name');
});
