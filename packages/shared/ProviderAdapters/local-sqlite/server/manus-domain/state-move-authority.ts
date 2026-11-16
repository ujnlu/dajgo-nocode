import type { DomainActor, DomainPlan, DomainTransition } from './types';

// One rule for a state move, whichever door it arrives through.
//
// `manusDomain.transition` has always run `recordTransitionAllowed`: the transition's own
// `allowedRoles`, its `ownerOnly`, and the role's `transitions` grant. `manusDomain.action`
// ran none of them. A command's `set_state` step reached `applyStateMove`, which looked the
// edge up in the machine, refused what the machine did not declare -- and then wrote,
// having asked nobody whether this role may drive that edge.
//
// So `actions` implied `transitions`, which is the one thing the payload contract says it
// must not: "A role's `actions` and `transitions` ... are two more authorities beside the
// four CRUD verbs, neither implied by any of them or by each other" (`payload-help.mjs`).
// A grant of `actions: true` -- what `prd-payload.mjs` writes for every ordinary role --
// therefore conferred every state edge any command on that entity performs, past a
// `transitions: false` written next to it.
//
// Measured on a delivered Korean security-desk console: 경비실 근무자 holds
// `Vehicle: { updateFields: ["memo"], actions: true, transitions: false }`, and the
// acceptance review recorded the guard pressing VIP 지정 and moving 일반 -> VIP -- a state
// the same contract refuses them through the transition control beside it. The run's own
// conclusion was 「이것은 플랫폼 차원의 발견」, and the repair was to delete the command from
// that one product's contract. The hole is here, not there.
//
// The reverse implication is deliberate and stays: `recordActionAllowed` lets a role
// granted a *transition* run the named command that performs it, because that grants
// nothing the role could not already do. This closes the direction that does.

// Every state edge running this command would apply, in the order the server applies them.
//
// Mirrors `actionStateEffects` in `new-sKills/scripts/lib/contract-commands.mjs`, which
// compiles the same walk into `action.stateEffects` for the client: workflow `set_state`
// steps first, and the action's own `statusValue` only when no step moved anything --
// which is `runAction`'s own `!movedState` guard.
//
// An `approval_gate`'s `approvedState` is not here. It is granted by a different key
// (`transitionPermissionsFor` unions the approval targets an approver role holds) and
// gated by `approvalRefusal` before it applies, so requiring the command's own transition
// grant for it would refuse the approver the policy just named.
// 这趟 walk 的答案与**哪一行**无关,而它被放在一个每行都要走的位置上。
//
// `publicRecord` 逐行调 `rowActions`,`rowActions` 对每条声明过的命令调 `recordActionAllowed`
// 和 `actionOfferable`,两者都从这里开始 —— 于是一个 60 行 6 命令的列表把同样的 6 个答案算了
// 360 遍,而它们只取决于 (plan, entity, actionId)。实测 20×6×60 一趟 29ms;加上可达性判定之后
// 49ms,因为那一步又走了一遍同一条路。
//
// 记忆化按 plan 的身份分桶(`WeakMap`),不是一个全局 Map:`domainPlan` 在运行时是编译期常量,
// 而测试里每个用例都给一份新的 plan,共用一个键会让第二个用例读到第一个的答案。
const TARGET_CACHE = new WeakMap<object, Map<string, { field?: string; to: string }[]>>();

export function actionStateTargets(
  plan: DomainPlan,
  entityName: string,
  actionId: string,
): { field?: string; to: string }[] {
  let cache = TARGET_CACHE.get(plan);
  if (!cache) {
    cache = new Map();
    TARGET_CACHE.set(plan, cache);
  }
  const key = `${entityName}\u0000${actionId}`;
  const held = cache.get(key);
  // 返回的是同一个数组实例。每个调用点都只读它(`for…of`、`.some`、`.length`),而把它复制一份
  // 就等于把省下来的分配又还回去 —— 记忆化省的正是这个。
  if (held) return held;
  const computed = computeActionStateTargets(plan, entityName, actionId);
  cache.set(key, computed);
  return computed;
}

