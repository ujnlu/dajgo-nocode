import type { MutationAuthorizationContext } from './mutation-authorization';
// JobbrLink —— 契约说不出来的五条规则：
//   1. 时间表按周：weekEnd = weekStart + 6；工地状态为 brouillon 以外的不能物理删除（只能取消 / 归档）；
//   2. 签名（ready_to_sign → signed）盖签名时间；随后自动「发送」：算出收件人（客户联系人 + 公司管理员收件人 + 相关分包商管理员），
//      写一条 MailLog（Beta：只显示不真发），并把时间表转 sent、盖 sentAt；
//   3. 邀请：创建即盖 token、发送日与 7 天有效期；「Renvoyer」重新盖；
//   4. 日工时：同一时间表同一工人同一天只能有一条；工时不能超过 24。
import { DomainRepositoryError } from './error';
import { domainDatabase } from './database';
import type { DomainActor, StoredDomainRecord } from './types';

import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';

export { DomainRepositoryError };

export type BusinessRuleContext = {
  readonly entity: string;
  readonly actor: DomainActor;
  readonly record?: StoredDomainRecord;
  readonly to?: string;
  readonly values?: Readonly<Record<string, unknown>>;
};

type Values = Record<string, unknown>;

export type BusinessRules = {
  readonly scheduledJobs?: readonly ScheduledJob[];
  authorizeMutation?(context: MutationAuthorizationContext): boolean;
  beforeCreate?(input: Values, context: BusinessRuleContext): Values | void;
  afterCreate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeUpdate?(input: Values, context: BusinessRuleContext): Values | void;
  afterUpdate?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  afterDelete?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeTransition?(context: BusinessRuleContext): void;
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};

