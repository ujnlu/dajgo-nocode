// 三类工作流缺陷本来可以在 derive 时一次报完，而 payload 上就有全部判据。
//
// 一趟实测的行政管理运行付了 **5 轮 redomain**，每轮 `nocode derive` 都返回 `status: ok`，
// 紧随的 `nocode verify` 又被 `contract-defects` 门拦住 —— 而每轮拦住它的是**换了一层**的
// 同源缺陷：
//
//   verify3  `unresolvableWorkflowValues`  17 条（工作流把 `actionSummary` / `targetIdentity`
//            写成 `$record.contractName` / `$record.batchName`，而目标实体没这些字段）
//   verify4  `unresolvableWorkflowValues`   9 条（改了写法仍然引用不存在的字段，并新暴露
//            另一条工作流的三个值表达式）
//   verify5  `unwritableWorkflowRecords`    1 条（创建记录时不给目标实体 required 的列，
//            insert 必失败，命令只会报一个操作者没在编辑的字段名）
//   verify6  contract-defects 终于过
//
// 17→9→1→0 不是无效重试，是**一次只报一层**。而 `derive-precheck.mjs` 早就动态 import 了
// forge 的 `contract-defects.mjs` 并以 `{ app: payload }` 的形状调它 —— 只是只点名了
// `unreachableCommandTargets` 一个函数，紧挨着导出的另外两个判据同源同形、读的就是 payload
// 自带的 `entities[].fields` 与 `workflows[].steps[].values`，却从没被调用。
//
// 所以这里断言的是：同一份 payload 同时带这三层缺陷时，derive 一轮把三层全报出来。
import assert from 'node:assert/strict';
import test from 'node:test';

import { derivePrecheck } from '../scripts/derive-precheck.mjs';

const findings = async payload => derivePrecheck('/nonexistent-root', JSON.stringify(payload));
const finding = async (payload, code) =>
  (await findings(payload)).find(entry => entry.code === code) ?? null;

// 三层缺陷叠在一份 payload 上，各自的来源都不一样：
//   - `wf-contract-audit` 的 `update_record` 把 AuditLogEntry.actionSummary 写成
//     `$record.contractName`，而 AuditLogEntry 没有 contractName（verify3 那层）
//   - `wf-recurring-kickoff` 的 `create_record` 既引用 Contract 上不存在的 `$record.amount`
//     （verify4 那层），又不给 Contract 上 required 的 `department`（verify5 那层）
const payload = ({ audit = true, kickoffValues = true, kickoffRequired = true } = {}) => ({
  entities: [
    {
      name: 'Contract',
      label: '合同',
      primaryField: 'contractName',
      fields: [
        { name: 'contractName', label: '合同名称', type: 'text', required: true },
        { name: 'department', label: '归属部门', type: 'text', required: true },
        { name: 'contractAmount', label: '合同金额', type: 'currency' },
        { name: 'expiresOn', label: '到期日', type: 'date' },
      ],
    },
    {
      name: 'AuditLogEntry',
      label: '审计记录',
      primaryField: 'actionSummary',
      fields: [
        { name: 'actionSummary', label: '动作摘要', type: 'text' },
        { name: 'targetIdentity', label: '对象标识', type: 'text' },
      ],
    },
  ],
  actions: [
    { id: 'contract-submit-legal', label: '提交法务', entity: 'Contract', type: 'run_workflow', workflowId: 'wf-contract-audit' },
    { id: 'recurring-kickoff', label: '周期发起', entity: 'Contract', type: 'run_workflow', workflowId: 'wf-recurring-kickoff' },
  ],
  workflows: [
    {
      id: 'wf-contract-audit',
      enabled: true,
      trigger: { type: 'record_command', entity: 'AuditLogEntry', actionId: 'contract-submit-legal' },
      steps: [{
        id: 's1',
        type: 'update_record',
        values: audit
          // AuditLogEntry 声明的是 actionSummary / targetIdentity，没有 contractName
          ? { actionSummary: '{{ $record.contractName }}', targetIdentity: '{{ $record.batchName }}' }
          : { actionSummary: '{{ $record.actionSummary }}' },
      }],
    },
    {
      id: 'wf-recurring-kickoff',
      enabled: true,
      trigger: { type: 'record_command', entity: 'Contract', actionId: 'recurring-kickoff' },
      steps: [{
        id: 's1',
        type: 'create_record',
        entity: 'Contract',
        values: {
          contractName: '{{ $record.contractName }}',
          ...(kickoffValues
            // Contract 声明的是 contractAmount，没有 amount
            ? { contractAmount: '{{ $record.amount }}' }
            : { contractAmount: '{{ $record.contractAmount }}' }),
          // required 的 `department` 给不给，决定 unwritableWorkflowRecords 那层
          ...(kickoffRequired ? {} : { department: '{{ $record.department }}' }),
        },
      }],
    },
  ],
});

test('值表达式引用目标实体没声明的字段，derive 一轮就报出来', async () => {
  const reported = await finding(payload(), 'NOCODE_WORKFLOW_VALUES_UNRESOLVABLE');
  assert.ok(reported, '这是 verify 的 contract-defects 门等下会逐字打出来的同一批句子');
  assert.equal(reported.severity, 'warn');
  for (const source of ['$record.contractName', '$record.batchName', '$record.amount']) {
    assert.ok(
      reported.problems.some(problem => problem.includes(source)),
      `${source} 必须被点名——漏一条就是再付一轮 redomain`,
    );
  }
});

test('创建记录不给目标实体 required 的列，derive 一轮就报出来', async () => {
  const reported = await finding(payload(), 'NOCODE_WORKFLOW_RECORD_UNWRITABLE');
  assert.ok(reported, 'insert 必失败，而命令只会报一个操作者没在编辑的字段名');
  assert.equal(reported.severity, 'warn');
  assert.ok(
    reported.problems.some(problem => problem.includes('`department`')),
    'required 的列名要被说出来',
  );
});

test('两层缺陷同时存在时，同一轮里两条都在——这就是那 5 轮打地鼠的全部内容', async () => {
  const codes = (await findings(payload())).map(entry => entry.code);
  for (const code of ['NOCODE_WORKFLOW_VALUES_UNRESOLVABLE', 'NOCODE_WORKFLOW_RECORD_UNWRITABLE']) {
    assert.ok(codes.includes(code), `${code} 缺席就意味着修完一层才暴露下一层`);
  }
});

test('把两层都答完之后两条都不再报', async () => {
  const clean = payload({ audit: false, kickoffValues: false, kickoffRequired: false });
  assert.equal(await finding(clean, 'NOCODE_WORKFLOW_VALUES_UNRESOLVABLE'), null);
  assert.equal(await finding(clean, 'NOCODE_WORKFLOW_RECORD_UNWRITABLE'), null);
});

test('一条 workflow 都没声明的 payload 不点亮这两条', async () => {
  const readOnly = payload();
  delete readOnly.actions;
  delete readOnly.workflows;
  assert.equal(await finding(readOnly, 'NOCODE_WORKFLOW_VALUES_UNRESOLVABLE'), null);
  assert.equal(await finding(readOnly, 'NOCODE_WORKFLOW_RECORD_UNWRITABLE'), null);
});
