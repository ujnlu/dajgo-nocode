import { describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import type { DomainActor } from './types';

// Laufzeitnachweise: unveränderliches Audit, Phasenwechsel schreiben Timeline + Audit, Art.-9-Einwilligung,
// Auftragswert aus Paket, überfällige Zahlung, Risiko-Eskalation, RBAC/ReBAC. VITEST → :memory:.

const admin: DomainActor = { id: 'acc-admin', role: 'super_admin' };
const teamleiter: DomainActor = { id: 'acc-tl', role: 'teamleiter' };
const ultra: DomainActor = { id: 'acc-ultra', role: 'ultra_admin' };

const newLocation = (name: string) => domainRepository.create('Location', { name, city: 'Hamburg', tenant: 'MPU Nord GmbH', status: 'Aktiv' }, admin);
const newEmployee = (name: string, role: string, branch: string) => domainRepository.create('Employee', { name, email: `${name.toLowerCase().replace(/\s+/g, '.')}@mpu-os.de`, systemRole: role, branch, status: 'Aktiv' }, admin);
const employeeActor = (e: { id: unknown; name?: unknown }, role = 'standard_user'): DomainActor => ({ id: String(e.id), role, subjectId: String(e.id), subjectEntity: 'Employee', subjectIdentity: String(e.name ?? '') });
const newCustomer = (name: string, branch: string, extra: Record<string, unknown> = {}) => domainRepository.create('Customer', { name, email: `${name.toLowerCase().replace(/\s+/g, '.')}@gmx.de`, branch, tenant: 'MPU Nord GmbH', sensitivity: 'VERTRAULICH', stage: 'Lead', ...extra }, admin);

describe('Audit-Ereignisse sind unveränderlich; jede Operation hinterlässt Spuren', () => {
  it('ein Audit-Ereignis kann weder geändert noch gelöscht werden – auch nicht vom Super-Admin', () => {
    const event = domainRepository.create('AuditEvent', { summary: 'Login: Jan Fischer', action: 'Login', resource: 'Session/Jan Fischer', occurredAt: '2026-09-06T06:00:00.000Z' }, admin);
    expect(() => domainRepository.update('AuditEvent', String(event.id), { details: 'manipuliert' }, Number(event.version), admin)).toThrow();
    expect(() => domainRepository.update('AuditEvent', String(event.id), { details: 'manipuliert' }, Number(event.version), ultra)).toThrow(/unveränderlich/);
    expect(() => domainRepository.remove('AuditEvent', String(event.id), Number(event.version), ultra)).toThrow(/gelöscht/);
    expect(domainRepository.get('AuditEvent', String(event.id), admin).details ?? null).toBeNull();
  });

  it('ein Phasenwechsel schreibt ein Timeline-Ereignis und ein Audit-Ereignis; die Phasen folgen dem MPU-Prozess', () => {
    const branch = newLocation('Hamburg Zentrum');
    const customer = newCustomer('Thomas Berger', String(branch.id));
    const auditBefore = domainRepository.list('AuditEvent', admin).length;
    expect(() => domainRepository.transition('Customer', String(customer.id), 'Vollmacht', Number(customer.version), admin, {})).toThrow();
    const auftrag = domainRepository.transition('Customer', String(customer.id), 'Auftrag', Number(customer.version), admin, {});
    expect(auftrag.stage).toBe('Auftrag');
    const vollmacht = domainRepository.transition('Customer', String(customer.id), 'Vollmacht', Number(auftrag.version), admin, {});
    expect(typeof vollmacht.vollmachtAt).toBe('string');
    const timeline = domainRepository.list('TimelineEvent', admin).filter(row => row.customer === customer.id && row.kind === 'Phasenwechsel');
    expect([...timeline.map(row => String(row.summary))].sort()).toEqual(['Phase gewechselt: Auftrag → Vollmacht', 'Phase gewechselt: Lead → Auftrag']);
    expect(domainRepository.list('AuditEvent', admin).length).toBe(auditBefore + 2);
  });
});

describe('Art.-9-Daten nur mit Einwilligung', () => {
  it('ohne consentArt9 wird weder die Therapiephase noch ein ART9-Dokument akzeptiert; mit Einwilligung beides', () => {
    const branch = newLocation('München Ost');
    const customer = newCustomer('Sandra Wolf', String(branch.id), { stage: 'Maßnahme', measurePlan: 'Beratung 10 Sitzungen' });
    expect(() => domainRepository.transition('Customer', String(customer.id), 'Therapie/Beratung', Number(customer.version), admin, {})).toThrow(/Art\. 9/);
    expect(() => domainRepository.create('Document', { title: 'Führerscheinakte', customer: customer.id, docType: 'Führerscheinakte', docVersion: 1, sensitivity: 'ART9_SENSITIV', uploadedOn: '2026-09-06', status: 'Hochgeladen' }, admin)).toThrow(/Einwilligung/);
    const consented = domainRepository.update('Customer', String(customer.id), { consentArt9: true }, Number(customer.version), admin);
    const therapy = domainRepository.transition('Customer', String(customer.id), 'Therapie/Beratung', Number(consented.version), admin, {});
    expect(therapy.stage).toBe('Therapie/Beratung');
    const doc = domainRepository.create('Document', { title: 'Führerscheinakte', customer: customer.id, docType: 'Führerscheinakte', docVersion: 1, sensitivity: 'ART9_SENSITIV', uploadedOn: '2026-09-06', status: 'Hochgeladen' }, admin);
    expect(doc.status).toBe('Hochgeladen');
    const reviewed = domainRepository.transition('Document', String(doc.id), 'Geprüft', Number(doc.version), admin, {});
    expect(typeof reviewed.reviewedAt).toBe('string');
    expect(domainRepository.list('TimelineEvent', admin).some(row => row.customer === customer.id && row.kind === 'Dokument')).toBe(true);
  });
});

describe('Aufträge, Zahlungen und Risiko', () => {
  it('Auftragswert ohne Angabe = Paketpreis; überfällige Zahlung wird automatisch markiert; Rollups stimmen', () => {
    const branch = newLocation('Partnerbüro Köln');
    const pkg = domainRepository.create('Package', { name: 'MPU Komplett', price: 2890, durationWeeks: 24, active: true }, admin);
    const customer = newCustomer('Michael Schuster', String(branch.id));
    const auftrag = domainRepository.create('Auftrag', { customer: customer.id, package: pkg.id, status: 'Entwurf' }, admin);
    expect(Number(auftrag.amount)).toBe(2890);
    expect(() => domainRepository.transition('Auftrag', String(auftrag.id), 'Unterschrieben', Number(auftrag.version), admin, {})).toThrow();
    const signed = domainRepository.transition('Auftrag', String(auftrag.id), 'Unterschrieben', Number(auftrag.version), admin, { signedOn: '2026-09-01' });
    expect(signed.status).toBe('Unterschrieben');
    const overdue = domainRepository.create('Payment', { customer: customer.id, auftrag: auftrag.id, amount: 1445, dueOn: '2026-08-01', method: 'Überweisung', status: 'Offen' }, admin);
    expect(overdue.status).toBe('Überfällig');
    const paid = domainRepository.create('Payment', { customer: customer.id, auftrag: auftrag.id, amount: 1445, dueOn: '2026-09-15', method: 'SEPA-Lastschrift', status: 'Bezahlt' }, admin);
    expect(typeof paid.paidOn).toBe('string');
    const stored = domainRepository.get('Customer', String(customer.id), admin);
    expect(Number(stored.paidTotal)).toBe(1445);
    expect(Number(stored.openAmount)).toBe(1445);
    expect(Number(domainRepository.get('Auftrag', String(auftrag.id), admin).paidTotal)).toBe(1445);
  });

  it('eine abgebrochene Abstinenzphase eskaliert die Risikostufe auf Hoch und wird auditiert', () => {
    const branch = newLocation('Hamburg Süd');
    const customer = newCustomer('Nadine Keller', String(branch.id), { riskLevel: 'Mittel' });
    const phase = domainRepository.create('AbstinencePhase', { customer: customer.id, method: 'Haaranalyse', startDate: '2026-03-01', endDate: '2026-09-01', controlsPlanned: 4, controlsDone: 1, status: 'Läuft' }, admin);
    expect(() => domainRepository.create('AbstinencePhase', { customer: customer.id, method: 'EtG', startDate: '2026-09-01', endDate: '2026-08-01', controlsPlanned: 4, status: 'Läuft' }, admin)).toThrow();
    expect(() => domainRepository.transition('AbstinencePhase', String(phase.id), 'Abgebrochen', Number(phase.version), admin, {})).toThrow();
    domainRepository.transition('AbstinencePhase', String(phase.id), 'Abgebrochen', Number(phase.version), admin, { notes: 'Positiver Befund' });
    expect(domainRepository.get('Customer', String(customer.id), admin).riskLevel).toBe('Hoch');
    expect(domainRepository.list('AuditEvent', admin).some(row => String(row.resource).includes('Nadine Keller') && String(row.details).includes('Eskalation'))).toBe(true);
  });
});

describe('RBAC / ReBAC', () => {
  it('Standard-Nutzer sieht nur eigene Leads und Kunden; Kundenportal nur eigene Aufträge; Teamleiter löscht keine Kunden', () => {
    const branch = newLocation('Berlin Mitte');
    const jan = newEmployee('Jan Fischer', 'STANDARD_USER', String(branch.id));
    const other = newEmployee('Leonie Hartmann', 'STANDARD_USER', String(branch.id));
    const mine = newCustomer('Sven Lorenz', String(branch.id), { caseManager: jan.id });
    const foreign = newCustomer('Julia Neumann', String(branch.id), { caseManager: other.id });
    const me = employeeActor(jan);
    const visible = domainRepository.list('Customer', me).map(row => row.id);
    expect(visible).toContain(mine.id);
    expect(visible).not.toContain(foreign.id);
    expect(() => domainRepository.get('Customer', String(foreign.id), me)).toThrow();
    domainRepository.create('Lead', { name: 'Robert Klein', phone: '+49 40 1234567', intakePath: 'Lead Intake', branch: branch.id, assignee: jan.id, status: 'Neu' }, me);
    domainRepository.create('Lead', { name: 'Sabrina Lang', phone: '+49 40 7654321', intakePath: 'Social/Ads Intake', branch: branch.id, assignee: other.id, status: 'Neu' }, admin);
    expect(domainRepository.list('Lead', me).map(row => row.name)).toEqual(['Robert Klein']);
    expect(() => domainRepository.remove('Customer', String(mine.id), Number(mine.version), teamleiter)).toThrow();
    const pkg = domainRepository.create('Package', { name: 'MPU Basis', price: 1490, durationWeeks: 12, active: true }, admin);
    const own = domainRepository.create('Auftrag', { customer: mine.id, package: pkg.id, status: 'Entwurf' }, admin);
    domainRepository.create('Auftrag', { customer: foreign.id, package: pkg.id, status: 'Entwurf' }, admin);
    const portal: DomainActor = { id: String(mine.id), role: 'kundenportal', subjectId: String(mine.id), subjectEntity: 'Customer', subjectIdentity: 'Sven Lorenz' };
    expect(domainRepository.list('Auftrag', portal).map(row => row.id)).toEqual([own.id]);
    expect(() => domainRepository.list('Customer', portal)).toThrow();
    expect(() => domainRepository.list('InternalComment', portal)).toThrow();
  });
});

describe('Dokumentprüfung, Ressourcenkonflikt und Abwesenheitsmuster', () => {
  it('ohne Führerscheinakte bleibt der Fall vor der Aktenanalyse stehen; mit Akte geht es weiter', () => {
    const branch = newLocation('Frankfurt');
    const customer = newCustomer('Patrick Huber', String(branch.id), { stage: 'Aktenanforderung', consentArt9: true });
    expect(() => domainRepository.transition('Customer', String(customer.id), 'Aktenanalyse', Number(customer.version), admin, {})).toThrow(/Führerscheinakte/);
    domainRepository.create('Document', { title: 'Führerscheinakte Landratsamt', customer: customer.id, docType: 'Führerscheinakte', docVersion: 1, sensitivity: 'ART9_SENSITIV', uploadedOn: '2026-09-06', status: 'Hochgeladen' }, admin);
    const analysed = domainRepository.transition('Customer', String(customer.id), 'Aktenanalyse', Number(customer.version), admin, {});
    expect(analysed.stage).toBe('Aktenanalyse');
  });

  it('ein Therapeut kann nicht zwei geplante Präsenztermine am selben Tag haben; zwei versäumte Termine markieren den Fall', () => {
    const branch = newLocation('Stuttgart');
    const therapist = newEmployee('Sabine Krause', 'TEAMLEITER', String(branch.id));
    const c1 = newCustomer('Melanie Braun', String(branch.id), { riskLevel: 'Niedrig' });
    const c2 = newCustomer('Florian Wagner', String(branch.id));
    const first = domainRepository.create('WeeklyCareStep', { topic: 'Einführung', customer: c1.id, weekNumber: 1, therapist: therapist.id, scheduledOn: '2026-09-10', format: 'Einzelgespräch', status: 'Geplant' }, admin);
    expect(() => domainRepository.create('WeeklyCareStep', { topic: 'Einführung', customer: c2.id, weekNumber: 1, therapist: therapist.id, scheduledOn: '2026-09-10', format: 'Gruppe', status: 'Geplant' }, admin)).toThrow(/Ressourcenkonflikt/);
    const online = domainRepository.create('WeeklyCareStep', { topic: 'Online-Check-in', customer: c2.id, weekNumber: 1, therapist: therapist.id, scheduledOn: '2026-09-10', format: 'Online', status: 'Geplant' }, admin);
    expect(online.status).toBe('Geplant');
    domainRepository.transition('WeeklyCareStep', String(first.id), 'Versäumt', Number(first.version), admin, { notes: 'nicht erschienen' });
    expect(domainRepository.get('Customer', String(c1.id), admin).riskLevel).toBe('Niedrig');
    const second = domainRepository.create('WeeklyCareStep', { topic: 'Rückfallprävention', customer: c1.id, weekNumber: 2, therapist: therapist.id, scheduledOn: '2026-09-17', format: 'Einzelgespräch', status: 'Geplant' }, admin);
    domainRepository.transition('WeeklyCareStep', String(second.id), 'Versäumt', Number(second.version), admin, { notes: 'erneut nicht erschienen' });
    expect(domainRepository.get('Customer', String(c1.id), admin).riskLevel).toBe('Hoch');
    expect(domainRepository.list('TimelineEvent', admin).some(row => row.customer === c1.id && String(row.summary).includes('Abwesenheitsmuster'))).toBe(true);
  });
});
