import assert from 'node:assert/strict';
import test from 'node:test';

import { clampSmokeBudget } from '../scripts/smoke.mjs';

// 实测:一次 `--max 40 --budget 1500000` 在第 30 分钟被外层杀掉,`.manus/` 里没有任何 smoke
// 产物 —— 收据只在 `browser.close()` 之后一次性落盘,所以被杀的一轮留下的不是「跑了一半」,
// 是零。同一份产物改成 24 条跑完只花 9m35s。封顶不是性能上限,是不许把一次调用赌光。
test('要 25 分钟的预算被封到 10 分钟,并说明理由', () => {
  const { budgetMs, clamped } = clampSmokeBudget(1_500_000);
  assert.equal(budgetMs, 300_000);
  assert.equal(clamped.asked, 1500);
  assert.equal(clamped.used, 300);
  // 两句都要在:被杀会丢光,以及加流程买不到授权/invariant 那几张回执。
  assert.match(clamped.why, /killed at 30\s*minutes with zero receipts/u);
  assert.match(clamped.why, /run once, from the ledger/u);
});

test('封顶之内的预算原样通过,不产生说明', () => {
  assert.deepEqual(clampSmokeBudget(90_000), { budgetMs: 90_000, clamped: null });
  assert.deepEqual(clampSmokeBudget(300_000), { budgetMs: 300_000, clamped: null });
});

test('显式说过一声就放行 —— 记的是决定,不是把闸门调哑', () => {
  const { budgetMs, clamped } = clampSmokeBudget(1_500_000, { allowLongRun: true });
  assert.equal(budgetMs, 1_500_000);
  assert.equal(clamped, null);
});

test('预算不是数时回到默认,不炸也不无限跑', () => {
  assert.deepEqual(clampSmokeBudget(undefined), { budgetMs: 90_000, clamped: null });
  assert.deepEqual(clampSmokeBudget(Number.NaN), { budgetMs: 90_000, clamped: null });
});
