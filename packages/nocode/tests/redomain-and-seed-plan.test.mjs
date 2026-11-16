import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { SEED_PLAN, restartCost, restoreSeedPlan } from '../scripts/scaffold.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = relative => readFile(path.join(here, '..', relative), 'utf8');

const AUTHORED = JSON.stringify({
  schemaVersion: 1,
  entities: [
    { entity: 'Vehicle', mode: 'initial-data', records: [{ plate: 'A' }, { plate: 'B' }] },
    { entity: 'SearchHistory', mode: 'initial-data', records: [{ query: '3456' }] },
    { entity: 'Unseeded', mode: 'empty-state', records: [] },
  ],
});
// What `scaffold` writes on a fresh app: every entity pending, no records anywhere.
const PENDING = JSON.stringify({
  schemaVersion: 1,
  entities: [{ entity: 'Vehicle', mode: 'pending', records: [] }],
});

const PASS_THROUGH = `import { ViewRenderer } from '@/view-renderer/ViewRenderer';
export default function Page() { return <ViewRenderer viewId="a" />; }
`;

function restarted() {
  return {
    movedTo: '/tmp/generated-app.interrupted-1',
    restore: [
      { path: 'client/src/App.tsx' },
      { path: 'client/src/pages/views/a.tsx' },
      { path: SEED_PLAN },
      { path: 'client/src/index.css' },
    ],
  };
}

// The contract the fresh scaffold compiled. `restoreSeedPlan` filters against it by the
// seeder's own rule -- a record with no value under its entity's `primaryField` is dropped
// by `buildDemoFixtures`, so carrying one back looks like a saved plan and opens an empty
// page.
const CONTRACT = {
  app: {
    entities: [
      { name: 'Vehicle', primaryField: 'plate' },
      { name: 'SearchHistory', primaryField: 'query' },
    ],
  },
};

function harness(plan, contract = CONTRACT) {
  const written = [];
  return {
    written,
    options: {
      appRoot: '/tmp/app',
      contract,
      readSource: async relative => (relative === SEED_PLAN ? plan : PASS_THROUGH),
      writeTarget: async (relative, contents) => written.push({ relative, contents }),
    },
  };
}

// `--restart` moves the whole app aside and the authored records go with it. Everything
// else on forge's restore list is regenerated or is somebody's design decision; the plan
// is neither, and the only way back was a `cp` a sentence asked for. A measured run met
// this twice in one session and re-authored the whole plan from scratch both times.
test('a restart carries the authored seed plan over to the fresh app', async () => {
  const { written, options } = harness(AUTHORED);
  const cost = await restartCost(restarted(), options);
  assert.deepEqual(written.map(entry => entry.relative), [SEED_PLAN]);
  assert.deepEqual(
    JSON.parse(written[0].contents).entities.map(entry => entry.entity),
    ['Vehicle', 'SearchHistory'],
    'only the entities that hold records and still fit the contract are carried',
  );
  assert.deepEqual(cost.seedPlanRestored.entities, ['Vehicle', 'SearchHistory']);
  assert.equal(cost.seedPlanRestored.records, 3);
  assert.ok(
    !(cost.restore ?? []).some(entry => entry.path === SEED_PLAN),
    'a file this step already copied back must not stay on the list of things to copy back',
  );
});

// The fresh scaffold writes a plan whose every entity is `pending` with no records.
// Copying that over an authored one would be this fix running backwards.
test('an empty pending plan is not carried over, and stays on the restore list', async () => {
  const { written, options } = harness(PENDING);
  const cost = await restartCost(restarted(), options);
  assert.equal(written.length, 0);
  assert.equal(cost.seedPlanRestored, undefined);
  assert.ok((cost.restore ?? []).some(entry => entry.path === SEED_PLAN));
});

test('an absent or unparsable archived plan restores nothing rather than throwing', async () => {
  assert.equal(await restoreSeedPlan('/tmp/app', '/tmp/gone', { readSource: async () => null }), null);
  assert.equal(
    await restoreSeedPlan('/tmp/app', '/tmp/gone', { readSource: async () => '{ not json' }),
    null,
  );
});

