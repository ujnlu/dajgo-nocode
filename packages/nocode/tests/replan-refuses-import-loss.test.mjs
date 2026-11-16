// `--replan` 说的是「照磁盘上的契约把记录再生成一遍」，而契约生成不出一条**导入**的行：
// 那些行来自附件，经 `nocode data <root> --apply` 落盘，能再写一次的只有那条命令。所以对
// 附件喂养的实体来说，replan 不是重新生成，是删除，旁边还摆着一份看起来很像的替代品。
//
// 实测（24 文件的归档）：`data --apply` 之后打了 `fixtures --apply --replan`，计划从 2452 行
// 变成 81 行，两边都没出声——命令答 `ok`，被清空的恰好是请求带来的那份真实档案。同一趟运行
// 又犯了第二次，因为第一次也没留下任何可读的痕迹。
//
// 这里钉三件事：损失是从磁盘上两个文件算得出来的（不靠人眼），拒绝要点名实体和条数，
// 以及要留一条把损失记成决定的出口。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { scratchDir } from './paths.mjs';
import { SUPERSEDED_PLAN, fixtures, importedRecordsAtRisk } from '../scripts/fixtures.mjs';

const rows = count => Array.from({ length: count }, (_, index) => ({ 记录标识: `第${index + 1}条` }));

async function root({ mapping, plan }) {
  const dir = await scratchDir('replan-import-');
  const appRoot = path.join(dir, 'generated-app');
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  if (mapping) {
    await writeFile(path.join(appRoot, 'industry/data-mapping.json'), JSON.stringify(mapping));
  }
  if (plan) {
    await writeFile(path.join(appRoot, 'industry/fixture-plan.json'), JSON.stringify(plan));
  }
  return { dir, appRoot };
}

const MAPPING = {
  schemaVersion: 1,
  sources: [
    { path: 'beverages.csv', entity: '消费品采购流水', fieldMap: {} },
    { path: 'snacks.csv', entity: '消费品采购流水', fieldMap: {} },
    { path: 'monthly.csv', entity: '月度费用台账', fieldMap: {} },
  ],
};

// 附件喂三个文件、两个实体；合同是提示词自己带的，附件里没有对应来源。
const PLAN = {
  entities: [
    { entity: '消费品采购流水', mode: 'initial-data', records: rows(987) },
    { entity: '月度费用台账', mode: 'initial-data', records: rows(18) },
    { entity: '合同', mode: 'initial-data', records: rows(12) },
  ],
};

test('导入行的损失是算出来的：点名实体、条数，多的排在前面', async () => {
  const { appRoot } = await root({ mapping: MAPPING, plan: PLAN });
  const atRisk = await importedRecordsAtRisk(appRoot);
  assert.equal(atRisk.records, 987 + 18, '只数附件喂的那两个实体');
  assert.deepEqual(atRisk.entities, [
    { entity: '消费品采购流水', records: 987 },
    { entity: '月度费用台账', records: 18 },
  ], '合同不算——它是契约生成得出来的，replan 对它正是该做的事');
  assert.equal(atRisk.sources, 3);
});

test('没有附件映射时什么都不拦——replan 在那里本来就是对的', async () => {
  const { appRoot } = await root({ plan: PLAN });
  assert.equal(await importedRecordsAtRisk(appRoot), null);
});

test('映射在、但那些实体一行都还没导进来，也不拦', async () => {
  const { appRoot } = await root({
    mapping: MAPPING,
    plan: { entities: [{ entity: '合同', mode: 'initial-data', records: rows(12) }] },
  });
  assert.equal(await importedRecordsAtRisk(appRoot), null, '没有可失去的东西');
});

test('两个文件缺哪个都不拦——读不到不等于读出了零', async () => {
  assert.equal(await importedRecordsAtRisk((await root({ mapping: MAPPING })).appRoot), null);
  assert.equal(await importedRecordsAtRisk((await root({ plan: PLAN })).appRoot), null);
});

test('--apply --replan 在计划里有导入行时被拒，并说出条数和拿回来的办法', async () => {
  const { dir, appRoot } = await root({ mapping: MAPPING, plan: PLAN });
  const result = await fixtures(dir, { apply: true, replan: true });
  assert.equal(result.status, 'blocked');
  assert.equal(result.stage, 'replan');
  assert.equal(result.imported.records, 1005);
  assert.match(result.detail, /1005 record\(s\)/u, '条数要在句子里，不只在结构里');
  assert.match(result.detail, /消费品采购流水 \(987\)/u, '要点名是哪些实体');
  assert.match(result.decide, /nocode data <root> --apply/u, '要说出唯一能把它们写回去的命令');
  assert.match(result.decide, /--allow-import-loss/u, '要说出出口');
  // 拒绝要发生在让位之前：拦下来却已经把计划挪走，等于拦了个寂寞。
  await assert.rejects(readFile(path.join(appRoot, SUPERSEDED_PLAN), 'utf8'));
  assert.match(await readFile(path.join(appRoot, 'industry/fixture-plan.json'), 'utf8'), /第1条/u);
});

test('--allow-import-loss 放行，损失成为一个被记下的决定', async () => {
  const { dir, appRoot } = await root({ mapping: MAPPING, plan: PLAN });
  // forge 在这个空壳上会失败，让位这一步在那之前跑完，也应该已经落盘。
  const result = await fixtures(dir, { apply: true, replan: true, allowImportLoss: true })
    .catch(() => null);
  assert.notEqual(result?.stage, 'replan', '带旗标就不该再被这条拦下');
  assert.match(await readFile(path.join(appRoot, SUPERSEDED_PLAN), 'utf8'), /第1条/u,
    '上一版答案要留得下来');
});
