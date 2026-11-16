// Who may approve a record, from which states, and how many signatures it takes.
//
// `approval_gate` was the largest silent no-op the generated server had: `runAction` knew
// `navigate_view`, `update_record` and `set_state`, and skipped everything else. Across the
// shipped corpus that is 382 gates. For the 262 paired with a `set_state` it meant the
// state moved with *no* approval — the policy naming its approvers was compiled, shipped
// and never read. For the other 120 the gate is the whole workflow, so the click did
// nothing at all: HTTP 200, record unchanged, nothing said.
//
// Split out of `repository.ts` for the same reason `state-machine-resolution.ts` was: that
// file imports the database and cannot be loaded by a test runner, and this decision — the
// one that refuses a signature — is worth testing for what it does rather than for how it
// reads. Everything here is a pure function of its arguments; the ledger, which needs
// storage, stays in the repository.
import type { DomainPlan } from './types';

export type ApprovalPolicy = {
  readonly id: string;
  readonly approverRoles: readonly string[];
  readonly requiredApprovals: number;
  readonly stateField?: string;
  readonly triggerStates?: readonly string[];
  readonly approvedState?: string;
  /**
   * The field on the record naming who must sign it — the shape ERPNext gives every
   * approval it ships (`leave_approver`, `expense_approver`, both a link to a user, set
   * per record rather than per role). A role list says *which desk* may approve; this says
   * *which person*, and an approval process that cannot say the second one routes every
   * request to everybody holding the role.
   *
   * Absent on every pack in the shipped corpus, so declaring it changes nothing that
   * exists today and is available to any payload that needs it.
   */
  readonly approverField?: string;
  /**
   * Whether whoever filed the record may also sign it. Declared, because it is a policy
   * choice rather than a fact about the data — ERPNext ships it as an HR Settings toggle
   * for the same reason.
   */
  readonly allowSelfApproval?: boolean;
};

// `rules.approval` compiles to a `kind: 'rule'` policy with the id `approval.<key>`; the
// `approval_gate` step beside it names `policy_<key>` and `level_<key>`. Neither prefix
// survives on the other side, so the two are matched on the key they share.
function approvalKey(id: string) {
  return id.split('.').pop()?.replace(/^(policy|level)_/u, '') ?? id;
}

/**
 * The approval rule a gate step is guarded by, resolved.
 *
 * Falls back to the entity when the step names no policy or names one that is not there —
 * the same join `transitionPermissionsFor` makes, and unambiguous in every shipped pack
 * (382 gates, exactly one approval rule per entity, every one of them found this way).
 *
 * `effect` is where the corpus puts the real declaration and `definition.roles` is the
 * older spelling of `approverRoles`; a caller reading one and not the other enforces half
 * a policy, so both are read here once.
 */
export function approvalPolicyFor(
  plan: Pick<DomainPlan, 'policies'>,
  entityName: string,
  policyId?: string,
): ApprovalPolicy | null {
  const candidates = plan.policies.filter(candidate => {
    if (candidate.kind !== 'rule') return false;
    const definition = candidate.definition as Record<string, unknown>;
    return definition.type === 'approval' && definition.entity === entityName;
  });
  const named = policyId
    ? candidates.find(candidate => approvalKey(candidate.id) === approvalKey(policyId))
    : undefined;
  const chosen = named ?? (candidates.length === 1 ? candidates[0] : undefined);
  if (!chosen) return null;
  const definition = chosen.definition as Record<string, unknown>;
  const effect = definition.effect && typeof definition.effect === 'object'
    ? definition.effect as Record<string, unknown>
    : {};
  const approverRoles = (Array.isArray(effect.approverRoles)
    ? effect.approverRoles
    : Array.isArray(definition.roles) ? definition.roles : [])
    .filter((role): role is string => typeof role === 'string');
  const required = typeof effect.requiredApprovals === 'number' && effect.requiredApprovals > 0
    ? Math.floor(effect.requiredApprovals)
    : 1;
  return {
    id: chosen.id,
    approverRoles,
    requiredApprovals: required,
    ...(typeof effect.stateField === 'string' ? { stateField: effect.stateField } : {}),
    ...(Array.isArray(effect.triggerStates)
      ? {
        triggerStates: effect.triggerStates
          .filter((state): state is string => typeof state === 'string'),
      }
      : {}),
    ...(typeof effect.approvedState === 'string' ? { approvedState: effect.approvedState } : {}),
    ...(typeof effect.approverField === 'string' ? { approverField: effect.approverField } : {}),
    ...(typeof effect.allowSelfApproval === 'boolean'
      ? { allowSelfApproval: effect.allowSelfApproval }
      : {}),
  };
}

