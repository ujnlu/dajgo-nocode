// 计划说三条，产品端只剩两条，而两条命令都回 `ok` —— 八份跨领域验收报告里有六份是这同一条。
//
// `smoke` 的 delete 流真的删掉一条种子记录（删掉本身就是断言），SKILL.md 和 smoke 自己的输出
// 都写着「放回去用 `fixtures --review` 然后 `--apply --reviewed`」。五份报告实测记录回不来：
// `--review` 从 `industry/fixture-plan.json` 重建计划，所以那条记录还在计划里、审核者看不出
// 差异；`--apply --reviewed` 回 `status: ok` / `reseeded: N`，而 N 数的是**文件里的实体**。
// 数据库一动没动。有一份连做三次才断定工具在说谎，一份为一行记录整个 `redomain` 重建，
// 一份删掉 `.data/app.sqlite` 重启，一份带着被判 65 分的页面交付，一份直接写明「交付物少一条
// 种子通知」。第六份报的是镜像那一半：审核改过的值只落到计划文件里，命令回 `ok`，
// 浏览器还在发旧值 —— 因为跑着的服务端是在启动时装载它们的。
//
// 成因是启动时那道闸门：`ensureLocalInitialData` 按 `initial-data:<契约摘要>:<计划摘要>` 记账，
// 忠实的审核不改计划、摘要就不变、闸门命中、整段 return。
//
// 这批测试用的是**真的那几个模块**：生成应用自己带的 `demo-fixtures.ts`（算出计划会播哪些行）、
// `actor-subject.ts`（`initialDataReconciliation` 决定哪些行可以写、四条 SQL 常量执行它）、
// 以及 `database.ts`（建表）。上游那两份注释逐字写明了这些函数被抽出来的理由 ——
// 「exported so a test can run the ones that ship rather than a retyped copy of them」。
// 在这里抄一份判据也能让今天变绿，然后在第一次上游改动时开始漂移，而种子规则漂移正是
// 这个仓库已经付过一次代价的缺陷。
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';

import { driftReport, reconcileSeeds } from '../scripts/lib/seed-replay.mjs';
import { seedState } from '../scripts/fixtures.mjs';
// 「一个已经播过种的产品长什么样」只有一份，`smoke` 侧的回放测试用的是同一份。
import {
  appRoot, FIXTURE_PLAN, open, plannedRows, rowsOf, seededApp, smokeDeleted,
} from './seed-app.mjs';

test('对账：smoke 删掉的那一条被点名，而不是被计划盖过去', async () => {
  const { root, planned } = await seededApp();
  const victim = planned.find(row => row.entity === 'Asset');
  smokeDeleted(root, victim);

  const review = await reconcileSeeds(root);
  assert.equal(review.status, 'drifted');
  assert.deepEqual(review.removedSinceSeeded, [{ entity: victim.entity, id: victim.id }]);
  // 从没播过的行是另一件事，不该混进来。
  assert.equal(review.neverSeeded, undefined);
  assert.equal(review.declared, planned.length);
  assert.equal(review.seeded, planned.length - 1);
  // 审核者要看的那一行：计划三条、库里两条。
  assert.deepEqual(review.entities, [{ entity: 'Asset', declared: 3, seeded: 2, rows: 2 }]);
  // 对账不写。
  assert.equal(rowsOf(root, 'Asset').length, 2);
});

test('回放：那一条真的回到库里，并且是读回来之后才这么说的', async () => {
  const { root, planned } = await seededApp();
  const victim = planned.find(row => row.entity === 'Asset');
  smokeDeleted(root, victim);

  const replay = await reconcileSeeds(root, { apply: true });
  assert.equal(replay.status, 'replayed');
  assert.deepEqual(replay.restored, [`${victim.entity}/${victim.id}`]);
  assert.equal(replay.stillMissing, undefined);
  assert.equal(replay.seeded, planned.length);

  const back = rowsOf(root, 'Asset').find(row => row.id === victim.id);
  assert.ok(back, '命令说恢复了，库里必须真的有这一行 —— 这正是四份报告里没有发生的那件事');
  // 值也要对，不能只是一个空壳。
  const db = open(root);
  const stored = JSON.parse(db.prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?')
    .get(victim.entity, victim.id).data);
  db.close();
  assert.deepEqual(stored, victim.data);

  // 再问一次就应该是干净的：残余为 0 才叫恢复完了。
  assert.equal((await reconcileSeeds(root)).status, 'in-sync');
});