// The failure this filter exists to prevent, and it is not hypothetical: a restart that
// re-derived the domain carried the whole plan back, `fixtures --apply` answered
// `not-required: already authored` so it never re-planned, and `verify`'s `seeding` gate
// failed with 「计划声明了记录，运行时不会播种它们」. A stale plan `--apply` refuses to
// replace is a worse dead end than no plan at all.
test('records the re-derived contract cannot seed are left in the archive and named', async () => {
  const stale = JSON.stringify({
    entities: [
      { entity: 'Vehicle', records: [{ plate: 'A' }] },
      { entity: 'Vehicle2', records: [{ plate: 'B' }] },
      { entity: 'SearchHistory', records: [{ askedAt: 'x' }] },
    ],
  });
  const { written, options } = harness(stale);
  const restored = await restoreSeedPlan('/tmp/app', '/tmp/gone', options);
  assert.deepEqual(restored.entities, ['Vehicle'], 'only what the seeder will actually take');
  assert.deepEqual(
    restored.dropped.map(entry => entry.entity).sort(),
    ['SearchHistory', 'Vehicle2'],
  );
  assert.match(
    restored.dropped.find(entry => entry.entity === 'SearchHistory').why,
    /identity field is now `query`/u,
    'a record that no longer carries its identity is dropped by the seeder, so say which field',
  );
  assert.match(
    restored.dropped.find(entry => entry.entity === 'Vehicle2').why,
    /no longer declares it/u,
  );
  assert.deepEqual(JSON.parse(written[0].contents).entities.map(entry => entry.entity), ['Vehicle']);
});

// Nothing fits: write no plan at all, and leave the file on the restore list so the
// archive is still pointed at.
test('a plan that fits nothing writes nothing and stays on the restore list', async () => {
  const { written, options } = harness(JSON.stringify({
    entities: [{ entity: 'Gone', records: [{ x: 1 }] }],
  }));
  const cost = await restartCost(restarted(), options);
  assert.equal(written.length, 0);
  assert.equal(cost.seedPlanRestored.file, null);
  assert.deepEqual(cost.seedPlanRestored.dropped.map(entry => entry.entity), ['Gone']);
  assert.ok((cost.restore ?? []).some(entry => entry.path === SEED_PLAN),
    'nothing was copied back, so the archive is still the only copy');
});

// No contract to read is not a reason to drop records — that is the pre-scaffold shape,
// and `fixtures --apply` validates the plan either way.
test('with no contract on disk the whole plan is carried', async () => {
  const { written } = harness(AUTHORED, null);
  const restored = await restoreSeedPlan('/tmp/app', '/tmp/gone', {
    contract: null,
    readSource: async () => AUTHORED,
    writeTarget: async (relative, contents) => written.push({ relative, contents }),
  });
  assert.deepEqual(restored.entities, ['Vehicle', 'SearchHistory']);
});

// The generated pages still come off the list, and a restart whose *only* remaining item
// was the plan now reports nothing left to copy rather than a one-item chore.
test('with the plan carried over, a restart of generated files leaves nothing to copy back', async () => {
  const { options } = harness(AUTHORED);
  const cost = await restartCost({
    movedTo: '/tmp/generated-app.interrupted-1',
    restore: [{ path: 'client/src/App.tsx' }, { path: 'client/src/pages/views/a.tsx' }, { path: SEED_PLAN }],
  }, options);
  assert.equal(cost.restore, undefined);
  assert.match(cost.RESTART_COST, /nothing to copy back/u);
  assert.ok(cost.seedPlanRestored);
});

// Changing the domain after scaffold is one intention spelled in three refusals. The
// wiring is asserted rather than the wording: `redomain` has to reach `derive --force`
// and a restarting scaffold, or it is the same three round trips with a new name.
test('redomain forwards --force and restarts the scaffold in one command', async () => {
  const source = await read('nocode.mjs');
  const branch = source.slice(
    source.indexOf("if (command === 'derive' || command === 'redomain') {"),
    source.indexOf("if (command === 'scaffold') {"),
  );
  assert.ok(branch.length > 0, 'the derive branch must also answer to `redomain`');
  assert.match(branch, /redomain && !rest\.includes\('--force'\)/u,
    '`derive` refuses a scaffolded root; typing `redomain` is the consent it asks for');
  const options = /scaffold\(root,\s*(\{[^}]+\})\s*\)/u.exec(branch)?.[1];
  assert.ok(options, 'redomain 必须调用 scaffold 并传入重启选项');
  // 允许增加其它独立选项，仍严格检查重启为 true，且不吞掉 skip-install。
  const onProgress = () => {};
  for (const skipInstall of [false, true]) {
    const actual = runInNewContext(`(${options})`, {
      onProgress, flag: name => { assert.equal(name, 'skip-install'); return skipInstall; },
    });
    assert.equal(actual.restart, true, '缺少 restart 会回到 RUN_IN_PROGRESS');
    assert.equal(actual.onProgress, onProgress);
    assert.equal(actual.skipInstall, skipInstall);
  }
  assert.match(branch, /if\s*\(redomain && cleared\)/u, '只有重建且派生成功时才重启');
  assert.match(branch, /seedPlanRestored/u, 'the records have to be reported as carried over');
  assert.doesNotMatch(branch, /command === 'redomain' \? \[\] :/u);
});

