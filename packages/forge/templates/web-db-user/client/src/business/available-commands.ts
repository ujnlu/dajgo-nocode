// Which declared commands are worth drawing on *this* record.
//
// This function was referenced by name in three files before it was written.
// `state-move-authority.ts` says its walk is "simulated the way `availableCommands` on the
// client simulates it"; `contract-commands.mjs` and `action-write-effects.test.mjs` both
// explain what it does with an empty effect list. It did not exist. So the four facts
// compiled for it -- `stateEffects`, `writeEffects` and `showWhen` on the action, and
// `_actions` stamped per row by the server -- were projected into every contract and read
// by nobody, and every command button in every generated product was drawn on every row
// whatever state that row was in.
//
// What that costs is not cosmetic. An acceptance review of a delivered contract console
// filed two blockers, and this is the second: 「在'业务确认'状态直接点击'财务操作完成'；
// 结果：POST 返回 200 且节点推进到'财务操作'，绕过业务确认」. The approval chain's ordering
// was declared, the server's own `applyStateMove` reads it -- and the button for a later
// node was drawn on a record standing at an earlier one, which is the whole of what an
// operator needs to skip it wherever the machine's edge happens to admit the jump.
//
// The rule is the one the server applies, run before the click instead of after it:
//
//   - `showWhen` — the command's own availability rule, when it declares one.
//   - `stateEffects` — every state move the command performs, walked in order, each judged
//     from where the previous one left the record. This is `applyStateMove`'s edge lookup,
//     including its `from === to` refusal.
//   - `writeEffects` — a command whose whole content is literals the record already holds
//     is a click that cannot change anything.
//
// And the rule it does *not* apply: anything it cannot read. A `stateEffects` entry whose
// field has no machine in the contract, or a machine with no transitions, leaves the
// command offered -- the server refuses it out loud (`400 No state machine for action`) and
// `unreachableCommandTargets` reports it as a contract defect. Withholding the button would
// swap a defect somebody can see for a control that silently does not exist. Same reason
// `actionStateMovesAllowed` gives for the same case on the server.
//
// Pure, and in its own file rather than inside `records.ts`, because `records.ts` imports
// react and a path alias and cannot be loaded by a test runner. This imports one type,
// which type-stripping erases, so `node --test` runs the function the product runs.

import type { ActionContract, DomainRecord, StateMachineContract } from './types';

/** Why a command is not offered on this record. `null` when it is. */
export type CommandRefusal = 'state' | 'no-op';

export type AvailableCommand = ActionContract & {
  /** False when this actor holds the command but not on this row. Draw it disabled. */
  readonly allowed: boolean;
};

/**
 * Whether running this command on this record could change anything the server would let
 * it change. `null` means yes.
 */
export function commandRefusal(
  action: ActionContract,
  record: DomainRecord,
  machines: readonly StateMachineContract[],
): CommandRefusal | null {
  const showWhen = action.showWhen;
  if (showWhen && !showWhen.values.includes(String(record[showWhen.field] ?? ''))) {
    return 'state';
  }
  // Per column, because one command may move two machines, or one machine twice. The
  // server runs every step and stops at the first illegal one, so a reader that judges
  // only the first move cannot tell whether the command will run.
  const walked = new Map<string, string>();
  for (const effect of action.stateEffects ?? []) {
    const machine = machines.find(candidate => candidate.field === effect.field);
    // Unreadable, not illegal. See the header.
    if (!machine || machine.transitions.length === 0) continue;
    const from = walked.get(machine.field) ?? String(record[machine.field] ?? '');
    // `applyStateMove` refuses a move to the state the record is already in, before it
    // looks at any edge. A wildcard `from` would otherwise admit it.
    if (from === effect.to) return 'state';
    const admits = machine.transitions.some(
      transition => transition.to === effect.to
        && (transition.from.includes('*') || transition.from.includes(from)),
    );
    if (!admits) return 'state';
    walked.set(machine.field, effect.to);
  }
  const writeEffects = action.writeEffects ?? [];
  // Every one of them, not any: a command writing two columns of which the record already
  // holds one still changes the other. Compiled only for commands whose every value is a
  // literal (see `actionWriteEffects`), so the comparison is the one the server makes.
  if (writeEffects.length > 0 && writeEffects.every(effect => record[effect.field] === effect.to)) {
    return 'no-op';
  }
  return null;
}

/**
 * The declared commands this record can still be the subject of, each marked with whether
 * this actor may run it.
 *
 * `allowedIds` is the row's own `_actions` where the server sent one, and the entity-wide
 * `permissions.actions` otherwise — the same fallback `useTransitions` makes, and for the
 * same reason: a grant scoped to a record cannot be answered per entity.
 *
 * Refused commands are dropped rather than disabled, because "this record is not at that
 * step" is a fact about the record and drawing it would say the opposite. A command this
 * *role* may not run stays drawn and disabled: that refusal is about the reader, and
 * hiding it reads as a shorter product.
 */
export function availableCommands(
  actions: readonly ActionContract[],
  record: DomainRecord | null | undefined,
  machines: readonly StateMachineContract[],
  allowedIds: readonly string[] | true,
): readonly AvailableCommand[] {
  // No record is a command bar over a list or a creation flow: there is no row to judge
  // against, and every projection here is a fact about one.
  if (!record) return actions.map(action => ({ ...action, allowed: allowedIds === true }));
  const stamped = Array.isArray(record._actions) ? record._actions : null;
  const granted = stamped ?? allowedIds;
  return actions
    .filter(action => commandRefusal(action, record, machines) === null)
    .map(action => ({
      ...action,
      allowed: granted === true || granted.includes(action.id),
    }));
}
