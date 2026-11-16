// auroque — testes de aceitação: frases do PRD como regras executáveis.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'acc-admin', role: 'superadmin' };
const rowsOf = (entity: string) => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[])
  .map(row => ({ id: row.id, ...(JSON.parse(row.data) as Record<string, unknown>) }));

describe('auroque acceptance', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT acceptance'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO acceptance'); domainDatabase.exec('RELEASE acceptance'); });

  function fixture() {
    const tenant = domainRepository.create('Produtor', { name: 'Fazenda Teste', cnpj: '12.345.678/0001-90', city: 'Campo Grande', state: 'MS', status: 'ativo' }, admin);
    const other = domainRepository.create('Produtor', { name: 'Fazenda Vizinha', cnpj: '98.765.432/0001-10', city: 'Cuiabá', state: 'MT', status: 'ativo' }, admin);
    domainRepository.create('Membro', { name: 'Master Teste', tenant: tenant.id, role: 'master', whatsappAlertas: '+55 67 99999-0001', active: true }, admin);
    const breed = domainRepository.create('Raca', { name: 'Nelore', species: 'bovino', active: true }, admin);
    const animal = domainRepository.create('Animal', { tag: 'BR-9001', tenant: tenant.id, breed: breed.id, sex: 'fêmea', status: 'ativo' }, admin);
    const device = domainRepository.create('Dispositivo', { devEui: 'A1B2C3D4E5F60001', tenant: tenant.id, animal: animal.id, firmwareVersion: 'V3', status: 'online', lastLat: -20.45, lastLong: -54.6, txInterval: 300 }, admin);
    return { tenant, other, breed, animal, device };
  }

  it('a packet with pulsed > 0 opens a critical escape alert addressed to the master WhatsApp and marks the animal as fugido', () => {
    const { tenant, animal, device } = fixture();
    domainRepository.create('Telemetria', { device: device.id, tenant: tenant.id, receivedAt: '2026-09-06T10:00:00.000Z', source: 'ChirpStack', lat: -20.4512, long: -54.6011, temp: 31.5, bat: 3.9, pulsed: 2, buzzed: 4, dist: 120, steps: 340 }, admin);
    const alert = rowsOf('Alerta').find(row => row.device === device.id);
    expect(alert).toBeTruthy();
    expect(alert!.kind).toBe('fuga (pulsed)');
    expect(alert!.severity).toBe('crítica');
    expect(alert!.notifiedPhone).toBe('+55 67 99999-0001');
    expect(rowsOf('Animal').find(row => row.id === animal.id)?.status).toBe('fugido');
    const updated = rowsOf('Dispositivo').find(row => row.id === device.id)!;
    expect(updated.lastLat).toBe(-20.4512);
    expect(updated.lastSeenAt).toBe('2026-09-06T10:00:00.000Z');
  });

  it('a normal packet (pulsed = 0) opens no escape alert; temperature arrives in one format (tenths are normalised)', () => {
    const { tenant, device } = fixture();
    const packet = domainRepository.create('Telemetria', { device: device.id, tenant: tenant.id, receivedAt: '2026-09-06T11:00:00.000Z', source: 'EMQX', lat: -20.45, long: -54.6, temp: 285, bat: 3.8, pulsed: 0 }, admin);
    expect(packet.temp).toBe(28.5);
    expect(rowsOf('Alerta').filter(row => row.device === device.id)).toHaveLength(0);
  });

  it('a packet whose battery is below 3.3 V opens a "bateria baixa" alert', () => {
    const { tenant, device } = fixture();
    domainRepository.create('Telemetria', { device: device.id, tenant: tenant.id, receivedAt: '2026-09-06T12:00:00.000Z', source: 'ChirpStack', lat: -20.45, long: -54.6, temp: 30, bat: 3.1, pulsed: 0 }, admin);
    expect(rowsOf('Alerta').some(row => row.device === device.id && row.kind === 'bateria baixa')).toBe(true);
  });

  it('tenant isolation: a collar cannot be bound to another producer\'s animal, and the audit counts zero risks on a clean base', () => {
    const { other, breed, device } = fixture();
    const foreign = domainRepository.create('Animal', { tag: 'BR-9002', tenant: other.id, breed: breed.id, sex: 'macho', status: 'ativo' }, admin);
    expect(() => domainRepository.update('Dispositivo', device.id, { animal: foreign.id }, device.version as unknown as number, admin)).toThrow();
    const audit = domainRepository.create('AuditoriaExecucao', { trigger: 'manual', ranAt: '2026-09-06T13:00:00.000Z', checks: 1, passed: 0, isolationRisks: 0, status: 'em execução' }, admin);
    expect(audit.status).toBe('aprovada');
    expect(String(audit.report)).toContain('Riscos de isolamento: 0');
    expect(String(audit.backupPath)).toMatch(/^\/home\/temp\/backup-\d{8}-\d{4}\.sql\.gz$/u);
  });
});
