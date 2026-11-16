// 命令指向状态机到不了的状态，而这件事 payload 自己就能答。
//
// 一趟实测的行政管理运行：payload 给 Contract 声明了五个 `status` 选项和四条 `run_workflow`
// 命令，每条命令的 workflow 都有一步 `set_state`，而那个字段一条 `transitions` 都没写。
// derive 在第 7 分钟收下它，`forge verify` 的 contract-defects 门在第 27 分钟才把四句
// `400 Invalid action state transition` 打出来——中间隔着一次 scaffold、一次 2367 行的
// data 导入和两轮 fixtures。
//
// 答完这条还付了第二笔：那一轮补 transitions 时顺手把 `actions` / `workflows` 整块删了，
// scaffold 立刻换成 `REQUIREMENT_INTERACTION_GAP` 拒绝，于是两个缺口各要一轮 redomain，
// 而它们本来是同一份 payload 上的一处改动。`doNot` 那一句就是为这一笔写的。
import assert from 'node:assert/strict';
import test from 'node:test';

import { derivePrecheck } from '../scripts/derive-precheck.mjs';

const finding = async payload =>
  (await derivePrecheck('/nonexistent-root', JSON.stringify(payload)))
    .find(entry => entry.code === 'NOCODE_COMMAND_STATE_UNREACHABLE') ?? null;

const STATES = ['业务方提交', '法务审核', '业务确认', '财务操作', '已归档'];
const MOVES = [
  ['contract-submit-to-legal', 'wf-contract-to-legal', '法务审核'],
  ['contract-legal-approve', 'wf-contract-to-confirm', '业务确认'],
  ['contract-business-confirm', 'wf-contract-to-finance', '财务操作'],
  ['contract-finance-process', 'wf-contract-to-archived', '已归档'],
];

const payload = ({ transitions = null } = {}) => ({
  entities: [{
    name: 'Contract',
    label: '合同',
    primaryField: 'title',
    fields: [
      { name: 'title', label: '合同名称', type: 'text', required: true },
      {
        name: 'status',
        label: '审批状态',
        type: 'status',
        options: STATES.map(value => ({ value })),
        ...(transitions ? { transitions } : {}),
      },
    ],
  }],
  actions: MOVES.map(([id, workflowId]) => ({
    id, label: id, entity: 'Contract', type: 'run_workflow', workflowId,
  })),
  workflows: MOVES.map(([actionId, id, to]) => ({
    id,
    enabled: true,
    trigger: { type: 'record_command', entity: 'Contract', actionId },
    steps: [{ id: 's1', type: 'set_state', field: 'status', to }],
  })),
});

test('四条命令走向没有 transition 的状态，derive 就报出来', async () => {
  const reported = await finding(payload());
  assert.ok(reported, '这是 verify 等下会报的同一件事，derive 时就该说');
  assert.equal(reported.severity, 'warn');
  assert.equal(reported.problems.length, 4, '每条命令各报一次，不是只报第一条');
  for (const [id] of MOVES) {
    assert.ok(
      reported.problems.some(problem => problem.includes(`\`${id}\``)),
      `${id} 必须被点名——差一条就是漏一个按钮`,
    );
  }
  assert.match(reported.doNot, /REQUIREMENT_INTERACTION_GAP/u, '删掉 actions 是这条的陷阱答法');
});

test('补齐 transitions 之后不再报', async () => {
  const transitions = [
    { from: '业务方提交', to: '法务审核', label: '提交法务审核' },
    { from: '法务审核', to: '业务确认', label: '法务审核通过' },
    { from: '业务确认', to: '财务操作', label: '业务确认' },
    { from: '财务操作', to: '已归档', label: '财务操作完成归档' },
  ];
  assert.equal(await finding(payload({ transitions })), null);
});

test('一条命令都没声明的 payload 不点亮它', async () => {
  const readOnly = payload();
  delete readOnly.actions;
  delete readOnly.workflows;
  assert.equal(await finding(readOnly), null, '只呈现记录、从不推进的产品没有命令可查');
});