function computeActionStateTargets(
  plan: DomainPlan,
  entityName: string,
  actionId: string,
): { field?: string; to: string }[] {
  // Every list is read defensively: a compiled plan may legally carry no `workflows` at all
  // (a product whose commands are all direct status changes), and a projection that threw
  // on it would take the actor endpoint down rather than answer "no state effects".
  const action = (plan.actions ?? []).find(
    item => item.id === actionId && item.entity === entityName,
  );
  if (!action) return [];
  const workflowIds = new Set([
    ...(action.workflows ?? []),
    ...(typeof action.definition?.workflowId === 'string' ? [action.definition.workflowId] : []),
  ]);
  const targets: { field?: string; to: string }[] = [];
  for (const workflowId of workflowIds) {
    const workflow = (plan.workflows ?? []).find(item => item.id === workflowId);
    // `definition?.` and not `definition.`: every other list in this walk is read
    // defensively for the same reason, and this one runs on the read path -- `publicRecord`
    // asks it once per declared command per row -- so a workflow compiled without a
    // `definition` would not be a missing state effect but a TypeError inside every list.
    if (!workflow || workflow.definition?.enabled === false) continue;
    for (const step of workflow.steps ?? []) {
      if (step.type !== 'set_state' || typeof step.to !== 'string') continue;
      targets.push({
        ...(typeof step.field === 'string' && step.field ? { field: step.field } : {}),
        to: step.to,
      });
    }
  }
  if (targets.length > 0) return targets;
  const declared = (action.definition ?? {}) as { statusField?: unknown; statusValue?: unknown };
  if (typeof declared.statusValue !== 'string') return [];
  return [{
    ...(typeof declared.statusField === 'string' && declared.statusField
      ? { field: declared.statusField }
      : {}),
    to: declared.statusValue,
  }];
}

// Whether this actor holds transition authority for every edge the command would apply.
//
// The walk is simulated the way `availableCommands` on the client simulates it and the way
// `runAction` performs it: each move is judged from where the previous one left the record,
// per column, because a command may move two machines or one machine twice. A target the
// machine does not declare from where the walk stands is not refused *here* -- that is
// `applyStateMove`'s BAD_REQUEST and a different sentence -- so this answers only the
// question it is named for.
//
// `resolve` is passed in rather than imported so this file stays free of the plan's
// storage-bound neighbours and can be loaded by a test runner. It is
// `recordTransitionAllowed`, and the machine resolver is `resolveActionStateMachine`.
export function actionStateMovesAllowed(
  plan: DomainPlan,
  entityName: string,
  actionId: string,
  actor: DomainActor,
  record: Record<string, unknown>,
  resolveMachine: (field: unknown) => { field: string; transitions: DomainTransition[] } | null,
  transitionAllowed: (transition: DomainTransition, from: Record<string, unknown>) => boolean,
): boolean {
  const walked: Record<string, unknown> = { ...record };
  for (const target of actionStateTargets(plan, entityName, actionId)) {
    const machine = resolveMachine(target.field);
    // No machine behind the target is a contract defect `unreachableCommandTargets`
    // reports and `applyStateMove` refuses out loud. Withholding the command here would
    // swap that for a control that silently does not exist.
    if (!machine) continue;
    const from = String(walked[machine.field] ?? '');
    const edges = machine.transitions.filter(item => item.to === target.to
      && (item.from.includes('*') || item.from.includes(from)));
    // Nothing declared from here: not this function's refusal. See above.
    if (edges.length === 0) continue;
    if (!edges.some(edge => transitionAllowed(edge, walked))) return false;
    walked[machine.field] = target.to;
  }
  return true;
}

