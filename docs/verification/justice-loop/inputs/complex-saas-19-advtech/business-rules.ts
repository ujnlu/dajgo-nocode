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

// ── 读另一张表的那一步，唯一正确的写法 ─────────────────────────────────────────
//
// 这个文件的开头说它的主要用途是「a refusal that has to read other rows」，而做这件事
// 有一个会静默失败的坑，实测踩过：**一个关系字段存的值有两种形状**。
//
//   - 种子数据写的是目标的 `primaryField`（`"RES-0004"`）
//   - 表单的关系下拉写的是目标的行 id（`"initial-reservation-4"`）
//
// 只按 id 查的 `WHERE entity = ? AND id = ?` 因此**查不到大约一半的真实记录**，而且
// 失败的方向是 fail-closed：查不到 → 当成「关联行不存在」→ 拒绝这次写入。它读起来
// 完全像规则在正常工作，直到有人走到测试没覆盖的那条路径。
//
// `repository.ts` 自己从不写单键版本 —— 它每一处关系解析都是
// `row.id === reference || row[primaryField] === reference`。手写规则必须照抄这个惯例。
//
// 可照抄的写法：
//
//   import { domainDatabase } from './database';
//
//   function relatedRow(entity: string, reference: unknown, primaryField: string) {
//     if (typeof reference !== 'string' || reference === '') return null;
//     const rows = domainDatabase
//       .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
//       .all(entity) as readonly { id: string; data: string }[];
//     for (const row of rows) {
//       const data = JSON.parse(row.data) as Record<string, unknown>;
//       // 两个键都认。少认一个,这条规则就会对一半的记录悄悄拒绝。
//       if (row.id === reference || data[primaryField] === reference) return { id: row.id, ...data };
//     }
//     return null;
//   }
//
//   export const businessRules: BusinessRules = {
//     beforeCreate(input, context) {
//       if (context.entity !== 'StayJournal') return;
//       const booking = relatedRow('Reservation', input.reservation, 'reservationCode');
//       // 查不到就说清楚是哪一条查不到 —— 一句 `throw` 而没有引用值,
//       // 读日志的人无法分辨「指错了」和「这条规则本身坏了」。
//       if (!booking) throw new DomainRepositoryError('BAD_REQUEST',
//         `找不到预订 ${String(input.reservation)}`);
//       if (booking.status === '已取消') throw new DomainRepositoryError('BAD_REQUEST',
//         '已取消的预订不能再写入住记录');
//     },
//   };
//
// ──────────────────────────────────────────────────────────────────────────────

// Empty, and an empty product is the correct default: a generated app with no rule of its
// own behaves exactly as it did before this seam existed. Fill in only the hooks you need.
import { randomUUID } from 'node:crypto';
import { domainDatabase } from './database';

// ── AdvTech Atendimento: as regras que o contrato não consegue dizer ─────────────
//
// 1. Chamado sem atendente é atribuído automaticamente ao Operador ativo do mesmo workspace
//    com menos chamados em aberto; o prazo de SLA nasce da prioridade (Urgente 4h, Alta 8h,
//    Média 24h, Baixa 72h) quando ninguém informa.
// 2. Lead que entra em «ligação» dispara uma chamada do call agent: nasce um CallRecord
//    agendado com o prompt ativo do workspace cujo gatilho é «ligação».
// 3. Pagamento aprovado ativa a assinatura que estava aguardando pagamento.
// 4. Assinatura sem valor recebe o preço do plano (×12 quando o ciclo é anual) e a data de
//    renovação segue o ciclo.
// 5. Chamado aberto pelo cliente final recebe conta e workspace do próprio cadastro.
// 6. Apagar um chamado leva junto a conversa dele; apagar um lead leva as chamadas que
//    nunca começaram (agendadas / falhas). Chamadas concluídas continuam segurando o lead.

type Row = Record<string, unknown> & { id: string };

function rowsOf(entity: string): Row[] {
  const rows = domainDatabase
    .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
    .all(entity) as readonly { id: string; data: string }[];
  return rows.map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
}

// Uma relação guarda ou o id da linha (formulário) ou o primaryField (semente). Aceita os dois.
function relatedRow(entity: string, reference: unknown, primaryField: string): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  for (const row of rowsOf(entity)) {
    if (row.id === reference || row[primaryField] === reference) return row;
  }
  return null;
}

function refersTo(value: unknown, row: Row, primaryField: string): boolean {
  return typeof value === 'string' && (value === row.id || value === row[primaryField]);
}

