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

// ── MPU OS: Regeln, die der Vertrag nicht aussprechen kann ────────────────────────
//
// 1. Audit-Ereignisse sind unveränderlich: kein Update, kein Löschen – auch nicht durch Admins.
// 2. Jeder Phasenwechsel eines Kunden und jede Dokumentprüfung schreibt ein Timeline-Ereignis
//    und ein Audit-Ereignis (alle Operationen persistiert und auditiert).
// 3. Art.-9-Daten nur mit Einwilligung: Therapie/Beratung und Abstinenz setzen `consentArt9`
//    voraus; ein Dokument mit Sensitivität ART9_SENSITIV/KRITISCH ebenso.
// 4. Auftragswert ohne Angabe = Paketpreis; Zahlung nach Fälligkeit ohne Eingang = Überfällig.
// 5. Risikostufe Hoch bei abgebrochener Abstinenzphase (Eskalation nach Stufe).
// 6. Fehlende-Dokumente-Erkennung vor Aktenanalyse / MPU; Ressourcenkonflikt für Therapeuten;
//    Abwesenheitsmuster (2 versäumte Termine) markiert den Fall.

type Row = Record<string, unknown> & { id: string };

function rowsOf(entity: string): Row[] {
  const rows = domainDatabase
    .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
    .all(entity) as readonly { id: string; data: string }[];
  return rows.map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
}

function relatedRow(entity: string, reference: unknown, primaryField: string): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  for (const row of rowsOf(entity)) {
    if (row.id === reference || row[primaryField] === reference) return row;
  }
  return null;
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

function insertRow(entity: string, data: Record<string, unknown>, actorId: string): void {
  const now = new Date().toISOString();
  domainDatabase
    .prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, NULL, 1, ?, ?, ?)')
    .run(entity, `${entity.toLowerCase()}-${randomUUID()}`, actorId, JSON.stringify(data), now, now);
}

function actorEmployeeId(actor: DomainActor): string | undefined {
  if (actor.subjectEntity === 'Employee' && typeof actor.subjectId === 'string') return actor.subjectId;
  return undefined;
}

function audit(actor: DomainActor, action: string, resource: string, sensitivity: string, details: string): void {
  insertRow('AuditEvent', {
    summary: `${action}: ${resource}`,
    actor: actorEmployeeId(actor),
    action,
    resource,
    sensitivity,
    occurredAt: new Date().toISOString(),
    details,
  }, actor.id);
}

const ART9_STAGES = new Set(['Therapie/Beratung', 'Abstinenz', 'MPU Prüfung']);
const ART9_LEVELS = new Set(['ART9_SENSITIV', 'KRITISCH']);

function settleAuftrag(input: Values, current?: Row): Values | void {
  const given = input.amount !== undefined && input.amount !== null && input.amount !== '';
  if (given || current) return;
  const pkg = relatedRow('Package', input.package, 'name');
  if (!pkg) return;
  return { ...input, amount: Number(pkg.price) || 0 };
}

function settlePayment(input: Values, current?: Row): Values | void {
  const status = String(input.status ?? current?.status ?? 'Offen');
  const dueOn = String(input.dueOn ?? current?.dueOn ?? '');
  const today = new Date().toISOString().slice(0, 10);
  if (status === 'Offen' && /^\d{4}-\d{2}-\d{2}/.test(dueOn) && dueOn.slice(0, 10) < today) return { ...input, status: 'Überfällig' };
  if (status === 'Bezahlt' && !(input.paidOn ?? current?.paidOn)) return { ...input, paidOn: today };
  return;
}

