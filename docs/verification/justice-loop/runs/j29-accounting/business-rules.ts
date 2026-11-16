import type { MutationAuthorizationContext } from './mutation-authorization';
import { DomainRepositoryError } from './error';
import { domainDatabase } from './database';
import type { DomainActor, StoredDomainRecord } from './types';
import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';
export { DomainRepositoryError };

/** Which write is running, and against what. `record`/`to` are absent on a create. */
export type BusinessRuleContext = {
  readonly entity: string;
  readonly actor: DomainActor;
  readonly record?: StoredDomainRecord;
  readonly to?: string;
  readonly values?: Readonly<Record<string, unknown>>;
};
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

// 会计规则：契约说不出来的两条 —— 借贷必须平衡才能批准；批准的那一刻把分录行累加进科目表。
// 累加而不是重算：科目表的 debit/credit 是存储列，每张凭证只在被批准的那一次进入一次
// （Submitted → Approved 只有一条边，批准后没有回到 Submitted 的路）。
type Row = { id: string } & Record<string, unknown>;
const selectRows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?');
const writeRow = domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?');
const rowsOf = (entity: string): Row[] => (selectRows.all(entity) as { id: string; data: string }[])
  .map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const saveRow = (entity: string, row: Row): void => { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); };
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value) || 0);
const money = (value: number): number => Math.round(value * 100) / 100;

/** 一张凭证的分录行：种子写的是凭证号（primaryField），表单写的是 id，两种引用都认。 */
function linesOf(entry: Row): Row[] {
  const keys = new Set([entry.id, String(entry.number ?? '')].filter(Boolean));
  return rowsOf('JournalLine').filter(line => keys.has(String(line.entry ?? '')));
}

/** 分录行指向的科目：同样认 id 与科目名称。 */
function accountOf(reference: unknown, accounts: Row[]): Row | undefined {
  const key = String(reference ?? '');
  return accounts.find(row => row.id === key || String(row.name ?? '') === key);
}

/** 试算平衡表的口径：balance = credit − debit，正数进贷方列，负数取绝对值进借方列，不显示负数。 */
function withBalances(account: Row): Row {
  const balance = money(num(account.credit) - num(account.debit));
  return { ...account, creditBalance: balance > 0 ? balance : 0, debitBalance: balance < 0 ? -balance : 0 };
}

export const businessRules: BusinessRules = {
  // 借贷不平衡的凭证不能批准；一行都没有的凭证也不能批准。
  beforeTransition(context) {
    if (context.entity !== 'JournalEntry' || context.to !== 'Approved' || !context.record) return;
    const lines = linesOf(context.record as Row);
    if (lines.length === 0) throw new DomainRepositoryError('BAD_REQUEST', '该凭证没有分录行，不能批准');
    const debit = money(lines.reduce((sum, line) => sum + num(line.debit), 0));
    const credit = money(lines.reduce((sum, line) => sum + num(line.credit), 0));
    if (debit !== credit) {
      throw new DomainRepositoryError('BAD_REQUEST', `借贷不平衡：借方合计 ${debit.toFixed(2)}，贷方合计 ${credit.toFixed(2)}，不能批准`);
    }
  },
  // 批准即入账：把这张凭证每一行的借/贷金额累加到对应科目的累计列，并按口径刷新余额列。
  afterTransition(record, context) {
    if (context.entity !== 'JournalEntry' || context.to !== 'Approved') return;
    const accounts = rowsOf('Account');
    const touched = new Map<string, Row>();
    for (const line of linesOf(record as Row)) {
      const account = accountOf(line.account, accounts);
      if (!account) continue;
      const current = touched.get(account.id) ?? account;
      touched.set(account.id, {
        ...current,
        debit: money(num(current.debit) + num(line.debit)),
        credit: money(num(current.credit) + num(line.credit)),
      });
    }
    for (const account of touched.values()) saveRow('Account', withBalances(account));
  },
  // 新建或编辑科目时，余额列始终由累计列推出，不接受手填的矛盾值。
  beforeCreate(input, context) {
    if (context.entity !== 'Account') return input;
    return withBalances({ id: '', ...input, debit: num(input.debit), credit: num(input.credit) }) as Values;
  },
  beforeUpdate(input, context) {
    if (context.entity !== 'Account' || !context.record) return input;
    const merged = { ...(context.record as Row), ...input };
    const balanced = withBalances({ ...merged, debit: num(merged.debit), credit: num(merged.credit) });
    return { ...input, debitBalance: balanced.debitBalance, creditBalance: balanced.creditBalance };
  },
};
