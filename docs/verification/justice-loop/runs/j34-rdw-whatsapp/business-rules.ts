import type { MutationAuthorizationContext } from './mutation-authorization';
// The rules this business has that no contract can state -- and the one file in
// `server/manus-domain/` the compiler never rewrites.
//
// Everything else in this directory is copied out of the provider adapter on every
// `scaffold`, `force: true`, so an edit there is not overwritten so much as deleted.
// A real run learned that the expensive way: it wrote ~200 lines of a barbershop's own
// rules -- overlapping-appointment refusal, marking a slot reserved when it is booked and
// free again when the booking is cancelled, opening a profile for a new account -- into
// `repository.ts`, and then had to `cp` the file to /tmp and back around each of the two
// rebuilds that followed. Every static gate passed either way; the rules would have been
// gone on the next scaffold with nothing reporting their absence.
//
// So the rules live here and `repository.ts` calls them. That split is what lets both
// halves keep moving: the compiler goes on shipping fixes to `repository.ts` (permission
// scopes, version conflicts, the audit trail), and this file stays yours.
//
// What belongs here is what the contract cannot say: a refusal that has to read other
// rows (does this appointment overlap another one for the same barber), a value derived
// from a related record (the end time is the slot's start plus the service's duration), a
// side effect on a *different* record (the slot this booking consumes). What does not
// belong here is anything the payload can already declare -- permissions, state machines,
// assignment rules, `generatedOnCreate`, workflow steps. A rule written here is invisible
// to `verify`, so a rule the contract could have carried is one the gates stopped seeing.
//
// Refuse by throwing `DomainRepositoryError`; the code chooses the HTTP status the client
// sees -- `CONFLICT` for a double booking (409), `FORBIDDEN` for an authority the roles
// grant too broadly (403), `BAD_REQUEST` for values that do not fit each other (400).
// Anything else thrown here is a 500, which is the honest answer for a bug in a rule.
import { DomainRepositoryError } from './error';
import type { DomainActor, StoredDomainRecord } from './types';

import type { ScheduledJob } from './scheduled-job-types';
import { randomUUID } from 'node:crypto';
import { domainDatabase } from './database';
export type { ScheduledJob } from './scheduled-job-types';

export { DomainRepositoryError };

/** Which write is running, and against what. `record`/`to` are absent on a create. */
export type BusinessRuleContext = {
  readonly entity: string;
  readonly actor: DomainActor;
  /** The stored row before this write. Absent on create. */
  readonly record?: StoredDomainRecord;
  /** The state being moved to. Present on a transition, a state-moving action or primary-state update. */
  readonly to?: string;
  /** Normalized candidate values for this transition; record remains the stored row. */
  readonly values?: Readonly<Record<string, unknown>>;
};

type Values = Record<string, unknown>;

export type BusinessRules = {
  /** Optional restricted system maintenance; ordinary products schedule nothing. */
  readonly scheduledJobs?: readonly ScheduledJob[];
  authorizeMutation?(context: MutationAuthorizationContext): boolean;
  /**
   * The values a create will be prepared from. Return a replacement to derive fields the
   * client did not send (or must not choose); return nothing to leave them as submitted.
   * Runs after the permission check, so a denied actor never reaches it.
   */
  beforeCreate?(input: Values, context: BusinessRuleContext): Values | void;
  /** The record exists. Side effects on other entities go here; it is re-read afterwards. */
  afterCreate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  /** Same contract as `beforeCreate`, with `context.record` carrying the stored row. */
  beforeUpdate?(input: Values, context: BusinessRuleContext): Values | void;
  /**
   * Ordinary update is persisted; context.record is the old row, record is the new row.
   * Runs before transitioned-record workflows. Synchronous only: throwing rolls back
   * the write and same-database effects. Does not cover internal action/transition writes.
   */
  afterUpdate?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  /**
   * Ordinary remove succeeded; record and context.record carry the deleted row.
   * Synchronous only, in the same transaction: throwing rolls back deletion and effects.
   * Queue external work in the database; never start asynchronous work in either hook.
   */
  /**
   * The row is about to be removed: authorization has passed, the referential check has
   * not run yet. This is where a rule releases what it created for this row -- an
   * afterCreate that wrote a dependent (the cleaning task a booking spawns, the ledger
   * line a sale opens) leaves a required reference behind, and without this hook every
   * such parent answers 409「还有 N 条记录引用它」forever, with no seam to let go of the
   * rows that never started. Delete or detach the dependents here; leave the ones that
   * did start and the referential check will still name them. Same transaction, so a
   * throw rolls back everything and a refusal thrown here is the answer the client sees.
   */
  beforeRemove?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  /** After a successful deletion, inside the same transaction. */
  afterDelete?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  /**
   * A state move the machine allows and the roles permit. Throw to refuse it for a reason
   * only this business knows. Covers `transition`, a command whose workflow moves
   * the state, and ordinary update of the entity's primary state field.
   */
  beforeTransition?(context: BusinessRuleContext): void;
  /** The move is persisted. Side effects on other records go here. */
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};