test('redomain is listed, and points at extend as the cheaper answer', async () => {
  const commands = await read('scripts/commands.mjs');
  assert.match(commands, /name: 'redomain'/u);
  assert.match(commands, /forge extend/u,
    'a command that rebuilds the app must say when not to reach for it');
});

// 携带回来的计划,是不是**这个**域的计划。
//
// 前两道判据问的是「实体还在吗」和「标识字段还是那个吗」,而 `redomain` 的用途恰恰是
// 「实体和标识都没动、字段动了」——它自己的帮助文本举的例子就是「一个本该是 text 的
// email 字段」。于是旧域写的记录被原样搬回来、照旧标着 `initial-data`,而 forge 从此
// 认定这个实体已经种好了。
//
// 实测于一份 HR 产品:`JobApplication.candidate` / `.role` 起初是 `text`(散文 PRD 编出来
// 就是这样),计划已授权并应用过;`redomain` 把两者改成 `relation` 之后,归档里的记录一个
// 都不带这两个字段——词表对一个 text 型的「候选人」无话可说——计划照样搬了回来。往后每条
// 路都是堵的:`forge fixtures` 答 `not-required`(实体已 settled),两个关系字段永远没被
// 规划;`scaffold` 把它们读成「没有种子值的字段」,从声明它们的界面上摘掉;交付出去的
// 申请表没有候选人列也没有职位列,静默,而且每道门都是绿的。
const priorContract = fields => JSON.stringify({
  app: { entities: [{ name: 'JobApplication', primaryField: 'requestNo', fields }] },
});
const nowContract = fields => ({
  app: { entities: [{ name: 'JobApplication', primaryField: 'requestNo', fields }] },
});
const TEXT_DOMAIN = [
  { name: 'requestNo', type: 'text' },
  { name: 'candidate', type: 'text' },
  { name: 'stage', type: 'status' },
];
const RELATION_DOMAIN = [
  { name: 'requestNo', type: 'text' },
  { name: 'candidate', type: 'relation', relationEntity: 'Candidate' },
  { name: 'stage', type: 'status' },
];
// 旧域写出来的记录:两条,都带标识和状态,都不带 candidate。
const CARRIED = JSON.stringify({
  schemaVersion: 1,
  entities: [{
    entity: 'JobApplication',
    mode: 'initial-data',
    records: [{ requestNo: 'JA-0001', stage: '简历筛选' }, { requestNo: 'JA-0002', stage: '面试中' }],
  }],
});
const archive = fields => async relative => (relative === SEED_PLAN ? CARRIED : priorContract(fields));

test('一个字段改了类型的实体,不把旧域的记录当成它的记录', async () => {
  const written = [];
  const result = await restoreSeedPlan('/tmp/app', '/tmp/gone', {
    readSource: archive(TEXT_DOMAIN),
    writeTarget: async (file, contents) => written.push([file, contents]),
    contract: nowContract(RELATION_DOMAIN),
  });
  assert.deepEqual(written, [], '没有可携带的实体时不写计划文件');
  assert.deepEqual(result.entities, []);
  assert.equal(result.dropped.length, 1);
  assert.match(result.dropped[0].why, /candidate/u, '说清是哪个字段变了');
  assert.equal(result.dropped[0].records, 2, '以及丢下了多少条');
});

test('域没动的实体照旧携带 —— 一份已授权的计划不因为邻居变了就作废', async () => {
  const written = [];
  const result = await restoreSeedPlan('/tmp/app', '/tmp/gone', {
    readSource: archive(TEXT_DOMAIN),
    writeTarget: async (file, contents) => written.push([file, contents]),
    contract: nowContract(TEXT_DOMAIN),
  });
  assert.deepEqual(result.entities, ['JobApplication']);
  assert.equal(result.records, 2);
  assert.ok(!result.dropped, '没有东西被丢下');
  assert.equal(written.length, 1);
});

