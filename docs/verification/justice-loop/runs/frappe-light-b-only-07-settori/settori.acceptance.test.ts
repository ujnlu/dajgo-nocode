// Settori 验收测试 —— 请求原句的可执行判据。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'acc-admin', role: 'admin' };
const operator: DomainActor = { id: 'acc-operator', role: 'operator' };
const rowsOf = (entity: string) => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[])
  .map(row => ({ id: row.id, ...(JSON.parse(row.data) as Record<string, unknown>) }));
const v = (row: { version?: unknown }) => row.version as unknown as number;

describe('settori acceptance', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT acceptance'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO acceptance'); domainDatabase.exec('RELEASE acceptance'); });

  it('createSector inserts with active=true whatever the client sent, and the new sector shows in the list', () => {
    const created = domainRepository.create('Sector', { name: '验收新行业', active: false }, operator);
    expect(created.active).toBe(true);
    expect(domainRepository.list('Sector', operator).some(row => row.id === created.id)).toBe(true);
    expect(() => domainRepository.create('Sector', { name: '验收新行业' }, operator)).toThrow();
    expect(() => domainRepository.create('Sector', { name: '   ' }, operator)).toThrow();
  });

  it('updateSector renames the record and remembers the old name', () => {
    const created = domainRepository.create('Sector', { name: '旧名称' }, operator);
    const renamed = domainRepository.update('Sector', created.id, { name: '新名称' }, v(created), operator);
    expect(renamed.name).toBe('新名称'); expect(renamed.renamedFrom).toBe('旧名称');
    expect(rowsOf('Sector').find(row => row.id === created.id)?.name).toBe('新名称');
  });

  it('deleteSector is a soft delete: active=false, the row leaves the list, the record still exists; operators cannot hard-delete', () => {
    const created = domainRepository.create('Sector', { name: '待删除行业' }, operator);
    const result = domainRepository.runAction('Sector', created.id, 'soft-delete', v(created), operator);
    expect(result).toBeTruthy();
    const stored = rowsOf('Sector').find(row => row.id === created.id);
    expect(stored?.active).toBe(false); expect(typeof stored?.deactivatedAt).toBe('string');
    expect(domainRepository.list('Sector', operator).some(row => row.id === created.id)).toBe(false);
    expect(domainRepository.list('Sector', admin).some(row => row.id === created.id)).toBe(true);
    expect(() => domainRepository.remove('Sector', created.id, v(stored as { version?: unknown }), operator)).toThrow();
    expect(() => domainRepository.update('Sector', created.id, { name: '改名试试' }, v(stored as { version?: unknown }), admin)).toThrow();
  });
});