test('回放清掉摘要闸门，所以下一次启动不会跳过对账', async () => {
  const { root, planned } = await seededApp();
  smokeDeleted(root, planned[0]);
  const before = open(root);
  assert.equal(before.prepare('SELECT COUNT(*) AS n FROM manus_seed_history').get().n, 1);
  before.close();

  await reconcileSeeds(root, { apply: true });

  const after = open(root);
  const remaining = after.prepare('SELECT seed_key FROM manus_seed_history').all();
  after.close();
  // 闸门是这条缺陷的直接成因：命中即整段 return。忠实的审核不改计划、摘要不变、
  // 于是重启也救不回来。清掉它，下一次启动才会重新跑一遍应用自己的对账。
  assert.deepEqual(remaining, [], '`initial-data:` 那条记账还在，重启仍然会跳过播种');
});

test('回放不改被操作员编辑过的行，并且说出来', async () => {
  const { root, planned } = await seededApp();
  const edited = planned.find(row => row.entity === 'Inspection');
  const db = open(root);
  // 版本号大于 1 = 这一行有人动过。`INITIAL_DATA_REFRESH_SQL` 的 `version = 1` 就是这条界线。
  db.prepare('UPDATE manus_records SET data = ?, version = 2 WHERE entity = ? AND id = ?')
    .run(JSON.stringify({ ...edited.data, title: '操作员改过的标题' }), edited.entity, edited.id);
  db.close();

  const replay = await reconcileSeeds(root, { apply: true });
  assert.deepEqual(replay.notReplayable, [{ entity: edited.entity, id: edited.id }]);
  const after = open(root);
  const stored = JSON.parse(after.prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?')
    .get(edited.entity, edited.id).data);
  after.close();
  assert.equal(stored.title, '操作员改过的标题', '这一行是改它的人的，回放不该抢回来');
  // 被编辑不是漂移：没有任何一条声明的记录缺席。
  assert.equal(replay.status, 'replayed');
});

test('计划不再声明的种子行被退役，计划改了的值当场生效', async () => {
  const { root } = await seededApp();
  // 审核砍掉一条、改写另一条 —— 这正是 `--apply --reviewed` 存在的理由。
  const shortened = JSON.parse(JSON.stringify(FIXTURE_PLAN));
  shortened.entities[0].records = [
    { name: '一号机组', location: '甲区' },
    { name: '二号机组', location: 'B 区' },
  ];
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify(shortened));

  const replay = await reconcileSeeds(root, { apply: true });
  assert.equal(replay.status, 'replayed');
  assert.equal(replay.retired?.length, 1, '计划里没有的那条种子行应当退役');
  const rows = rowsOf(root, 'Asset');
  assert.equal(rows.length, 2);
  const db = open(root);
  const first = JSON.parse(db.prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?')
    .get('Asset', rows[0].id).data);
  db.close();
  // 审核改的值必须落到运行中的产品上；此前它只落到文件里，要等下一次启动。
  assert.equal(first.location, '甲区');
});

test('persona 归属按库里的样子处理，不按猜测', async () => {
  const { root, planned } = await seededApp();
  const db = open(root);
  db.prepare("UPDATE manus_records SET owner_id = 'persona-admin' WHERE entity = ? AND id = ?")
    .run(planned[0].entity, planned[0].id);
  db.close();
  const withPersonas = await reconcileSeeds(root, { apply: true });
  assert.equal(withPersonas.personaOwnership.testPersonas, true);

  const { root: plain } = await seededApp();
  const withoutPersonas = await reconcileSeeds(plain, { apply: true });
  assert.equal(withoutPersonas.personaOwnership.testPersonas, false);
  // 关掉 persona 的产品不该被这一趟改成 persona 持有 —— 反过来也一样。
  assert.ok(rowsOf(plain, 'Asset').every(row => row.owner_id === 'system-initial-data'));
});

test('声明了的行没能落库时，命令说 incomplete 而不是 ok', async () => {
  // 计划长出了一条新记录，而操作员自己建的行恰好占住了它将要落的 id。
  // `demo-seed.ts` 的注释逐字写了这条规则：「a record the operator created that happens to
  // sit on one keeps its place, because it is theirs and not this seeder's」——
  // `INSERT OR IGNORE` 让位给它，声明的那条记录因此永远到不了库里。启动路径同样如此。
  const grown = JSON.parse(JSON.stringify(FIXTURE_PLAN));
  grown.entities[0].records.push({ name: '四号机组', location: 'D 区' });
  const { root } = await seededApp();
  const before = await plannedRows(root);
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify(grown));
  const after = await plannedRows(root);
  const arrival = after.find(row => !before.some(seen => seen.id === row.id && seen.entity === row.entity));
  assert.ok(arrival, '计划应当多出一条这个库里还没有的记录');

  const db = open(root);
  // 没有 `seed-initial-data` 审计 = 不是这个播种器写的行。
  db.prepare(
    'INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at)'
    + " VALUES (?, ?, 'someone-real', NULL, 1, '{}', 1, 1)",
  ).run(arrival.entity, arrival.id);
  db.close();

  const replay = await reconcileSeeds(root, { apply: true });
  // 声明了的行没能回来，就不许说成功 —— 这是整条修复的分界线。
  assert.equal(replay.status, 'incomplete');
  assert.deepEqual(replay.stillMissing, [`${arrival.entity}/${arrival.id}`]);
  assert.deepEqual(replay.restored, []);
  // 操作员那一行原样留着，回放不该把它顶掉。
  const db2 = open(root);
  const kept = db2.prepare('SELECT owner_id FROM manus_records WHERE entity = ? AND id = ?')
    .get(arrival.entity, arrival.id);
  db2.close();
  assert.equal(kept.owner_id, 'someone-real');
});