test('新加的字段:没人答过的算旧计划,答过的不算', async () => {
  const { staleAgainstContract } = await import('../scripts/scaffold.mjs');
  const prior = new Map([['requestNo', 'text']]);
  const fields = [{ name: 'requestNo', type: 'text' }, { name: 'note', type: 'text' }];

  assert.deepEqual(
    staleAgainstContract([{ requestNo: 'JA-0001' }], fields, prior).map(field => field.name),
    ['note'],
    '契约新增、记录里一条都没有 —— 这份计划早于这个字段',
  );
  assert.deepEqual(
    staleAgainstContract([{ requestNo: 'JA-0001', note: '加急' }], fields, prior),
    [],
    '新增但已经有人答过,就不是旧计划',
  );
  // 空着的字段不是判据。词表答不上时是有意留空的,`withheldUntilTerminal` 也会留空——
  // 把这些当成旧计划,等于在这条路上作废掉每一份复核过的计划,而那正是这个函数要防的事。
  assert.deepEqual(
    staleAgainstContract([{ requestNo: 'JA-0001' }], [{ name: 'requestNo', type: 'text' }],
      new Map([['requestNo', 'text']])),
    [],
    '契约没变的字段,空着也不算',
  );
  // 比不出来就不判:没有旧契约(更早的归档、手搭的目录)时,姿态与标识那道判据一致。
  assert.deepEqual(staleAgainstContract([{}], fields, undefined), []);
});

test('改宽成 text 的字段不算旧域 —— 值是同一串字符,复核过的计划照旧携带', async () => {
  // 实测(2026-09-07,HR 交付):8 列 email/phone 改成 text 的一趟 redomain 丢下 5 个实体、
  // 59 条复核记录;从归档 cp 回来的同一份计划原样就能种。
  const { staleAgainstContract } = await import('../scripts/scaffold.mjs');
  const prior = new Map([['requestNo', 'text'], ['email', 'email'], ['phone', 'phone'], ['site', 'url']]);
  const fields = [
    { name: 'requestNo', type: 'text' }, { name: 'email', type: 'text' },
    { name: 'phone', type: 'longText' }, { name: 'site', type: 'text' },
  ];
  const records = [{ requestNo: 'JA-0001', email: 'a@b.c', phone: '138', site: 'https://x' }];
  assert.deepEqual(staleAgainstContract(records, fields, prior), []);
  // 反向不放:text 改成 relation / number 仍然是旧域的记录。
  assert.deepEqual(
    staleAgainstContract(records, [{ name: 'email', type: 'relation', relationEntity: 'Contact' }], prior)
      .map(field => field.name),
    ['email'],
  );
  assert.deepEqual(
    staleAgainstContract(records, [{ name: 'requestNo', type: 'number' }], prior).map(field => field.name),
    ['requestNo'],
  );
});

test('被丢下的实体留在新计划里仍是 pending，而不是从计划里消失', async () => {
  // 实测(2026-09-07,MiniHR 端到端):redomain 丢下 Employee,计划里没了这个实体,
  // `verify` 全绿,库里没有员工,面试官账号绑不上。
  const written = [];
  const fresh = JSON.stringify({ schemaVersion: 1, entities: [
    { entity: 'JobApplication', mode: 'pending', records: [] },
    { entity: 'Candidate', mode: 'pending', records: [] },
  ] });
  const result = await restoreSeedPlan('/tmp/app', '/tmp/gone', {
    readSource: archive(TEXT_DOMAIN),
    readTarget: async relative => (relative === SEED_PLAN ? fresh : null),
    writeTarget: async (file, contents) => written.push([file, contents]),
    contract: nowContract(TEXT_DOMAIN),
  });
  assert.deepEqual(result.entities, ['JobApplication']);
  assert.equal(written.length, 1);
  const plan = JSON.parse(written[0][1]);
  assert.deepEqual(plan.entities.map(entry => [entry.entity, entry.mode]),
    [['JobApplication', 'initial-data'], ['Candidate', 'pending']],
    'the carried entity replaces its pending row; every other row of the fresh plan survives');
});

