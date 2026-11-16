import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { forgeFile, sharedFile } from './paths.mjs';

// 客户端画的状态列必须和服务端驱动的状态列是同一列。
//
// `stateFieldOf(entity, app)` 与编译器的 `inferredStateField` 已经是同一条判据：作者在契约
// 里点名的那一列（`set_state.field` / `action.statusField`）先于「带 transitions 的第一列」
// 这个形状推断。两侧都实现了，但可选的第二参此前只有测试在传——三处生产调用点仍然只交出
// 实体，于是同一份契约编译出的 plan 和投影给出两个不同的列。
//
// 这个文件钉的是**后果**，不是写法：断言的是「投影 / 命令可用性 / 静态门」三个读者在同一
// 形状上与编译后的 plan 给出同一个答案。任何一处调用改了形状、换了参数名、换成别的传递
// 途径都不影响这些断言——只要三个读者还和 plan 一致就绿，一旦谁又漂回实体单读就红。
const projection = async () =>
  import(pathToFileURL(await forgeFile('scripts', 'open-shell.mjs')));
const compiler = async () =>
  import(pathToFileURL(await sharedFile('scripts', 'domain-plan.mjs')));
const staticGate = async () =>
  import(pathToFileURL(await forgeFile('scripts', 'contract-defects.mjs')));

// 两条真机器，声明顺序与字母顺序相反：形状规则分不开的那种形状。
const zFlow = {
  name: 'zFlow', label: 'Z flow', type: 'status', options: ['Draft', 'Done'],
  transitions: [{ from: 'Draft', to: 'Done', label: 'Finish' }],
};
const aFlow = {
  name: 'aFlow', label: 'A flow', type: 'status', options: ['Open', 'Shut'],
  transitions: [{ from: 'Open', to: 'Shut', label: 'Shut' }],
};
const taxonomy = { name: 'category', label: 'Category', type: 'status', options: ['Sofa', 'Chair'] };
const title = { name: 'title', label: 'Title', type: 'text' };

const productApp = ({ fields, stateField = null, actions = [], workflows = [] }) => ({
  id: 'catalogue', name: 'Catalogue',
  entities: [{
    name: 'Product', label: 'Product', primaryField: 'title', fields,
    ...(stateField ? { stateField } : {}),
  }],
  actions, workflows, views: [],
  roles: { roles: { admin: { access: '*' } } },
});

// 一个工作流按 action 触发，步骤点名 `aFlow`。
const namingWorkflow = (field = 'aFlow', to = 'Shut') => ([{
  id: 'wf-shut', enabled: true,
  trigger: { type: 'action', entity: 'Product', actionId: 'shut' },
  steps: [{ type: 'set_state', field, to }],
}]);
const shutAction = [{ id: 'shut', label: 'Shut', entity: 'Product', type: 'custom' }];

