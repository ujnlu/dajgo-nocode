// 「存在 部门1号、面试轮次4号、QA-Department-* 等生成或测试残留」 —— 一份交付后的 HR 控制台
// 的验收评审，列在「AI 生成痕迹」下面。
//
// `QA-Department-1788152708838` 是 `smoke` 自己的 create 流程写进去的那一行。回放这一侧一直
// 是对的（删掉的放回去、改过的刷回去），而创建出来的那一行按 `smoke` 自己的说法「不在计划
// 里、播种器没写过它，所以回放不碰它：它还在产品里」。那句话是真的，结论是错的——留下的是
// 一行叫 `QA-Department-…` 的记录，摆在评审即将打开的那个页面的第一屏。
//
// create 流程的断言是那次重载找到了这一行，而那条断言在这一步跑之前就已经写进结果里了。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { createdRecords, restoreSeedData } from '../scripts/smoke.mjs';

const SEED_REPLAY = path.join(import.meta.dirname, '../scripts/lib/seed-replay.mjs');

const created = (extra = {}) => ({
  kind: 'mutation', verb: 'create', entity: 'Department', status: 'pass',
  createdId: 'bc518456-0693-4cfa-bd38-d145cc63ccbb', ...extra,
});

test('创建出来的那一行，id 是结构化带出来的，不是从散文里读的', () => {
  assert.deepEqual(createdRecords([created()]), [
    { entity: 'Department', id: 'bc518456-0693-4cfa-bd38-d145cc63ccbb' },
  ]);
  // 没通过的、别的动词的、以及没记到 id 的那些，都不算这一趟写进去的东西。
  assert.deepEqual(createdRecords([
    created({ status: 'fail' }),
    created({ verb: 'update' }),
    created({ createdId: undefined }),
    { kind: 'withheld', verb: 'create', entity: 'Department', status: 'pass', createdId: 'x' },
  ]), []);
});

test('回放之前先把它删掉，并且在结果里点名', async () => {
  const calls = [];
  const report = await restoreSeedData([created()], '/tmp/app', {
    replay: async () => { calls.push('replay'); return { status: 'replayed', restored: [] }; },
    remove: async (root, records) => {
      calls.push('remove');
      assert.equal(root, '/tmp/app');
      assert.deepEqual(records, [{ entity: 'Department', id: 'bc518456-0693-4cfa-bd38-d145cc63ccbb' }]);
      return { removed: ['Department/bc518456-0693-4cfa-bd38-d145cc63ccbb'] };
    },
  });
  // 顺序是判据的一部分：回放要读回数据库来说计划是否齐全，删除得发生在那次读之前。
  assert.deepEqual(calls, ['remove', 'replay']);
  assert.deepEqual(report.qaRecordsRemoved.removed, ['Department/bc518456-0693-4cfa-bd38-d145cc63ccbb']);
  // 那句「它还在产品里」不能再印出来。
  assert.ok(!report.mutatesSeedData.includes('they are still in the product'));
  assert.match(report.mutatesSeedData, /deleted outright/u);
  // 删干净之后这一趟没留下东西，就不该再劝人去删数据库重建。
  assert.equal(report.seedRecovery, undefined);
});

test('删不掉的时候，那句旧话回来，恢复步骤也回来', async () => {
  const report = await restoreSeedData([created()], '/tmp/app', {
    replay: async () => ({ status: 'replayed', restored: [] }),
    remove: async () => ({ status: 'blocked', why: 'the QA record could not be removed: locked' }),
  });
  assert.match(report.mutatesSeedData, /they are still in the product/u);
  assert.ok(report.seedRecovery, '还有东西留在产品里就得给出恢复路径');
});

test('删除只碰这一趟自己写的行，计划声明过的一行都不动', async () => {
  const source = await readFile(SEED_REPLAY, 'utf8');
  assert.match(source, /export async function removeCreatedRecords\(/u);
  // 用播种器自己那条谓词认「这是种子行」，不是重打一份。
  assert.match(source, /action = 'seed-initial-data'/u);
  assert.match(source, /if \(seeded\.has\(rowKey\(entry\)\)\) \{/u);
});