/** The step's own count wins where it declares a different one: it is the more local declaration. */
export function gateThreshold(policy: ApprovalPolicy, declared: unknown): ApprovalPolicy {
  return typeof declared === 'number' && declared > 0
    && Math.floor(declared) !== policy.requiredApprovals
    ? { ...policy, requiredApprovals: Math.floor(declared) }
    : policy;
}

export type ApprovalRefusal = { code: 'FORBIDDEN' | 'BAD_REQUEST'; message: string };

/**
 * Why this actor may not approve this record now, or `null` when they may.
 *
 * @param unrestricted this actor's role has `access: '*'`.
 * @param guardsState  nothing behind the gate states which states may run the command —
 *                     i.e. no `set_state` follows it in this workflow.
 */
/** What the record says about who filed it and who owes it a signature. */
export type ApprovalSubject = {
  readonly actorId: string;
  /** `_ownerId`, i.e. whoever created the record. Absent on a seeded row. */
  readonly ownerId?: string;
  /**
   * Whether the acting person *is* the approver the record names.
   *
   * Three states, and the third is the one that matters. `true` and `false` are answers;
   * `undefined` means the question could not be answered — the record names no approver,
   * or it names one this product cannot tie to a person — and an unanswerable question
   * must not refuse anybody.
   *
   * Resolved by the caller rather than compared here, because the comparison is not a
   * string equality and pretending it was is what shipped broken: `approverField` holds a
   * **relation**, whose stored value is the target record's identity (`EMP-0001`, or a
   * uuid), while `actorId` is `persona-hr_manager`. Those two are never equal, so every
   * approval in the product answered 「操作失败：assigned to a different approver」 —
   * including the ones the acting person was in fact assigned. The identity a relation
   * carries is a *record*, and who that record belongs to is a question only the
   * repository can ask.
   */
  readonly isNamedApprover?: boolean;
};

/**
 * Whether this *role* may sign this class of record — the coarsest of the gate's refusals,
 * and the only one that needs no record at all.
 *
 * Its own function for the reason `approvalSubjectRefusal` is: two callers need the same
 * answer. `approvalRefusal` decides the press; `approvalWouldRefuse` in the repository
 * decides whether the control is drawn. Until this was split out, only the first one asked
 * — the draw-time half asked `approvalSubjectRefusal`, which is about the *record* — so a
 * role holding the command through an ordinary `actions` grant was shown the approve
 * button and refused on click with this exact sentence.
 *
 * A delivered clinical console was scored a release blocker on it: the technician moved a
 * result to In Progress, pressed the only next control the row offered, and got
 * `HTTP 403 — Role technician is not an approver for Result`. The reviewer's note is the
 * whole argument for this file's shape: 「The required technician-to-designated-doctor core
 * journey cannot continue」.
 */
export function approvalRoleRefusal(
  policy: ApprovalPolicy,
  entityName: string,
  actorRole: string,
  unrestricted: boolean,
): ApprovalRefusal | null {
  if (isApprover(policy, actorRole, unrestricted)) return null;
  return {
    code: 'FORBIDDEN',
    message: `Role ${actorRole} is not an approver for ${entityName}`,
  };
}

/**
 * Whether this role is one the policy admits — the rule itself, held affirmatively because
 * one caller has to *offer* the gate rather than refuse it, and a second spelling of a rule
 * is how the offer and the refusal drift apart.
 *
 * `access: '*'` passes, and that is not a shortcut — it was measured. The rule generator
 * writes `approverRoles: ['manager', 'admin']` and never widens it, while the same packs
 * carry a `super_admin` whose policy is `access: '*'` and who is granted the command like
 * every other action. Enforcing the list literally refused the unrestricted role on 349
 * corpus actions — a role the contract says may do anything, told by a list that simply
 * never mentioned it. With the exemption, the number of roles this gate newly refuses
 * across the whole corpus is 0: it takes away nothing any pack grants today, and it still
 * stops a *restricted* role from signing.
 *
 * An empty `approverRoles` admits anybody, matching the refusal it replaces: a policy that
 * names no approver has not narrowed anything. That is not a grant of the command to every
 * role — the caller still holds the role's own authority for whatever else the command
 * does.
 */
