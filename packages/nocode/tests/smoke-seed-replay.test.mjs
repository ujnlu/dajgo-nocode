// smoke 删掉的那一行，由 smoke 自己放回去。
//
// 这是同一条缺陷的下半截。上半截（`seed-replay.test.mjs`）证的是「回放这件事真的会写库」；
// 这里证的是「它真的会被执行」—— 八份跨领域验收里有六份栽在后者：命令把该做的事写成了
// 一句话印在结果里（「Run `nocode fixtures <root> --apply --reviewed` …」），而那句话要在
// 浏览器关掉之后由人去执行。五份报告实测记录没回来，一份带着被判 65 分的空页面交付，
// 一份为一行记录整个 redomain 重建。写进散文里的恢复步骤，就是不会跑的恢复步骤。
//
// 所以这批断言钉的是三件事，缺一件这条修复就退回成一句话：
//   1. 按下变更之后，命令自己调用 `seedState(appRoot, { apply: true })`；
//   2. 回放交代不了（incomplete / blocked）时，smoke 的结论是 blocked，而不是 ok；
//   3. 结果里带着 `seedReplay`，读的人不必再去别处对账。
//
// 判据用的是真的那套东西：真的 sqlite 库、应用自己的 `demo-fixtures.ts` / `actor-subject.ts`，
// 以及 `smoke.mjs` 默认就会走的那条 `fixtures.mjs` 路径。注入的替身只用在无法用真库表达的
// 分支上（回放抛异常、平台库产品），并且每一个都另有一条真库测试兜着。
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';

import {
  restoreSeedData, seedDrift, seedReplayUnresolved, smokeStatus,
} from '../scripts/smoke.mjs';
import { FIXTURE_PLAN, open, plannedRows, rowsOf, seededApp, smokeDeleted } from './seed-app.mjs';

// `smoke` 的 delete 流跑完之后，results 里留下的那一条。
const DELETED = [{ kind: 'mutation', verb: 'delete', entity: 'Asset', status: 'pass' }];

function stored(root, { entity, id }) {
  const db = open(root);
  const row = db.prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?').get(entity, id);
  db.close();
  return row ? JSON.parse(row.data) : null;
}

test('按下删除之后，那一行是被 smoke 自己放回去的', async () => {
  const { root, planned } = await seededApp();
  const victim = planned.find(row => row.entity === 'Asset');
  smokeDeleted(root, victim);
  assert.equal(rowsOf(root, 'Asset').length, 2, '前提：这一趟确实少了一行');

  // 没有替身：走的就是 smoke 默认的那条路 —— `fixtures.mjs` 的 `seedState(appRoot, { apply: true })`。
  const seeds = await restoreSeedData(DELETED, root);

  // 库里真的有了 —— 这正是六份验收报告里没有发生的那件事。
  assert.equal(rowsOf(root, 'Asset').length, 3);
  assert.deepEqual(stored(root, victim), victim.data, '回来的必须是计划里那条记录，不是一个空壳');
  // 而且是读回库之后才这么说的：`restored` 是命令自己给出的键。
  assert.equal(seeds.seedReplay.status, 'replayed');
  assert.deepEqual(seeds.seedReplay.restored, [`${victim.entity}/${victim.id}`]);
  assert.match(seeds.mutatesSeedData, /removed 1 seed record/u);
  assert.match(seeds.mutatesSeedData, /seedReplay\.restored/u, '让人去读的键必须是结果里真有的那个');
  // 恢复干净了就不该再印「停掉 preview、删库、重启」——每条命令都印一次的提示没人会读。
  assert.equal(seeds.seedRecovery, undefined);
});

test('回放成功的这一趟，smoke 的结论仍然是 ok', async () => {
  const { root, planned } = await seededApp();
  smokeDeleted(root, planned.find(row => row.entity === 'Asset'));
  const seeds = await restoreSeedData(DELETED, root);
  assert.equal(smokeStatus(DELETED, seeds.seedReplay), 'ok');
});

