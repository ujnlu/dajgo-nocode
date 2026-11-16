// Règles propres à JobbrLink — ce que le contrat ne sait pas dire :
//   1. Feuille de temps : la fin de semaine = début + 6 jours ; une seule feuille par chantier et par semaine ;
//      les jours saisis doivent tomber dans la semaine de la feuille ; les saisies journalières sont figées une fois signée.
//   2. Signature : « signed » enregistre le signataire et l'horodatage ; « sent » calcule la liste des destinataires
//      (contacts du client, destinataires administrateurs de l'entreprise, administrateurs des sous-traitants concernés) —
//      en Beta la liste est affichée, aucun courriel réel n'est envoyé.
//   3. Chantier : seul un brouillon peut être supprimé ; planifier exige une date de début ; « autoTimesheets » crée la
//      première feuille de la semaine de début au moment de la planification.
//   4. Invitation : envoi / renvoi = jeton + expiration à 7 jours ; une invitation expirée peut être renvoyée.
//   5. Sous-traitant : un employé dont l'employeur est « Sous-traitant » doit nommer son sous-traitant.
import { randomUUID } from 'node:crypto';
import { DomainRepositoryError } from './error';
import { domainDatabase } from './database';
import type { DomainActor, StoredDomainRecord } from './types';
import type { MutationAuthorizationContext } from './mutation-authorization';
import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';
export { DomainRepositoryError };
export type BusinessRuleContext = { readonly entity: string; readonly actor: DomainActor; readonly record?: StoredDomainRecord; readonly to?: string; readonly values?: Readonly<Record<string, unknown>>; };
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
type Row = { id: string } & Record<string, unknown>;
const rowsOf = (entity: string): Row[] => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[]).map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const relatedRow = (entity: string, reference: unknown, primaryField: string): Row | null => (typeof reference === 'string' && reference !== '') ? rowsOf(entity).find(row => row.id === reference || row[primaryField] === reference) ?? null : null;
const writeRow = domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?');
const insertRow = domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)');
function saveRow(entity: string, row: Row): void { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); }
function addRow(entity: string, data: Record<string, unknown>, actor: DomainActor): Row { const id = randomUUID(); const now = Date.now(); insertRow.run(entity, id, actor.id, actor.tenantId ?? null, JSON.stringify(data), now, now); return { id, ...data }; }
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const refersTo = (value: unknown, row: Row, primaryField: string): boolean => value === row.id || value === row[primaryField];
const addDays = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
export const INVITE_DAYS = 7;

export function weekEndOf(weekStart: string): string { return addDays(weekStart, 6); }