// RDW Atendimento WhatsApp — o que o contrato não sabe dizer:
//  1. Mensagem duplicada (mesmo ID do WhatsApp na mesma conversa, ou mesmo texto/tipo no mesmo minuto) é recusada — nada aparece duas vezes.
//  2. O primeiro link do texto vira `link` (clicável, azul); a conversa recebe lastMessageAt / unreadCount; ler zera as não lidas.
//  3. Automação: a primeira mensagem recebida de uma conversa dispara o fluxo de boas-vindas; com um menu ativo, uma entrada inválida
//     recebe a resposta pré-programada de erro na PRIMEIRA vez (uma vez por conversa). Contato com código WhatsApp alterado: automações pausadas.
//  4. Transmissão: destinatários = contatos da etiqueta (ou todos); enviar cria um envio por destinatário e uma mensagem na conversa de cada um;
//     agendar exige data futura; transmissão já enviada não se edita.
type Row = { id: string } & Record<string, unknown>;
const selectRows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?');
const writeRow = domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?');
const insertRow = domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)');
const rowsOf = (entity: string): Row[] => (selectRows.all(entity) as { id: string; data: string }[])
  .map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const saveRow = (entity: string, row: Row): void => { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); };
const addRow = (entity: string, data: Record<string, unknown>, actor: DomainActor): Row => {
  const id = randomUUID(); const now = Date.now();
  insertRow.run(entity, id, actor.id ?? null, actor.tenantId ?? null, JSON.stringify(data), now, now);
  return { ...data, id };
};
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value) || 0);
const text = (value: unknown): string => (value === null || value === undefined ? '' : String(value)).trim();
const sameRecord = (row: Row, reference: unknown, identity: string): boolean => { const key = text(reference); return key !== '' && (row.id === key || text(row[identity]) === key); };
const findRow = (entity: string, reference: unknown, identity: string): Row | undefined => rowsOf(entity).find(row => sameRecord(row, reference, identity));
const nowIso = (): string => new Date().toISOString();
const URL_RE = /https?:\/\/[^\s<>"']+/iu;
export const firstLink = (body: unknown): string => { const m = URL_RE.exec(text(body)); return m ? m[0].replace(/[).,;]+$/u, '') : ''; };
const minuteOf = (iso: unknown): string => text(iso).slice(0, 16);
const summaryOf = (input: Values): string => {
  const body = text(input.body); const kind = text(input.kind);
  const head = body ? body.replace(/\s+/gu, ' ').slice(0, 60) : ({ imagem: '[imagem]', video: '[vídeo]', audio: '[áudio]', documento: '[documento]' } as Record<string, string>)[kind] ?? '[mensagem]';
  return `${text(input.direction) === 'recebida' ? '←' : '→'} ${head}`;
};
const messagesOf = (conversation: Row): Row[] => rowsOf('Message').filter(m => sameRecord(conversation, m.conversation, 'title'));
function refreshConversation(reference: unknown): void {
  const conversation = findRow('Conversation', reference, 'title'); if (!conversation) return;
  const messages = messagesOf(conversation);
  const last = messages.map(m => text(m.sentAt)).filter(Boolean).sort().at(-1) ?? '';
  const unread = messages.filter(m => text(m.direction) === 'recebida' && m.read !== true).length;
  if (text(conversation.lastMessageAt) !== last || num(conversation.unreadCount) !== unread) saveRow('Conversation', { ...conversation, lastMessageAt: last, unreadCount: unread });
}
const activeFlows = (trigger: string): Row[] => rowsOf('AutoReplyFlow').filter(f => f.active === true && text(f.trigger) === trigger).sort((a, b) => num(a.order) - num(b.order));
function autoReply(conversation: Row, flow: Row, actor: DomainActor): Row {
  const buttons = text(flow.buttons); const body = buttons ? `${text(flow.message)}\n${buttons.split(';').map(b => b.trim()).filter(Boolean).map((b, i) => `${i + 1}) ${b}`).join('\n')}` : text(flow.message);
  const row = addRow('Message', { summary: `⚙ ${text(flow.name)}`, conversation: conversation.id, direction: 'automatica', kind: 'texto', body, link: firstLink(body), sentAt: nowIso(), read: true, whatsappMessageId: `auto-${randomUUID().slice(0, 8)}` }, actor);
  return row;
}
const contactsForBroadcast = (broadcast: Row): Row[] => {
  const contacts = rowsOf('Contact');
  if (!text(broadcast.tagFilter)) return contacts;
  const tag = findRow('Tag', broadcast.tagFilter, 'name'); if (!tag) return [];
  const tagged = new Set(rowsOf('ContactTag').filter(ct => sameRecord(tag, ct.tag, 'name')).map(ct => text(ct.contact)));
  return contacts.filter(c => tagged.has(c.id) || tagged.has(text(c.name)));
};
const labelOf = (contact: Row | undefined, other: Row | undefined, otherIdentity: string): string => `${text(contact?.name) || '?'} · ${text(other?.[otherIdentity]) || '?'}`;

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    switch (context.entity) {
      case 'Message': {
        const conversation = findRow('Conversation', input.conversation, 'title');
        const sentAt = text(input.sentAt) || nowIso();
        if (conversation) {
          const siblings = messagesOf(conversation);
          const waId = text(input.whatsappMessageId);
          if (waId && siblings.some(m => text(m.whatsappMessageId) === waId)) throw new DomainRepositoryError('CONFLICT', `Mensagem duplicada: o ID ${waId} já existe nesta conversa`);
          const body = text(input.body);
          if (siblings.some(m => text(m.direction) === text(input.direction) && text(m.kind) === text(input.kind) && text(m.body) === body && minuteOf(m.sentAt) === minuteOf(sentAt) && (body !== '' || text(m.media) === text(input.media)))) {
            throw new DomainRepositoryError('CONFLICT', 'Mensagem duplicada: o mesmo conteúdo já foi registrado nesta conversa neste minuto');
          }
        }
        const read = text(input.direction) === 'recebida' ? input.read === true : true;
        return { ...input, sentAt, read, link: firstLink(input.body), summary: summaryOf({ ...input, body: input.body }) };
      }
      case 'Broadcast': return { ...input, recipientCount: contactsForBroadcast({ id: '', ...input } as Row).length };
      case 'ContactTag': { const contact = findRow('Contact', input.contact, 'name'); const tag = findRow('Tag', input.tag, 'name');
        if (contact && tag && rowsOf('ContactTag').some(ct => sameRecord(contact, ct.contact, 'name') && sameRecord(tag, ct.tag, 'name'))) throw new DomainRepositoryError('CONFLICT', `${text(contact.name)} já tem a etiqueta ${text(tag.name)}`);
        return { ...input, label: labelOf(contact, tag, 'name'), taggedAt: text(input.taggedAt) || nowIso() }; }
      case 'BroadcastDelivery': { const contact = findRow('Contact', input.contact, 'name'); const broadcast = findRow('Broadcast', input.broadcast, 'title'); return { ...input, label: labelOf(contact, broadcast, 'title') }; }
      case 'Conversation': return { ...input, unreadCount: 0, lastMessageAt: '' };
      default: return input;
    }
  },
  afterCreate(record, context) {
    const row = record as Row;
    if (context.entity !== 'Message') return;
    refreshConversation(row.conversation);
    if (text(row.direction) !== 'recebida') return;
    const conversation = findRow('Conversation', row.conversation, 'title'); if (!conversation) return;
    const contact = findRow('Contact', conversation.contact, 'name');
    if (contact?.autoRepliesPaused === true) return; // código do WhatsApp mudou: nada é enviado automaticamente
    const received = messagesOf(conversation).filter(m => text(m.direction) === 'recebida');
    if (received.length === 1) { for (const flow of activeFlows('boas_vindas')) autoReply(conversation, flow, context.actor); }
    const menu = activeFlows('menu')[0];
    if (menu) {
      const options = text(menu.buttons).split(';').map(b => b.trim()).filter(Boolean);
      const body = text(row.body).toLowerCase();
      const valid = options.some((o, i) => body === String(i + 1) || body === o.toLowerCase());
      const alreadyWarned = messagesOf(conversation).some(m => text(m.direction) === 'automatica' && text(m.summary).includes('⚙') && activeFlows('erro_entrada').some(f => text(m.summary) === `⚙ ${text(f.name)}`));
      if (!valid && received.length > 1 && !alreadyWarned) { for (const flow of activeFlows('erro_entrada')) autoReply(conversation, flow, context.actor); }
    }
    refreshConversation(row.conversation);
  },
  beforeUpdate(input, context) {
    const current = context.record as Row | undefined;
    switch (context.entity) {
      case 'Contact': {
        if (!current) return input;
        if ('whatsappId' in input && text(input.whatsappId) !== text(current.whatsappId)) return { ...input, autoRepliesPaused: true };
        return input;
      }
      case 'Broadcast': {
        if (current && text(current.status) === 'enviada' && Object.keys(input).some(k => !['status'].includes(k))) throw new DomainRepositoryError('BAD_REQUEST', 'Transmissão já enviada não pode ser editada');
        const merged = { ...(current ?? {}), ...input } as Row;
        return { ...input, recipientCount: contactsForBroadcast(merged).length };
      }
      case 'Message': { if (!current) return input; const merged = { ...current, ...input }; return { ...input, ...('body' in input ? { link: firstLink(input.body) } : {}), summary: summaryOf(merged) }; }
      default: return input;
    }
  },
  afterUpdate(record, context) {
    const row = record as Row;
    if (context.entity === 'Message') refreshConversation(row.conversation);
    return undefined;
  },
  afterDelete(record, context) {
    const row = record as Row;
    if (context.entity === 'Message') refreshConversation(row.conversation);
  },
  beforeTransition(context) {
    const row = context.record as Row | undefined; if (!row) return;
    if (context.entity === 'Broadcast' && context.to === 'agendada') {
      const when = Date.parse(text(row.scheduledFor));
      if (!Number.isFinite(when) || when <= Date.now()) throw new DomainRepositoryError('BAD_REQUEST', 'Agende para uma data e hora futuras');
    }
    if (context.entity === 'Broadcast' && context.to === 'enviada' && contactsForBroadcast(row).length === 0) throw new DomainRepositoryError('BAD_REQUEST', 'Nenhum destinatário: a etiqueta escolhida não tem contatos');
  },
  afterTransition(record, context) {
    const row = record as Row;
    if (context.entity === 'Broadcast' && context.to === 'enviada') {
      const sentAt = nowIso(); const recipients = contactsForBroadcast(row);
      for (const contact of recipients) {
        addRow('BroadcastDelivery', { label: labelOf(contact, row, 'title'), broadcast: row.id, contact: contact.id, status: 'entregue', deliveredAt: sentAt }, context.actor);
        let conversation = rowsOf('Conversation').find(c => sameRecord(contact, c.contact, 'name') && text(c.status) === 'aberta') ?? rowsOf('Conversation').find(c => sameRecord(contact, c.contact, 'name'));
        if (!conversation) conversation = addRow('Conversation', { title: `Transmissão · ${text(contact.name)}`, contact: contact.id, agent: '', status: 'aberta', unreadCount: 0, lastMessageAt: '' }, context.actor);
        addRow('Message', { summary: `→ ${text(row.message).slice(0, 60)}`, conversation: conversation.id, direction: 'enviada', kind: 'texto', body: text(row.message), link: firstLink(row.message), sentAt, read: true, whatsappMessageId: `bc-${row.id.slice(0, 8)}-${contact.id.slice(0, 8)}` }, context.actor);
        refreshConversation(conversation.id);
      }
      saveRow('Broadcast', { ...row, sentAt, recipientCount: recipients.length });
    }
    if (context.entity === 'Conversation' && context.to === 'fechada') {
      for (const m of messagesOf(row).filter(m => m.read !== true)) saveRow('Message', { ...m, read: true });
      refreshConversation(row.id);
    }
  },
};