export function isApprover(
  policy: ApprovalPolicy,
  actorRole: string,
  unrestricted: boolean,
): boolean {
  return unrestricted
    || policy.approverRoles.length === 0
    || policy.approverRoles.includes(actorRole);
}

/**
 * Whether the policy *names* this role — which is a different question from whether it
 * admits it, and the two must not be spelled with one function.
 *
 * `isApprover` is the refusal's affirmative, so an empty `approverRoles` passes: a policy
 * naming nobody has narrowed nothing. This is the *grant's* question, asked by the caller
 * deciding whether the approval alone entitles a role to run the command it guards — and
 * there an empty list must answer no, or a policy that names no approver would hand the
 * command to every role in the product.
 *
 * Not symmetric on purpose: a role can be admitted without being named, and only a named
 * one is granted anything it did not already hold.
 */
export function approvalNamesRole(policy: ApprovalPolicy, actorRole: string): boolean {
  return policy.approverRoles.includes(actorRole);
}

/**
 * The approval gates standing in a command's workflows, in the order they run.
 *
 * `actionStateTargets` in `state-move-authority.ts` walks the same two lists for the same
 * reason — a command is its workflows, and what it is allowed to do is decided by what
 * they contain. This walk answers the other question about those steps: not *which states
 * does this command move*, but *whose signature does it collect*.
 *
 * Read defensively at every level, exactly as that walk is: a compiled plan may legally
 * carry no `workflows`, and a projection that threw on one would take the actor endpoint
 * down rather than answer "no gates".
 */
/**
 * The policy a gate step names, in either spelling the contract is written in.
 *
 * `payload-help.mjs` documents the step as `{ id, type: "approval_gate", policy }` and 5 of
 * the shipped packs write it that way; the other 382 write `policyId`. A reader of one key
 * silently resolves the other spelling by fallback — and `approvalPolicyFor`'s fallback is
 * only unambiguous while an entity carries exactly one approval rule, which is true of
 * every pack today and stops being true on the first product that declares a first and a
 * second approval.
 */
export function gateStepPolicy(step: { policy?: unknown; policyId?: unknown }): string | undefined {
  if (typeof step.policy === 'string' && step.policy) return step.policy;
  if (typeof step.policyId === 'string' && step.policyId) return step.policyId;
  return undefined;
}

export function actionApprovalGates(
  plan: Pick<DomainPlan, 'actions' | 'workflows'>,
  entityName: string,
  actionId: string,
): { policyId?: string }[] {
  const action = (plan.actions ?? []).find(
    item => item.id === actionId && item.entity === entityName,
  );
  if (!action) return [];
  const workflowIds = new Set([
    ...(action.workflows ?? []),
    ...(typeof action.definition?.workflowId === 'string' ? [action.definition.workflowId] : []),
  ]);
  const gates: { policyId?: string }[] = [];
  for (const workflowId of workflowIds) {
    const workflow = (plan.workflows ?? []).find(item => item.id === workflowId);
    if (!workflow || workflow.definition?.enabled === false) continue;
    for (const step of workflow.steps ?? []) {
      if (step.type !== 'approval_gate') continue;
      const policyId = gateStepPolicy(step);
      gates.push(policyId === undefined ? {} : { policyId });
    }
  }
  return gates;
}

