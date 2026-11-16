import assert from 'node:assert/strict';
import test from 'node:test';

// `_actions` —— 服务端逐行盖的「这一行还能跑哪些命令」—— 从不读生命周期的**顺序**。
//
// `actionOfferable` 判两件事:记录是不是已经关闭,以及审批策略会不会拒。它不判目标状态从这
// 一行现在站的地方走不走得到,而这正是一条审批链的全部内容。一份行政合同产品的验收把它记成
// blocker:「在'业务确认'状态直接点击'财务操作完成';结果:POST 返回 200 且节点推进到'财务
// 操作',绕过业务确认」。
//
// 判的是这条规则本身,不是 `actionOfferable`:后者住在 `repository.ts` 里,那个文件 import
// drizzle,测试运行器加载不了。这个函数被抽出来的理由就是这个。
import { loadDomainModules } from '../../../tests/domain-modules.mjs';

const CHAIN = {
  id: 'contract-node', entity: 'Contract', field: 'node',
  states: [{ value: '已提交' }, { value: '业务确认' }, { value: '财务操作' }, { value: '已归档' }],
  transitions: [
    { from: ['已提交'], to: '业务确认', label: '业务确认完成' },
    { from: ['业务确认'], to: '财务操作', label: '财务操作完成' },
    { from: ['财务操作'], to: '已归档', label: '归档' },
  ],
};
const action = (id, to) => ({
  id, entity: 'Contract', workflows: [`wf-${id}`],
  definition: { type: 'run_workflow', workflowId: `wf-${id}` },
});
const workflow = (id, steps) => ({ id: `wf-${id}`, trigger: { type: 'manual' }, definition: {}, steps });
const PLAN = {
  entities: [{ name: 'Contract', label: '合同', primaryField: 'title', stateField: 'node', fields: [] }],
  stateMachines: [CHAIN],
  actions: [action('finish-business'), action('finish-finance'), action('archive'), action('export')],
  workflows: [
    workflow('finish-business', [{ type: 'set_state', field: 'node', to: '业务确认' }]),
    workflow('finish-finance', [{ type: 'set_state', field: 'node', to: '财务操作' }]),
    workflow('archive', [{ type: 'set_state', field: 'node', to: '已归档' }]),
    workflow('export', [{ type: 'update_record', values: { exported: true } }]),
  ],
};

const { 'state-move-authority': authority } = await loadDomainModules(['state-move-authority']);
const reachable = (actionId, node, plan = PLAN) => authority.actionStateMovesReachable(
  plan, 'Contract', actionId, { node },
  field => plan.stateMachines.find(
    machine => machine.entity === 'Contract' && (typeof field === 'string' ? machine.field === field : true),
  ) ?? null,
);

test('审批链的下一步可达,后面的节点不可达', () => {
  assert.equal(reachable('finish-finance', '业务确认'), true);
  assert.equal(reachable('archive', '业务确认'), false, '归档要跨过财务操作');
  assert.equal(reachable('finish-business', '业务确认'), false, '这是它已经在的状态');
  assert.equal(reachable('finish-business', '已提交'), true);
});

test('不动状态的命令不受这条规则约束', () => {
  // 打印、导出一条已归档的合同正是人们对它做的事。
  assert.equal(reachable('export', '已归档'), true);
});

test('通配 from 从任何地方可达,但仍然不许原地打转', () => {
  const plan = {
    ...PLAN,
    stateMachines: [{ ...CHAIN, transitions: [...CHAIN.transitions, { from: ['*'], to: '已作废', label: '作废' }] }],
    actions: [...PLAN.actions, action('void')],
    workflows: [...PLAN.workflows, workflow('void', [{ type: 'set_state', field: 'node', to: '已作废' }])],
  };
  assert.equal(reachable('void', '已提交', plan), true);
  assert.equal(reachable('void', '已作废', plan), false);
});

test('读不出来的目标照旧发出去', () => {
  // 字段没有机器,是 `unreachableCommandTargets` 会喊出来的契约缺陷。在这里藏掉按钮,等于把
  // 一个看得见的缺陷换成一个静悄悄不存在的控件。
  const plan = {
    ...PLAN,
    actions: [...PLAN.actions, action('sign')],
    workflows: [...PLAN.workflows, workflow('sign', [{ type: 'set_state', field: 'signState', to: '已签署' }])],
  };
  assert.equal(authority.actionStateMovesReachable(plan, 'Contract', 'sign', { node: '业务确认' }, () => null), true);
});
