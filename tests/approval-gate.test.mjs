import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The gate that did nothing.
//
// `approval_gate` is 382 of the shipped corpus's workflow steps and `runAction` skipped
// every one of them: the loop knew `navigate_view`, `update_record` and `set_state`, and a
// step that is none of those fell through. For the 262 gates paired with a `set_state`
// that meant the state moved with no approval at all — the policy naming its approvers was
// compiled into the plan and never read. For the other 120 the gate *is* the workflow, so
// the click reached the server, was permitted, walked a step nothing executed and returned
// HTTP 200 with the record unchanged. Nothing happened and nothing said so.
//
// Imported as source, like `action-state-machine-resolution.test.mjs` beside it: the
// decisions were split out of `repository.ts` (which imports the database and cannot be
// loaded by a test runner) into a module whose only import is a type, so these are
// assertions about the shipped functions rather than regexes over their text.
const ADAPTER = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain',
);
const load = () => import(path.join(ADAPTER, 'approval-policy.ts'));

// The shape every shipped pack writes: the gate step names `policy_<key>`, the compiled
// rule is `approval.<key>`, and the real declaration is under `effect`.
const PLAN = {
  policies: [
    { kind: 'role', id: 'manager', definition: { entities: { Claim: { read: true } } } },
    { kind: 'role', id: 'super_admin', definition: { access: '*' } },
    {
      kind: 'rule',
      id: 'approval.Claim_approval_policy',
      group: 'approval',
      definition: {
        type: 'approval',
        entity: 'Claim',
        roles: ['manager', 'admin'],
        effect: {
          approverRoles: ['manager', 'admin'],
          requiredApprovals: 1,
          stateField: 'status',
          triggerStates: ['材料审核'],
        },
      },
    },
  ],
};
const GATE_STEP_POLICY = 'policy_Claim_approval_policy';

test('the gate step and the rule beside it are matched on the key they share', async () => {
  const { approvalPolicyFor } = await load();
  // `policy_Claim_approval_policy` against `approval.Claim_approval_policy`: neither
  // prefix survives on the other side, and an id comparison finds nothing.
  const policy = approvalPolicyFor(PLAN, 'Claim', GATE_STEP_POLICY);
  assert.ok(policy, 'the gate must find the rule that guards it');
  assert.equal(policy.id, 'approval.Claim_approval_policy');
  assert.deepEqual([...policy.approverRoles], ['manager', 'admin']);
  assert.equal(policy.requiredApprovals, 1);
  assert.equal(policy.stateField, 'status');
  assert.deepEqual([...policy.triggerStates], ['材料审核']);

  // Falling back to the entity, which is how a gate naming a policy that is not there —
  // or naming none at all — still resolves. One approval rule per entity holds for all
  // 382 gates in the corpus.
  assert.equal(approvalPolicyFor(PLAN, 'Claim').id, 'approval.Claim_approval_policy');
  assert.equal(approvalPolicyFor(PLAN, 'Claim', 'policy_missing').id, 'approval.Claim_approval_policy');
  // An entity with no rule resolves to nothing, and the caller refuses rather than
  // inventing an approver list.
  assert.equal(approvalPolicyFor(PLAN, 'Evidence'), null);
});

test('approverRoles is read from `effect`, and from `roles` when `effect` omits it', async () => {
  const { approvalPolicyFor } = await load();
  const older = {
    policies: [{
      kind: 'rule',
      id: 'approval.X',
      definition: { type: 'approval', entity: 'X', roles: ['reviewer'], effect: {} },
    }],
  };
  // Reading one spelling and not the other enforces half a policy.
  assert.deepEqual([...approvalPolicyFor(older, 'X').approverRoles], ['reviewer']);
  // And a policy that declares no count at all still takes one signature, not zero.
  assert.equal(approvalPolicyFor(older, 'X').requiredApprovals, 1);
});

test('a restricted role that is not an approver is refused, and `access: "*"` is not', async () => {
  const { approvalPolicyFor, approvalRefusal } = await load();
  const policy = approvalPolicyFor(PLAN, 'Claim', GATE_STEP_POLICY);
  const refuse = (role, unrestricted) =>
    approvalRefusal(policy, 'Claim', role, unrestricted, '材料审核', true);

  assert.equal(refuse('manager', false), null, 'a declared approver signs');
  const denied = refuse('operator', false);
  assert.equal(denied?.code, 'FORBIDDEN');
  assert.match(denied.message, /operator is not an approver for Claim/u);

  // The measured reason this exemption exists: the rule generator writes
  // `['manager', 'admin']` and never widens it, while the same packs carry a `super_admin`
  // whose policy is `access: '*'` and who is granted the command like any other action.
  // Enforcing the list literally refused that role on 349 corpus actions. With the
  // exemption the gate newly refuses 0 roles anywhere in the corpus.
  assert.equal(refuse('super_admin', true), null,
    'the unrestricted role must not be refused by a list that never mentions it');
});

test('triggerStates guards only where nothing behind the gate states it better', async () => {
  const { approvalPolicyFor, approvalRefusal } = await load();
  const policy = approvalPolicyFor(PLAN, 'Claim', GATE_STEP_POLICY);

  // Gate-only workflow: the gate is the whole answer, so it is what refuses a record that
  // is not awaiting this decision. 120 corpus workflows are this shape.
  const early = approvalRefusal(policy, 'Claim', 'manager', false, '已提交', true);
  assert.equal(early?.code, 'BAD_REQUEST');
  assert.match(early.message, /not awaiting approval in state 已提交/u);
  assert.equal(approvalRefusal(policy, 'Claim', 'manager', false, '材料审核', true), null);

  // A `set_state` behind the gate: its own `from` list decides, and `applyStateMove`
  // enforces it. The two declarations disagree on 93 corpus actions — policy says
  // `submitted`, the step says `in_progress -> completed` — and enforcing both leaves the
  // command with no state it works from at all.
  assert.equal(approvalRefusal(policy, 'Claim', 'manager', false, '已提交', false), null,
    'the step behind the gate is the more specific declaration of which states may run');
});

test('the step\'s own threshold outranks the policy\'s, and neither can be zero', async () => {
  const { approvalPolicyFor, gateThreshold } = await load();
  const policy = approvalPolicyFor(PLAN, 'Claim', GATE_STEP_POLICY);
  assert.equal(gateThreshold(policy, 2).requiredApprovals, 2, 'the step is the local declaration');
  assert.equal(gateThreshold(policy, undefined).requiredApprovals, 1, 'absent means the policy stands');
  assert.equal(gateThreshold(policy, 0).requiredApprovals, 1,
    'zero is not "no approval needed" — it is a number nobody wrote on purpose');
  assert.equal(gateThreshold(policy, 1), policy, 'agreeing with the policy returns it unchanged');
});