// 实测(2026-09-07,Masader 多租户捐赠 CRM):三次只改授权的 redomain,记录全部原样携带,而新计划的
// `pendingEntityNames` 与空 coverage 的 `relationships` 原样留下 —— `fixtures --apply` 答 not-required
// 从不改写名单,`mutation-readiness` 连报三次「5 个实体仍是 pending」,`--apply --reviewed` 报
// FIXTURES_INVALID 覆盖链接缺失、relinked 0。最后靠删掉计划从头规划才走通。
test('携带回来的计划按记录重算 pending 名单，并按形状搬回归档里的覆盖链接', async () => {
  const written = [];
  const archived = JSON.stringify({
    schemaVersion: 1,
    entities: [
      { entity: 'Donor', mode: 'initial-data', records: [{ name: '甲', charity: '光明' }] },
      { entity: 'Tenant', mode: 'initial-data', records: [{ name: '光明' }] },
    ],
    relationships: [
      { key: 'Donor-charity-Tenant-3', sourceEntity: 'Donor', targetEntity: 'Tenant', sourceField: 'charity',
        coverage: [{ sourceRecordId: '甲', targetRecordId: '光明' }] },
    ],
    pendingEntityNames: [],
  });
  const fresh = JSON.stringify({
    schemaVersion: 1,
    entities: [
      { entity: 'Tenant', mode: 'initial-data', records: [{ name: 'Tenant 1' }] },
      { entity: 'Donor', mode: 'pending', records: [] },
    ],
    // 键被 `relationshipKeys` 重排了,形状没变。
    relationships: [{ key: 'Donor-charity-Tenant', sourceEntity: 'Donor', targetEntity: 'Tenant', sourceField: 'charity', coverage: [] }],
    pendingEntityNames: ['Donor'],
  });
  const contract = { app: { entities: [
    { name: 'Donor', primaryField: 'name', fields: [{ name: 'name', type: 'text' }, { name: 'charity', type: 'relation' }] },
    { name: 'Tenant', primaryField: 'name', fields: [{ name: 'name', type: 'text' }] },
  ] } };
  const result = await restoreSeedPlan('/tmp/app', '/tmp/gone', {
    readSource: async relative => (relative === SEED_PLAN ? archived : JSON.stringify(contract)),
    readTarget: async relative => (relative === SEED_PLAN ? fresh : null),
    writeTarget: async (file, contents) => written.push([file, contents]),
    contract,
  });
  assert.deepEqual(result.entities, ['Donor', 'Tenant']);
  const plan = JSON.parse(written[0][1]);
  assert.deepEqual(plan.pendingEntityNames, [], '两个实体都带着 initial-data 记录回来了，名单上不能还挂着 Donor');
  assert.deepEqual(plan.relationships[0].coverage, [{ sourceRecordId: '甲', targetRecordId: '光明' }],
    '覆盖链接按（源, 字段, 目标）从归档搬回，键不比');
  assert.equal(plan.relationships[0].key, 'Donor-charity-Tenant', '键用新契约编的那个');
});

test('一端被重新规划的关系不搬覆盖链接，那个实体也留在 pending 名单上', async () => {
  const written = [];
  const archived = JSON.stringify({
    schemaVersion: 1,
    entities: [
      { entity: 'Donor', mode: 'initial-data', records: [{ name: '甲' }] },
      { entity: 'Tenant', mode: 'initial-data', records: [{ name: '光明' }] },
    ],
    relationships: [{ key: 'Donor-tenant-Tenant', sourceEntity: 'Donor', targetEntity: 'Tenant', sourceField: 'tenant',
      coverage: [{ sourceRecordId: '甲', targetRecordId: '光明' }] }],
  });
  const fresh = JSON.stringify({
    schemaVersion: 1,
    entities: [{ entity: 'Tenant', mode: 'pending', records: [] }, { entity: 'Donor', mode: 'pending', records: [] }],
    relationships: [{ key: 'Donor-charity-Tenant', sourceEntity: 'Donor', targetEntity: 'Tenant', sourceField: 'charity', coverage: [] }],
    pendingEntityNames: ['Tenant', 'Donor'],
  });
  // Donor 加了一个没人答过的 relation 列 → 旧记录不算它的,重新规划。
  const contract = { app: { entities: [
    { name: 'Donor', primaryField: 'name', fields: [{ name: 'name', type: 'text' }, { name: 'charity', type: 'relation' }] },
    { name: 'Tenant', primaryField: 'name', fields: [{ name: 'name', type: 'text' }] },
  ] } };
  const priorContract = { app: { entities: [
    { name: 'Donor', primaryField: 'name', fields: [{ name: 'name', type: 'text' }, { name: 'tenant', type: 'relation' }] },
    { name: 'Tenant', primaryField: 'name', fields: [{ name: 'name', type: 'text' }] },
  ] } };
  await restoreSeedPlan('/tmp/app', '/tmp/gone', {
    readSource: async relative => (relative === SEED_PLAN ? archived : JSON.stringify(priorContract)),
    readTarget: async relative => (relative === SEED_PLAN ? fresh : null),
    writeTarget: async (file, contents) => written.push([file, contents]),
    contract,
  });
  const plan = JSON.parse(written[0][1]);
  assert.deepEqual(plan.pendingEntityNames, ['Donor']);
  assert.deepEqual(plan.relationships[0].coverage, [], '形状变了（tenant→charity），旧链接不能冒充新关系的覆盖');
});
