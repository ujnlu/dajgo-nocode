// JobbrLink — tests d'acceptation : les phrases de la demande, exécutables.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import { recipientsFor, weekEndOf } from './business-rules';
import type { DomainActor } from './types';

const owner: DomainActor = { id: 'acc-owner', role: 'owner' };
const rowsOf = (entity: string) => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[])
  .map(row => ({ id: row.id, ...(JSON.parse(row.data) as Record<string, unknown>) }));
const v = (row: { version?: unknown }) => row.version as unknown as number;
const client = () => domainRepository.create('Client', { name: 'Client Test' }, owner);
const job = (c: string, over: Record<string, unknown> = {}) => domainRepository.create('Job', { name: 'Chantier Test', client: c, startDate: '2026-09-08', status: 'brouillon', ...over }, owner);

describe('jobbrlink acceptance', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT acceptance'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO acceptance'); domainDatabase.exec('RELEASE acceptance'); });

  it('a timesheet spans one week, one per job and week, and day entries must fall inside it', () => {
    expect(weekEndOf('2026-09-06')).toBe('2026-09-12');
    const c = client(); const j = job(c.id);
    const sheet = domainRepository.create('Timesheet', { job: j.id, weekStart: '2026-09-06', status: 'draft' }, owner);
    expect(sheet.weekEnd).toBe('2026-09-12'); expect(sheet.code).toMatch(/^FT-\d{4}-\d{4}$/u);
    expect(() => domainRepository.create('Timesheet', { job: j.id, weekStart: '2026-09-06', status: 'draft' }, owner)).toThrow();
    const worker = domainRepository.create('TimesheetWorker', { workerName: 'Samuel Roy', timesheet: sheet.id, bonuses: 20 }, owner);
    const entry = domainRepository.create('DayEntry', { worker: worker.id, workDate: '2026-09-08', workedHours: 8, transportHours: 1 }, owner);
    expect(entry.label).toContain('Samuel Roy');
    expect(() => domainRepository.create('DayEntry', { worker: worker.id, workDate: '2026-09-20', workedHours: 8 }, owner)).toThrow();
    domainRepository.create('DayEntry', { worker: worker.id, workDate: '2026-09-09', workedHours: 6, transportHours: 0.5 }, owner);
    expect(domainRepository.get('TimesheetWorker', worker.id, owner).workedHours).toBe(14);
    expect(domainRepository.get('Timesheet', sheet.id, owner).workedHours).toBe(14);
    expect(domainRepository.get('Timesheet', sheet.id, owner).transportHours).toBe(1.5);
  });

  it('draft → ready_to_sign → signed (signer + timestamp) → sent lists client contacts, company admins and subcontractor admins; signed hours are frozen', () => {
    const c = client();
    domainRepository.create('Contact', { name: 'Julie Côté', client: c.id, email: 'julie@client.test', isDefault: true }, owner);
    const sub = domainRepository.create('Subcontractor', { name: 'Sous-Traitant Test', adminEmail: 'admin@sous.test' }, owner);
    const emp = domainRepository.create('Employee', { fullName: 'Ouvrier Test', email: 'ouvrier@sous.test', role: 'employee', employer: 'Sous-traitant', subcontractor: sub.id, status: 'Actif' }, owner);
    const j = job(c.id);
    const sheet = domainRepository.create('Timesheet', { job: j.id, weekStart: '2026-09-06', status: 'draft' }, owner);
    expect(() => domainRepository.transition('Timesheet', sheet.id, 'ready_to_sign', v(sheet), owner)).toThrow();
    const worker = domainRepository.create('TimesheetWorker', { workerName: 'Ouvrier Test', timesheet: sheet.id, employee: emp.id }, owner);
    domainRepository.create('DayEntry', { worker: worker.id, workDate: '2026-09-07', workedHours: 8 }, owner);
    const ready = domainRepository.transition('Timesheet', sheet.id, 'ready_to_sign', v(domainRepository.get('Timesheet', sheet.id, owner)), owner);
    const signed = domainRepository.transition('Timesheet', sheet.id, 'signed', v(ready), owner, { signerName: 'Julie Côté' });
    expect(signed.status).toBe('signed'); expect(signed.signerName).toBe('Julie Côté'); expect(typeof signed.signedAt).toBe('string');
    expect(() => domainRepository.create('DayEntry', { worker: worker.id, workDate: '2026-09-08', workedHours: 4 }, owner)).toThrow();
    const sent = domainRepository.transition('Timesheet', sheet.id, 'sent', v(signed), owner);
    const stored = rowsOf('Timesheet').find(row => row.id === sent.id);
    const recipients = String(stored?.recipients);
    expect(recipients).toContain('julie@client.test'); expect(recipients).toContain('admin@sous.test'); expect(recipients).toContain('Beta');
    expect(recipientsFor(stored as never).length).toBeGreaterThanOrEqual(2);
  });

  it('a job can only be deleted as brouillon; planning needs a start date and can auto-create the first weekly timesheet', () => {
    const c = client(); const j = job(c.id, { autoTimesheets: true });
    const planned = domainRepository.transition('Job', j.id, 'planifié', v(j), owner);
    expect(planned.status).toBe('planifié');
    const auto = rowsOf('Timesheet').find(row => row.job === j.id);
    expect(auto?.weekStart).toBe('2026-09-06'); expect(auto?.weekEnd).toBe('2026-09-12');
    expect(() => domainRepository.remove('Job', j.id, v(planned), owner)).toThrow();
    const draft = job(c.id, { name: 'Brouillon' });
    domainRepository.remove('Job', draft.id, v(draft), owner);
    expect(rowsOf('Job').some(row => row.id === draft.id)).toBe(false);
  });

  it('an invitation carries a token and a 7-day expiry, and a subcontractor employee must name the subcontractor', () => {
    expect(() => domainRepository.create('Employee', { fullName: 'Sans Sous-Traitant', email: 'x@y.test', role: 'employee', employer: 'Sous-traitant', status: 'Actif' }, owner)).toThrow();
    const invited = domainRepository.create('Employee', { fullName: 'Nouvel Employé', email: 'nouvel@entreprise.test', role: 'employee', employer: 'Entreprise', status: 'Invité' }, owner);
    expect(typeof invited.inviteToken).toBe('string');
    const sent = Date.parse(String(invited.inviteSentAt)); const expires = Date.parse(String(invited.inviteExpiresAt));
    expect(Math.round((expires - sent) / 86400000)).toBe(7);
    const active = domainRepository.transition('Employee', invited.id, 'Actif', v(invited), owner);
    expect(active.status).toBe('Actif'); expect(typeof active.activatedAt).toBe('string');
  });
});
