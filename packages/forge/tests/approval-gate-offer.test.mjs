// The button that approves, and who is shown it.
//
// One delivered clinical console was scored a release blocker on this pair, and the two
// halves are opposite mistakes about the same policy:
//
//     Technician "Approve & Complete" request returned HTTP 403 with
//     "Role technician is not an approver for Result".
//     Doctor Results Tracking showed no actionable approval control on the In Progress
//     records.
//
// So the offer showed the gate to somebody it refuses, and hid it from the one person it
// names. Both doors now answer from `approval-policy.ts`, which is why these assertions can
// be about a decision rather than about markup.

import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadDomainModules } from '../../../tests/domain-modules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PACKS = path.join(ROOT, 'packages/forge/precomputed/packs');

// A lab result, its two workflows, and three roles: the technician who does the work, the
// doctor the policy names, and an administrator who may do anything.
const approvalRule = effect => ({
  kind: 'rule',
  id: 'approval.result',
  definition: {
    type: 'approval',
    entity: 'Result',
    effect: { approverRoles: ['doctor'], requiredApprovals: 1, stateField: 'status', ...effect },
  },
});

const role = (id, entities) => ({ kind: 'role', id, definition: { entities } });

const PLAN = {
  entities: [{ name: 'Result', label: '检验结果', primaryField: 'accession', fields: [] }],
  stateMachines: [{
    id: 'result-status',
    entity: 'Result',
    field: 'status',
    states: ['Pending', 'In Progress', 'Completed'],
    transitions: [
      { id: 'start', from: ['Pending'], to: 'In Progress' },
      { id: 'complete', from: ['In Progress'], to: 'Completed' },
    ],
  }],
  actions: [
    { id: 'approve-result', entity: 'Result', workflows: ['wf-approve'], definition: {} },
    { id: 'sign-off', entity: 'Result', workflows: ['wf-sign'], definition: {} },
  ],
  workflows: [
    // The gate plus the state move it releases — 267 of the corpus's 387.
    {
      id: 'wf-approve',
      steps: [
        { type: 'approval_gate', policyId: 'policy_result' },
        { type: 'set_state', field: 'status', to: 'Completed' },
      ],
      definition: {},
      trigger: 'record_command',
    },
    // The gate as the whole workflow — the other 120. It moves no state, so every check
    // that walks state targets walks straight past it.
    {
      id: 'wf-sign',
      steps: [{ type: 'approval_gate', policyId: 'policy_result' }],
      definition: {},
      trigger: 'record_command',
    },
  ],
  policies: [
    approvalRule({ approvedState: 'Completed' }),
    // The technician holds the command and the edge it drives, and is not an approver.
    role('technician', { Result: { read: true, update: true, actions: true, transitions: true } }),
    // The doctor the rule names holds neither an `actions` grant nor a transition one.
    role('doctor', { Result: { read: true } }),
    { kind: 'role', id: 'super_admin', definition: { access: '*' } },
  ],
};

const actor = id => ({ id: `persona-${id}`, role: id });
const noSubject = () => ({ actorId: 'persona-somebody' });

test('the gate refuses a non-approver at draw time, in the sentence it refuses on press', async () => {
  const { 'approval-policy': approval } = await loadDomainModules(['approval-policy']);
  const refusal = approval.approvalGateRefusal(
    PLAN, 'Result', 'approve-result', 'technician', false, noSubject);
  assert.equal(refusal?.code, 'FORBIDDEN');
  assert.match(refusal.message, /Role technician is not an approver for Result/u);
});