test('一条被真实登录接管的种子行，审核改的值到不了它 —— 命令说出来', async () => {
  const { root, planned } = await seededApp();
  const taken = planned.find(row => row.entity === 'Inspection');
  const db = open(root);
  // 版本还是 1（没人编辑过），但 owner 已经不是播种器留下的那个，也不是 persona。
  // `INITIAL_DATA_REFRESH_SQL` 的 `owner_id = ? OR owner_id LIKE 'persona-%'` 就是这条界线。
  db.prepare("UPDATE manus_records SET owner_id = 'real-login-9f2' WHERE entity = ? AND id = ?")
    .run(taken.entity, taken.id);
  db.close();

  const replay = await reconcileSeeds(root, { apply: true });
  assert.deepEqual(replay.notRefreshed, [`${taken.entity}/${taken.id}`]);
  // 行还在，所以不是缺记录；缺的是审核的那次修改到不了它。两件事分开说。
  assert.equal(replay.status, 'replayed');
  assert.equal(replay.stillMissing, undefined);
});

test('库在但打不开时，命令报 blocked 而不是抛出去', async () => {
  const root = await appRoot();
  await writeFile(path.join(root, '.data/app.sqlite'), '这不是一个 sqlite 文件');
  const result = await reconcileSeeds(root);
  assert.equal(result.status, 'blocked');
  assert.match(result.why, /would not answer/u);
});

test('缺证据一律不是 ok：没有库、没有计划、装不上应用自己的模块', async () => {
  const noDatabase = await appRoot({ database: false });
  assert.equal((await reconcileSeeds(noDatabase)).status, 'no-database');

  const noPlan = await appRoot({ plan: null });
  const blockedByPlan = await reconcileSeeds(noPlan);
  assert.equal(blockedByPlan.status, 'blocked');
  assert.match(blockedByPlan.why, /fixture-plan\.json/u);

  // 计划里还有 `pending` 时，`buildDemoFixtures` 整份放弃、改走 bootstrap 种子 ——
  // 它的返回值回答的不是「这份计划会怎样」，所以这不是一次通过。
  const stillPending = await appRoot({
    plan: { ...FIXTURE_PLAN, entities: [...FIXTURE_PLAN.entities, { entity: 'Asset', mode: 'pending' }] },
  });
  assert.equal((await reconcileSeeds(stillPending)).status, 'blocked');

  const noSeeder = await appRoot();
  await writeFile(path.join(noSeeder, 'server/manus-domain/actor-subject.ts'), 'export const nothing = 1;\n');
  const blockedByModule = await reconcileSeeds(noSeeder);
  assert.equal(blockedByModule.status, 'blocked');
  // 点名的是模块,不是某一个导出:别的模块也从它 import(sameTenant 等),ESM 链接期先撞上哪个
  // 缺失导出就报哪个。钉住 `initialDataReconciliation` 会让每次给它加导出都红一次,而要证的没变。
  assert.match(blockedByModule.why, /actor-subject\.ts/u);

  const noTables = await appRoot();
  const empty = new DatabaseSync(path.join(noTables, '.data/app.sqlite'));
  empty.exec('DROP TABLE manus_records');
  empty.close();
  assert.equal((await reconcileSeeds(noTables)).status, 'blocked');
});

test('平台库的产品不归这条路管，而且不谎称「还没播过」', async () => {
  const { root } = await seededApp();
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await writeFile(
    path.join(root, '.manus/provider-manifest.json'),
    JSON.stringify({ schemaVersion: 1, provider: 'supabase-postgres', installed: true }),
  );
  const result = await reconcileSeeds(root, { apply: true });
  assert.equal(result.status, 'not-applicable');
  assert.match(result.why, /platform-database\.sql/u);
  // 本地 provider 的清单不该被这条判据挡住 —— 清单缺失时也不该。
  const { root: local } = await seededApp();
  await mkdir(path.join(local, '.manus'), { recursive: true });
  await writeFile(
    path.join(local, '.manus/provider-manifest.json'),
    JSON.stringify({ schemaVersion: 1, provider: 'local-sqlite', installed: true }),
  );
  assert.equal((await reconcileSeeds(local)).status, 'in-sync');
});