// 每一种形状：契约里被点名的列、实体自己能定的列、以及作者显式声明的列。
const SHAPES = [
  {
    why: '两条机器，工作流点名第二条',
    app: productApp({ fields: [title, zFlow, aFlow], actions: shutAction, workflows: namingWorkflow() }),
  },
  {
    why: '两条机器，action 用 statusField 点名第二条',
    app: productApp({
      fields: [title, zFlow, aFlow],
      actions: [{ id: 'shut', label: 'Shut', entity: 'Product', type: 'update_status', statusField: 'aFlow', statusValue: 'Shut' }],
    }),
  },
  {
    why: '步骤自带 entity，不继承 trigger 的',
    app: productApp({
      fields: [title, zFlow, aFlow],
      workflows: [{
        id: 'wf-shut', enabled: true, trigger: { type: 'record_created', entity: 'Other' },
        steps: [{ type: 'set_state', entity: 'Product', field: 'aFlow', to: 'Shut' }],
      }],
    }),
  },
  // 保守面：下面这些形状实体自己就能定，答案必须和「不传 app」时一字不变。
  {
    why: '显式 stateField 压过点名',
    app: productApp({
      fields: [title, zFlow, aFlow], stateField: 'zFlow',
      actions: shutAction, workflows: namingWorkflow(),
    }),
    entityAlone: true,
  },
  {
    why: '显式 stateField，无 workflows',
    app: productApp({ fields: [title, zFlow, aFlow], stateField: 'aFlow' }),
    entityAlone: true,
  },
  {
    why: '无 workflows 无 actions，落回声明顺序',
    app: productApp({ fields: [title, zFlow, aFlow] }),
    entityAlone: true,
  },
  {
    why: '单状态机实体',
    app: productApp({ fields: [title, zFlow], actions: shutAction, workflows: namingWorkflow('zFlow', 'Done') }),
    entityAlone: true,
  },
  {
    why: '单状态机实体，无 workflows',
    app: productApp({ fields: [title, zFlow] }),
    entityAlone: true,
  },
  {
    why: '分类列先声明，生命周期列后声明',
    app: productApp({ fields: [title, taxonomy, zFlow] }),
    entityAlone: true,
  },
  {
    // `category` 是 `status` 型，本来就在候选里——点名它是作者在两条候选之间断连，两侧
    // 一致地听。这条不属于「实体自己能定」，所以只钉两侧同答，不钉与不传 app 时相同。
    why: '被点名的是同类型的分类列',
    app: productApp({
      fields: [title, taxonomy, zFlow], actions: shutAction,
      workflows: namingWorkflow('category', 'Sofa'),
    }),
  },
  {
    // 而一条既非状态类型、又不带 transitions 的列根本不在候选里：点名它造不出一条机器。
    why: '被点名的列不是状态列：点名只在候选之间断连，不会造出一条机器',
    app: productApp({
      fields: [title, { name: 'bucket', label: 'Bucket', type: 'select', options: ['A', 'B'] }, zFlow],
      actions: shutAction, workflows: namingWorkflow('bucket', 'A'),
    }),
    entityAlone: true,
  },
  {
    why: '被点名的是文本列',
    app: productApp({
      fields: [title, zFlow, aFlow], actions: shutAction, workflows: namingWorkflow('title', 'x'),
    }),
    entityAlone: true,
  },
  {
    why: '步骤不点名任何列',
    app: productApp({
      fields: [title, zFlow, aFlow], actions: shutAction,
      workflows: [{
        id: 'wf-bare', enabled: true, trigger: { type: 'action', entity: 'Product', actionId: 'shut' },
        steps: [{ type: 'set_state', to: 'Shut' }],
      }],
    }),
    entityAlone: true,
  },
  {
    why: '点名的是别的实体的列',
    app: productApp({
      fields: [title, zFlow, aFlow],
      workflows: [{
        id: 'wf-other', enabled: true, trigger: { type: 'action', entity: 'Other', actionId: 'other' },
        steps: [{ type: 'set_state', field: 'aFlow', to: 'Shut' }],
      }],
    }),
    entityAlone: true,
  },
  {
    why: '完全没有状态列',
    app: productApp({ fields: [title] }),
    entityAlone: true,
  },
];

test('投影里的 stateField 与编译后的 plan 是同一列', async () => {
  const { projectContract } = await projection();
  const { compileDomainPlan } = await compiler();
  for (const { why, app } of SHAPES) {
    const drawn = projectContract({ app }).entities[0].stateField ?? null;
    const driven = compileDomainPlan({ app }).entities[0].stateField ?? null;
    assert.equal(drawn, driven,
      `${why}：客户端画 ${drawn}，服务端驱动 ${driven}`);
  }
});