function patchRow(entity: string, id: string, patch: Record<string, unknown>): void {
  const current = domainDatabase
    .prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?')
    .get(entity, id) as { data: string } | undefined;
  if (!current) return;
  const data = { ...(JSON.parse(current.data) as Record<string, unknown>), ...patch };
  domainDatabase
    .prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify(data), new Date().toISOString(), entity, id);
}

function nextCode(entity: string, prefix: string): string {
  const stamp = new Date().toISOString().slice(0, 7).replace('-', '');
  const head = `${prefix}${stamp}-`;
  let max = 0;
  for (const row of rowsOf(entity)) {
    const code = typeof row.code === 'string' ? row.code : '';
    if (code.startsWith(head)) max = Math.max(max, Number(code.slice(head.length)) || 0);
  }
  return `${head}${String(max + 1).padStart(4, '0')}`;
}

const OPEN_TICKET = new Set(['Aberto', 'Em atendimento', 'Aguardando cliente']);
const SLA_HOURS: Record<string, number> = { Urgente: 4, Alta: 8, 'Média': 24, Baixa: 72 };

function openTicketsOf(member: Row): number {
  return rowsOf('Ticket').filter(row => OPEN_TICKET.has(String(row.status)) && refersTo(row.assignee, member, 'name')).length;
}

/** Operador ativo do workspace com menos chamados em aberto; null quando não há nenhum. */
function leastLoadedOperator(workspaceRef: unknown): Row | null {
  const workspace = relatedRow('Workspace', workspaceRef, 'name');
  if (!workspace) return null;
  const candidates = rowsOf('Member').filter(row => row.memberRole === 'Operador' && row.status === 'Ativo' && refersTo(row.workspace, workspace, 'name'));
  let best: Row | null = null;
  let bestLoad = Number.POSITIVE_INFINITY;
  for (const member of candidates) {
    const load = openTicketsOf(member);
    if (load < bestLoad) { best = member; bestLoad = load; }
  }
  return best;
}

function settleTicket(input: Values, current?: Row): Values | void {
  const next: Values = { ...input };
  const openedAt = typeof (input.openedAt ?? current?.openedAt) === 'string' ? String(input.openedAt ?? current?.openedAt) : new Date().toISOString();
  if (!current && !input.openedAt) next.openedAt = openedAt;
  const priority = String(input.priority ?? current?.priority ?? 'Média');
  if (!(input.dueAt ?? current?.dueAt) && SLA_HOURS[priority]) {
    next.dueAt = new Date(new Date(openedAt).getTime() + SLA_HOURS[priority] * 3600000).toISOString();
  }
  const assignee = input.assignee ?? current?.assignee;
  const mode = String(input.assignmentMode ?? current?.assignmentMode ?? 'Automática');
  if ((assignee === undefined || assignee === null || assignee === '') && mode !== 'Manual') {
    const operator = leastLoadedOperator(input.workspace ?? current?.workspace);
    if (operator) { next.assignee = operator.id; next.assignmentMode = 'Automática'; }
  }
  return next;
}

