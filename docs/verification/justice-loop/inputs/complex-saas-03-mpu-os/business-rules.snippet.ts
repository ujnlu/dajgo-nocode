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