// The half no state walk could ever have caught: nothing moves, so `actionStateTargets`
// is empty and every check keyed on a target passes the command through untouched.
test('a gate-only command is judged too, though it moves no state', async () => {
  const { 'approval-policy': approval, 'state-move-authority': moves } =
    await loadDomainModules(['approval-policy', 'state-move-authority']);
  assert.deepEqual(moves.actionStateTargets(PLAN, 'Result', 'sign-off'), [],
    'the premise: this command has no state target to judge');
  assert.equal(
    approval.approvalGateRefusal(PLAN, 'Result', 'sign-off', 'technician', false, noSubject)?.code,
    'FORBIDDEN');
  assert.equal(
    approval.approvalGateRefusal(PLAN, 'Result', 'sign-off', 'doctor', false, noSubject), null);
});

test('the approver the rule names is not refused, and neither is an unrestricted role', async () => {
  const { 'approval-policy': approval } = await loadDomainModules(['approval-policy']);
  assert.equal(
    approval.approvalGateRefusal(PLAN, 'Result', 'approve-result', 'doctor', false, noSubject),
    null);
  assert.equal(
    approval.approvalGateRefusal(PLAN, 'Result', 'approve-result', 'clerk', true, noSubject),
    null, '`access: *` passes the role list, as it does on the press');
});

// The record half still applies, and is asked only after the role half passes — an
// approver may not sign what they filed themselves.
test('the record`s own refusals still reach the draw', async () => {
  const { 'approval-policy': approval } = await loadDomainModules(['approval-policy']);
  const asOwner = () => ({ actorId: 'persona-doctor', ownerId: 'persona-doctor' });
  assert.match(
    approval.approvalGateRefusal(PLAN, 'Result', 'approve-result', 'doctor', false, asOwner).message,
    /filed it/u);
  let asked = 0;
  approval.approvalGateRefusal(PLAN, 'Result', 'approve-result', 'technician', false, () => {
    asked += 1;
    return noSubject();
  });
  assert.equal(asked, 0, 'a refused role costs no read of the row the approverField names');
});

// A gate with no rule behind it is a contract defect `runApprovalGate` refuses out loud.
// Withholding the control here would swap that sentence for a button that is silently
// absent — the same line `actionStateMovesReachable` draws for an unreachable target.
test('a gate whose rule is missing leaves the control drawn', async () => {
  const { 'approval-policy': approval } = await loadDomainModules(['approval-policy']);
  const plan = { ...PLAN, policies: PLAN.policies.filter(item => item.kind !== 'rule') };
  assert.equal(
    approval.approvalGateRefusal(plan, 'Result', 'approve-result', 'technician', false, noSubject),
    null);
});

// The authoring contract and the shipped corpus disagree about this key, so the runtime
// reads both. `payload-help.mjs` documents `{ id, type: "approval_gate", policy }` and 5
// packs write it; 382 write `policyId`. Reading one spelling resolved the other by falling
// back to "the entity's single approval rule", which is right on every pack today and wrong
// on the first product that declares a first and a second approval.
test('a gate names its policy in either spelling the contract is written in', async () => {
  const { 'approval-policy': approval } = await loadDomainModules(['approval-policy']);
  assert.equal(approval.gateStepPolicy({ policy: 'result_approval' }), 'result_approval');
  assert.equal(approval.gateStepPolicy({ policyId: 'result_approval' }), 'result_approval');
  assert.equal(approval.gateStepPolicy({}), undefined);
  assert.equal(approval.gateStepPolicy({ policy: '' }), undefined, 'an empty name is no name');

  const authored = {
    ...PLAN,
    workflows: PLAN.workflows.map(item => ({
      ...item,
      steps: item.steps.map(step => (step.type === 'approval_gate'
        ? { id: 'gate', type: 'approval_gate', policy: 'policy_result' }
        : step)),
    })),
  };
  assert.deepEqual(approval.actionApprovalGates(authored, 'Result', 'approve-result'),
    [{ policyId: 'policy_result' }],
    'the step written the way payload-help documents it still names its policy');
  // And the resolution is not left to the single-rule fallback: with two rules on the
  // entity, only a step that names one can pick it out.
  const twoRules = {
    ...authored,
    policies: [
      ...authored.policies,
      {
        kind: 'rule',
        id: 'approval.second_result',
        definition: {
          type: 'approval',
          entity: 'Result',
          effect: { approverRoles: ['chief'], requiredApprovals: 1, approvedState: 'Signed' },
        },
      },
    ],
  };
  assert.equal(
    approval.approvalPolicyFor(twoRules, 'Result', 'policy_result')?.id, 'approval.result');
  assert.equal(approval.approvalPolicyFor(twoRules, 'Result')?.id, undefined,
    'two rules and no name is the case the fallback cannot answer');
  assert.equal(
    approval.approvalGateRefusal(twoRules, 'Result', 'approve-result', 'doctor', false, noSubject),
    null, 'and the named rule is the one the gate is judged by');
});

