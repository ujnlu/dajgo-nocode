import { AsyncLocalStorage } from 'node:async_hooks';
import { DomainRepositoryError } from './error';
import type { DomainActor, DomainPlan } from './types';

export type SensitiveOperation = {
  entity: string; id: string; expectedVersion: number; operation: string;
};
type Request = SensitiveOperation & {
  actor: DomainActor;
  principal: string | null;
  verify: () => boolean;
};
// Only the HTTP adapter installs this closure. No authorization bit travels through
// actor, business values, receipts or idempotency. A nested product hook cannot borrow
// the request for another record, version or operation.
const requests = new AsyncLocalStorage<Request>();
export function withSensitiveRequest<T>(request: Request, work: () => T): T {
  return requests.run(request, work);
}
function matches(request: Request, operation: SensitiveOperation, actor: DomainActor) {
  return request.actor.id === actor.id && request.actor.role === actor.role
    && request.entity === operation.entity && request.id === operation.id
    && request.expectedVersion === operation.expectedVersion && request.operation === operation.operation;
}
export function sensitivePrincipal(operation: SensitiveOperation, actor: DomainActor): string | null {
  const request = requests.getStore();
  return request && matches(request, operation, actor) ? request.principal : null;
}
export function requireSensitivePassword(operation: SensitiveOperation, actor: DomainActor): void {
  const request = requests.getStore();
  if (!request || !matches(request, operation, actor) || !request.principal || !request.verify()) {
    throw new DomainRepositoryError('FORBIDDEN', 'Sensitive operation authentication failed');
  }
}

// Public writes must not enter a protected target, even from a blank/invalid source,
// or erase a protected lifecycle to bypass it in a second request. Ordinary same-state
// saves and entities with no policy retain their existing behavior.
export function assertOrdinaryStateWrite(
  plan: DomainPlan, entity: string, current: Record<string, unknown> | null,
  candidate: Record<string, unknown>, trustedMove?: { field: string; to: string },
) {
  for (const machine of plan.stateMachines.filter(item => item.entity === entity)) {
    const protectedEdges = machine.transitions.filter(edge => edge.reauth);
    if (!protectedEdges.length || !Object.hasOwn(candidate, machine.field)) continue;
    const before = current?.[machine.field], after = candidate[machine.field];
    if (current && before === after) continue;
    if (trustedMove?.field === machine.field && trustedMove.to === after) continue;
    if ((current && (after == null || after === '')) || protectedEdges.some(edge => edge.to === after)) {
      throw new DomainRepositoryError('FORBIDDEN', 'Use a sensitive operation to change this state');
    }
  }
}
