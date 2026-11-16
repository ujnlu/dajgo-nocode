// 「当前数据里还残留 QA-MonthlyExpense-... 测试记录，替换了原始的 2025年1月记录」——一份
// 交付后的行政运营控制台验收评审，列在「生成痕迹」下面。
//
// create 那一半早就答完了（`removeCreatedRecords`：这一趟自己写进去的行，回放之前删掉）。
// update 这一半没有，而且 `seed-replay.mjs` 自己的注释还写着回放「refreshes what it edited」。
// 那句话从来不成立：`initialDataReconciliation` 只要看见 `version !== 1` 就把这一行归进
// `untouchable`,而一次编辑正好把 version 顶走。于是 smoke 自己改的那一行，回放拒绝重写，
// 结果里印一句 `notReplayable`,产品带着 `QA-MonthlyExpense-1788193196985` 交付出去，
// 落在评审第一个打开的那张表上。
//
// `version !== 1` 这条规则本身是对的，不动：人改过的行归改它的人。缺的是「这一趟知道哪些
// 编辑是自己的」——它填进去的每个值都是自己生成的 `QA-<Entity>-<epoch>` 哨兵。
//
// 这一批走真库、真播种模块，不是把判据在这里重打一遍。
import assert from 'node:assert/strict';
import test from 'node:test';

import { editedSentinels, restoreSeedData } from '../scripts/smoke.mjs';
import { releaseEditedRecords } from '../scripts/lib/seed-replay.mjs';
import { seedState } from '../scripts/fixtures.mjs';
import { open, seededApp, smokeEdited } from './seed-app.mjs';

const SENTINEL = 'QA-Asset-1788193196985';

const updated = (extra = {}) => ({
  kind: 'mutation', verb: 'update', entity: 'Asset', status: 'pass',
  editedWith: SENTINEL, ...extra,
});

const valueOf = (root, { entity, id }, field) => {
  const db = open(root);
  const row = db.prepare('SELECT data, version FROM manus_records WHERE entity = ? AND id = ?')
    .get(entity, id);
  db.close();
  return { value: JSON.parse(row.data)[field], version: Number(row.version) };
};

test('哨兵是结构化带出来的，不是从 evidence 那句散文里读回来的', () => {
  assert.deepEqual(editedSentinels([updated()]), [SENTINEL]);
  // 服务端收下、页面画不出来的那次写入，行照样被改了，所以它的哨兵也要交出来。
  assert.deepEqual(
    editedSentinels([updated({ status: 'skip', reason: 'unprojected' })]),
    [SENTINEL],
  );
  // 没写成的、别的动词的、以及压根没记哨兵的，都不算这一趟改过的。
  assert.deepEqual(editedSentinels([
    updated({ status: 'fail' }),
    updated({ status: 'skip', reason: 'pass-gap' }),
    updated({ verb: 'create' }),
    updated({ editedWith: undefined }),
  ]), []);
});

test('不释放的话，回放确实重写不了——这就是那次交付的样子', async () => {
  const { root, planned } = await seededApp();
  const victim = planned.find(row => row.entity === 'Asset');
  const original = smokeEdited(root, victim, 'name', SENTINEL);

  const replayed = await seedState(root, { apply: true });
  assert.ok(
    (replayed.notReplayable ?? []).some(row => row.entity === victim.entity && row.id === victim.id),
    '这一行应当被点名为重写不了',
  );
  // 而且它真的还在库里，带着哨兵——评审看见的就是这个。
  assert.equal(valueOf(root, victim, 'name').value, SENTINEL);
  assert.notEqual(original, SENTINEL);
});

test('释放之后回放把计划里的值写回去，哨兵不进交付物', async () => {
  const { root, planned } = await seededApp();
  const victim = planned.find(row => row.entity === 'Asset');
  const original = smokeEdited(root, victim, 'name', SENTINEL);
  assert.equal(valueOf(root, victim, 'name').version, 2);

  const released = await releaseEditedRecords(root, [SENTINEL]);
  assert.deepEqual(released.released, [`${victim.entity}/${victim.id}`]);
  // 释放只是把这一行交还给播种器，值还没变——变回去的是紧接着那次回放。
  assert.equal(valueOf(root, victim, 'name').value, SENTINEL);
  assert.equal(valueOf(root, victim, 'name').version, 1);

  const replayed = await seedState(root, { apply: true });
  assert.equal(replayed.status, 'replayed');
  assert.deepEqual(replayed.notReplayable ?? [], []);
  assert.equal(valueOf(root, victim, 'name').value, original);
});

test('只碰这一趟自己的哨兵所在的种子行，别人改过的一行不动', async () => {
  const { root, planned } = await seededApp();
  const mine = planned.find(row => row.entity === 'Asset');
  const theirs = planned.filter(row => row.entity === 'Asset')
    .find(row => row.id !== mine.id);
  smokeEdited(root, mine, 'name', SENTINEL);
  // 一次人改的编辑：同一个实体、同样把 version 顶到 2，只是没有这一趟的哨兵。
  smokeEdited(root, theirs, 'name', '现场手改过的名字');

  const released = await releaseEditedRecords(root, [SENTINEL]);
  assert.deepEqual(released.released, [`${mine.entity}/${mine.id}`]);
  assert.equal(valueOf(root, theirs, 'name').version, 2, '人改过的那一行不该被交还给播种器');

  const replayed = await seedState(root, { apply: true });
  assert.deepEqual(
    (replayed.notReplayable ?? []).map(row => row.id), [theirs.id],
    '剩下点名的应当只有别人改的那一行',
  );
  assert.equal(valueOf(root, theirs, 'name').value, '现场手改过的名字');
});

test('页面不展示被改字段时，按点击前记住的记录 id 释放', async () => {
  const { root, planned } = await seededApp();
  const victim = planned.find(row => row.entity === 'Asset');
  smokeEdited(root, victim, 'name', '一个页面没有投影的新值');

  const released = await releaseEditedRecords(root, [{
    entity: victim.entity, id: victim.id, sentinel: 'QA-Asset-没有出现在页面',
  }]);
  assert.deepEqual(released.released, [`${victim.entity}/${victim.id}`]);
  assert.equal(valueOf(root, victim, 'name').version, 1);

  await seedState(root, { apply: true });
  assert.equal(valueOf(root, victim, 'name').value, victim.data.name);
});

test('哨兵没落库时是空操作，也不去认不属于计划的行', async () => {
  const { root } = await seededApp();
  assert.equal((await releaseEditedRecords(root, ['QA-Asset-没写进去的'])).released.length, 0);
  assert.equal(await releaseEditedRecords(root, []), null);
});

test('释放跑在回放之前，并且在结果里点名', async () => {
  const calls = [];
  const report = await restoreSeedData([updated()], '/tmp/app', {
    replay: async () => { calls.push('replay'); return { status: 'replayed', restored: [] }; },
    remove: async () => null,
    release: async (root, sentinels) => {
      calls.push('release');
      assert.equal(root, '/tmp/app');
      assert.deepEqual(sentinels, [SENTINEL]);
      return { released: ['Asset/initial-asset-1'] };
    },
  });
  // 顺序是判据的一部分：回放读回数据库来交代计划齐不齐，释放得发生在那次读之前，
  // 否则这一行会原样留着，而结果会说它已经放回去了。
  assert.deepEqual(calls, ['release', 'replay']);
  assert.deepEqual(report.qaEditsReleased.released, ['Asset/initial-asset-1']);
  assert.match(report.mutatesSeedData, /released back to the seeder/u);
});