test('the gates a command carries are read from its workflows', async () => {
  const { 'approval-policy': approval } = await loadDomainModules(['approval-policy']);
  assert.deepEqual(approval.actionApprovalGates(PLAN, 'Result', 'approve-result'),
    [{ policyId: 'policy_result' }]);
  assert.deepEqual(approval.actionApprovalGates(PLAN, 'Result', 'no-such-command'), []);
  const disabled = {
    ...PLAN,
    workflows: PLAN.workflows.map(item => ({ ...item, definition: { enabled: false } })),
  };
  assert.deepEqual(approval.actionApprovalGates(disabled, 'Result', 'approve-result'), [],
    'a disabled workflow collects no signature, so it guards nothing');
});

// `isApprover` and `approvalNamesRole` are deliberately not each other's negation, and the
// difference decides whether an empty `approverRoles` hands the command to everybody.
test('admitting a role and naming one are different questions', async () => {
  const { 'approval-policy': approval } = await loadDomainModules(['approval-policy']);
  const open = { id: 'approval.open', approverRoles: [], requiredApprovals: 1 };
  assert.equal(approval.isApprover(open, 'technician', false), true,
    'a policy that names nobody has narrowed nothing');
  assert.equal(approval.approvalNamesRole(open, 'technician'), false,
    'and grants nobody the command it guards');
});

// ---------------------------------------------------------------------------
// The other door: the approver the policy names can reach the command at all.

test('the approver the policy names holds the command it guards', async () => {
  const { repository } = await loadDomainModules(['repository']);
  const record = { status: 'In Progress' };
  // The gate-only command: no state moves, so the signature is the whole command and the
  // policy is the only authority there is.
  assert.equal(
    repository.recordActionAllowed(PLAN, 'Result', 'sign-off', actor('doctor'), record), true);
  // A role the policy does not name still needs its own grant, and the technician's covers
  // both commands — the offer above is what keeps the gate from being drawn for them.
  assert.equal(
    repository.recordActionAllowed(PLAN, 'Result', 'sign-off', actor('technician'), record), true);
  // And a role holding neither is refused, as before.
  const stranger = { ...PLAN, policies: [...PLAN.policies, role('porter', { Result: { read: true } })] };
  assert.equal(
    repository.recordActionAllowed(stranger, 'Result', 'sign-off', actor('porter'), record), false);
});

// The union in `transitionPermissionsFor` hands an approver the policy's `approvedState`,
// so the state move behind the gate is one they may drive. A step landing anywhere else is
// not, and a command that would 403 halfway through stays unoffered.
test('a gate whose move lands past the approved state does not come with the approval', async () => {
  const { repository } = await loadDomainModules(['repository']);
  assert.equal(
    repository.recordActionAllowed(PLAN, 'Result', 'approve-result', actor('doctor'),
      { status: 'In Progress' }),
    true, 'the step lands on the policy`s own approvedState');

  const elsewhere = {
    ...PLAN,
    stateMachines: [{
      ...PLAN.stateMachines[0],
      transitions: [...PLAN.stateMachines[0].transitions,
        { id: 'archive', from: ['In Progress'], to: 'Archived' }],
    }],
    workflows: PLAN.workflows.map(item => (item.id === 'wf-approve'
      ? { ...item, steps: [item.steps[0], { type: 'set_state', field: 'status', to: 'Archived' }] }
      : item)),
  };
  assert.equal(
    repository.recordActionAllowed(elsewhere, 'Result', 'approve-result', actor('doctor'),
      { status: 'In Progress' }),
    false, 'the approval grants the signature, not every move the workflow performs');
});

