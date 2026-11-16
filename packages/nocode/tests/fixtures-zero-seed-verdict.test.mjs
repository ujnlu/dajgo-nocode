// 一行都没播进去的播种器，不许答 ok。
//
// 实测记录（frappe-light-c-only-02，findings「Note on attribution」第一条）：
// `nocode fixtures --apply` 返回 **`status: "ok"`**，而它交出去的
// `industry/fixture-plan.json` 里 `Account`/`PlannedBill`/`ReminderBill`/`Transaction`
// 四个实体全是 `mode: "empty-state"`、`records: []`，九条关系一条都没有 `coverage`，
// `unresolved` 里九行「has no coverage (one side generated no records)」。
// 产物那边看到的是 `/transactions` 说「还没有交易」、日历一个格子都没有账单。
// 一趟把零行读成通过的播种，和 `smoke` 那趟 `declared: 0` 报绿是同一种病
// —— 见 `smoke.mjs` 的 `zeroCoverageVerdict`，这里复用它的形状。
//
// 和那一条一样，这里钉的是两件事，第二件正是不许连坐的：
//
//   1. 计划声明了该有记录（实体不是 `empty-state`），却一行都没播出来；
//      或者一个**已经播出记录**的实体，它的关系列指着一个空实体 —— 那些行带着一个
//      永远填不上的外键，是契约形状的失败，不是干净的产物。
//   2. 真的不需要初始数据的实体照旧不判失败。回执类、严格私有类、被播种治理规则
//      正当挡住的（`modeRequired: 'empty-state'`），零行是它的真相；它自己那条
//      出边没有源行可链，也是同一个真相往外传，不是丢了东西。
//      实测对照：complex-saas-01 十五个实体里 `StaffAccount` 一个空、十八条关系里
//      `StaffAccount -> Provider` 一条零覆盖，那份必须继续读 `ok`。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { seedCoverage, zeroSeedVerdict } from '../scripts/fixtures.mjs';

// 病的那份：四个实体全 `empty-state`，九条关系全无覆盖。
const TOC_BUDGET = {
  entities: [
    { entity: 'Category', mode: 'initial-data', records: [{}, {}, {}, {}, {}, {}] },
    { entity: 'Account', mode: 'empty-state', records: [] },
    { entity: 'Liability', mode: 'initial-data', records: [{}, {}, {}, {}, {}, {}] },
    { entity: 'IncomeSource', mode: 'initial-data', records: [{}, {}, {}, {}, {}, {}] },
    { entity: 'PlannedBill', mode: 'empty-state', records: [] },
    { entity: 'ReminderBill', mode: 'empty-state', records: [] },
    { entity: 'Transaction', mode: 'empty-state', records: [] },
    { entity: 'AlertRecord', mode: 'initial-data', records: [{}, {}, {}, {}, {}, {}] },
    { entity: 'AppSetting', mode: 'initial-data', records: Array.from({ length: 12 }, () => ({})) },
  ],
  relationships: [
    // 已播实体指着空实体：这些行带着填不上的外键 —— 这是要报的那一半。
    { sourceEntity: 'IncomeSource', targetEntity: 'Account', coverage: [] },
    { sourceEntity: 'AlertRecord', targetEntity: 'PlannedBill', coverage: [] },
    // 空实体自己的出边：源侧没有行可链，是同一个空往外传。
    { sourceEntity: 'PlannedBill', targetEntity: 'Category', coverage: [] },
    { sourceEntity: 'PlannedBill', targetEntity: 'Account', coverage: [] },
    { sourceEntity: 'PlannedBill', targetEntity: 'Liability', coverage: [] },
    { sourceEntity: 'ReminderBill', targetEntity: 'PlannedBill', coverage: [] },
    { sourceEntity: 'Transaction', targetEntity: 'Category', coverage: [] },
    { sourceEntity: 'Transaction', targetEntity: 'Account', coverage: [] },
    { sourceEntity: 'Transaction', targetEntity: 'PlannedBill', coverage: [] },
  ],
};

// 好的那份：一个实体正当为空，它自己那条出边零覆盖，别的十七条都好。
const SAAS_LAB = {
  entities: [
    { entity: 'Patient', mode: 'initial-data', records: Array.from({ length: 12 }, () => ({})) },
    { entity: 'Provider', mode: 'initial-data', records: [{}, {}, {}] },
    { entity: 'OrderedTest', mode: 'initial-data', records: Array.from({ length: 12 }, () => ({})) },
    { entity: 'StaffAccount', mode: 'empty-state', records: [] },
  ],
  relationships: [
    { sourceEntity: 'OrderedTest', targetEntity: 'Patient', coverage: [{ sourceRecordId: 'a', targetRecordId: 'b' }] },
    { sourceEntity: 'OrderedTest', targetEntity: 'Provider', coverage: [{ sourceRecordId: 'a', targetRecordId: 'b' }] },
    { sourceEntity: 'StaffAccount', targetEntity: 'Provider', coverage: [] },
  ],
};