// Whether every state move this command performs is one the machine declares *from where
// this record stands* -- the question `actionStateMovesAllowed` above deliberately does not
// answer, because refusing an unreachable edge is `applyStateMove`'s BAD_REQUEST and a
// different sentence.
//
// It is asked here for a different purpose: `_actions` is the per-row list of commands
// worth drawing, and a command whose first move the machine has no path to is a button
// whose only outcome is that 400. Before this, `actionOfferable` judged a command by the
// approval policy standing in front of it and by whether the record was closed, and never
// by the one thing a lifecycle is: an order. A delivered contract console's acceptance
// review filed it as a blocker -- 「在'业务确认'状态直接点击'财务操作完成'；结果：POST 返回
// 200 且节点推进到'财务操作'，绕过业务确认」 -- the command for a later node offered on a
// record standing at an earlier one.
//
// The same walk, and the same silence about what it cannot read: a target whose field has
// no machine, or a machine with no transitions, leaves the command offered. That case is a
// contract defect `unreachableCommandTargets` reports out loud, and withholding the button
// would swap it for a control that silently does not exist. `availableCommands` on the
// client draws the identical line, so the two answers agree row by row.
export function actionStateMovesReachable(
  plan: DomainPlan,
  entityName: string,
  actionId: string,
  record: Record<string, unknown>,
  resolveMachine: (field: unknown) => { field: string; transitions: DomainTransition[] } | null,
): boolean {
  const walked: Record<string, unknown> = { ...record };
  for (const target of actionStateTargets(plan, entityName, actionId)) {
    const machine = resolveMachine(target.field);
    if (!machine || machine.transitions.length === 0) continue;
    const from = String(walked[machine.field] ?? '');
    // `applyStateMove` refuses `from === to` before it looks at an edge, so a wildcard
    // `from` does not make a command that moves nowhere worth drawing.
    if (from === target.to) return false;
    const admits = machine.transitions.some(item => item.to === target.to
      && (item.from.includes('*') || item.from.includes(from)));
    if (!admits) return false;
    walked[machine.field] = target.to;
  }
  return true;
}

// The state change an ordinary `update` is allowed to carry.
//
// `manusDomain.transition` looks the edge up in the machine and refuses what the machine
// does not declare. `manusDomain.update` did not look at all: it merged whatever the form
// sent over the stored record, so a lifecycle column was a plain writable field to anyone
// holding `update`. Every declared machine — its order, its terminal states, the approval
// gate standing between two of them — was advisory the moment a role could type the far end
// of it into the edit dialog.
//
// Measured on a delivered HR console whose PRD states five machines. The acceptance review
// recorded 「HR 专员或用人经理可能通过普通编辑直接修改阶段，绕过正式 transition」 and scored
// 状态机与审批 9/15 for it: 招聘中 -> 已关闭 without passing 暂停, 草稿 -> 已批准 without the
// approval the same contract requires, and no audit row saying a state had moved, because
// as far as the server was concerned none had.
//
// What this refuses is the *edge*, not the door. A role holding `update` may still walk a
// record along a transition the machine declares — narrowing it further would strand every
// role granted `updateFields: ["status"]` and no `transitions`, which is a real and common
// grant. What it can no longer do is arrive somewhere the machine has no path to.
//
// Three cases are deliberately not moves. A machine with no transitions is a taxonomy and
// its column is an ordinary select. A record whose state column is empty is being given its
// first value rather than moved off one. And a value equal to the stored one is a form
// resubmitting what it read.
export function unreachableStateEdit(
  plan: Pick<DomainPlan, 'stateMachines'>,
  entityName: string,
  current: Record<string, unknown>,
  submitted: Record<string, unknown>,
): { field: string; from: string; to: string; reachable: string[] } | null {
  for (const machine of plan.stateMachines) {
    if (machine.entity !== entityName) continue;
    const transitions = machine.transitions ?? [];
    if (transitions.length === 0) continue;
    if (!Object.prototype.hasOwnProperty.call(submitted, machine.field)) continue;
    const value = submitted[machine.field];
    if (value === undefined || value === null || value === '') continue;
    const from = current[machine.field];
    if (from === undefined || from === null || from === '') continue;
    const [before, after] = [String(from), String(value)];
    if (before === after) continue;
    const admits = transitions.some(
      item => item.to === after && (item.from.includes('*') || item.from.includes(before)),
    );
    if (admits) continue;
    return {
      field: machine.field,
      from: before,
      to: after,
      reachable: [...new Set(transitions
        .filter(item => item.from.includes('*') || item.from.includes(before))
        .map(item => item.to))],
    };
  }
  return null;
}

// The roles an edge names, whichever key it was written under. The compiler now writes
// `allowedRoles`; a plan compiled before it did carries the author's `roles`, and a
// spelling the runtime does not read is a restriction that never held.
export function transitionAllowedRoles(transition: DomainTransition): string[] {
  const spelled = (transition as { roles?: unknown }).roles;
  const declared = Array.isArray(transition.allowedRoles) ? transition.allowedRoles : Array.isArray(spelled) ? spelled : [];
  return declared.filter((role): role is string => typeof role === 'string' && role !== '');
}