function settleSubscription(input: Values, current?: Row): Values | void {
  const plan = relatedRow('Plan', input.plan ?? current?.plan, 'name');
  if (!plan) return;
  const next: Values = { ...input };
  const cycle = String(plan.billingCycle ?? 'Mensal');
  const months = cycle === 'Anual' ? 12 : cycle === 'Trimestral' ? 3 : 1;
  const amountGiven = input.amount !== undefined && input.amount !== null && input.amount !== '';
  if (!amountGiven && !current) next.amount = (Number(plan.price) || 0) * months;
  const startedOn = String(input.startedOn ?? current?.startedOn ?? '');
  if (/^\d{4}-\d{2}-\d{2}/.test(startedOn) && !(input.renewsOn ?? current?.renewsOn)) {
    const d = new Date(startedOn.slice(0, 10) + 'T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + months);
    next.renewsOn = d.toISOString().slice(0, 10);
  }
  return next;
}

function activateSubscriptionFor(payment: Row): void {
  if (payment.status !== 'Aprovado') return;
  const subscription = relatedRow('Subscription', payment.subscription, 'code');
  if (!subscription || subscription.status !== 'Aguardando pagamento') return;
  patchRow('Subscription', subscription.id, { status: 'Ativa', activatedAt: new Date().toISOString() });
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Ticket') return settleTicket(input);
    if (context.entity === 'Subscription') return settleSubscription(input);
    return;
  },

  beforeUpdate(input, context) {
    const current = context.record as unknown as Row | undefined;
    if (context.entity === 'Ticket') return settleTicket(input, current);
    if (context.entity === 'Subscription') return settleSubscription(input, current);
    return;
  },

  afterCreate(record, context) {
    if (context.entity === 'Payment') activateSubscriptionFor({ ...(record as unknown as Record<string, unknown>), id: String(record.id) } as Row);
    // Chamado aberto pelo cliente final não traz conta nem workspace (ele não enxerga essas
    // tabelas): a conta vem do cadastro do cliente e o workspace é o primeiro ativo da conta.
    // O cliente final não escolhe «cliente» no formulário: o servidor grava o próprio cadastro.
    // Para qualquer outro papel a coluna continua obrigatória — sem cliente não há chamado.
    if (context.entity === 'Ticket' && !record.customer) {
      throw new DomainRepositoryError('BAD_REQUEST', 'Informe o cliente final do chamado');
    }
    if (context.entity === 'Ticket' && (!record.account || !record.workspace)) {
      const customer = relatedRow('Customer', record.customer, 'name');
      const account = customer ? relatedRow('Account', customer.account, 'name') : null;
      if (!account) return;
      const patch: Record<string, unknown> = {};
      if (!record.account) patch.account = account.id;
      if (!record.workspace) {
        const workspace = rowsOf('Workspace').find(row => row.status === 'Ativo' && refersTo(row.account, account, 'name'))
          ?? rowsOf('Workspace').find(row => refersTo(row.account, account, 'name'));
        if (workspace) patch.workspace = workspace.id;
        const operator = workspace ? leastLoadedOperator(workspace.id) : null;
        if (operator && !record.assignee && record.assignmentMode !== 'Manual') { patch.assignee = operator.id; patch.assignmentMode = 'Automática'; }
      }
      if (Object.keys(patch).length > 0) patchRow('Ticket', String(record.id), patch);
    }
  },

  afterUpdate(record, context) {
    if (context.entity === 'Payment') activateSubscriptionFor({ ...(record as unknown as Record<string, unknown>), id: String(record.id) } as Row);
    return undefined;
  },

  afterTransition(record, context) {
    if (context.entity !== 'Lead' || record.status !== 'ligação') return;
    const lead = { ...(record as unknown as Record<string, unknown>), id: String(record.id) } as Row;
    const workspace = relatedRow('Workspace', lead.workspace, 'name');
    const prompt = rowsOf('CallPrompt').find(row => row.active === true && row.triggerStatus === 'ligação' && (!workspace || refersTo(row.workspace, workspace, 'name')))
      ?? rowsOf('CallPrompt').find(row => row.active === true && row.triggerStatus === 'ligação')
      ?? null;
    const alreadyScheduled = rowsOf('CallRecord').some(row => row.status === 'Agendada' && refersTo(row.lead, lead, 'name'));
    if (alreadyScheduled) return;
    const id = `callrecord-${randomUUID()}`;
    const now = new Date().toISOString();
    const data: Record<string, unknown> = {
      code: nextCode('CallRecord', 'LIG-'),
      lead: lead.id,
      scheduledAt: new Date(Date.now() + 15 * 60000).toISOString(),
      status: 'Agendada',
      transcriptionStatus: 'Pendente',
    };
    if (prompt) data.prompt = prompt.id;
    domainDatabase
      .prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, NULL, 1, ?, ?, ?)')
      .run('CallRecord', id, context.actor.id, JSON.stringify(data), now, now);
  },

  beforeRemove(record, context) {
    const row = { ...(record as unknown as Record<string, unknown>), id: String(record.id) } as Row;
    if (context.entity === 'Ticket') {
      for (const message of rowsOf('Message')) {
        if (refersTo(message.ticket, row, 'code')) domainDatabase.prepare('DELETE FROM manus_records WHERE entity = ? AND id = ?').run('Message', message.id);
      }
    }
    if (context.entity === 'Lead') {
      for (const call of rowsOf('CallRecord')) {
        if (!refersTo(call.lead, row, 'name')) continue;
        if (!['Agendada', 'Falhou'].includes(String(call.status))) continue;
        domainDatabase.prepare('DELETE FROM manus_records WHERE entity = ? AND id = ?').run('CallRecord', call.id);
      }
    }
  },
};