// 分界线：声明了的记录没能落库，就不许说通过。
test('声明的记录回不来时，smoke 判 blocked 而不是 ok', async () => {
  const { root, planned } = await seededApp();
  // 计划里多出一条记录，而有人自己建的行恰好占住了它将要落的 id：`INSERT OR IGNORE`
  // 让位给那一行（这是对的，行是他的），于是声明的那条记录永远到不了库里。
  const grown = JSON.parse(JSON.stringify(FIXTURE_PLAN));
  grown.entities[0].records.push({ name: '四号机组', location: 'D 区' });
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify(grown));
  const arrival = (await plannedRows(root))
    .find(row => !planned.some(seen => seen.entity === row.entity && seen.id === row.id));
  assert.ok(arrival, '前提：计划应当多出一条这个库里还没有的记录');
  const db = open(root);
  db.prepare(
    'INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at)'
    + " VALUES (?, ?, 'someone-real', NULL, 1, '{}', 1, 1)",
  ).run(arrival.entity, arrival.id);
  db.close();
  // 这一趟自己删掉的那条照旧回得来 —— 判 blocked 的不是它。
  const victim = planned.find(row => row.entity === 'Asset');
  smokeDeleted(root, victim);

  const seeds = await restoreSeedData(DELETED, root);
  assert.equal(seeds.seedReplay.status, 'incomplete');
  assert.deepEqual(seeds.seedReplay.restored, [`${victim.entity}/${victim.id}`]);
  assert.deepEqual(seeds.seedReplay.stillMissing, [`${arrival.entity}/${arrival.id}`]);
  // 五条流程全绿，结论仍然是 blocked：交出去的产品比它自己的计划少一条记录。
  assert.equal(smokeStatus(DELETED, seeds.seedReplay), 'blocked');
  // blocked 的原因必须写在结果里，否则读的人看着一片 pass 找不到它。
  assert.match(seeds.mutatesSeedData, /still short of what the plan declares/u);
  assert.match(seeds.mutatesSeedData, /`blocked`/u);
  // 回放没能收干净，这时候那条「删库重启」的路才有读者。
  assert.deepEqual(Object.keys(seeds.seedRecovery), ['stop', 'remove', 'start']);
});

test('回放交代不出结果时（blocked），smoke 也判 blocked', async () => {
  const { root, planned } = await seededApp();
  smokeDeleted(root, planned[0]);
  // 库在，但不是这个应用的服务端写的那一个。
  const db = open(root);
  db.exec('DROP TABLE manus_audit');
  db.close();

  const seeds = await restoreSeedData(DELETED, root);
  assert.equal(seeds.seedReplay.status, 'blocked');
  assert.equal(smokeStatus(DELETED, seeds.seedReplay), 'blocked');
  assert.match(seeds.mutatesSeedData, /could not answer/u);
});

test('回放本身抛异常时，这一趟的流程结论不会丢，而且照样判 blocked', async () => {
  const seeds = await restoreSeedData(DELETED, '/run/app', {
    replay: async () => { throw new Error('sqlite: disk I/O error'); },
  });
  assert.equal(seeds.seedReplay.status, 'blocked');
  assert.match(seeds.seedReplay.why, /disk I\/O error/u);
  assert.equal(smokeStatus(DELETED, seeds.seedReplay), 'blocked');
});

test('调用的就是 apply 那条路，不是只读对账', async () => {
  const calls = [];
  await restoreSeedData(DELETED, '/run/app', {
    replay: async root => {
      calls.push(root);
      return { status: 'replayed', restored: [] };
    },
  });
  assert.deepEqual(calls, ['/run/app']);
  // 默认那条路必须真的带 `apply: true`：少了它，命令只会对账、一行都不会写回去 ——
  // 而「答 ok、库一动没动」正是这条缺陷本来的样子。
  const source = await readFile(new URL('../scripts/smoke.mjs', import.meta.url), 'utf8');
  assert.match(source, /seedState\(appRoot, \{ apply: true \}\)/u);
});

test('这一趟什么都没写，就不去开库', async () => {
  let called = false;
  const seeds = await restoreSeedData(
    [
      { kind: 'mutation', verb: 'delete', status: 'fail', finding: 'inert-control' },
      { kind: 'withheld', verb: 'create', status: 'pass' },
      { kind: 'refusal', status: 'pass' },
    ],
    '/run/app',
    { replay: async () => { called = true; return { status: 'replayed' }; } },
  );
  assert.deepEqual(seeds, {});
  assert.equal(called, false, '没按下任何写入的一趟不该去动产品的数据库');
});

