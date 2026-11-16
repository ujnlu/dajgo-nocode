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

// Barbearia Imperial — o que o contrato não diz:
//  1. o preço do agendamento é o preço do serviço no momento da reserva (Corte 45, Barba 35, Corte+Barba 70);
//  2. o mesmo barbeiro não recebe dois clientes no mesmo dia e horário — a agenda é o produto;
//  3. um agendamento cancelado ou já atendido não muda de data, horário, serviço ou barbeiro.
type Row = { id: string } & Record<string, unknown>;
const selectRows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?');
const rowsOf = (entity: string): Row[] => (selectRows.all(entity) as { id: string; data: string }[])
  .map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value) || 0);
const text = (value: unknown): string => (value === null || value === undefined ? '' : String(value)).trim();
const sameRecord = (row: Row, reference: unknown, identity: string): boolean => { const key = text(reference); return key !== '' && (row.id === key || text(row[identity]) === key); };
const findRow = (entity: string, reference: unknown, identity: string): Row | undefined => rowsOf(entity).find(row => sameRecord(row, reference, identity));
const refuse = (message: string): never => { throw new DomainRepositoryError('BAD_REQUEST', message); };

/** O horário já está ocupado com esse barbeiro nesse dia? Cancelados liberam a vaga.
 *
 *  Uma referência de relação chega de duas formas: o formulário grava o id da linha e a
 *  semente grava o `primaryField` (o nome do barbeiro). Comparar as duas como texto nunca
 *  casa — medido nesta agenda: a regra existia, o teste passava (id dos dois lados) e o
 *  navegador aceitou um segundo cliente no horário que a semente já ocupava. Resolva os
 *  dois lados para a mesma linha antes de comparar. */
function sameBarber(a: unknown, b: unknown): boolean {
  const left=findRow('Barbeiro', a, 'nome'); const right=findRow('Barbeiro', b, 'nome');
  return left !== undefined && right !== undefined && left.id === right.id;
}
function slotTaken(input: Values, exceptId?: string): boolean {
  return rowsOf('Agendamento').some(row => row.id !== exceptId
    && text(row.status) !== 'cancelado'
    && text(row.data) === text(input.data)
    && text(row.hora) === text(input.hora)
    && sameBarber(row.barbeiro, input.barbeiro));
}
function priceOf(input: Values): number {
  const servico = findRow('Servico', input.servico, 'nome');
  return servico ? num(servico.preco) : 0;
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity !== 'Agendamento') return input;
    const barbeiro = findRow('Barbeiro', input.barbeiro, 'nome');
    if (!barbeiro) throw new DomainRepositoryError('BAD_REQUEST', 'Escolha um barbeiro da casa');
    if (slotTaken(input)) refuse(`${text(barbeiro.nome)} já tem um cliente em ${text(input.data)} às ${text(input.hora)} — escolha outro horário`);
    return { ...input, preco: priceOf(input), status: text(input.status) || 'confirmado' };
  },
  beforeUpdate(input, context) {
    const current = context.record as Row | undefined;
    if (context.entity !== 'Agendamento' || !current) return input;
    if (['cancelado', 'atendido'].includes(text(current.status))
      && ['data', 'hora', 'servico', 'barbeiro'].some(key => key in input)) {
      refuse(`Agendamento ${text(current.codigo)} está ${text(current.status)}: data, horário, serviço e barbeiro não mudam mais`);
    }
    const merged = { ...current, ...input } as Values;
    if (['data', 'hora', 'barbeiro'].some(key => key in input) && slotTaken(merged, current.id)) {
      refuse(`Esse horário já está ocupado com ${text(findRow('Barbeiro', merged.barbeiro, 'nome')?.nome ?? '')}`);
    }
    return 'servico' in input ? { ...input, preco: priceOf(merged) } : input;
  },
};