test('the projection lists the command for the role the gate names', async () => {
  const { 'action-permissions': permissions, repository } =
    await loadDomainModules(['action-permissions', 'repository']);
  const projection = actorRole => permissions.actionPermissionsFor(
    PLAN, 'Result', actor(actorRole),
    repository.transitionPermissionsFor(PLAN, 'Result', actor(actorRole)));
  assert.deepEqual([...projection('doctor')].sort(), ['approve-result', 'sign-off'],
    'without this the actor payload never mentions the command the doctor must press');
  assert.equal(projection('technician'), true);
  assert.deepEqual(projection('super_admin'), true);
});

// ---------------------------------------------------------------------------

test('the corpus says both halves of this were reachable', async () => {
  const files = (await readdir(PACKS)).filter(name => name.endsWith('.json'));
  assert.ok(files.length > 400, `expected the whole corpus, walked ${files.length}`);
  let gates = 0;
  let gateOnly = 0;
  let withOutsiderWhoCanEdit = 0;
  for (const file of files) {
    const pack = JSON.parse(await readFile(path.join(PACKS, file), 'utf8'));
    const workflows = new Map((pack.workflows ?? []).map(item => [item.id, item]));
    for (const rule of pack.rules ?? []) {
      if (rule.type !== 'approval') continue;
      const approvers = rule.effect?.approverRoles ?? rule.roles ?? [];
      for (const action of pack.actions ?? []) {
        if (action.entity !== rule.entity) continue;
        const steps = (workflows.get(action.workflowId)?.steps ?? [])
          .map(step => (typeof step === 'string' ? step : step.type));
        if (!steps.includes('approval_gate')) continue;
        gates += 1;
        // The 120 no state walk can see.
        if (!steps.includes('set_state')) gateOnly += 1;
        // A restricted role the policy does not name, holding `update` on the same entity
        // — i.e. exactly the reader who was shown the button and refused on press.
        if ((pack.roles ?? []).some(item => item.access !== '*'
          && !approvers.includes(item.id)
          && (item.entityPermissions ?? {})[rule.entity]?.update)) {
          withOutsiderWhoCanEdit += 1;
        }
      }
    }
  }
  assert.equal(gates, 387);
  assert.equal(gateOnly, 120);
  assert.equal(withOutsiderWhoCanEdit, 380);
});

// 审批目标态的裸转移边，也要问角色。
//
// `transitionPermissionsFor` 对 `transitions: true` 的角色直接答 `true`，审批目标态也在里面；
// 而 `approvalWouldRefuse` 此前只问记名审批人与自审批。实测一份企业管理台：财务持
// `PagamentoFornecedor: { transitions: true }`，付款的审批规则只写了总监，财务按下裸转移
// 「总监审批」，付款推进到「已批准」，HTTP 200 —— 多级审批的第二级被一条普通转移边绕过，
// 而同一条边的命令（`approval_gate`）会拒。两扇门现在答同一句话。
test('a bare transition into the approved state refuses a non-approver holding transitions: true', async () => {
  const { repository } = await loadDomainModules(['repository']);
  const edge = PLAN.stateMachines[0].transitions.find(item => item.to === 'Completed');
  const record = { id: 'r1', status: 'In Progress', _ownerId: 'persona-somebody' };
  assert.equal(repository.recordTransitionAllowed(PLAN, 'Result', edge, actor('technician'), record), false,
    'technician holds transitions: true and is not an approver');
  assert.equal(repository.recordTransitionAllowed(PLAN, 'Result', edge, actor('super_admin'), record), true,
    '`access: *` passes, as it does on the command');
  // 非审批目标态的边照旧由 transitions 授权决定。
  const start = PLAN.stateMachines[0].transitions.find(item => item.to === 'In Progress');
  assert.equal(repository.recordTransitionAllowed(PLAN, 'Result', start, actor('technician'), { id: 'r2', status: 'Pending' }), true);
});