test('driftReport 分得清「被删掉的」和「从没播过的」', () => {
  const planned = [
    { entity: 'Asset', id: 'initial-asset-1', data: {} },
    { entity: 'Asset', id: 'initial-asset-2', data: {} },
    { entity: 'Inspection', id: 'initial-inspection-1', data: {} },
  ];
  const report = driftReport({
    planned,
    seeded: [{ entity: 'Asset', id: 'initial-asset-1', ownerId: 'system-initial-data', version: 1, data: {} }],
    everSeeded: [
      { entity: 'Asset', id: 'initial-asset-1' },
      { entity: 'Asset', id: 'initial-asset-2' },
    ],
    work: {
      inserts: [
        { entity: 'Asset', id: 'initial-asset-2' },
        { entity: 'Inspection', id: 'initial-inspection-1' },
      ],
      updates: [],
      deletes: [],
      untouchable: [],
    },
    rowsByEntity: new Map([['Asset', 1]]),
  });
  // 同一份 `inserts` 里的两条，成因和读法都不一样：一条是产品丢了记录，
  // 一条是这个实体还没被播过。混成一句话，读的人会去改另一件事。
  assert.deepEqual(report.removedSinceSeeded, [{ entity: 'Asset', id: 'initial-asset-2' }]);
  assert.deepEqual(report.neverSeeded, [{ entity: 'Inspection', id: 'initial-inspection-1' }]);
  assert.equal(report.declared, 3);
  assert.equal(report.seeded, 1);
  assert.equal(report.drifted, true);
});

test('对账干净时 driftReport 不报漂移', () => {
  const planned = [{ entity: 'Asset', id: 'initial-asset-1', data: {} }];
  const report = driftReport({
    planned,
    seeded: [{ entity: 'Asset', id: 'initial-asset-1', ownerId: 'system-initial-data', version: 1, data: {} }],
    everSeeded: [{ entity: 'Asset', id: 'initial-asset-1' }],
    work: { inserts: [], updates: [{ entity: 'Asset', id: 'initial-asset-1', expectedOwnerId: '' }], deletes: [], untouchable: [] },
  });
  assert.equal(report.drifted, false);
  assert.equal(report.entities, undefined);
});

test('fixtures 只在有话可说时才挂这一段', async () => {
  const { root, planned } = await seededApp();
  // 健康的产品不该多出一段 —— 每条命令都印一次「一切正常」，读到第三条就没人看了。
  assert.equal(await seedState(root), null);
  // 从没启动过的产品同理：计划要等第一次 `preview` 才落库，这不是缺陷。
  assert.equal(await seedState(await appRoot({ database: false })), null);

  smokeDeleted(root, planned[0]);
  const drifted = await seedState(root);
  assert.equal(drifted.status, 'drifted');
  const replayed = await seedState(root, { apply: true });
  assert.equal(replayed.status, 'replayed');
  assert.deepEqual(replayed.restored, [`${planned[0].entity}/${planned[0].id}`]);
});

test('SKILL.md 指的恢复路径，就是真的会回放的那一条', async () => {
  const skill = await readFile(new URL('../SKILL.md', import.meta.url), 'utf8');
  // 文档让人去读的那个键，必须是命令真的会给出的键 —— 四份报告里被信任的正是
  // `status: ok`，而它当时对数据库什么都没说。
  const { root, planned } = await seededApp();
  smokeDeleted(root, planned[0]);
  const replay = await reconcileSeeds(root, { apply: true });
  assert.match(skill, /seedReplay\.restored/u, '恢复说明必须点名那个可核对的键');
  assert.ok(Array.isArray(replay.restored), '`restored` 必须真的是命令给出的键');
  assert.deepEqual(replay.restored, [`${planned[0].entity}/${planned[0].id}`]);

  // 旧说法里那句「不是 plain `--apply`」曾经是对的，因为两条路都不回放。现在两条都回放，
  // 而说明不该再把读者引向一条已经被证伪的因果。
  assert.doesNotMatch(
    skill,
    /`--apply`\*\* — on a settled product forge answers `not-required` and seeds nothing/u,
    '这句话描述的是修好之前的行为',
  );
  // smoke 那一半现在是 smoke 自己跑的，不再是一句让人照着敲的话 ——
  // 见 `smoke-seed-replay.test.mjs`：那里断言的是真的落回库里的那一行。
});