test('不点名的 set_state 步骤，命令可用性判在服务端会写的那一列上', async () => {
  // `stateEffects` 是客户端唯一的把门依据。步骤不点名时它必须填进服务端解析出的同一列，
  // 否则按钮拿着一条别的机器的边去判，服务端照旧 400。
  const { projectContract } = await projection();
  const { compileDomainPlan } = await compiler();
  // 一份工作流点名了 `aFlow`（所以契约把 `aFlow` 说成生命周期），另一份不点名。
  const app = productApp({
    fields: [title, zFlow, aFlow],
    actions: [
      { id: 'shut', label: 'Shut', entity: 'Product', type: 'custom' },
      { id: 'bare', label: 'Bare', entity: 'Product', type: 'custom' },
    ],
    workflows: [
      { id: 'wf-shut', enabled: true, trigger: { type: 'action', entity: 'Product', actionId: 'shut' },
        steps: [{ type: 'set_state', field: 'aFlow', to: 'Shut' }] },
      { id: 'wf-bare', enabled: true, trigger: { type: 'action', entity: 'Product', actionId: 'bare' },
        steps: [{ type: 'set_state', to: 'Shut' }] },
    ],
  });
  const driven = compileDomainPlan({ app }).entities[0].stateField;
  assert.equal(driven, 'aFlow', '前提：编译器读契约里的点名');
  const projected = projectContract({ app });
  const bare = projected.actions.find(action => action.id === 'bare');
  assert.deepEqual(bare.stateEffects, [{ field: driven, to: 'Shut' }],
    '不点名的效果要落在服务端会写的那一列');
  // 点名的那一条从来没漂过，一并钉住。
  assert.deepEqual(
    projected.actions.find(action => action.id === 'shut').stateEffects,
    [{ field: 'aFlow', to: 'Shut' }],
  );
});

test('静态门对着服务端会写的那一列判「有没有状态机」', async () => {
  // 不点名的步骤此前在门里解析成 `zFlow`——那一列没有 `Shut` 这条边，于是门报一个不存在的
  // 缺陷；而服务端要写的 `aFlow` 上 `Shut` 完全合法。一个照着错误列判的门比没有门更糟。
  const { unreachableCommandTargets } = await staticGate();
  const legal = productApp({
    fields: [title, zFlow, aFlow],
    actions: [{ id: 'bare', label: 'Bare', entity: 'Product', type: 'custom' }],
    workflows: [
      { id: 'wf-name', enabled: true, trigger: { type: 'action', entity: 'Product', actionId: 'name' },
        steps: [{ type: 'set_state', field: 'aFlow', to: 'Shut' }] },
      { id: 'wf-bare', enabled: true, trigger: { type: 'action', entity: 'Product', actionId: 'bare' },
        steps: [{ type: 'set_state', to: 'Shut' }] },
    ],
  });
  assert.deepEqual(unreachableCommandTargets({ app: legal }), [],
    '目标在服务端驱动的那一列上合法，不该报缺陷');

  // 反面：真的不可达时门仍然要说话，否则上面那条绿只是把门关掉了。
  const illegal = structuredClone(legal);
  illegal.workflows[1].steps = [{ type: 'set_state', to: 'Done' }];
  const problems = unreachableCommandTargets({ app: illegal });
  assert.equal(problems.length, 1, JSON.stringify(problems));
  assert.match(problems[0], /Product\.aFlow/u, '报的是服务端会写的那一列');
  assert.match(problems[0], /Done/u);
});

test('实体自己能定的形状上，答案与不传 app 时一字不变', async () => {
  // 保守面。`app` 是可选参数，加上它只允许改变实体单读答不出的那一个平局。
  const { stateFieldOf } = await import(
    pathToFileURL(await forgeFile('scripts', 'lib', 'contract-commands.mjs')));
  for (const { why, app, entityAlone } of SHAPES) {
    if (!entityAlone) continue;
    const entity = app.entities[0];
    assert.equal(stateFieldOf(entity, app), stateFieldOf(entity),
      `${why}：传 app 改变了实体自己就能定的答案`);
  }
});