type Row = { id: string; data: Record<string, unknown> };
function rowsOf(entity: string): Row[] {
  return (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as readonly { id: string; data: string }[])
    .map(row => ({ id: row.id, data: JSON.parse(row.data) as Record<string, unknown> }));
}
function rowByReference(entity: string, primaryField: string, reference: unknown): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  return rowsOf(entity).find(row => row.id === reference || row.data[primaryField] === reference) ?? null;
}
const sameRef = (stored: unknown, row: Row, primaryField: string) => stored === row.id || stored === row.data[primaryField];
function patch(entity: string, row: Row, values: Record<string, unknown>) {
  domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify({ ...row.data, ...values }), Date.now(), entity, row.id);
}
function insert(entity: string, data: Record<string, unknown>) {
  const now = Date.now();
  domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)')
    .run(entity, crypto.randomUUID(), null, null, JSON.stringify(data), now, now);
}
const isBlank = (value: unknown) => value === undefined || value === null || value === '';
const isoDate = (d: Date) => d.toISOString().slice(0, 10);
function plusDays(from: string, days: number): string { const d = new Date(`${from}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return isoDate(d); }
const today = () => isoDate(new Date());

/** 收件人：客户联系人（默认联系人优先）+ 公司管理员收件人 + 该时间表上出现的分包商的管理员。 */
function recipientsFor(timesheet: Row): string {
  const job = rowByReference('Job', 'name', timesheet.data.job);
  const lines: string[] = [];
  if (job) {
    const client = rowByReference('Client', 'name', job.data.client);
    if (client) {
      const contacts = rowsOf('Contact').filter(row => sameRef(row.data.client, client, 'name') && row.data.status !== 'Inactif')
        .sort((a, b) => Number(b.data.isDefault === true) - Number(a.data.isDefault === true));
      for (const contact of contacts) lines.push(`Client · ${String(contact.data.fullName)} <${String(contact.data.email)}>${contact.data.isDefault === true ? ' (défaut)' : ''}`);
    }
    const company = rowByReference('Company', 'name', job.data.company);
    if (company) for (const email of String(company.data.adminRecipients ?? '').split(/[,;\s]+/u).filter(Boolean)) lines.push(`Administrateur · ${email}`);
  }
  const workers = rowsOf('TimesheetWorker').filter(row => sameRef(row.data.timesheet, timesheet, 'number'));
  const seen = new Set<string>();
  for (const worker of workers) {
    const employee = rowByReference('Employee', 'fullName', worker.data.employee);
    const sub = employee ? rowByReference('Subcontractor', 'name', employee.data.subcontractor) : null;
    if (sub && !seen.has(sub.id)) { seen.add(sub.id); lines.push(`Sous-traitant · ${String(sub.data.name)} <${String(sub.data.adminEmail)}>`); }
  }
  return lines.length ? lines.join('\n') : 'Aucun destinataire configuré';
}

export const businessRules: BusinessRules = {
  authorizeMutation(context) {
    // 禁止物理删除：只有 brouillon 的工地可删；其余实体的删除交给契约。
    if (context.operation === 'delete' && context.entity === 'Job') {
      const status = String((context.record as Record<string, unknown> | undefined)?.status ?? '');
      return status === 'brouillon' || context.actor.role === 'admin';
    }
    return true;
  },
  beforeCreate(input, context) {
    if (context.entity === 'Timesheet') {
      const start = typeof input.weekStart === 'string' && input.weekStart ? input.weekStart : today();
      return { ...input, weekStart: start, weekEnd: plusDays(start, 6) };
    }
    if (context.entity === 'Invitation') {
      const sent = today();
      return { ...input, token: crypto.randomUUID().replace(/-/gu, '').slice(0, 24), sentOn: sent, expiresOn: plusDays(sent, 7) };
    }
    if (context.entity === 'TimesheetDay') {
      const worked = Number(input.workedHours ?? 0); const transport = Number(input.transportHours ?? 0);
      if (worked + transport > 24) throw new DomainRepositoryError('BAD_REQUEST', `Heures travaillées + transport (${worked + transport}) dépassent 24 h pour une journée`);
      const duplicate = rowsOf('TimesheetDay').find(row => row.data.workDate === input.workDate
        && (row.data.timesheet === input.timesheet || rowByReference('Timesheet', 'number', row.data.timesheet)?.id === rowByReference('Timesheet', 'number', input.timesheet)?.id)
        && (row.data.worker === input.worker || rowByReference('TimesheetWorker', 'workerName', row.data.worker)?.id === rowByReference('TimesheetWorker', 'workerName', input.worker)?.id));
      if (duplicate && context.actor.role !== 'admin') throw new DomainRepositoryError('CONFLICT', `Une saisie existe déjà pour ce travailleur le ${String(input.workDate)} — modifiez-la plutôt`);
    }
  },
  beforeUpdate(input, context) {
    if (context.entity === 'Timesheet' && typeof input.weekStart === 'string' && input.weekStart) return { ...input, weekEnd: plusDays(input.weekStart, 6) };
  },
  afterTransition(record, context) {
    if (context.entity === 'Timesheet' && context.to === 'signed') {
      const sheet = rowByReference('Timesheet', 'number', record.id);
      if (!sheet) return;
      const now = new Date().toISOString();
      const recipients = recipientsFor(sheet);
      insert('MailLog', {
        subject: `Feuille de temps ${String(sheet.data.number)} — ${String(sheet.data.job)} — semaine du ${String(sheet.data.weekStart)}`,
        timesheet: sheet.id, recipients, channel: 'Beta — affiché seulement', sentAt: now,
      });
      // 签名后自动发送（Beta：只显示收件人），时间表直接进入 sent。
      patch('Timesheet', sheet, { signedAt: now, sentAt: now, recipients, status: 'sent' });
    }
    if (context.entity === 'Invitation' && context.to === 'Envoyée') {
      const invitation = rowByReference('Invitation', 'email', record.id);
      if (invitation) patch('Invitation', invitation, { token: crypto.randomUUID().replace(/-/gu, '').slice(0, 24), sentOn: today(), expiresOn: plusDays(today(), 7) });
    }
  },
};
