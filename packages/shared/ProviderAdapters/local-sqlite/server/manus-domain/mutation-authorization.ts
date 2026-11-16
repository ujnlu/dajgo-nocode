import type { DomainActor, StoredDomainRecord } from './types';

export type MutationAuthorizationContext = {
  entity: string;
  operation: 'create' | 'update' | 'delete';
  actor: DomainActor;
  record?: StoredDomainRecord;
  input?: Record<string, unknown>;
  phase: 'capability' | 'mutation';
};
export type MutationAuthorizationRules = {
  /** A read-only veto, evaluated only after the original grant. Never grants access. */
  authorizeMutation?(context: MutationAuthorizationContext): boolean;
};

function authorizationSnapshot(context: MutationAuthorizationContext): MutationAuthorizationContext {
  const snapshot = structuredClone(context);
  const seen = new WeakSet<object>();
  const freeze = (value: unknown): void => {
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  };
  freeze(snapshot);
  return snapshot;
}

export function mutationAuthorized(baseAllowed: boolean, rules: MutationAuthorizationRules, context: MutationAuthorizationContext): boolean {
  if (!baseAllowed) return false;
  if (!rules.authorizeMutation) return true;
  try { return rules.authorizeMutation(authorizationSnapshot(context)) === true; }
  catch { return false; }
}
