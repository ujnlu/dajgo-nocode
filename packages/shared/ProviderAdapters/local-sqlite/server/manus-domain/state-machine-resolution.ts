// Which machine a state change means, when the step that asks for it does not say.
//
// `set_state` may omit `field`, and an action's `statusValue` may arrive without a
// `statusField`. Both sites in `repository.ts` answered that with
// `stateMachines.find(m => m.entity === entityName)` -- the first machine in declaration
// order. On a real generated furniture catalogue that is `category` (Sofa/Chair/Table, a
// taxonomy with no transitions) rather than `publishState` (Draft/Published/Archived,
// the actual lifecycle); four of the twelve entities in that one app declare a taxonomy
// ahead of their lifecycle. Meanwhile forge's own `stateFieldOf` -- which decides the
// contract's `stateField`, which decides what the client draws and what the static gate
// checks -- prefers a transitions-carrying field. So the client and the server disagreed
// about which column an unqualified command moves, and the disagreement was silent: the
// server would have written the taxonomy, or refused a transition on it, while every
// surface watched the lifecycle.
//
// This is that rule, once, in the order forge uses:
//   1. a named field wins outright -- the caller said which column;
//   2. the entity's declared `stateField`, because it is the author's answer;
//   3. the machine that carries transitions, because a field with only options is a
//      taxonomy and a field with transitions is a lifecycle;
//   4. declaration order, which is all that is left when nothing distinguishes them.
//
// Extracted rather than inlined so it can be tested for what it does. `repository.ts`
// imports drizzle and cannot be loaded by a test runner; this file imports one type,
// which type-stripping erases, so `node --test` runs the real function the server runs.
import type { DomainPlan } from './types';

type PlanStateMachine = DomainPlan['stateMachines'][number];

// 同一个理由,低一层。
//
// 这个函数每次都 `stateMachines.filter` 再 `entities.find`,而它的答案只取决于
// (plan, entity, field) —— 与哪一行无关。`actionStateMovesReachable` 对每一行的每一条命令的
// 每一个状态目标调它一次,于是一个 60 行的列表把同样几个答案算了几百遍:实测记忆化上一层之后
// 一趟仍是 35.8ms,几乎全在这里。
//
// 与 `actionStateTargets` 一样按 plan 身份分桶。`null` 也要缓存 —— 「这个字段没有机器」是一个
// 答案,而用 `?? compute()` 的写法会让它每次都重算。
const MACHINE_CACHE = new WeakMap<object, Map<string, PlanStateMachine | null>>();

export function resolveActionStateMachine(
  plan: Pick<DomainPlan, 'entities' | 'stateMachines'>,
  entityName: string,
  field?: unknown,
): PlanStateMachine | null {
  let cache = MACHINE_CACHE.get(plan);
  if (!cache) {
    cache = new Map();
    MACHINE_CACHE.set(plan, cache);
  }
  const key = `${entityName}\u0000${typeof field === 'string' ? field : ''}`;
  if (cache.has(key)) return cache.get(key) ?? null;
  const resolved = computeActionStateMachine(plan, entityName, field);
  cache.set(key, resolved);
  return resolved;
}

function computeActionStateMachine(
  plan: Pick<DomainPlan, 'entities' | 'stateMachines'>,
  entityName: string,
  field?: unknown,
): PlanStateMachine | null {
  const named = typeof field === 'string' ? field : null;
  const candidates = plan.stateMachines.filter(
    machine => machine.entity === entityName && (named === null || machine.field === named),
  );
  if (named !== null) return candidates[0] ?? null;
  const declared = plan.entities.find(entity => entity.name === entityName)?.stateField;
  const byDeclaration = declared
    ? candidates.find(machine => machine.field === declared)
    : undefined;
  return byDeclaration
    ?? candidates.find(machine => (machine.transitions ?? []).length > 0)
    ?? candidates[0]
    ?? null;
}
