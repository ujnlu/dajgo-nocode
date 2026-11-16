// 这道题自己的六条规则，逐条在真的仓储上跑一遍。
//
// 每条都包在 SAVEPOINT 里 —— 一次 `.create()` 在事务外就是往交付的库里永久插一行，评测账号
// 会看见它（[[adhoc-repository-probe-writes-live-db]]）。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import { nextProjectCode, overpayment } from './business-rules';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'rules-admin', role: 'admin', tenantId: null } as DomainActor;
const accountant: DomainActor = { id: 'rules-accountant', role: 'accountant', tenantId: null } as DomainActor;

/** `update` 要乐观锁的版本号，而不是只要 id。 */
function versionOf(entity: string, id: string) {
  const row = domainDatabase
    .prepare('SELECT version FROM manus_records WHERE entity = ? AND id = ?')
    .get(entity, id) as { version?: number } | undefined;
  return Number(row?.version ?? 0);
}

const rows = (entity: string) => (domainDatabase
  .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
  .all(entity) as readonly { id: string; data: string }[])
  .map(row => ({ id: row.id, ...(JSON.parse(row.data) as Record<string, unknown>) }));

// `database.ts` 给 vitest 一个 `:memory:` 库，所以种子数据不在这里 —— 每条测试自己把它
// 要问的那几行建出来，走的仍是真的仓储与真的授权。
let organisation = '';
async function seedOrganisation() {
  if (organisation) return organisation;
  const made = await domainRepository.create('Organization', {
    code: 'ORG-RULES', name: 'Sable & Crowe Partners', status: 'Active',
    modules: 'Full suite', plan: 'Free', createdOn: '2026-01-08',
  }, admin) as unknown as Record<string, unknown>;
  organisation = String(made.id);
  return organisation;
}
async function seedProject(code: string) {
  return domainRepository.create('Project', {
    code, name: `Project ${code}`, client: 'Harbourline Developments',
    organization: await seedOrganisation(), site: 'Leeds', budget: 250000, status: 'In progress',
    startDate: '2026-03-02', endDate: '2026-12-18',
  }, admin) as unknown as Record<string, unknown>;
}
async function seedBoq(project: string, code: string, extra: Record<string, unknown> = {}) {
  return domainRepository.create('BoqItem', {
    code, project, scope: 'Substructure', description: 'Ready-mix concrete C30/37',
    unit: 'm³', source: 'Manual', quantityQuoted: 420, quantityActual: 420,
    unitCost: 118.5, markup: 15, locked: false, ...extra,
  }, admin) as unknown as Record<string, unknown>;
}
async function seedInvoice(project: string, number: string, amount: number) {
  return domainRepository.create('Invoice', {
    number, project, kind: 'Contractor → Client', counterparty: 'Harbourline Developments',
    amount, issuedOn: '2026-06-01', dueDate: '2026-07-01', status: 'Unpaid',
  }, admin) as unknown as Record<string, unknown>;
}
async function seedQuotation(project: string, number: string, status = 'Draft') {
  return domainRepository.create('Quotation', {
    number, project, revision: 1, amount: 128400, validUntil: '2026-10-01',
    status, issuedOn: '2026-06-01',
  }, admin) as unknown as Record<string, unknown>;
}

