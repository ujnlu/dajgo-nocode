// A record that has reached the end of its lifecycle, and what that closes.
//
// Every generated contract already says where a lifecycle ends: `terminalType` on a
// transition, written by the pack compiler and carried in `DomainTransition`. Measured
// over the 416 shipped packs it is on 2,140 transitions, landing on **1,237 states across
// 813 machines in 395 packs** -- and until this file nothing read it. `render-brief`
// printed it, `open-shell` marked the transition `terminal: true` for the client, and the
// server let a 已完成 order, an 已归档 case and an 已拒绝 application go on being edited
// like a draft. 838 of those entities grant `update` to a role that is not unrestricted,
// so on nearly every pack in the corpus the row's 编辑 button was live on a record whose
// own contract says the work is over.
//
// This is the shape ERPNext/Frappe calls `docstatus`: a document is a draft until it is
// submitted, and a submitted document is read-only -- amend it or cancel it, never edit
// it. 15 of 21 HR doctypes sampled from frappe/hrms are `is_submittable`, and every one of
// them carries `amended_from`. The lesson generalises past HR, which is why the rule lives
// here and not in a pack: an approved leave application and a closed maintenance work
// order are the same problem, and the corpus had already declared both.
//
// **Closed is computed, never declared.** A state is closed when a transition carrying
// `terminalType` lands on it *and no transition leaves it*. The second half is what keeps
// this honest: 156 terminal targets in the corpus do have an outgoing transition -- a
// 已取消 that can be reopened, an 已拒绝 that can be resubmitted -- and those are not
// closed, however they are labelled. A `from: ["*"]` transition leaves every state, so a
// machine holding one closes nothing at all (2 machines in the corpus).
import type { DomainTransition } from './types';

/** One state machine, as `DomainPlan.stateMachines` carries it. */
export type StateMachineShape = {
  readonly entity: string;
  readonly field: string;
  readonly transitions: readonly DomainTransition[];
};

/**
 * The states of one machine no transition leaves, and at least one terminal transition
 * reaches.
 */
export function closedStatesOf(machine: StateMachineShape): ReadonlySet<string> {
  const leaves = new Set<string>();
  for (const transition of machine.transitions) {
    for (const from of transition.from ?? []) {
      // The wildcard leaves everything, so it closes nothing.
      if (from === '*') return new Set();
      if (from) leaves.add(from);
    }
  }
  const closed = new Set<string>();
  for (const transition of machine.transitions) {
    if (!transition.terminalType || !transition.to) continue;
    if (!leaves.has(transition.to)) closed.add(transition.to);
  }
  return closed;
}

/**
 * The lifecycle this record has finished, or `null` while it is still running.
 *
 * `machines` is every machine declared for the record's entity — an entity may carry more
 * than one, and finishing *any* of them closes the record: a case whose 审批状态 is 已驳回
 * is over whether or not its 处理阶段 still has moves left.
 */
export function closedBy(
  machines: readonly StateMachineShape[],
  record: Readonly<Record<string, unknown>>,
): { readonly field: string; readonly state: string } | null {
  for (const machine of machines) {
    const state = record[machine.field];
    if (typeof state !== 'string' || state === '') continue;
    if (closedStatesOf(machine).has(state)) return { field: machine.field, state };
  }
  return null;
}