/**
 * Why an approval gate standing in this command would refuse this actor on this record, or
 * `null` when none would.
 *
 * The draw-time question, asked of the *command* — of the gates its workflows actually
 * contain — rather than of a state the command happens to move. The repository's
 * `approvalWouldRefuse` answers the second question, which is the right one for a
 * transition button (a transition is a state and nothing else) and the wrong one for a
 * command, for two reasons a delivered blocker demonstrated at once:
 *
 *   - It reaches the policy by matching `approvedState` against the target, so a gate whose
 *     following `set_state` lands anywhere else is never found — and 120 of the corpus's
 *     387 gates are the whole workflow, moving no state at all, so the offer walked past
 *     them without looking.
 *   - It asks only `approvalSubjectRefusal`, which is about the record: who filed it, whom
 *     it names. The coarsest refusal of all — *this role does not sign this thing* — was
 *     enforced on the press and nowhere on the draw.
 *
 * Together those drew 「Approve & Complete」 on a technician's row and answered it
 * `403 Role technician is not an approver for Result`. Both halves are the same two
 * functions `approvalRefusal` presses through, so the control and the refusal cannot
 * disagree again.
 *
 * `subject` is a callback rather than a value for the reason `state-move-authority.ts`
 * takes its resolver that way: answering it means reading the row the `approverField`
 * points at, which only the repository can do, and this file stays loadable by a test
 * runner. It is called only for a policy that got past the role check, so the common case
 * costs no read at all.
 */
export function approvalGateRefusal(
  plan: Pick<DomainPlan, 'actions' | 'workflows' | 'policies'>,
  entityName: string,
  actionId: string,
  actorRole: string,
  unrestricted: boolean,
  subject: (policy: ApprovalPolicy) => ApprovalSubject,
): ApprovalRefusal | null {
  for (const gate of actionApprovalGates(plan, entityName, actionId)) {
    const policy = approvalPolicyFor(plan, entityName, gate.policyId);
    // A gate with no rule behind it: `runApprovalGate` refuses that out loud, and it is a
    // contract defect rather than this reader's. Withholding the control here would swap
    // the sentence for a button that silently does not exist.
    if (!policy) continue;
    const refusal = approvalRoleRefusal(policy, entityName, actorRole, unrestricted)
      ?? approvalSubjectRefusal(policy, entityName, subject(policy), unrestricted);
    if (refusal) return refusal;
  }
  return null;
}

export function approvalRefusal(
  policy: ApprovalPolicy,
  entityName: string,
  actorRole: string,
  unrestricted: boolean,
  state: string,
  guardsState: boolean,
  // Optional so the role-and-state half of this gate keeps its old signature and its old
  // tests. Both checks below are skipped without it, which is the same answer as before.
  subject?: ApprovalSubject,
): ApprovalRefusal | null {
  const roleRefusal = approvalRoleRefusal(policy, entityName, actorRole, unrestricted);
  if (roleRefusal) return roleRefusal;
  // `triggerStates` only when nothing behind the gate states it better.
  //
  // The two declarations disagree on 93 corpus actions, and the disagreement is not
  // academic: the policy says approval happens from `submitted`, while the `set_state`
  // behind the same gate declares the move as `in_progress -> completed`. Enforcing
  // `triggerStates` there refuses `in_progress` — the one state on which that command works
  // today — while `submitted` still has no edge to complete on, so the command would have
  // no working state at all. A step that names its own `from` set is the more specific and
  // the more consequential declaration of which states may run this command, and
  // `applyStateMove` already enforces it. So this is the gate's answer only where the gate
  // is the whole answer.
  if (guardsState && policy.triggerStates && policy.triggerStates.length > 0
    && !policy.triggerStates.includes(state)) {
    return {
      code: 'BAD_REQUEST',
      message: `${entityName} is not awaiting approval in state ${state || '(none)'}`,
    };
  }
  const subjectRefusal = subject
    ? approvalSubjectRefusal(policy, entityName, subject, unrestricted)
    : null;
  if (subjectRefusal) return subjectRefusal;
  return null;
}

/**
 * Why this actor may not sign *this record*, as opposed to this class of record.
 *
 * Its own function because two callers need the same answer and a disagreement between
 * them is the defect this codebase spends most of its comments on: `approvalRefusal`
 * decides the press, and `recordTransitionAllowed` decides whether the control is drawn at
 * all. A control that is drawn and then refused reads as a broken product.
 */
