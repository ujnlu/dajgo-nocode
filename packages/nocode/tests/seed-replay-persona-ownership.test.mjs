// 回放把 persona 归属全放掉、一条都没重新认领 —— 收窄过的角色从此每一页都是空的。
//
// 判据分两半:运行时那一半证明**为什么**这两个参数是必须的(拿装好的 app 自己的
// `personaOwnershipPlan` 跑),源码那一半钉住调用点真的在传它们。少了前一半,这条测试只是
// 在复述一行代码;少了后一半,运行时对了而回放照旧传三个参数。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tsxRuntimeRoot } from './paths.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(path.join(here, '../scripts/lib/seed-replay.mjs'), 'utf8');

test('回放传给 personaOwnershipPlan 的是四个参数,含每行的 data', () => {
  const call = /sql\.personaOwnershipPlan\(([\s\S]*?)\n    \);/u.exec(source)?.[1] ?? '';
  assert.match(call, /data: row\.data/u, '缺 `data` 时 `rowsNamingTheSubject` 认不出这一行是关于谁的');
  assert.match(call, /domainPlan\.entities/u, '缺 entities 时 `personaScopedOwnership` 找不到关系字段');
});

test('两个调用点(回放与 row-visibility 门)传的是同一组参数', () => {
  const gate = readFileSync(path.join(here, '../scripts/row-visibility.mjs'), 'utf8');
  for (const text of [source, gate]) {
    const call = /personaOwnershipPlan\(([\s\S]*?)\n\s*\);/u.exec(text)?.[1] ?? '';
    assert.match(call, /data:/u);
    assert.match(call, /entities/u);
  }
});

// 运行时那一半:没有 `data` 与 `entities` 时,同一批行算不出任何认领。
const app = tsxRuntimeRoot();
test('少传那两个参数就一条都认领不出来', app ? {} : { skip: '需要一个装好的 app:NOCODE_TSX_RUNTIME' }, async () => {
  const { loadTypeScript } = await import('../scripts/lib/tsx-ast.mjs');
  const ts = loadTypeScript(app);
  if (!ts) return;
  const file = path.join(app, 'server/manus-domain/actor-subject.ts');
  const js = ts.transpileModule(readFileSync(file, 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
  const policies = [{ kind: 'role', id: 'assignee', definition: {
    subject: { entity: 'Employee', roleField: 'role' },
    entities: { Incident: { read: 'record.assignee == user.subjectId' } } } }];
  const entities = [
    { name: 'Employee', primaryField: 'fullName', fields: [{ name: 'fullName', sourceType: 'text' }, { name: 'role', sourceType: 'text' }] },
    { name: 'Incident', primaryField: 'ref', fields: [
      { name: 'ref', sourceType: 'text' },
      { name: 'assignee', sourceType: 'relation', relation: 'Employee' }] },
  ];
  const rows = [
    { entity: 'Employee', id: 'e1', seededOwnerId: 'system-initial-data', data: { fullName: 'A', role: 'assignee' } },
    { entity: 'Employee', id: 'e2', seededOwnerId: 'system-initial-data', data: { fullName: 'B', role: 'admin' } },
    { entity: 'Incident', id: 'i1', seededOwnerId: 'system-initial-data', data: { ref: 'INC-1', assignee: 'A' } },
    { entity: 'Incident', id: 'i2', seededOwnerId: 'system-initial-data', data: { ref: 'INC-2', assignee: 'B' } },
  ];
  const full = mod.personaOwnershipPlan(policies, rows, true, entities);
  const starved = mod.personaOwnershipPlan(policies,
    rows.map(({ entity, id, seededOwnerId }) => ({ entity, id, seededOwnerId })), true);
  assert.ok(full.claims.length > 0, '传全了要认领得出来');
  assert.equal(starved.claims.length, 0, '少传就一条都没有 —— 而 releases 照放不误');
  assert.ok(starved.releases.length > 0, 'releases 与参数无关,这正是它危险的地方');
});
