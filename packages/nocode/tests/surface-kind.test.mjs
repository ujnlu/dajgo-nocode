// A page the request asked for by name, against the page the product shipped.
//
// 「大部分页面只是通用增删改查列表，缺少真正的：教练仪表盘与新内容提醒、客户详情工作台…」
// — an acceptance review of a delivered fitness console whose 13 views were all
// `EntityList`, and whose `requirement-coverage.json` marked all 90 requirements
// `accepted`. Four of them name 仪表板 out loud and each one bound to `view:client-list`,
// so coverage was satisfied by a table of clients and every gate was green.
//
// Binding to *a* view is what coverage checks. Binding to a view of the *kind the sentence
// names* is what nobody checked, and it needs no inference to check: the requirement text
// says `仪表盘`.
//
// What is deliberately not here is the other repair, because it was measured and it does not
// work. Choosing a view kind from the entity's own field shape, scored against the 416 packs'
// authored types: a state field predicts `Board` at 13% precision (2,952 entities have one,
// 392 views are boards), an image field predicts `Gallery` at 0%, two date fields predict
// `Calendar` at 6%. The kind is not derivable from the schema, which is the same answer
// `entityPresentation` got, and this file exists because the *request* answers it instead.

import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { surfaceKindGate, surfaceKindsNamed } from '../scripts/surface-kind.mjs';
import { scratchDir } from './paths.mjs';

async function root({ views, requirements }) {
  const dir = await scratchDir('surface-kind-');
  await mkdir(path.join(dir, 'industry'), { recursive: true });
  await writeFile(path.join(dir, 'industry/final-app-definition.json'), JSON.stringify({
    app: { entities: [{ name: 'Client', label: '客户', fields: [] }], views },
  }));
  await writeFile(path.join(dir, 'industry/requirement-coverage.json'),
    JSON.stringify({ requirements }));
  return dir;
}

test('the words a request uses for a surface name the kind, and ordinary prose does not', () => {
  assert.deepEqual(surfaceKindsNamed('**教练仪表板**：支持搜索、筛选、创建'), ['Dashboard']);
  assert.deepEqual(surfaceKindsNamed('以看板方式拖拽处理工单'), ['Board']);
  assert.deepEqual(surfaceKindsNamed('Show a Kanban of open tickets'), ['Board']);
  // 「数据看板」是仪表盘。这三句来自那份 PRD：门判它们要 Board、绑定的是 Dashboard，于是那次
  // 运行把两个正确的 Dashboard 改成了 KanbanBoard，首页变成六列入住流程看板。
  assert.deepEqual(surfaceKindsNamed('数据看板：后台首页直观发现数据面板'), ['Dashboard']);
  assert.deepEqual(surfaceKindsNamed('智慧数据看板系统，集成智能报警数据看板'), ['Dashboard']);
  assert.deepEqual(surfaceKindsNamed('采购金额指标大屏'), ['Dashboard']);
  // 一句里两种都点名，两条都点亮——豁免的是片段，不是整句。
  assert.deepEqual(surfaceKindsNamed('数据看板下方挂一个任务看板'), ['Dashboard', 'Board']);
  for (const line of [
    '客户信息包含姓名、年龄、初始体重、身高、目标',
    '管理员可以创建、编辑、删除服务项目',
    '按日期筛选预约记录',           // 「日期」不是「日历视图」
  ]) {
    assert.deepEqual(surfaceKindsNamed(line), [], `误报：「${line}」`);
  }
});

