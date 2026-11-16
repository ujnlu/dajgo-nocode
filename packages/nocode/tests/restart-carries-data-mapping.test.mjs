// `--restart` 会把附件的列映射一起挪进归档，而没有任何一份名单提它。
//
// `industry/` 下的东西都是从新契约重写的，所以整目录都不带回——只有一个既有例外，种子计划，
// 这是第二个。`data-mapping.json` 不是从契约推出来的：它是运行方对一份电子表格**自身列名**的
// 读法，是整趟运行里唯一描述附件而非领域的产物，重推它等于把每个文件的每个表头重读一遍。
//
// 一份 24 文件的归档实测：三次 redomain，每次都丢这个文件。每次都要手工 `cp` 回来、重跑
// `nocode data <root> <dir>` 把 `--apply` 要校验的 profile 也补回来、再逐条重打映射键。
// 那趟运行 31 分钟里，附件这一段占了 19 分钟，其中绝大部分是这个来回而不是领域本身的变化。
import assert from 'node:assert/strict';
import test from 'node:test';
import { DATA_MAPPING, restartCost, restoreDataMapping } from '../scripts/scaffold.mjs';

const MAPPING = JSON.stringify({
  schemaVersion: 1,
  sources: [
    { path: 'beverages.csv', entity: 'PurchaseExpense', identityColumns: ['记录标识'], fieldMap: {} },
    { path: 'snacks.csv', entity: 'PurchaseExpense', identityColumns: ['记录标识'], fieldMap: {} },
  ],
});

function harness(archived) {
  const written = new Map();
  return {
    written,
    readSource: async relative => (relative === DATA_MAPPING ? archived : null),
    writeTarget: async (relative, contents) => { written.set(relative, contents); },
  };
}

test('归档里有映射时，重启把它写回新脚手架', async () => {
  const { written, readSource, writeTarget } = harness(MAPPING);
  const result = await restoreDataMapping('/app', '/app.interrupted-3', { readSource, writeTarget });
  assert.equal(result.file, DATA_MAPPING);
  assert.equal(result.sources, 2);
  assert.equal(written.get(DATA_MAPPING), MAPPING);
  // 带回来还不够：`--apply` 要拿每个源文件跟 profile 的校验和比对，而 profile 没被带回来。
  // 不说这句，下一步就是一个 receipt 报错，等于把省下的来回原样还回去。
  assert.match(result.carried, /nocode data <root>/u, '要说清仍然得重新 profile');
});

test('归档里没有映射就什么都不做', async () => {
  const { written, readSource, writeTarget } = harness(null);
  assert.equal(await restoreDataMapping('/app', '/x', { readSource, writeTarget }), null);
  assert.equal(written.size, 0);
});

test('空的或坏掉的映射不写回去——那只是把拒绝挪后一站', async () => {
  for (const archived of ['{ not json', JSON.stringify({ schemaVersion: 1, sources: [] }), '{}']) {
    const { written, readSource, writeTarget } = harness(archived);
    assert.equal(await restoreDataMapping('/app', '/x', { readSource, writeTarget }), null, archived);
    assert.equal(written.size, 0, archived);
  }
});

test('restartCost 把它接进重启结果，和规则、种子计划并排', async () => {
  const restarted = {
    movedTo: '/app.interrupted-3',
    restore: [{ path: 'client/src/index.css', what: 'the chosen design' }],
  };
  const result = await restartCost(restarted, {
    appRoot: '/app',
    readSource: async relative => (relative === DATA_MAPPING ? MAPPING : null),
    writeTarget: async () => {},
    contract: { app: { entities: [] } },
  });
  assert.ok(result.dataMappingRestored, '重启结果必须说它把附件映射带回来了');
  assert.equal(result.dataMappingRestored.sources, 2);
  assert.deepEqual(result.restore.map(entry => entry.path), ['client/src/index.css']);
});

test('没有映射可带时，重启结果里不出现这个键', async () => {
  const result = await restartCost(
    { movedTo: '/x', restore: [{ path: 'client/src/index.css' }] },
    { appRoot: '/app', readSource: async () => null, writeTarget: async () => {}, contract: { app: { entities: [] } } },
  );
  assert.equal(result.dataMappingRestored, undefined);
});
