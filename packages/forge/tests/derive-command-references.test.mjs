// 一条被声明、被画出、被授权、按下去返回 200 而什么都没做的命令。
//
// `normalizeContractEntries` 把每条 action / workflow / query 自己的 `id` 过一遍
// `asciiSlug`，但指向它们的**引用**一个都不过：action 用 `workflowId` 指 workflow，
// `record_command` 型 workflow 用 `trigger.actionId` 指 action。所以一份三处都写
// `review_incident` 的载荷——完全自洽的写法，也正是 `forge derive --help` 的 commands 段
// 自己印出来的形状——编译出来是 `actions[0].id = "review-incident"` 指着
// `workflowId: "review_incident_flow"`，workflow 又触发在 `actionId: "review_incident"` 上。
// 两边都落空。
//
// 代价不是拒绝，是**静默 200**。`verify` 的 `contract-defects` 门确实抓得到
// （「4 declared command(s) have nothing the server executes」），但那是在 scaffold、
// install、verify 之后——实测一趟散文 PRD 的运行：4 条命令、4 条缺陷、1 次编辑、1 次
// `redomain`。同一个缺陷类 `assertQueryReferences` 已经为 `view.query` 修过一次，
// 这两处是当时漏下的。
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { deriveDomain } from '../scripts/derive-domain.mjs';
import { assertCommandReferences } from '../scripts/lib/contract-commands.mjs';

const root = () => mkdtemp(path.join(tmpdir(), 'forge-command-refs-'));

async function withBrief(appRoot) {
  await mkdir(path.join(appRoot, 'forge'), { recursive: true });
  await writeFile(
    path.join(appRoot, 'forge/brief.json'),
    JSON.stringify({ domain: { generationLocale: { locale: 'zh-CN', currency: 'CNY' } } }),
  );
}

const payload = () => ({
  name: '事件上报',
  entities: [
    {
      name: 'Incident',
      label: '事件',
      primaryField: 'reference',
      stateField: 'status',
      fields: [
        { name: 'reference', label: '参考编号', type: 'text', required: true },
        {
          name: 'status',
          label: '事件状态',
          type: 'status',
          options: [{ value: '新报告' }, { value: '审查中' }],
          transitions: [{ from: '新报告', to: '审查中' }],
        },
      ],
    },
  ],
  actions: [
    { id: 'review_incident', label: '审查并分类', entity: 'Incident', type: 'run_workflow', workflowId: 'review_incident_flow' },
  ],
  workflows: [
    {
      id: 'review_incident_flow',
      label: '审查并分类',
      enabled: true,
      trigger: { type: 'record_command', entity: 'Incident', actionId: 'review_incident', label: '审查并分类' },
      steps: [{ id: 'review_set', type: 'set_state', field: 'status', to: '审查中' }],
    },
  ],
});

test('snake_case 写的命令引用跟着 id 一起被解析，而不是留在原地落空', async () => {
  const appRoot = await root();
  await withBrief(appRoot);
  const authored = await deriveDomain(appRoot, payload(), { prompt: '事件上报系统，安全官员审查并分类事件' });
  // 判据取 derive 真正写到盘上的那份合同，不取它的返回值：静默 200 的成因就在这个文件里，
  // 一条读不到文件就算过的断言，测的是「没读到」而不是「对上了」。
  const definition = JSON.parse(
    await readFile(path.join(authored.packDir, 'app-definition.json'), 'utf8'),
  );
  const app = definition.app ?? definition;
  assert.equal(app.actions[0].id, 'review-incident');
  assert.equal(app.actions[0].workflowId, app.workflows[0].id);
  assert.equal(app.workflows[0].trigger.actionId, app.actions[0].id);
});

test('引用被就地重写，两端都对得上', () => {
  const actions = [{ id: 'review-incident', workflowId: 'review_incident_flow' }];
  const workflows = [{ id: 'review-incident-flow', trigger: { type: 'record_command', actionId: 'review_incident' } }];
  assertCommandReferences(actions, workflows);
  assert.equal(actions[0].workflowId, 'review-incident-flow');
  assert.equal(workflows[0].trigger.actionId, 'review-incident');
});

