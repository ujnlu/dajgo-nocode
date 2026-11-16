import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

// 两道边界探针（未登录读、角色伪造）是**刻意**不受预算约束的 —— 源码注释写着理由：它们是这一
// 关唯一的 `blocker` 级问题，把预算花在四条更新流上再跳过边界检查，等于答了便宜的问题、留下贵
// 的那个。但「不受预算检查约束」和「不占预算的表」是两件事：探针原本走的是同一个时钟，于是一次
// 探针慢的运行会在流程循环开始之前就把整份额度花光，然后报 `blocked` / `flow-coverage-zero` ——
// 读起来像产品坏了，而坏的是节奏。
//
// 实测一台四角色、带凭据门的事件管理台：两道探针连续两次跑了 136s 和 162s，20 条声明流程一条
// 没跑；同一份构建把预算放宽后 5/5 全过。两次运行里两道探针**都是 pass**。
const source = await readFile(new URL('../scripts/smoke.mjs', import.meta.url), 'utf8');

test('the flow budget is measured from after the boundary probes, not from the run', () => {
  // 钉的是机制而不是相邻：时钟必须在循环之前重置，且这中间不许再花时间。原先的写法要求两行
  // 紧挨着，于是中间插一行同步记账就红了——而那一行既不推迟循环也不动时钟。改成读顺序 +
  // 读那一段里有没有 `await`：后者才是「探针的耗时不算进流程预算」真正依赖的东西。
  const reset = source.indexOf('flowClockFrom = process.hrtime.bigint();');
  const loop = source.indexOf('for (const flow of flows) {');
  assert.ok(reset > 0 && loop > reset, '流程循环开始前必须重置流程时钟');
  const between = source.slice(reset, loop);
  assert.doesNotMatch(between, /\bawait\b/u, '时钟重置与循环之间不许有等待，否则那段耗时又回到了流程预算里');
  assert.match(source, /if \(flowElapsed\(\) > budgetMs\)/u, '预算检查读的是流程时钟');
  // 而整轮耗时照旧上报，慢的那一段不能因此消失。
  assert.match(source, /ranMs: Math\.round\(elapsed\(\)\)/u, 'ranMs 仍报整轮，慢探针必须还看得见');
});

// 探针本身仍然在预算检查之外 —— 这条修复收窄的是时钟，不是把探针也放进循环里。
test('the boundary probes still run before any budget check', () => {
  const probeAt = source.indexOf('runSignedOutProbe');
  const loopAt = source.indexOf('for (const flow of flows) {');
  assert.ok(probeAt > 0 && loopAt > probeAt, '两道探针必须仍排在流程循环之前');
});

// 一趟 smoke 的价格要能被拆开读，否则「smoke 太慢」这句话没有下一步。
//
// 报告里原先只有 `ranMs` 一个总数。实测一份 49 实体的养老院产物 `ranMs=276771`，而流程预算是
// 90s——剩下那 187s 属于门、属于回放、还是属于收尾，报告没说。砍流程、砍门、砍回放是三件代价
// 和后果都不同的事：砍流程丢的是动词覆盖，砍门丢的是 D0，砍回放丢的是数据还原。凭进度行的
// 时间戳去猜那个比例不成立——同一份构建连着两趟，第二趟因为缓存热，120s 走到的位置比第一趟
// 180s 还远。
test('报告把一趟的耗时拆成门 / 流程 / 回放三段', () => {
  assert.match(source, /const phases = \{ door: null, flows: null, restore: null \}/u,
    '三段账本要在函数作用域里，末尾才读得到');
  assert.match(source, /phases\.door = Math\.round\(elapsed\(\)\)/u,
    '门那一段从整轮起点算到流程钟起点：浏览器 + 两道探针 + 提前落盘的回执');
  assert.match(source, /phases\.flows = Math\.round\(flowElapsed\(\)\)/u,
    '流程那一段读的是流程钟，也就是 budgetMs 约束的同一个数');
  assert.match(source, /phases\.restore = Math\.round\(Number\(process\.hrtime\.bigint\(\) - restoreFrom\)/u,
    '回放那一段单独计时——它整份计划全量重放，是三段里唯一与实体数成正比的');
  assert.match(source, /ranMs: Math\.round\(elapsed\(\)\),\s*\n\s*phases,/u,
    '三段跟着 ranMs 一起进报告，读者才比得出差额');
});
