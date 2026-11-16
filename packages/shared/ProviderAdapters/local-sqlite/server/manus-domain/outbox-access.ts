import type { DomainActor } from './types';

type Message = { payload?: Record<string, unknown> };
type Readable = (entity: string, id: string) => boolean;

/** A notification is another projection of its source record, never a new grant. */
export function outboxVisibleTo(message: Message, actor: DomainActor, administrator: boolean, readable: Readable): boolean {
  const payload = message.payload ?? {};
  const hasAudience = Array.isArray(payload.recipientRoles) || Array.isArray(payload.recipientIds);
  if (hasAudience) {
    const roles = Array.isArray(payload.recipientRoles) ? payload.recipientRoles : [];
    const ids = Array.isArray(payload.recipientIds) ? payload.recipientIds : [];
    if (!roles.includes(actor.role) && !ids.includes(actor.id)) return false;
  }
  if (typeof payload.entity === 'string' && typeof payload.recordId === 'string') {
    return readable(payload.entity, payload.recordId);
  }
  // Legacy operational messages have no record reference; only an operator may see them.
  return administrator;
}

export function outboxRetryAllowed(message: Message, actor: DomainActor, administrator: boolean, readable: Readable): boolean {
  return administrator && outboxVisibleTo(message, actor, administrator, readable);
}
