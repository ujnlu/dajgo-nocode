// 演示身份(归属 / subject / 租户)三张表要跟着库走,不能只在启动时算一次。
//
// 实测(2026-09-09,宴秘书 38 实体 8 角色的酒店台):`nocode preview` 特意排在 `fixtures --apply`
// 前面,启动时计划全是 pending、种子器整批放弃,`demoPersonaTenants` 空表;之后 apply 把 433 行
// 连 `tenant_id` 一起重播进库,跑着的服务端却一直把每个 persona 绑在「没有租户」上,
// 8 个角色 62 页全空 —— `fixtures --apply` ok、`verify` ok、`smoke` ok、`handover` 照发,
// 只有重启预览才有数据。在 3 实体载荷上复现:同一台服务端 apply 后 0/0/0,重启后 2/3/6。
//
// 修法是把绑定抽成 `bindDemoIdentity`,由 `refreshDemoIdentityIfStale` 按库的指纹在请求路径上
// 重跑。三条断言分别钉住:入口存在并被 router 在决定身份之前调用;启动与刷新走同一个绑定
// 函数;指纹读的是外部种子器会碰的那两张表。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { sharedFile } from './paths.mjs';

const seedSource = await readFile(
  await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/demo-seed.ts'), 'utf8');
const routerSource = await readFile(
  await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/router.ts'), 'utf8');

test('router 在决定这个请求是谁之前先问一句「行变过没有」', () => {
  assert.match(routerSource, /import \{[^}]*refreshDemoIdentityIfStale[^}]*\} from '\.\/demo-seed'/u,
    'router 没有从 demo-seed 导入刷新入口');
  const actorFor = routerSource.indexOf('function actorFor(');
  const refresh = routerSource.indexOf('refreshDemoIdentityIfStale();', actorFor);
  const ticket = routerSource.indexOf('resolveEvalSession(', actorFor);
  const local = routerSource.indexOf('resolveLocalDemoActor(', actorFor);
  assert.ok(refresh > actorFor, 'actorFor 里没有调用刷新');
  assert.ok(refresh < ticket && refresh < local,
    '刷新要排在票据分支与无 IdP 分支之前 —— 两条分支都读那三张表');
});

test('启动与刷新走同一个绑定函数,而绑定在 seed-history 闸门之外', () => {
  assert.match(seedSource, /export function refreshDemoIdentityIfStale\(\): void/u);
  assert.match(seedSource, /function bindDemoIdentity\(fixtures: readonly DemoFixtureRow\[\]\)/u);
  const boot = seedSource.indexOf('  seed();\n  bindDemoIdentity(fixtures);');
  assert.ok(boot > 0, '启动路径没有在 seed() 之后绑定');
  const refresh = seedSource.indexOf('export function refreshDemoIdentityIfStale');
  assert.ok(seedSource.indexOf('bindDemoIdentity(fixtures)', refresh) > refresh, '刷新路径没有重跑绑定');
  assert.ok(seedSource.indexOf('readInitialDataPlan()', refresh) > refresh,
    '刷新要重读盘上的计划:启动时看到的 pending 计划不是 apply 之后落盘的那份');
  // 三张表都由绑定函数填,少一张就是「另一端不知道」。
  const bind = seedSource.slice(seedSource.indexOf('function bindDemoIdentity('), refresh);
  for (const map of ['demoDefaultOwners.clear()', 'demoPersonaSubjects.clear()', 'demoPersonaTenants.clear()']) {
    assert.ok(bind.includes(map), `${map} 不在绑定函数里`);
  }
  assert.ok(bind.includes('fixtureAuthorityResolver(fixtures)'),
    '绑定与播种要用同一个归属解析器,否则同一行两处算出两个租户');
});

test('指纹读的是进程外种子器会碰的两张表,而且绑定之后重读一次', () => {
  const fingerprint = seedSource.slice(seedSource.indexOf('function demoIdentityFingerprint('));
  assert.match(fingerprint, /FROM manus_records/u);
  assert.match(fingerprint, /FROM manus_seed_history/u);
  assert.match(fingerprint, /COUNT\(tenant_id\)/u, '重播只改 tenant_id 时也要被看见');
  const refresh = seedSource.slice(seedSource.indexOf('export function refreshDemoIdentityIfStale'));
  const bindAt = refresh.indexOf('bindDemoIdentity(fixtures)');
  const rereadAt = refresh.indexOf('boundIdentityFingerprint = demoIdentityFingerprint()', bindAt);
  assert.ok(bindAt > 0 && rereadAt > bindAt, '绑定自己写的认领不能把自己判成 stale');
});
