// 「引用的行要对操作者可读」防的是客户端把关系指向别人的记录;一条 beforeCreate 规则自己派上去的
// 关系不是客户端送来的。实测一份客服平台:自动派单的 `responsavel` 指向开工单的客户读不到的内部
// 成员,被判 `reference is unavailable`,产品测试整条红。规则写的列跳过「可读」那半句,行仍须存在。
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
process.env.VITEST = '1'; register('./adapter-resolver.mjs', import.meta.url);
const dir = '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const { domainPlan: plan } = await import(dir + 'plan.ts');
plan.entities.push(
  { name: 'RaPerson', label: 'Person', primaryField: 'email', fields: [
    { name: 'email', label: 'email', sourceType: 'text', logicalType: 'string', nullable: false } ] },
  { name: 'RaTicket', label: 'Ticket', primaryField: 'title', fields: [
    { name: 'title', label: 'title', sourceType: 'text', logicalType: 'string', nullable: false },
    { name: 'requester', label: 'requester', sourceType: 'relation', logicalType: 'relation', nullable: true, relation: 'RaPerson' },
    { name: 'assignee', label: 'assignee', sourceType: 'relation', logicalType: 'relation', nullable: true, relation: 'RaPerson' } ] },
);
plan.policies.push(
  { kind: 'role', id: 'raadmin', definition: { label: 'admin', access: '*' } },
  { kind: 'role', id: 'raperson', definition: { label: 'person', subject: { entity: 'RaPerson' }, entities: {
    RaPerson: { read: 'record.id == user.subjectId' },
    RaTicket: { read: 'record.requester == user.subjectId', create: true, actorFields: ['requester'] } } } },
);
const { domainRepository: repo } = await import(dir + 'repository.ts');
const { businessRules, relatedRecord } = await import(dir + 'business-rules.ts');
const admin = { id: 'ra-admin', role: 'raadmin' };
const me = repo.create('RaPerson', { email: 'me@x' }, admin);
const agent = repo.create('RaPerson', { email: 'agent@x' }, admin);
const person = { id: 'ra-p', role: 'raperson', subjectId: me.id, subjectEntity: 'RaPerson' };

test('客户端指向自己读不到的人,仍然拒', () => {
  assert.throws(() => repo.create('RaTicket', { title: 'hand-picked', assignee: agent.id }, person), /reference is unavailable/u);
});

test('手写规则的关系读取同时认行 id 与 primaryField', () => {
  assert.equal(relatedRecord('RaPerson', agent.id, 'email')?.id, agent.id);
  assert.equal(relatedRecord('RaPerson', 'agent@x', 'email')?.id, agent.id);
  assert.ok(Object.isFrozen(relatedRecord('RaPerson', agent.id, 'email')),
    '规则拿到的是与数据库 JSON 分离的只读快照');
});

test('规则自己派的负责人放行,派到不存在的行照旧拒', () => {
  const previous = businessRules.beforeCreate;
  businessRules.beforeCreate = (input, context) => (context.entity === 'RaTicket' ? { ...input, assignee: agent.id } : input);
  try {
    const ticket = repo.create('RaTicket', { title: 'auto-assigned' }, person);
    assert.equal(ticket.assignee, agent.id);
    assert.equal(ticket.requester, me.id, 'actorFields 仍然把 requester 绑到本人');
    businessRules.beforeCreate = (input, context) => (context.entity === 'RaTicket' ? { ...input, assignee: 'ghost-row' } : input);
    assert.throws(() => repo.create('RaTicket', { title: 'ghost' }, person), /reference is unavailable/u);
  } finally {
    businessRules.beforeCreate = previous;
  }
});