export function approvalSubjectRefusal(
  policy: ApprovalPolicy,
  entityName: string,
  subject: ApprovalSubject,
  unrestricted: boolean,
): ApprovalRefusal | null {
  // The record names its approver, and it is demonstrably somebody else.
  //
  // Checked after the role, because the role list is the coarser statement and a reader
  // seeing both refusals wants the coarser one first. **Only an explicit `false` refuses.**
  // `undefined` is "cannot tell" — the record routes to nobody yet, or it routes to a
  // record this product cannot tie to the person at the keyboard — and the honest answer
  // there is the one the role list already gave. Refusing on "cannot tell" is a rule that
  // fails closed on every record it does not understand, which is how this shipped wrong
  // the first time.
  if (subject && policy.approverField && subject.isNamedApprover === false && !unrestricted) {
    return {
      code: 'FORBIDDEN',
      message: `${entityName} is assigned to a different approver`,
    };
  }
  // Nobody signs off their own request.
  //
  // Measured over the 416 shipped packs: 379 of the 382 approval rules name an approver
  // role that is *also* granted `create` on the same entity, so on nearly every generated
  // product the person who files a record can approve it — a separation-of-duties hole an
  // acceptance review reads as the approval step not existing. ERPNext refuses it by
  // default on every approval it ships, which is why the default here is to refuse.
  //
  // Only the *owner* is refused, and only on a record that carries one. That does include
  // seeded data, which was worth measuring rather than assuming: `demo-seed` stamps
  // `system-initial-data` on most rows and `persona-<role>` on a slice, so an approver meets
  // this rule on the handful of demo records the seeder filed *as them* and approves the
  // rest normally. Measured on a seeded HR product, same persona, both presses:
  //
  //     LR-0001  filed by persona-employee     -> approved, 待审批 → 已批准
  //     LR-0017  filed by persona-hr_manager   -> refused, and `_actions` is empty on it
  //
  // which is the rule demonstrating itself on the demo rather than hiding from it.
  // `access: '*'` is not exempt — an administrator approving their own request is the case
  // this rule is about, not an edge of it.
  if (subject && policy.allowSelfApproval !== true
    && subject.ownerId && subject.ownerId === subject.actorId) {
    return {
      code: 'FORBIDDEN',
      message: `${entityName} cannot be approved by the person who filed it`,
    };
  }
  return null;
}

/**
 * The role-only half of the approval gate, hoisted into the client contract.
 *
 * `approvalRoleRefusal` already answers "may this role approve at all" without looking at a
 * row. That answer is a statement about the role, and it was only ever reachable on the
 * server: the client learns a row's real options from the `_transitions` / `_actions` stamps
 * that `publicRecord` puts on every read, and **a record in hand does not always carry them**
 * — an optimistic update, the row that just came back from the write the user themselves
 * performed, a freshly created row not yet re-read. Without a stamp the client falls back to
 * the contract, and the contract said nothing about approvers, so the fallback drew the
 * approve button for everybody:
 *
 *     一份验收:「resolved 事件向受派员工显示可点击的『批准关闭』主动作,完成两层对话后才由
 *     服务端告知该角色无权」——「结果板向 technician 显示其无权执行的医生批准动作,
 *     点击后才由服务端拒绝」。两条都是 0.5,而两条都发生在用户刚刚自己写过那一行之后。
 *
 * `allowedRoles` on a transition is the word the client already understands, and
 * `availableTransitions` already refuses an edge whose `allowedRoles` excludes the actor in
 * exactly this fallback. So the gate is expressed in that word rather than a second concept.
 *
 * Only narrows, never widens: the record-dependent halves of the gate (self-approval, a named
 * approver, a threshold read off the row) stay on the server and stay covered by the stamp.
 * Returns `null` when every declared role is admitted, so a product without an approval policy
 * — or one whose policy admits anybody — carries no extra words in its contract.
 */
export function approvalNarrowedRoles(
  plan: Pick<DomainPlan, 'policies'>,
  entityName: string,
  toState: string,
): readonly string[] | null {
  const policy = approvalPolicyFor(plan, entityName);
  if (!policy || policy.approvedState !== toState) return null;
  const roles = plan.policies.filter(candidate => candidate.kind === 'role').map(candidate => candidate.id);
  if (roles.length === 0) return null;
  const admitted = roles.filter(role => isApprover(policy, role, plan.policies.some(candidate =>
    candidate.kind === 'role' && candidate.id === role
    && (candidate.definition as Record<string, unknown>).access === '*')));
  return admitted.length === roles.length ? null : admitted;
}