describe('MANERVA 的业务规则', () => {
  beforeEach(() => { organisation = ''; domainDatabase.exec('SAVEPOINT manerva_rules'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT manerva_rules');
    domainDatabase.exec('RELEASE SAVEPOINT manerva_rules');
  });

  it('项目代码是产品发的号：最多 4 位数字、唯一、自动生成', () => {
    expect(nextProjectCode([])).toBe('0001');
    expect(nextProjectCode(['0001', '0002'])).toBe('0003');
    expect(nextProjectCode(['0002'])).toBe('0001');
  });

  it('客户端送来的项目代码不合格式就被拒', async () => {
    // `create` 在这条路径上同步抛，`rejects` 接不住 —— 断言要问真正发生的事。
    let refused: unknown;
    try {
      await domainRepository.create('Project', {
        code: '12345', name: 'Too long a code', client: 'Harbourline Developments',
        organization: await seedOrganisation(), budget: 1, startDate: '2026-03-02', endDate: '2026-12-18',
      }, admin);
    } catch (error) { refused = error; }
    expect(String((refused as Error | undefined)?.message ?? '')).toMatch(/最多 4 位数字/u);
  });

  it('没送代码时产品自己发一个，且与既有的不重号', async () => {
    const before = rows('Project').map(row => String(row.code ?? ''));
    const made = await domainRepository.create('Project', {
      name: 'Autonumbered project', client: 'Harbourline Developments',
      organization: await seedOrganisation(), site: 'Leeds', budget: 250000,
      status: 'In progress', startDate: '2026-03-02', endDate: '2026-12-18',
    }, admin);
    const code = String((made as unknown as Record<string, unknown>).code ?? '');
    expect(code).toMatch(/^\d{4}$/u);
    expect(before).not.toContain(code);
  });

  it('防超付：把发票付过头的那一笔付款被拒，且什么都没写进去', async () => {
    expect(overpayment(1000, 400, 500).refused).toBe(false);
    expect(overpayment(1000, 400, 700)).toMatchObject({ refused: true, over: 100 });

    const project = await seedProject('7001');
    const invoice = await seedInvoice(String(project.code), 'INV-RULES-1', 1000);
    const amount = Number(invoice.amount ?? 0);
    const before = rows('Payment').length;
    let refused: unknown;
    try {
      await domainRepository.create('Payment', {
        receipt: 'RCPT-OVERPAY', invoice: String(invoice.number), project: String(invoice.project ?? ''),
        amount: amount + 1, paidOn: '2026-09-06', method: 'Bank transfer',
      }, accountant);
    } catch (error) { refused = error; }
    expect(String((refused as Error | undefined)?.message ?? '')).toMatch(/超付/u);
    expect(rows('Payment').length, '被拒的那一笔不该留下记录').toBe(before);
  });

  it('变更单自己算差异 —— 三项里的第三项不由提交者填', async () => {
    const project = await seedProject('7002');
    const item = await seedBoq(String(project.code), 'BI-RULES-1');
    const order = await domainRepository.create('ChangeOrder', {
      number: 'VO-RULES-1', project: String(item.project ?? ''), boqItem: String(item.code),
      changedField: 'Quoted quantity', newValue: String(Number(item.quantityQuoted ?? 0) + 60),
      reason: 'Client added two bays', status: 'Pending approval', raisedOn: '2026-09-06',
    }, admin);
    const saved = order as unknown as Record<string, unknown>;
    expect(String(saved.oldValue)).toBe(String(item.quantityQuoted ?? ''));
    expect(Number(saved.difference)).toBe(60);
  });

  it('变更单落库后，它记的那条 BOQ 行拿到新值', async () => {
    const project = await seedProject('7003');
    const item = await seedBoq(String(project.code), 'BI-RULES-2');
    const target = Number(item.quantityQuoted ?? 0) + 25;
    await domainRepository.create('ChangeOrder', {
      number: 'VO-RULES-2', project: String(item.project ?? ''), boqItem: String(item.code),
      changedField: 'Quoted quantity', newValue: String(target),
      reason: 'Survey correction', status: 'Approved', raisedOn: '2026-09-06',
    }, admin);
    const after = rows('BoqItem').find(row => row.id === String(item.id))!;
    expect(Number(after.quantityQuoted)).toBe(target);
  });

  it('锁定的 BOQ 行不能直接改数量 —— 只能经变更单', async () => {
    const project = await seedProject('7004');
    const item = await seedBoq(String(project.code), 'BI-RULES-3');
    await domainRepository.update('BoqItem', String(item.id), { locked: true }, versionOf('BoqItem', String(item.id)), admin);
    let refused: unknown;
    try {
      await domainRepository.update('BoqItem', String(item.id), {
        quantityQuoted: Number(item.quantityQuoted ?? 0) + 5,
      }, versionOf('BoqItem', String(item.id)), admin);
    } catch (error) { refused = error; }
    expect(String((refused as Error | undefined)?.message ?? '')).toMatch(/已锁定/u);
  });

  it('批准一版报价：同项目的 BOQ 行随即锁定', async () => {
    const made = await seedProject('7005');
    const project = String(made.code);
    await seedBoq(project, 'BI-RULES-4');
    await seedBoq(project, 'BI-RULES-5');
    const quotation = await seedQuotation(project, 'Q-RULES-1', 'Pending approval');
    await domainRepository.update('Quotation', String(quotation.id), { status: 'Approved', approvalNote: 'Reviewed against the BOQ' }, versionOf('Quotation', String(quotation.id)), admin);
    const mine = rows('BoqItem').filter(row => row.project === project);
    expect(mine.length, '这个项目要有 BOQ 行才说明得了问题').toBeGreaterThan(0);
    for (const item of mine) expect(item.locked, `${String(item.code)} 应已锁定`).toBe(true);
  });

  it('报价唯一批准：同一项目上第二版报价批不动', async () => {
    const made = await seedProject('7006');
    const project = String(made.code);
    const first = await seedQuotation(project, 'Q-RULES-2', 'Pending approval');
    const second = await seedQuotation(project, 'Q-RULES-3', 'Pending approval');
    await domainRepository.update('Quotation', String(first.id), { status: 'Approved', approvalNote: 'Reviewed against the BOQ' }, versionOf('Quotation', String(first.id)), admin);
    let refused: unknown;
    try {
      await domainRepository.update('Quotation', String(second.id), { status: 'Approved', approvalNote: 'Reviewed against the BOQ' }, versionOf('Quotation', String(second.id)), admin);
    } catch (error) { refused = error; }
    expect(String((refused as Error | undefined)?.message ?? '')).toMatch(/已是批准态/u);
  });
});