// ── 手里的记录没有行级戳时,客户端凭什么拒 ──────────────────────────────────────────
//
// 上面那一对是「服务端答得对不对」。这一条是「客户端问得到问不到」:客户端知道一行的真实选项,
// 靠的是 `publicRecord` 每次读都盖的 `_transitions` / `_actions` 戳。但手里那份记录并不总带着
// 戳 —— 乐观更新、用户自己刚写完那次返回的行、刚建出来还没回读的行。没戳就退回契约,而契约里
// 一个字都没提审批,于是兜底把批准按钮画给了所有人:
//
//     「resolved 事件向受派员工显示可点击的『批准关闭』主动作,完成两层对话后才由服务端告知
//      该角色无权」 / 「结果板向 technician 显示其无权执行的医生批准动作,点击后才由服务端拒绝」
//
// 两条都发生在用户刚刚自己写过那一行之后 —— 正是没有戳的那一刻。
test('审批门的角色那半进契约,技师看不到医生的边', async () => {
  const { 'approval-policy': approval } = await loadDomainModules(['approval-policy']);
  const admitted = approval.approvalNarrowedRoles(PLAN, 'Result', 'Completed');
  assert.deepEqual([...admitted].sort(), ['doctor', 'super_admin'],
    'doctor 是规则点名的;super_admin 的 access:* 本来就免检 —— 免检不等于被收窄掉');
  assert.ok(!admitted.includes('technician'),
    'technician 持有这条边的 transitions 授权,服务端仍会拒 —— 契约必须先说出这件事');
});

test('只收窄,不发明:没有审批门的边一个字都不加', async () => {
  const { 'approval-policy': approval } = await loadDomainModules(['approval-policy']);
  assert.equal(approval.approvalNarrowedRoles(PLAN, 'Result', 'In Progress'), null,
    'start 那条边不是审批门,加了 allowedRoles 就是凭空收权');
  assert.equal(approval.approvalNarrowedRoles(PLAN, 'Order', 'Completed'), null,
    '别的实体没有这条策略');
  const wideOpen = { ...PLAN, policies: PLAN.policies.map(policy => (policy.id === 'approval.result'
    ? { ...policy, definition: { ...policy.definition, effect: { ...policy.definition.effect, approverRoles: [] } } }
    : policy)) };
  assert.equal(approval.approvalNarrowedRoles(wideOpen, 'Result', 'Completed'), null,
    '策略谁都放行时,契约里不该多出一串把所有角色列一遍的噪声');
});

test('依赖记录的那半留在服务端 —— 契约只答角色', async () => {
  const { 'approval-policy': approval } = await loadDomainModules(['approval-policy']);
  const selfFiled = { ...PLAN, policies: PLAN.policies.map(policy => (policy.id === 'approval.result'
    ? { ...policy, definition: { ...policy.definition, effect: { ...policy.definition.effect, allowSelfApproval: false } } }
    : policy)) };
  // 自己填的自己不能批 —— 这句只有看着那一行才答得出来,契约里不能有它的位置:
  // 否则 doctor 会因为「可能是自己填的」而整条边被藏掉。
  assert.deepEqual([...approval.approvalNarrowedRoles(selfFiled, 'Result', 'Completed')].sort(),
    ['doctor', 'super_admin'], 'doctor 仍在契约里,自审批那一条继续由行级戳覆盖');
});