test('计划声明了该有记录而一行都没播进去 —— 不许答 ok', () => {
  const coverage = seedCoverage(TOC_BUDGET.entities, TOC_BUDGET.relationships);
  assert.equal(coverage.declared, 9, '九个实体都在计划里');
  assert.equal(coverage.seeded, 5, '真的播出记录的只有五个');
  assert.equal(coverage.emptied, 4, '四个实体一行都没有');
  assert.equal(coverage.relationships, 9);
  assert.equal(coverage.linked, 0, '九条关系一条都没链上');
  // 判据读的是「已播的行指着空实体」这件事，不是任何一个业务词。
  const verdict = zeroSeedVerdict(coverage);
  assert.equal(verdict?.finding, 'seed-coverage-zero');
  assert.equal(verdict.status, 'fail');
  // 理由里要指名那两条「已播实体指着空实体」的边，读的人不必自己去 diff 两份数字。
  assert.match(verdict.why, /IncomeSource/u);
  assert.match(verdict.why, /AlertRecord/u);
});

test('正当为空的实体不判失败 —— 它自己那条出边也不算丢东西', () => {
  const coverage = seedCoverage(SAAS_LAB.entities, SAAS_LAB.relationships);
  assert.equal(coverage.emptied, 1, 'StaffAccount 一个空');
  assert.equal(coverage.linked, 2, '十八条里那条零覆盖是空实体自己的出边');
  assert.equal(
    zeroSeedVerdict(coverage), null,
    '一个回执类实体为空、它自己的出边没源行可链，是这份产物的真相而不是缺陷',
  );
});

test('全空的产物也不判失败 —— 一个实体都不该有初始数据是合法的', () => {
  // 一份全是提交回执的产物：没有任何实体声明要初始数据，零行是它的全部真相。
  const entities = [
    { entity: 'Submission', mode: 'empty-state', records: [] },
    { entity: 'Receipt', mode: 'empty-state', records: [] },
  ];
  const coverage = seedCoverage(entities, [
    { sourceEntity: 'Receipt', targetEntity: 'Submission', coverage: [] },
  ]);
  assert.equal(coverage.seeded, 0);
  assert.equal(zeroSeedVerdict(coverage), null, '没有一个实体本该有记录，就没有可报的缺失');
});

test('播种正常的产物照旧读 ok', () => {
  const entities = [
    { entity: 'MemorialDeceased', mode: 'initial-data', records: [{}, {}, {}, {}, {}, {}] },
    { entity: 'MemorialPhoto', mode: 'initial-data', records: [{}, {}, {}] },
  ];
  const coverage = seedCoverage(entities, [
    { sourceEntity: 'MemorialPhoto', targetEntity: 'MemorialDeceased', coverage: [{ sourceRecordId: 'a', targetRecordId: 'b' }] },
  ]);
  assert.equal(coverage.emptied, 0);
  assert.equal(zeroSeedVerdict(coverage), null);
});

test('一个声明了 initial-data 的实体播出零行 —— 计划自己没兑现，要报', () => {
  // `empty-state` 是治理规则挡的，`initial-data` 播出零行是计划没兑现自己那句话。
  const entities = [
    { entity: 'Device', mode: 'initial-data', records: [{}, {}, {}] },
    { entity: 'RepairOrder', mode: 'initial-data', records: [] },
  ];
  const coverage = seedCoverage(entities, []);
  assert.equal(coverage.unfulfilled.length, 1);
  const verdict = zeroSeedVerdict(coverage);
  assert.equal(verdict?.finding, 'seed-coverage-zero');
  assert.match(verdict.why, /RepairOrder/u, '要指名那个说了该有记录却没播出来的实体');
});

// 接线：判据导出了却没人调用，是这个仓库已经付过学费的假修复形状。
test('零播种的判据真的接在 fixtures --apply 的结论上', async () => {
  const source = await readFile(new URL('../scripts/fixtures.mjs', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('export async function fixtures('));
  assert.match(body, /zeroSeedVerdict/u, '判据要被真的调用，不能只导出');
  assert.match(body, /seedCoverage/u, '覆盖要在结论算出来之前先算好');
});