// 服务端收下了、页面没画出来的那次写入，`commitVerdict` 判的是 skip/unprojected ——
// 不算产物的缺陷（有界卡片、月份范围、没投影的列都长这样），但库里确实多了一行。
// 只数 pass 会把这一趟读成「什么都没写」，于是回放根本不会跑。
test('服务端收下、页面没画出来的写入，同样算这一趟动过数据', async () => {
  const accepted = [{ kind: 'mutation', verb: 'create', status: 'skip', reason: 'unprojected' }];
  const drift = seedDrift(accepted);
  assert.equal(drift.unconfirmed, 1);
  assert.equal(drift.unconfirmedCreates, 1);
  assert.equal(drift.unconfirmedUpdates, 0);
  assert.match(drift.changes, /the server accepted and the page does not draw/u);

  // 这趟自己填不满表单、根本没提交的那种 skip，不是写入。
  assert.equal(seedDrift([{ kind: 'mutation', verb: 'create', status: 'skip', reason: 'pass-gap' }]), null);

  let called = false;
  await restoreSeedData(accepted, '/run/app', {
    replay: async () => { called = true; return { status: 'replayed', restored: [] }; },
  });
  assert.ok(called, '库里可能多了一行，这一趟必须去对账');
});

test('skip 的理由是个可读的键，不是只写在散文里', async () => {
  const source = await readFile(new URL('../scripts/smoke.mjs', import.meta.url), 'utf8');
  // `commitMutation` 的 skip 必须把 `verdict.reason` 带出来；否则上面那条判据只能去
  // 正则匹配一段人话，而人话是会改的。
  assert.match(source, /verdict\.status === 'skip' \? \{ reason: verdict\.reason \}/u);
});

test('没有本地库可回放的产品，不去点名三个并不存在的文件', async () => {
  const seeds = await restoreSeedData(DELETED, '/run/app', { replay: async () => null });
  assert.equal(seeds.seedReplay, undefined);
  // 平台库产品的记录在 provider 那边，`.data/app.sqlite` 根本不存在 ——
  // 让人去删三个不存在的文件，就是这条缺陷家族里那句「关于数据库的错话」。
  assert.equal(seeds.seedRecovery, undefined);
  assert.match(seeds.mutatesSeedData, /platform-database\.sql/u);
  // 这不是产物的发现，所以不该把一趟全绿的 smoke 判成 blocked。
  assert.equal(smokeStatus(DELETED, seeds.seedReplay), 'ok');
});

test('两种交代不清的状态判一样，其余的不判', () => {
  assert.equal(seedReplayUnresolved({ status: 'incomplete' }), true);
  assert.equal(seedReplayUnresolved({ status: 'blocked' }), true);
  assert.equal(seedReplayUnresolved({ status: 'replayed' }), false);
  assert.equal(seedReplayUnresolved(null), false);
  assert.equal(seedReplayUnresolved(undefined), false);
  // 流程自己的发现照旧是 blocked；一条都没跑成还是 skip（那是契约的事，不是产物的）。
  assert.equal(smokeStatus([{ status: 'fail' }], { status: 'replayed' }), 'blocked');
  assert.equal(smokeStatus([], null), 'skip');
  assert.equal(smokeStatus([{ status: 'pass' }], null), 'ok');
});

// 结论要能被调用方读到：blocked 必须落成非零退出码，否则「记录没回来」在脚本里
// 与「一切正常」是同一件事。
test('blocked 走到退出码上', async () => {
  const cli = await readFile(new URL('../nocode.mjs', import.meta.url), 'utf8');
  const branch = cli.slice(cli.indexOf("if (command === 'smoke')"), cli.indexOf("if (command === 'judge')"));
  assert.match(branch, /if \(result\.status === 'blocked'\) process\.exitCode = 1;/u);
});

// 接线：写入点晚于唯一读者、或者根本没人调用，是这个仓库已经付过学费的假修复形状。
test('smoke 自己会在返回之前回放，并且把回放算进结论里', async () => {
  const source = await readFile(new URL('../scripts/smoke.mjs', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('export async function smoke('));
  assert.match(body, /await restoreSeedData\(results, appRoot, \{ onProgress \}\)/u,
    'smoke 必须自己调用回放，而不是把命令印成一句话让人去敲');
  // 断言的是「回放的结果真的作为入参进了结论」，而不是结论恰好只有两个入参：
  // 覆盖率后来也成了同一个结论的入参（见 `smoke-zero-coverage-verdict.test.mjs`），
  // 把 `)` 钉死在 `seeds.seedReplay` 后面会让「多一个真判据」和「回放没接线」同样地红。
  assert.match(body, /status: smokeStatus\(results, seeds\.seedReplay[,)]/u,
    '回放的结果必须参与结论，否则记录没回来也照样答 ok');
  assert.ok(
    body.indexOf('await restoreSeedData') < body.indexOf('status: smokeStatus'),
    '回放要在结论算出来之前跑完 —— 晚一步，结论读到的就是上一趟的库',
  );
  assert.match(body, /\.\.\.seeds,/u, '`seedReplay` 必须挂在结果上，读的人不必再去别处对账');
});
