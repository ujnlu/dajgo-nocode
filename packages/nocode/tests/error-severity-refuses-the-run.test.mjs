// `error` 和 `block` 都拦这一轮，而且只有一处判据。
//
// 这两档的差别是**说法**不是**后果**：`block` 说「这份载荷缺声明」，`error` 说「这份载荷自相
// 矛盾」，两者都不是可以权衡的产品决定。
//
// 而它真的漂过：`payload-lint` 一直按 `block || error` 报 blocked，还逐字告诉作者「先修
// `block`/`error` 那几条 —— 它们每一条都会让 derive 或 scaffold 拒绝一次」；derive 那一侧却只
// 认 `block`。于是五道 `error` 门在 lint 里是红的、在 derive 里只是一行打印，作者照着 lint 的
// 话以为被拦住了，实际上 scaffold 已经拿着这份载荷往下跑了。漏出去的那五道里有两道正好是评测里
// D0 判死的根：
//
//   `NOCODE_QUERY_DEFINITION_NESTED`  `definition` 被包两层 → `where` 读成 undefined → 那条
//                                     查询匹配**所有行**。判词：「同页出现两套不一致结果」。
//   `NOCODE_REQUIRE_FIELDS_DERIVED`   `requireFields` 指着派生列 → 那条边永远走不过去。它自己
//                                     的注释写着「这是拒绝而不是警告」，但它是 `error`。
//
// 所以这条测试钉两件事：判据本身，以及**两个消费点都读同一个判据**。后者才是防漂的那一半 ——
// 一处判据被抄成两份手写比较，是这个仓库反复翻船的形状。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { refusesRun } from '../scripts/derive-precheck.mjs';

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('block 和 error 都拦,warn 不拦', () => {
  assert.equal(refusesRun({ severity: 'block' }), true);
  assert.equal(refusesRun({ severity: 'error' }), true);
  assert.equal(refusesRun({ severity: 'warn' }), false);
  assert.equal(refusesRun({}), false);
  assert.equal(refusesRun(undefined), false, '形状缺失时不许当成拦 —— 那会拦掉一切');
});

test('两个消费点都读同一个判据,没有手写的 severity 比较留下来', async () => {
  const cli = await readFile(path.join(SKILL, 'nocode.mjs'), 'utf8');
  const uses = cli.split('findings.filter(refusesRun)').length - 1;
  assert.equal(uses, 2, `期望 payload-lint 和 derive 两处都读 refusesRun，实际 ${uses} 处`);

  // 手写比较不许再出现在 findings 上。`shaped.findings` 那一处是形状门，只有 block / warn
  // 两档（`payload-shape.mjs` 里没有 error），它有自己的分支，不在这条断言的范围里。
  for (const line of cli.split('\n')) {
    if (!line.includes('findings.filter')) continue;
    assert.doesNotMatch(
      line,
      /severity === '(block|error)'/u,
      `又抄回手写比较了：${line.trim()}`,
    );
  }
});

test('五道 error 门都还在,不是被顺手降成 warn 混过去的', async () => {
  const precheck = await readFile(path.join(SKILL, 'scripts/derive-precheck.mjs'), 'utf8');
  const count = precheck.split("severity: 'error'").length - 1;
  assert.ok(count >= 5, `error 门从 5 道掉到了 ${count} 道 —— 拦不住就该改判据,不是改档位`);
});
