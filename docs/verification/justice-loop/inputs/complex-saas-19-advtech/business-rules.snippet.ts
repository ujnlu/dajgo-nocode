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
