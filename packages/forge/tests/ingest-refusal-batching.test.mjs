import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { applyIngest, ingestRequest, planProblems } from '../scripts/ingest.mjs';

// 三次 `data --apply`，每次 0.1s，中间各隔五分半的模型时间。
//
// 一份三文件的附件配两实体契约，第一版映射漏了一个文件、漏了一列、状态没覆盖全 —— 这三件事
// 在同一时刻、从同一批文件上都是可判定的，但 `applyIngest` 一次只说一件：先「有文件既没映射
// 也没跳过」，改完再说「有列不在 fieldMap 里」，再改才轮到状态。批量报告本来就是为了消掉这种
// 逐条往返建的，文件账目这一道却留在了它前面。

const definition = {
  app: {
    name: '餐饮运营',
    entities: [
      {
        name: 'Staff',
        label: '员工',
        fields: [
          { name: 'status', label: '状态', type: 'status', options: [{ value: 'draft' }, { value: 'active' }, { value: 'inactive' }, { value: 'archived' }] },
          { name: 'staffName', label: '姓名', type: 'text' },
          { name: 'orderCount', label: '订单数', type: 'number' },
        ],
      },
      {
        name: 'DiningPeriod',
        label: '餐段',
        fields: [
          { name: 'status', label: '状态', type: 'status', options: [{ value: 'draft' }, { value: 'active' }, { value: 'inactive' }, { value: 'archived' }] },
          { name: 'periodName', label: '时段', type: 'text' },
        ],
      },
    ],
    views: [
      { id: 'staff', type: 'List', entity: 'Staff', label: '员工' },
      { id: 'periods', type: 'List', entity: 'DiningPeriod', label: '餐段' },
    ],
  },
};

async function stagedRoot() {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-ingest-batch-'));
  const app = path.join(root, 'generated-app');
  await mkdir(path.join(app, 'industry'), { recursive: true });
  await writeFile(path.join(app, 'industry/final-app-definition.json'), JSON.stringify(definition));
  const attachment = path.join(root, 'attachment');
  await mkdir(attachment, { recursive: true });
  await writeFile(path.join(attachment, 'staff.csv'),
    '姓名,订单数,状态\n张伟,12,draft\n李娜,8,active\n王强,15,inactive\n赵敏,3,archived\n');
  await writeFile(path.join(attachment, 'periods.csv'), '时段,状态\n午市,active\n晚市,active\n');
  await writeFile(path.join(attachment, '归档说明.csv'), '备注\n本目录为历史归档\n');
  const profile = await ingestRequest(app, attachment);
  assert.equal(profile.status, 'mapping-required');
  return { app, profile };
}

// 一版会被拒的映射：漏掉 `归档说明.csv`，漏掉 staff.csv 的 `状态` 列，餐段两行盖不住四个状态。
const firstDraft = {
  schemaVersion: 1,
  sources: [
    { path: 'staff.csv', entity: 'Staff', identityColumns: ['姓名'], fieldMap: { 姓名: 'staffName', 订单数: 'orderCount' } },
    { path: 'periods.csv', entity: 'DiningPeriod', identityColumns: ['时段'], fieldMap: { 时段: 'periodName', 状态: 'status' } },
  ],
};

test('一次拒绝里同时报出文件、列和状态，而不是分三轮', async () => {
  const { app } = await stagedRoot();
  await writeFile(path.join(app, 'industry/data-mapping.json'), JSON.stringify(firstDraft));
  const result = await applyIngest(app);
  assert.equal(result.status, 'blocked');
  assert.ok(Array.isArray(result.unmappedFiles), '没映射也没跳过的文件要在同一份报告里');
  assert.match(result.unmappedFiles.join(' '), /归档说明\.csv/u);
  assert.ok(Array.isArray(result.rows), '同一份报告要带上没进 fieldMap 的列');
  assert.match(result.rows.join(' '), /状态/u);
  assert.ok(Array.isArray(result.plan), '同一份报告要带上计划层面的问题');
  assert.match(result.detail, /the files it accounts for/u);
});

test('把这一份报告里的问题一次改完，导入就通过', async () => {
  const { app } = await stagedRoot();
  await writeFile(path.join(app, 'industry/data-mapping.json'), JSON.stringify({
    ...firstDraft,
    skip: ['归档说明.csv'],
    sources: [
      { path: 'staff.csv', entity: 'Staff', identityColumns: ['姓名'], fieldMap: { 姓名: 'staffName', 订单数: 'orderCount', 状态: 'status' } },
      {
        path: 'periods.csv',
        entity: 'DiningPeriod',
        identityColumns: ['时段'],
        // 两行盖不住四个状态，所以这一版把餐段整个跳过 —— 见上一条测试报出的那句话。
        fieldMap: { 时段: 'periodName', 状态: 'status' },
      },
    ],
  }));
  const result = await applyIngest(app);
  // 餐段仍然报，员工不再报：留下的是那一条真正需要业务决定的，不是三条排队的。
  assert.equal(result.status, 'blocked');
  assert.equal(result.unmappedFiles, undefined);
  assert.equal(result.rows, undefined);
  assert.equal(result.plan.length, 1);
  assert.match(result.plan[0], /^DiningPeriod: 2 imported row\(s\) cannot carry the 4 declared states/u);
});

// 「行数比状态数少」不是映射写错了，是算术。两个补救里没有一个能动它。
test('行不够装下声明的状态时，拒绝先说这件事', () => {
  const entry = {
    entity: 'DiningPeriod',
    identityField: 'periodName',
    stateField: 'status',
    expectedStates: ['draft', 'active', 'inactive', 'archived'],
  };
  const records = [
    { periodName: '午市', status: 'active' },
    { periodName: '晚市', status: 'active' },
  ];
  const [problem] = planProblems(entry, definition.app.entities[1], records);
  assert.match(problem, /2 imported row\(s\) cannot carry the 4 declared states/u);
  assert.match(problem, /forge extend/u, '唯一走得通的那条路要点名');
  assert.match(problem, /`forge fixtures` will not add the missing rows/u);
});

test('行数够时仍然给出映射层面的三条补救', () => {
  const entry = {
    entity: 'Staff',
    identityField: 'staffName',
    stateField: 'status',
    expectedStates: ['draft', 'active', 'inactive', 'archived'],
  };
  const records = ['张伟', '李娜', '王强', '赵敏'].map(staffName => ({ staffName, status: 'active' }));
  const [problem] = planProblems(entry, definition.app.entities[0], records);
  assert.match(problem, /carry no status of draft, inactive, archived/u);
  assert.match(problem, /valueMap/u);
  assert.match(problem, /constants/u);
  // 两个分支都要说清楚 `fixtures` 不会替它补 —— 剖析报告里的规则 6 曾经承诺过它会。
  assert.match(problem, /`forge fixtures` will not add them afterwards/u);
});

test('剖析报告不再承诺 `fixtures` 会补上导入没覆盖的状态', async () => {
  const { profile } = await stagedRoot();
  const rules = profile.rules.join('\n');
  assert.doesNotMatch(rules, /Import first, then `forge fixtures` for what the data does not/u);
  assert.match(rules, /must carry every state the contract declares/u);
  assert.match(rules, /for the entities no source maps at all/u);
});