test('a request that names a surface the product never builds fails', () => {
  // The fitness console, reduced: four requirements naming 仪表板, every view a list.
  const requirements = [
    { text: '**教练仪表板**：支持搜索、筛选、创建、编辑和激活/停用客户', contractKeys: ['view:client-list', 'entity:Client'] },
    { text: '教练仪表板显示客户上传的新内容提示器', contractKeys: ['view:client-list'] },
  ];
  return root({ views: [{ id: 'client-list', type: 'EntityList', entity: 'Client' }], requirements })
    .then(surfaceKindGate)
    .then(gate => {
      assert.equal(gate.status, 'fail');
      assert.match(gate.detail, /兑现 0 处/u);
      // The finding has to say what the requirement asked for *and* what it got, because
      // "not covered" is exactly the thing coverage already said was covered.
      assert.ok(gate.problems.some(line => /要 Dashboard，绑定的视图是 List/u.test(line)));
      // The way out has to be a command this CLI can type: forge is vendored here, not on
      // PATH — see tests/typeable-commands.test.mjs.
      assert.match(gate.next, /`nocode extend/u);
    });
});

test('a product that builds most of what it was asked for is reported, not refused', () => {
  // The 宴请酒店 PRD: 16 named, 13 honoured, and the three it misses are real. Refusing that
  // product over them would refuse the one in the corpus that does build dashboards.
  const requirements = [
    { text: '经营仪表盘：今日订单与桌台占用', contractKeys: ['view:ops-dashboard'] },
    { text: '订餐工作台：按日期与餐段调度桌台（日历视图）', contractKeys: ['view:order-list'] },
  ];
  return root({
    views: [
      { id: 'ops-dashboard', type: 'Dashboard', entity: 'Client' },
      { id: 'order-list', type: 'EntityList', entity: 'Client' },
    ],
    requirements,
  }).then(surfaceKindGate).then(gate => {
    assert.equal(gate.status, 'pass');
    assert.match(gate.detail, /1 处没兑现/u);
    assert.ok(gate.problems.some(line => /要 Calendar/u.test(line)));
  });
});

test('a request that names no surface says nothing at all', () => root({
  views: [{ id: 'client-list', type: 'EntityList', entity: 'Client' }],
  requirements: [{ text: '客户信息包含姓名、年龄、联系方式', contractKeys: ['view:client-list'] }],
}).then(surfaceKindGate).then(gate => {
  assert.equal(gate.status, 'pass');
  assert.match(gate.detail, /没有点名/u);
}));


test('a kind the product ships answers the requirement, whoever it is bound to', () => {
  // The derived HR run. Four requirements name a Kanban; every one of them is bound to
  // `jobapplication-list`, because `contractKeys` were written by the extractor at scaffold
  // time and `nocode extend` — the repair this gate's own `next` prescribes — adds a View to
  // the contract and to no requirement's key list. The render came back
  // `{List:12, Board:1, Dashboard:1}` and the gate still read 「一处都没有」.
  const requirements = [
    { text: '招聘看板（按 Pipeline 阶段的 Kanban）、招聘漏斗报表', contractKeys: ['view:jobapplication-list'] },
    { text: 'JobApplication（Pipeline）：Screening → Hired（Select 字段 + Kanban）', contractKeys: ['view:joboffer-list'] },
  ];
  return root({
    views: [
      { id: 'jobapplication-list', type: 'EntityList', entity: 'Client' },
      { id: 'joboffer-list', type: 'EntityList', entity: 'Client' },
      { id: 'recruiting-pipeline', type: 'KanbanBoard', entity: 'Client' },
    ],
    requirements,
  }).then(surfaceKindGate).then(gate => {
    assert.equal(gate.status, 'pass', '产物里有 Board,这道门就没有话说');
    assert.match(gate.detail, /兑现 2 处/u);
  });
});

test('…and a kind nothing in the product answers still fails', () => {
  // The relaxation above is the coarse question, not an amnesty: shipping a Board does not
  // answer a request for a Calendar, and a product whose views are all lists answers neither.
  const requirements = [
    { text: '按日期与餐段调度桌台（日历视图）', contractKeys: ['view:order-list'] },
  ];
  return root({
    views: [
      { id: 'order-list', type: 'EntityList', entity: 'Client' },
      { id: 'ops-board', type: 'KanbanBoard', entity: 'Client' },
    ],
    requirements,
  }).then(surfaceKindGate).then(gate => {
    assert.equal(gate.status, 'fail');
    assert.ok(gate.problems.some(line => /要 Calendar/u.test(line)));
  });
});
