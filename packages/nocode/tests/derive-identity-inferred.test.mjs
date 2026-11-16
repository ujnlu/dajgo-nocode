// payload 没声明 `primaryField` 时，这件事在 derive 这一轮被说出来。
//
// 为什么必须是这一轮：identity 之后会同时进合同、fixture 计划和已播种的记录，
// `--review` 明确不许改它（在 `doNotChange` 名单里），而 `derive` 在 scaffold 过的根上
// 会被拒绝 —— 所以改一个起错名字的 identity，代价是整轮重来。
// 实测那次是 41 分钟里的约 8 分钟。
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { derivePrecheck } from '../scripts/derive-precheck.mjs';
import { pathToFileURL } from 'node:url';
import { scratchDir, sharedFile } from './paths.mjs';
// 动态导入：这个文件的位置要由解析层算出来（仓库里在 assets/ 下，装好之后在 vendor/ 里），
// 而 `import` 语句拼不出一个要先算的路径。
const { inferredIdentityField } = await import(
  pathToFileURL(await sharedFile('scripts/domain-plan.mjs')).href);

// 那次运行里的真实形状：两个关系、一个状态在前，人真正读的那一列在后面。
const ROUTINE_ITEM = {
  name: 'RoutineItem',
  label: '训练项目',
  fields: [
    { name: 'routine', label: '训练计划', type: 'relation', relationEntity: 'Routine' },
    { name: 'day', label: '训练日', type: 'status', options: [{ value: '周一' }] },
    { name: 'sets', label: '组数', type: 'number' },
    { name: 'reps', label: '次数', type: 'text' },
  ],
};

async function rootWith(prompt = '客户可以查看训练计划。') {
  const root = await scratchDir('derive-identity-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), prompt);
  return root;
}

const findingsFor = (root, payload) => derivePrecheck(root, JSON.stringify(payload));

test('没声明 primaryField 的实体被点名，并说出它会被哪一列命名', async () => {
  const root = await rootWith();
  const findings = await findingsFor(root, { name: '训练台', entities: [ROUTINE_ITEM] });
  const finding = findings.find(item => item.code === 'NOCODE_IDENTITY_FIELD_INFERRED');
  assert.ok(finding, `没有这条发现：${findings.map(item => item.code).join(', ')}`);
  assert.equal(finding.severity, 'warn');
  assert.deepEqual(finding.entities, [{
    entity: 'RoutineItem',
    label: '训练项目',
    willBeNamedBy: 'sets',
    fieldLabel: '组数',
  }]);
  await rm(root, { recursive: true, force: true });
});

// 变异检验：同一份 payload，只补上 `primaryField`，这条发现必须消失。
// 一个在两种输入上都报同一句话的检查，什么都没有检查。
test('声明了 primaryField 之后不再报', async () => {
  const root = await rootWith();
  const findings = await findingsFor(root, {
    name: '训练台',
    entities: [{ ...ROUTINE_ITEM, primaryField: 'reps' }],
  });
  assert.equal(findings.find(item => item.code === 'NOCODE_IDENTITY_FIELD_INFERRED'), undefined);
  await rm(root, { recursive: true, force: true });
});

test('报出来的那一列，就是编译器真的会用的那一列', async () => {
  // 检查调用的是编译器自己的规则，不是第四份抄本 —— 这个缺陷本身就是抄本漂移的产物。
  const root = await rootWith();
  const findings = await findingsFor(root, { name: '训练台', entities: [ROUTINE_ITEM] });
  const finding = findings.find(item => item.code === 'NOCODE_IDENTITY_FIELD_INFERRED');
  assert.equal(finding.entities[0].willBeNamedBy, inferredIdentityField(ROUTINE_ITEM));
  await rm(root, { recursive: true, force: true });
});
