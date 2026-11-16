// 一条都没采到样的采样门，不许答 ok。
//
// 实测记录（frappe-light-c-only-02，findings F3）：`logs/smoke.json` 写着
// `flowCoverage.declared = 0`、`coverage: "0 of 0 contract-declared flows"`、`ran: 1`
// —— 跑掉的那一条是未登录读，其余什么都没按 —— 而 `status` 是 **`ok`**。
// 同一份契约在角色形状被规整之后重跑，`declared` 是 36、`status` 是 `blocked`。
// 也就是说那个 `ok` 不是「产物是好的」，是「这道门什么都没量」。
// 一趟自报覆盖为零的采样，把它读成通过，是这份仓库里「全绿却低分」那一类的根。
//
// 这里钉的是两件事，而第二件正是不许连坐的那条：
//
//   1. 契约声明了 flow 而一条都没解析出来（declared === 0，却存在待按的动词），
//      结论是 `blocked`：一份有实体、有视图、有授权动词的契约解析出 0 条候选，
//      是契约形状的失败，不是干净的产物。
//   2. 真的没有可采样 flow 的合法产物，照旧不判失败。一个公开的只读目录没有任何
//      角色被授予可画的写动词，`smokeUnlocked` 早就在浏览器起来之前返回 `skip`
//      并把理由写下来了 —— 那句「这不是产物的发现」必须继续成立，
//      否则这条修复会把每一个只读产品都判成坏的。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  smokeCoverage, smokeStatus, zeroCoverageVerdict,
} from '../scripts/smoke.mjs';

// `smoke.json` 里那一趟：一条未登录读，一条角色伪造，两条都过，没有任何 flow。
const SECURITY_ONLY = [
  { kind: 'signed-out', verb: 'read', status: 'pass' },
  { kind: 'role-tamper', verb: 'read', status: 'pass' },
];

test('声明为零而契约本该有 flow —— 这趟没量到东西，不许答 ok', () => {
  const coverage = smokeCoverage(SECURITY_ONLY, 0);
  assert.deepEqual(coverage, {
    scope: 'sample', executed: 0, passed: 0, skipped: 0, declared: 0, checks: 2,
  });
  // 判据是覆盖数自己，不是某道题的特征：executed 为零 = 这趟没有按过任何一条声明流程。
  const verdict = zeroCoverageVerdict(coverage, { drawableMutations: 12 });
  assert.equal(verdict?.finding, 'flow-coverage-zero');
  assert.match(verdict.why, /12/u, '理由里要带上契约本该有多少条可按的动词');
  assert.equal(
    smokeStatus(SECURITY_ONLY, null, coverage, { drawableMutations: 12 }), 'blocked',
    '自报覆盖为零的采样门必须降级，而不是报绿',
  );
});

test('真的没有可采样 flow 的合法产物，照旧不判失败', () => {
  const coverage = smokeCoverage(SECURITY_ONLY, 0);
  // 契约里一个可画的写动词都没有：这是一个只读产物，零覆盖是它的真相而不是缺陷。
  assert.equal(zeroCoverageVerdict(coverage, { drawableMutations: 0 }), null);
  assert.equal(smokeStatus(SECURITY_ONLY, null, coverage, { drawableMutations: 0 }), 'ok');
});

test('采到了样就照旧按流程自己的结论走', () => {
  const ran = [
    { kind: 'signed-out', verb: 'read', status: 'pass' },
    { kind: 'mutation', verb: 'create', status: 'pass' },
  ];
  const coverage = smokeCoverage(ran, 36);
  assert.equal(coverage.executed, 1);
  assert.equal(zeroCoverageVerdict(coverage, { drawableMutations: 36 }), null);
  assert.equal(smokeStatus(ran, null, coverage, { drawableMutations: 36 }), 'ok');
  // 流程自己失败还是 blocked，覆盖非零不会把它救回来。
  assert.equal(
    smokeStatus([...ran, { kind: 'mutation', status: 'fail' }], null, coverage,
      { drawableMutations: 36 }), 'blocked',
  );
});

test('旧的两参调用一个字不用改 —— 覆盖没传进来就不判覆盖', () => {
  assert.equal(smokeStatus([], null), 'skip');
  assert.equal(smokeStatus([{ status: 'pass' }], null), 'ok');
  assert.equal(smokeStatus([{ status: 'fail' }], { status: 'replayed' }), 'blocked');
});

// 接线：判据导出了却没人调用，是这个仓库已经付过学费的假修复形状。
test('零覆盖的判据真的接在 smoke 的结论上，而且带着契约那一半', async () => {
  const source = await readFile(new URL('../scripts/smoke.mjs', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('export async function smokeUnlocked')
    + 1 || source.indexOf('async function smokeUnlocked'));
  assert.match(body, /smokeStatus\(results, seeds\.seedReplay, flowCoverage, /u,
    '结论必须把覆盖读进去，否则 declared:0 照旧报绿');
  assert.ok(
    body.indexOf('const flowCoverage') < body.indexOf('status: smokeStatus'),
    '覆盖要在结论算出来之前先算好',
  );
  // 覆盖为零的那一条也要出现在 results 里，读的人不必去 diff 两个数字才知道为什么 blocked。
  assert.match(body, /zeroCoverageVerdict/u, '判据要被真的调用，不能只导出');
});
