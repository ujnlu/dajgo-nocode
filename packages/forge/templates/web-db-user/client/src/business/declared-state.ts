import type { EntityContract, StateMachineContract } from './types';

/** Match the same entity, origin and target as the server transition resolver. */
export function transitionReceiptFor(machines: readonly StateMachineContract[], entity: string, record: Readonly<Record<string, unknown>>, to: string) {
  for (const machine of machines) {
    if (machine.entity !== entity) continue;
    const from = String(record[machine.field] ?? '');
    if (from === to) continue;
    const edge = machine.transitions.find(item => item.to === to
      && (item.from.includes('*') || item.from.includes(from)));
    // Stop at the resolved edge even if it has no receipt. A later machine must not
    // contribute a receipt to a transition the server resolved on this machine.
    if (edge) return edge.receipt;
  }
  return undefined;
}

/** State restrictions need a declared field; ambiguous metadata never grants edits. */
export function periodStateEditable(entities: readonly Pick<EntityContract, 'name' | 'stateField'>[], machines: readonly StateMachineContract[], entity: string, current: Readonly<Record<string, unknown>> | undefined, allowed?: readonly string[]): boolean {
  if (!current) return false;
  if (!allowed) return true;
  const declared = entities.find(item => item.name === entity)?.stateField;
  const lifecycleFields = [...new Set(machines.filter(item => item.entity === entity && item.lifecycle).map(item => item.field))];
  const field = declared || (lifecycleFields.length === 1 ? lifecycleFields[0] : undefined);
  return Boolean(field && allowed.includes(String(current[field])));
}
