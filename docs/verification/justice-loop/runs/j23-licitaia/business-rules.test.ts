import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'rules-admin', role: 'admin' };
const read = (entity: string, id: string) => domainRepository.get(entity, id, admin) as Record<string, unknown>;
const rows = (entity: string) => domainRepository.list(entity, admin) as Record<string, unknown>[];

function seed() {
  const company = domainRepository.create('Company', { name: '测试客户公司', plan: '专业', status: '启用' }, admin);
  const user = domainRepository.create('User', { name: '测试客户用户', login: 'client@test.local', role: 'client', company: company.id, status: '启用' }, admin);
  const region = domainRepository.create('CompanyRegion', { name: '测试配置 · SP/MG', company: company.id, keywords: 'obra, ponte', states: ['SP', 'MG'], modalities: ['Concorrência'], status: '启用' }, admin);
  return { company, user, region };
}

describe('LicitaIA 业务规则', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT licitaia'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO SAVEPOINT licitaia'); domainDatabase.exec('RELEASE SAVEPOINT licitaia'); });

  it('手动同步：按配置的 UF 与关键词落新机会、写入条数与限速、配置 lastSyncAt 前移、客户用户收到通知', () => {
    const s = seed();
    const tendersBefore = rows('Tender').length; const notesBefore = rows('Notification').length;
    const run = domainRepository.create('SyncRun', { region: s.region.id, triggeredBy: '手动', states: 'SP,MG', keywords: 'obra, ponte', status: '进行中' }, admin);
    const settled = read('SyncRun', run.id);
    expect(settled.status).toBe('成功');
    expect(Number(settled.inserted)).toBe(2);
    expect(Number(settled.rateLimited)).toBe(1);
    expect(rows('Tender').length).toBe(tendersBefore + 2);
    const added = rows('Tender').filter(row => row.region === s.region.id);
    expect(added.map(row => row.state).sort()).toEqual(['MG', 'SP']);
    expect(added.every(row => row.company === s.company.id)).toBe(true);
    expect(String(read('CompanyRegion', s.region.id).lastSyncAt ?? '')).not.toBe('');
    expect(rows('Notification').length).toBe(notesBefore + 1);
  });

  it('同步规则：没有 UF 的同步被拒绝为失败，禁止全量查询', () => {
    const s = seed();
    const run = domainRepository.create('SyncRun', { region: s.region.id, triggeredBy: '手动', states: '', keywords: 'obra', status: '进行中' }, admin);
    const settled = read('SyncRun', run.id);
    expect(settled.status).toBe('失败');
    expect(String(settled.message)).toContain('UF');
  });

  it('生成报告：产出可下载的 PDF（含标题、表格行与特殊字符），状态已生成，客户用户收到通知', () => {
    const s = seed();
    const tender = domainRepository.create('Tender', { title: 'Obra de teste & <especial> 100%', agency: 'Prefeitura Teste', state: 'SP', modality: 'Concorrência', keywords: 'obra', publishedAt: '2026-09-01', deadline: '2026-09-30', estimatedValue: 1234567.89, company: s.company.id, region: s.region.id }, admin);
    expect(tender.status).toBe('新增');
    const notesBefore = rows('Notification').length;
    const report = domainRepository.create('Report', { tender: tender.id, company: s.company.id, status: '生成中' }, admin);
    const settled = read('Report', report.id);
    expect(settled.status).toBe('已生成');
    const file = String(settled.file ?? '');
    expect(file.startsWith('data:application/pdf;name=')).toBe(true);
    const pdf = Buffer.from(file.slice(file.indexOf('base64,') + 7), 'base64').toString('latin1');
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('Obra de teste & <especial> 100%');
    expect(pdf).toContain('Tabela: Item | Descricao | Valor');
    expect(pdf.trim().endsWith('%%EOF')).toBe(true);
    expect(rows('Notification').length).toBe(notesBefore + 1);
    expect(String(rows('Notification').at(-1)?.title)).toContain('已生成');
  });
});
