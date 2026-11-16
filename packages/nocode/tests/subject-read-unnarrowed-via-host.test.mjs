// 编译器的「按本人收窄」只走一跳,判据要盯的正是它够不着的那些格子。
//
// 这份测试的两半各有各的活:前半钉住判据自己的边界(哪些格子报、哪些不报),后半把判据的
// 结论**拿去问编译器**。后半才是这条判据的地基 —— 它说「这一格编译器不会替你收窄」,而
// 这句话的真假只有 `compileDomainPlan` 说了算。判据与编译器各自演进而无人对账,正是
// `assert-the-mechanism` 那一族缺陷的形状:判据全绿,产品照旧摊数据。
import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { hostChainToSubject, subjectReadsUnnarrowedViaHost } from '../scripts/lib/subject-host-chain.mjs';
import { repoFile } from './paths.mjs';

/** 评审那份私教 SaaS 的形状:Client ← Routine ← RoutineItem,计划内容全在最里那层。 */
const coaching = () => ({
  entities: [
    { name: 'Client', primaryField: 'name', fields: [{ name: 'name', type: 'text' }] },
    { name: 'Routine', fields: [
      { name: 'title', type: 'text' },
      { name: 'client', type: 'relation', relationEntity: 'Client', required: true },
    ] },
    { name: 'RoutineItem', primaryField: 'label', fields: [
      { name: 'label', type: 'text' }, { name: 'sets', type: 'number', label: '组数' },
      { name: 'routine', type: 'relation', relationEntity: 'Routine', required: true },
    ] },
  ],
  roles: { defaultRole: 'client', roles: { client: { subject: { entity: 'Client' }, entities: {
    Routine: { read: true }, RoutineItem: { read: true },
  } } } },
});

test('两跳外的明细表被报出来,一跳的那张不报(它归编译器管)', () => {
  const rows = subjectReadsUnnarrowedViaHost(coaching());
  assert.deepEqual(rows.map(row => row.entity), ['RoutineItem']);
  assert.deepEqual(rows[0].path, [{ host: 'Routine', via: 'routine' }, { host: 'Client', via: 'client' }]);
  assert.deepEqual(rows[0].verbs, ['read']);
  assert.equal(rows[0].hops, 2);
  assert.deepEqual(rows[0].exposes, ['组数']);
});

test('三跳也走得到,链路逐段印出来', () => {
  const payload = coaching();
  payload.entities.push({ name: 'ItemNote', fields: [
    { name: 'body', type: 'text' },
    { name: 'item', type: 'relation', relationEntity: 'RoutineItem', required: true },
  ] });
  payload.roles.roles.client.entities.ItemNote = { read: true };
  const row = subjectReadsUnnarrowedViaHost(payload).find(entry => entry.entity === 'ItemNote');
  assert.deepEqual(row.path, [{ host: 'RoutineItem', via: 'item' },
    { host: 'Routine', via: 'routine' }, { host: 'Client', via: 'client' }]);
});

test('作者已经说过话的四种拼法,一句都不再问', () => {
  const withRole = mutate => { const payload = coaching(); mutate(payload.roles.roles.client); return payload; };
  const entitiesOf = payload => subjectReadsUnnarrowedViaHost(payload).map(row => row.entity);
  // 总开关关掉了按本人收窄。
  assert.deepEqual(entitiesOf(withRole(role => { role.subject.bindRelations = false; })), []);
  // 声明了 `tenantField`:`scopeConflict` 那道墙立得起来,裸 `true` 在运行时是被堵的。
  assert.deepEqual(entitiesOf(withRole(role => { role.subject.tenantField = 'gym'; })), []);
  // 全权角色。
  assert.deepEqual(entitiesOf(withRole(role => { role.access = '*'; })), []);
  // 自己写了表达式的那一格 —— 哪一种都算想过了。
  assert.deepEqual(entitiesOf(withRole(role => {
    role.entities.RoutineItem = { read: 'record.routine.client == user.subjectId' };
  })), []);
  // `actorFields: []` 是「这张表上没有一列是本人」,与 `scopeSubjectRoleReads` 读它的方式一致。
  assert.deepEqual(entitiesOf(withRole(role => { role.entities.RoutineItem.actorFields = []; })), []);
});

test('可空引用载不住归属,不报', () => {
  const payload = coaching();
  payload.entities[2].fields[2].required = false;
  assert.deepEqual(subjectReadsUnnarrowedViaHost(payload), []);
});

test('引用成环靠耗尽 visited 终止,不是靠假设无环', () => {
  const entities = [
    { name: 'A', fields: [{ name: 'b', type: 'relation', relationEntity: 'B', required: true }] },
    { name: 'B', fields: [{ name: 'a', type: 'relation', relationEntity: 'A', required: true }] },
  ];
  assert.equal(hostChainToSubject(entities, 'A', 'Nowhere'), null);
});

test('判据说编译器收窄不了的那一格,编译器确实收窄不了', async () => {
  const { compileDomainPlan } = await import(
    pathToFileURL(await repoFile('assets/manus-web-dev/scripts/domain-plan.mjs')).href);
  const payload = coaching();
  const reported = new Set(subjectReadsUnnarrowedViaHost(payload).map(row => row.entity));
  const plan = compileDomainPlan({ schemaVersion: 1, app: { name: 'Coaching', ...payload } });
  const grants = plan.policies.find(policy => policy.id === 'client').definition.entities;
  // 被报的那张:编译后仍是裸 `true`,运行时 `allowed()` 第一句就短路,整表可读。
  assert.equal(grants.RoutineItem.read, true);
  assert.ok(reported.has('RoutineItem'));
  // 没被报的那张:编译器替作者收窄了,所以它不归这条判据管。
  assert.equal(grants.Routine.read, 'record.client == user.subjectId');
  assert.ok(!reported.has('Routine'));
  // 对账:凡编译后仍是裸 `true` 的格子,判据都要认领 —— 漏掉一格就是一张摊开的表。
  for (const [name, grant] of Object.entries(grants)) {
    if (grant?.read !== true || name === 'Client') continue;
    assert.ok(reported.has(name), `${name} 编译后仍是整表可读,判据却没有报它`);
  }
});