test('指向根本不存在的东西仍然被拒绝，并说出后果', () => {
  assert.throws(
    () => assertCommandReferences([{ id: 'a', workflowId: 'nope' }], [{ id: 'b' }]),
    /DERIVE_INVALID: action a runs workflow "nope".*answers 200 without changing anything/su,
  );
  assert.throws(
    () => assertCommandReferences(
      [{ id: 'a' }],
      [{ id: 'b', trigger: { type: 'record_command', actionId: 'nope' } }],
    ),
    /DERIVE_INVALID: workflow b triggers on action "nope"/u,
  );
});

test('没有引用的命令不受影响', () => {
  const workflows = [{ id: 'nightly', trigger: { type: 'record_created', entity: 'Incident', phase: 'after_save' } }];
  assertCommandReferences([{ id: 'a', type: 'create_record' }], workflows);
  assert.equal(workflows[0].trigger.actionId, undefined);
  assertCommandReferences(undefined, undefined);
});

// --- 先验不得把控件从声明了它们的视图上拿走 -------------------------------------------

// 一个先验**真的会**改写形态的实体：状态机 + 日期 + 视频 + 长文本，`industryViewPriors`
// 对它答 `ChartView`。上面那个两字段的 `Incident` 先验答不上来，两臂都是 `EntityList`——
// 一条在两臂上结果相同的断言证明不了任何事，所以这里换一个真会分叉的形状。
const CHARTABLE = {
  name: 'Incident',
  label: '事件',
  primaryField: 'reference',
  stateField: 'status',
  fields: [
    { name: 'reference', label: '参考编号', type: 'text', required: true },
    { name: 'kind', label: '类型', type: 'text' },
    { label: '设施内位置', type: 'text' },
    { label: '自动日期时间', type: 'datetime' },
    { name: 'description', label: '描述', type: 'longText' },
    { name: 'severity', label: '严重程度', type: 'text' },
    { label: '视频', type: 'video' },
    { label: '文档', type: 'text' },
    { name: 'resolution', label: '解决摘要', type: 'longText' },
    { name: 'rejectReason', label: '拒绝原因', type: 'longText' },
    {
      name: 'status',
      label: '事件状态',
      type: 'status',
      options: [{ value: '新报告' }, { value: '审查中' }, { value: '已关闭' }],
      transitions: [{ from: '新报告', to: '审查中' }, { from: '审查中', to: '已关闭' }],
    },
  ],
};

const withView = view => ({
  name: '事件上报',
  entities: [CHARTABLE],
  views: [{ id: 'incident-list', title: '事件管理', entity: 'Incident', ...view }],
  navigation: [{ label: '事件管理', view: 'incident-list' }],
});

const deriveWith = async view => {
  const appRoot = await root();
  await withBrief(appRoot);
  return deriveDomain(appRoot, withView(view), { prompt: '事件上报系统，安全官员审查并分类事件' });
};

test('没有声明动作的视图按先验走 —— 这一臂证明先验确实在动', async () => {
  // 这条断言同时是下一条的前提：两臂结果相同的对比证明不了任何事，所以这里钉住「先验会
  // 把它换成一个画不出控件的形态」。语料若变到这条不再成立，本文件先在这里红，而不是让
  // 下一条静默变成空断言。
  const authored = await deriveWith({});
  assert.match(authored.defaults.viewTypes, /incident-list=ChartView/u);
});

test('行业先验不会把一个声明了增删改的列表换成画不出控件的形态', async () => {
  // 先验只在实体供得起更丰富的形态时才被采纳，这挡住了「空画廊」，但供得起一张图表并不
  // 说明这个页面就是维护记录的地方。实测：一份声明了 `actions: [create, update, delete]`
  // 且把 `type` 留给先验的载荷拿到了 `ChartView`，三个动词原样留在上面——
  // `capabilities.undrawable` ×3，而那个实体唯一的页面上没有任何新增入口。
  const authored = await deriveWith({ actions: ['create', 'update', 'delete'] });
  assert.match(authored.defaults.viewTypes, /incident-list=EntityList/u);
  // 并且说出为什么，否则这条记账读起来像先验没匹配上。
  assert.match(authored.defaults.viewTypes, /prior ChartView draws no commands/u);
});

test('作者写死的形态仍然压过一切，包括这条规则', async () => {
  // `type` 是显式意图。声明了 `ChartView` 又声明了 `create` 是作者自己的矛盾，
  // `capabilities.undrawable` 会报它——这条规则只管先验，不替作者改主意。
  const authored = await deriveWith({ type: 'ChartView', actions: ['create'] });
  assert.doesNotMatch(authored.defaults.viewTypes ?? '', /incident-list=/u);
});