// Ressourcenkonflikt: ein Therapeut kann am selben Tag nicht zwei Einzelgespräche/Gruppen führen,
// die noch geplant sind. Online-Termine und Selbstlernmodule belegen keinen Raum.
function assertNoTherapistConflict(input: Values, current?: Row): void {
  const therapist = relatedRow('Employee', input.therapist ?? current?.therapist, 'name');
  const day = String(input.scheduledOn ?? current?.scheduledOn ?? '').slice(0, 10);
  const format = String(input.format ?? current?.format ?? '');
  if (!therapist || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !['Einzelgespräch', 'Gruppe'].includes(format)) return;
  const clash = rowsOf('WeeklyCareStep').find(row => (!current || row.id !== current.id)
    && row.status === 'Geplant'
    && String(row.scheduledOn ?? '').slice(0, 10) === day
    && ['Einzelgespräch', 'Gruppe'].includes(String(row.format))
    && (row.therapist === therapist.id || row.therapist === therapist.name));
  if (clash) throw new DomainRepositoryError('CONFLICT', `Ressourcenkonflikt: ${String(therapist.name)} hat am ${day} bereits „${String(clash.topic ?? '')}“ (${String(clash.format)})`);
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'WeeklyCareStep') assertNoTherapistConflict(input);
    if (context.entity === 'Auftrag') return settleAuftrag(input);
    if (context.entity === 'Payment') return settlePayment(input);
    if (context.entity === 'Document' && ART9_LEVELS.has(String(input.sensitivity ?? ''))) {
      const customer = relatedRow('Customer', input.customer, 'name');
      if (customer && customer.consentArt9 !== true) {
        throw new DomainRepositoryError('FORBIDDEN', `Für ${String(customer.name)} liegt keine Art.-9-Einwilligung vor – ein Dokument mit Sensitivität ${String(input.sensitivity)} darf nicht abgelegt werden`);
      }
    }
    return;
  },

  beforeUpdate(input, context) {
    const current = context.record as unknown as Row | undefined;
    if (context.entity === 'WeeklyCareStep') assertNoTherapistConflict(input, current);
    if (context.entity === 'AuditEvent') throw new DomainRepositoryError('FORBIDDEN', 'Audit-Ereignisse sind unveränderlich');
    if (context.entity === 'Payment') return settlePayment(input, current);
    return;
  },

  beforeRemove(record, context) {
    if (context.entity === 'AuditEvent') throw new DomainRepositoryError('FORBIDDEN', 'Audit-Ereignisse können nicht gelöscht werden');
    void record;
  },

  beforeTransition(context) {
    // Fehlende-Dokumente-Erkennung: Aktenanalyse braucht eine abgelegte Führerscheinakte,
    // MPU-Anmeldung einen Abstinenznachweis – sonst bleibt der Fall stehen und sagt, was fehlt.
    if (context.entity === 'Customer' && context.record && (context.to === 'Aktenanalyse' || context.to === 'MPU Prüfung')) {
      const customer = { ...(context.record as unknown as Record<string, unknown>), id: String(context.record.id) } as Row;
      const needed = context.to === 'Aktenanalyse' ? 'Führerscheinakte' : 'Abstinenznachweis';
      const present = rowsOf('Document').some(row => row.docType === needed && (row.customer === customer.id || row.customer === customer.name) && row.status !== 'Archiviert');
      if (!present) throw new DomainRepositoryError('BAD_REQUEST', `Dokument fehlt: Für „${context.to}“ muss zuerst ein Dokument vom Typ „${needed}“ abgelegt sein`);
    }
    if (context.entity !== 'Customer' || !context.to || !ART9_STAGES.has(context.to)) return;
    const record = context.record as unknown as Row | undefined;
    const consent = context.values?.consentArt9 ?? record?.consentArt9;
    if (consent !== true) {
      throw new DomainRepositoryError('FORBIDDEN', `Die Phase „${context.to}“ verarbeitet Gesundheitsdaten (Art. 9 DSGVO) und setzt eine dokumentierte Einwilligung voraus`);
    }
  },

  afterCreate(record, context) {
    // Das Kundenportal wählt keinen Kunden aus – der Server bindet den eigenen Datensatz.
    // Für alle anderen Rollen bleibt der Kunde Pflicht: ein Dokument ohne Kunden ist eine Waise.
    if (context.entity === 'Document' && !record.customer) {
      throw new DomainRepositoryError('BAD_REQUEST', 'Bitte den Kunden des Dokuments angeben');
    }
    if (context.entity === 'Document') {
      audit(context.actor, 'Erstellen', `Document/${String(record.title ?? '')}`, String(record.sensitivity ?? 'INTERN'), `Version ${String(record.docVersion ?? 1)}`);
      insertRow('TimelineEvent', { summary: `Dokument hochgeladen: ${String(record.title ?? '')}`, customer: record.customer, kind: 'Dokument', actor: actorEmployeeId(context.actor), occurredAt: new Date().toISOString(), details: `${String(record.docType ?? '')}, v${String(record.docVersion ?? 1)}` }, context.actor.id);
    }
    if (context.entity === 'Payment' && record.status === 'Bezahlt') {
      insertRow('TimelineEvent', { summary: `Zahlung eingegangen: ${String(record.code ?? '')}`, customer: record.customer, kind: 'Zahlung', actor: actorEmployeeId(context.actor), occurredAt: new Date().toISOString(), details: `${String(record.amount ?? '')} € via ${String(record.method ?? '')}` }, context.actor.id);
    }
  },

  afterTransition(record, context) {
    const from = String(context.record?.[context.entity === 'Customer' ? 'stage' : 'status'] ?? '');
    const to = String(context.to ?? '');
    if (context.entity === 'Customer') {
      insertRow('TimelineEvent', { summary: `Phase gewechselt: ${from} → ${to}`, customer: record.id, kind: 'Phasenwechsel', actor: actorEmployeeId(context.actor), occurredAt: new Date().toISOString(), details: `Ausgelöst von ${context.actor.role}` }, context.actor.id);
      audit(context.actor, 'Ändern', `Customer/${String(record.name ?? '')} – Phase ${to}`, String(record.sensitivity ?? 'VERTRAULICH'), `${from} → ${to}`);
    }
    if (context.entity === 'Document') {
      audit(context.actor, 'Ändern', `Document/${String(record.title ?? '')} – ${to}`, String(record.sensitivity ?? 'INTERN'), `${from} → ${to}`);
    }
    // Abwesenheitsmuster: zwei versäumte Termine desselben Kunden markieren den Fall und die Timeline.
    if (context.entity === 'WeeklyCareStep' && to === 'Versäumt') {
      const customer = relatedRow('Customer', record.customer, 'name');
      if (customer) {
        const missed = rowsOf('WeeklyCareStep').filter(row => row.status === 'Versäumt' && (row.customer === customer.id || row.customer === customer.name)).length;
        if (missed >= 2) {
          if (customer.riskLevel !== 'Hoch') patchRow('Customer', customer.id, { riskLevel: 'Hoch' });
          insertRow('TimelineEvent', { summary: `Abwesenheitsmuster erkannt: ${missed} versäumte Termine`, customer: customer.id, kind: 'System', actor: actorEmployeeId(context.actor), occurredAt: new Date().toISOString(), details: 'Automatisch markiert – Risikostufe Hoch' }, context.actor.id);
          audit(context.actor, 'Ändern', `Customer/${String(customer.name)} – Abwesenheitsmuster`, String(customer.sensitivity ?? 'VERTRAULICH'), `${missed} versäumte Termine`);
        }
      }
    }
    if (context.entity === 'AbstinencePhase' && to === 'Abgebrochen') {
      const customer = relatedRow('Customer', record.customer, 'name');
      if (customer && customer.riskLevel !== 'Hoch') {
        patchRow('Customer', customer.id, { riskLevel: 'Hoch' });
        audit(context.actor, 'Ändern', `Customer/${String(customer.name)} – Risikostufe Hoch`, String(customer.sensitivity ?? 'VERTRAULICH'), 'Abstinenzphase abgebrochen – Eskalation Kritisch');
      }
    }
  },
};