/** Destinataires d'une feuille signée : contacts du client, admins de l'entreprise, admins des sous-traitants des travailleurs. */
export function recipientsFor(timesheet: Row): string[] {
  const job = relatedRow('Job', timesheet.job, 'name'); const client = job ? relatedRow('Client', job.client, 'name') : null;
  const contacts = client ? rowsOf('Contact').filter(contact => refersTo(contact.client, client, 'name')).map(contact => `${text(contact.name)} <${text(contact.email)}>${contact.isDefault ? ' (par défaut)' : ''}`) : [];
  const company = rowsOf('Company')[0];
  const admins = text(company?.adminRecipients).split(/[\s,;]+/u).filter(Boolean).map(mail => `Admin <${mail}>`);
  const workers = rowsOf('TimesheetWorker').filter(worker => refersTo(worker.timesheet, timesheet, 'code'));
  const subs = new Set<string>();
  for (const worker of workers) {
    const employee = relatedRow('Employee', worker.employee, 'fullName'); const sub = employee ? relatedRow('Subcontractor', employee.subcontractor, 'name') : null;
    if (sub) subs.add(`${text(sub.name)} <${text(sub.adminEmail)}>`);
  }
  return [...contacts, ...admins, ...subs];
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Timesheet') {
      const weekStart = text(input.weekStart); if (!weekStart) return input;
      const job = relatedRow('Job', input.job, 'name');
      if (job && rowsOf('Timesheet').some(row => refersTo(row.job, job, 'name') && text(row.weekStart) === weekStart && text(row.status) !== 'cancelled')) throw new DomainRepositoryError('BAD_REQUEST', `Une feuille de temps existe déjà pour « ${text(job.name)} » la semaine du ${weekStart}.`);
      return { ...input, weekEnd: weekEndOf(weekStart), status: 'draft' };
    }
    if (context.entity === 'DayEntry') {
      const worker = relatedRow('TimesheetWorker', input.worker, 'workerName'); const sheet = worker ? relatedRow('Timesheet', worker.timesheet, 'code') : null;
      if (sheet) {
        if (['signed', 'sent'].includes(text(sheet.status))) throw new DomainRepositoryError('BAD_REQUEST', `La feuille ${text(sheet.code)} est signée : passez par « Corriger » avant de modifier les heures.`);
        const date = text(input.workDate);
        if (date && (date < text(sheet.weekStart) || date > text(sheet.weekEnd))) throw new DomainRepositoryError('BAD_REQUEST', `La date ${date} est hors de la semaine ${text(sheet.weekStart)} – ${text(sheet.weekEnd)}.`);
      }
      return { ...input, label: text(input.label) || `${text(worker?.workerName)} – ${text(input.workDate)}` };
    }
    if (context.entity === 'Employee') {
      if (text(input.employer) === 'Sous-traitant' && !input.subcontractor) throw new DomainRepositoryError('BAD_REQUEST', 'Un employé de sous-traitant doit être rattaché à un sous-traitant.');
      if (text(input.status) === 'Invité') { const now = Date.now(); return { ...input, inviteSentAt: new Date(now).toISOString(), inviteExpiresAt: new Date(now + INVITE_DAYS * 86400000).toISOString(), inviteToken: randomUUID().slice(0, 8).toUpperCase() }; }
      return input;
    }
    if (context.entity === 'Job') return { ...input, status: text(input.status) || 'brouillon' };
    return input;
  },
  beforeUpdate(input, context) {
    if (context.entity === 'Timesheet' && input.weekStart !== undefined) return { ...input, weekEnd: weekEndOf(text(input.weekStart)) };
    if (context.entity === 'Employee' && text(input.status) === 'Invité' && text(context.record?.status) !== 'Invité') {
      const now = Date.now();
      return { ...input, inviteSentAt: new Date(now).toISOString(), inviteExpiresAt: new Date(now + INVITE_DAYS * 86400000).toISOString(), inviteToken: randomUUID().slice(0, 8).toUpperCase() };
    }
    if (context.entity === 'Employee' && text(input.status) === 'Invité' && text(context.record?.status) === 'Invité') {
      // Renvoi : nouveau jeton, nouvelle expiration à 7 jours.
      const now = Date.now();
      return { ...input, inviteSentAt: new Date(now).toISOString(), inviteExpiresAt: new Date(now + INVITE_DAYS * 86400000).toISOString(), inviteToken: randomUUID().slice(0, 8).toUpperCase() };
    }
    if (context.entity === 'Timesheet' && text(input.status) === 'sent') {
      // Action « signer pour le client et envoyer » : signature contremaître + destinataires.
      const current = (context.record ?? {}) as Row;
      const recipients = recipientsFor(current);
      return { ...input, signerName: text(input.signerName) || text(current.signerName) || `${context.actor.role} (contremaître)`, signedAt: text(current.signedAt) || new Date().toISOString(), sentAt: new Date().toISOString(), recipients: recipients.length ? recipients.join('\n') : 'Aucun destinataire configuré.' };
    }
    if (context.entity === 'DayEntry') {
      const current = (context.record ?? {}) as Row; const worker = relatedRow('TimesheetWorker', current.worker, 'workerName'); const sheet = worker ? relatedRow('Timesheet', worker.timesheet, 'code') : null;
      if (sheet && ['signed', 'sent'].includes(text(sheet.status))) throw new DomainRepositoryError('BAD_REQUEST', `La feuille ${text(sheet.code)} est signée : passez par « Corriger » avant de modifier les heures.`);
    }
    return input;
  },
  beforeTransition(context) {
    const row = context.record as Row | undefined; if (!row) return;
    if (context.entity === 'Timesheet' && context.to === 'ready_to_sign' && !rowsOf('TimesheetWorker').some(worker => refersTo(worker.timesheet, row, 'code'))) throw new DomainRepositoryError('BAD_REQUEST', 'Ajoutez au moins une ligne travailleur avant de passer la feuille à « prêt à signer ».');
  },
  afterTransition(record, context) {
    const row = record as Row;
    if (context.entity === 'Timesheet' && text(row.status) === 'signed') saveRow('Timesheet', { ...row, signerRole: text(row.signerRole) || (context.actor.role === 'client' ? 'Client' : 'Contremaître') });
    if (context.entity === 'Timesheet' && text(row.status) === 'sent') {
      const recipients = recipientsFor(row);
      saveRow('Timesheet', { ...row, recipients: recipients.length ? `${recipients.join('\n')}\n(Beta : destinataires affichés, aucun courriel réel envoyé)` : 'Aucun destinataire configuré.' });
    }
    if (context.entity === 'Job' && text(row.status) === 'planifié' && row.autoTimesheets === true && !rowsOf('Timesheet').some(sheet => refersTo(sheet.job, row, 'name'))) {
      const start = text(row.startDate); if (!start) return;
      const company = rowsOf('Company')[0]; const monday = text(company?.weekStart) === 'Lundi';
      const d = new Date(`${start}T00:00:00Z`); const back = monday ? (d.getUTCDay() + 6) % 7 : d.getUTCDay();
      const weekStart = addDays(start, -back);
      addRow('Timesheet', { job: row.id, weekStart, weekEnd: weekEndOf(weekStart), status: 'draft', code: `FT-${weekStart.slice(0, 4)}-A${String(rowsOf('Timesheet').length + 1).padStart(3, '0')}` }, context.actor);
    }
  },
  afterDelete(record, context) {
    void record; void context;
  },
  authorizeMutation(context) {
    // Suppression : seul un chantier « brouillon » peut être supprimé ; le reste s'annule ou s'archive.
    if (context.entity === 'Job' && context.operation === 'delete') {
      const current = context.record as Row | undefined;
      return !current || text(current.status) === 'brouillon';
    }
    return true;
  },
};
export default businessRules;
