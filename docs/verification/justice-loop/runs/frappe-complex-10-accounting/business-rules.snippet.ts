// ── 企业内部会计管理系统的规则 ───────────────────────────────────────────────
//
// 契约表达不了的三件事：批准前借贷必须相等；批准那一刻把分录行的 debit/credit **累加**到科目表
// （请求原话：累加已批准分录行的金额，而非重新计算全部历史）并算出试算平衡的借/贷余额；
// 批准后只给下一级审批人建一条通知。
import { randomUUID } from 'node:crypto';
import { domainDatabase } from './database';

type Row = { id: string } & Record<string, unknown>;
const rowsOf = (entity: string): Row[] => (domainDatabase
  .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
  .all(entity) as { id: string; data: string }[])
  .map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const writeRow = domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?');
const insertRow = domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)');
function saveRow(entity: string, row: Row): void { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); }
function addRow(entity: string, data: Record<string, unknown>, actor: DomainActor): void {
  const now = Date.now();
  insertRow.run(entity, randomUUID(), actor.id, actor.tenantId ?? null, JSON.stringify(data), now, now);
}
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : Number(value) || 0);
const money = (value: number): number => Math.round(value * 100) / 100;
// 关系值有两种形状：种子写目标的 primaryField，表单写行 id。两个都认。
const sameRecord = (reference: unknown, row: Row, primaryField: string): boolean =>
  reference === row.id || (typeof reference === 'string' && reference !== '' && reference === row[primaryField]);
const linesOf = (entry: Row): Row[] => rowsOf('JournalLine').filter(line => sameRecord(line.entry, entry, 'entryNo'));

/** 试算平衡：balance = credit - debit；正数进贷方余额列，负数取绝对值进借方余额列，不显示负数。 */
function withBalances(account: Row): Row {
  const balance = money(num(account.creditTotal) - num(account.debitTotal));
  return { ...account, creditBalance: balance > 0 ? balance : 0, debitBalance: balance < 0 ? -balance : 0 };
}

export const businessRules: BusinessRules = {
  beforeTransition(context) {
    if (context.entity !== 'JournalEntry' || context.to !== 'Approved') return;
    const entry = context.record as Row | undefined;
    if (!entry) return;
    const lines = linesOf(entry);
    const debit = money(lines.reduce((sum, line) => sum + num(line.debit), 0));
    const credit = money(lines.reduce((sum, line) => sum + num(line.credit), 0));
    if (lines.length === 0) throw new DomainRepositoryError('BAD_REQUEST', `分录 ${text(entry.entryNo)} 没有分录行，不能批准。`);
    if (debit !== credit) throw new DomainRepositoryError('BAD_REQUEST', `分录 ${text(entry.entryNo)} 借贷不平：借方 ${debit.toFixed(2)}，贷方 ${credit.toFixed(2)}，不能批准。`);
    if (debit === 0) throw new DomainRepositoryError('BAD_REQUEST', `分录 ${text(entry.entryNo)} 金额为 0，不能批准。`);
  },
  afterTransition(record, context) {
    if (context.entity !== 'JournalEntry' || text(record.approvalStatus) !== 'Approved') return;
    if (text(context.record?.approvalStatus) === 'Approved') return; // 已经过账过的分录不再累加
    const entry = record as Row;
    const lines = linesOf(entry);
    const accounts = rowsOf('Account');
    const touched: string[] = [];
    // 按科目汇总本分录的行，再累加到科目表（不是重算全部历史）。
    const perAccount = new Map<string, { debit: number; credit: number }>();
    for (const line of lines) {
      const account = accounts.find(candidate => sameRecord(line.account, candidate, 'code'));
      if (!account) continue;
      const bucket = perAccount.get(account.id) ?? { debit: 0, credit: 0 };
      bucket.debit += num(line.debit); bucket.credit += num(line.credit);
      perAccount.set(account.id, bucket);
    }
    for (const [accountId, sums] of perAccount) {
      const account = accounts.find(candidate => candidate.id === accountId);
      if (!account) continue;
      const updated = withBalances({ ...account,
        debitTotal: money(num(account.debitTotal) + sums.debit),
        creditTotal: money(num(account.creditTotal) + sums.credit) });
      saveRow('Account', updated);
      touched.push(`${text(account.code)} ${text(account.name)} 借+${money(sums.debit).toFixed(2)} 贷+${money(sums.credit).toFixed(2)}`);
    }
    // 只通知下一个审批人：当前审批人级别之上最近的一位；没有下一位就不通知任何人（不通知创建者）。
    const approvers = rowsOf('Approver').filter(row => row.active !== false);
    const current = approvers.find(row => sameRecord(entry.approver, row, 'name'));
    const currentLevel = current ? num(current.level) : Math.min(...approvers.map(row => num(row.level)), 1);
    const next = approvers.filter(row => num(row.level) > currentLevel).sort((a, b) => num(a.level) - num(b.level))[0];
    if (next) {
      addRow('ApprovalNotification', {
        title: `分录 ${text(entry.entryNo)} 已批准，请复核过账`,
        recipient: next.id, entry: entry.id,
        message: `${text(entry.entryNo)}（${text(entry.memo)}）已由${current ? text(current.name) : '审批人'}批准并过账到科目表：${touched.join('；') || '无科目变动'}。本通知仅发给下一级审批人。`,
        notifiedAt: new Date().toISOString(), read: false,
      }, context.actor);
    }
    saveRow('JournalEntry', { ...entry, postingNote: `${new Date().toISOString().slice(0, 16).replace('T', ' ')} 过账：${touched.join('；') || '无科目变动'}${next ? `；已通知下一审批人 ${text(next.name)}` : '；无下一级审批人，未发通知'}` });
  },
};
