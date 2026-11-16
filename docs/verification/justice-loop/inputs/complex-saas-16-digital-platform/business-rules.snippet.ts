import { domainDatabase } from './database';

// ── Digital-Platform：契约说不出口的五条规则 ──────────────────────────────────
//
// 1. 电工每天只能提交一次时间录入（草稿不限）：第二条同人同日的记录不能再进入「已提交」。
// 2. 奖金核算的项目时薪取自项目、别名奖金价格取自别名；成本 = 工时 × 时薪，价值 = 工作量 ×
//    奖金价格，奖金 = 价值 − 成本（为正时，否则 0），绩效百分比 = 价值 / 成本 × 100。
// 3. 删除报告时同步删除关联的时间条目。
// 4. 内部消息的「收件人语言」由收件人的语言偏好决定，邮件按此单独发送。
// 5. 别名奖金价格留空按默认 1 计。

type Row = Record<string, unknown> & { id: string };

function rowsOf(entity: string): Row[] {
  const rows = domainDatabase
    .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
    .all(entity) as readonly { id: string; data: string }[];
  return rows.map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
}

// 关系字段的值有两种形状：种子写目标的 primaryField，表单写目标的行 id。两个键都认。
function relatedRow(entity: string, reference: unknown, primaryField: string): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  for (const row of rowsOf(entity)) {
    if (row.id === reference || row[primaryField] === reference) return row;
  }
  return null;
}

function refersTo(value: unknown, row: Row, primaryField: string): boolean {
  return typeof value === 'string' && (value === row.id || value === row[primaryField]);
}

function day(value: unknown): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
}

function settleBonus(input: Values, current?: Row): Values | void {
  const project = relatedRow('Project', input.project ?? current?.project, 'name');
  const alias = relatedRow('Alias', input.alias ?? current?.alias, 'name');
  const next: Values = { ...input };
  const hourlyRate = project ? Number(project.hourlyRate) || 0 : Number(input.hourlyRate ?? current?.hourlyRate) || 0;
  const bonusPrice = alias ? (alias.bonusPrice === undefined || alias.bonusPrice === null || alias.bonusPrice === '' ? 1 : Number(alias.bonusPrice) || 0) : Number(input.bonusPrice ?? current?.bonusPrice) || 1;
  const hours = Number(input.hours ?? current?.hours) || 0;
  const quantity = Number(input.quantity ?? current?.quantity) || 0;
  const cost = hours * hourlyRate;
  const value = quantity * bonusPrice;
  next.hourlyRate = hourlyRate;
  next.bonusPrice = bonusPrice;
  next.bonus = Math.max(Math.round((value - cost) * 100) / 100, 0);
  next.performancePercent = cost > 0 ? Math.round((value / cost) * 100) : 0;
  return next;
}

function settleMessage(input: Values, current?: Row): Values | void {
  const recipient = relatedRow('Staff', input.recipient ?? current?.recipient, 'name');
  if (!recipient || typeof recipient.languagePreference !== 'string') return;
  return { ...input, recipientLanguage: recipient.languagePreference };
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'BonusCalculation') return settleBonus(input);
    if (context.entity === 'Message') return settleMessage(input);
    if (context.entity === 'Alias' && (input.bonusPrice === undefined || input.bonusPrice === null || input.bonusPrice === '')) return { ...input, bonusPrice: 1 };
    return;
  },

  beforeUpdate(input, context) {
    const current = context.record as unknown as Row | undefined;
    if (context.entity === 'BonusCalculation') return settleBonus(input, current);
    if (context.entity === 'Message') return settleMessage(input, current);
    return;
  },

  beforeTransition(context) {
    if (context.entity !== 'TimeEntry' || context.to !== '已提交' || !context.record) return;
    const record = context.record as unknown as Row;
    const staff = relatedRow('Staff', record.staff, 'name');
    const workDate = day(record.workDate);
    if (!staff || !workDate) return;
    const clash = rowsOf('TimeEntry').find(row => row.id !== record.id
      && ['已提交', '已审核'].includes(String(row.status))
      && day(row.workDate) === workDate
      && refersTo(row.staff, staff, 'name'));
    if (clash) {
      throw new DomainRepositoryError('CONFLICT', `${String(staff.name)} 在 ${workDate} 已提交过时间录入（${String(clash.code ?? '')}），每天只能提交一次；草稿可以保留`);
    }
  },

  beforeRemove(record, context) {
    if (context.entity !== 'Report') return;
    const report = { ...(record as unknown as Record<string, unknown>), id: String(record.id) } as Row;
    for (const entry of rowsOf('TimeEntry')) {
      if (refersTo(entry.report, report, 'code')) domainDatabase.prepare('DELETE FROM manus_records WHERE entity = ? AND id = ?').run('TimeEntry', entry.id);
    }
  },
};
