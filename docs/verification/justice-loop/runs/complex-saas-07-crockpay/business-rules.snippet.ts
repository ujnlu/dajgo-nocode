// ── Crockpay 支付与债务催收平台的规则 ────────────────────────────────────────
//
// 契约表达不了的：支付链接 token（7 天有效）在创建时铸出；「确认并支付」之后钱包按优先级 1-2-3 尝试、
// 失败自动切换、全部失败标记未支付并通知、成功则生成收据（支付记录，含 payout 日期）并通知；付款人关闭
// 账户后通知经销商；已支付款项不可撤销（契约里本就没有退款边）。
import { randomBytes, randomUUID } from 'node:crypto';
import { domainDatabase } from './database';
import { enqueueOutbox, type IntegrationDeclaration } from './integrations';
import { domainPlan } from './plan';

type Row = { id: string } & Record<string, unknown>;
const rowsOf = (entity: string): Row[] => (domainDatabase
  .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
  .all(entity) as { id: string; data: string }[])
  .map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const writeRow = domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?');
const insertRow = domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)');
function saveRow(entity: string, row: Row): void { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); }
function addRow(entity: string, data: Record<string, unknown>, actor: DomainActor): string {
  const id = randomUUID(); const now = Date.now();
  insertRow.run(entity, id, actor.id, actor.tenantId ?? null, JSON.stringify(data), now, now); return id;
}
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : Number(value) || 0);
const sameRecord = (reference: unknown, row: Row, primaryField: string): boolean =>
  reference === row.id || (typeof reference === 'string' && reference !== '' && reference === row[primaryField]);
const findRow = (entity: string, reference: unknown, primaryField: string): Row | null =>
  rowsOf(entity).find(row => sameRecord(reference, row, primaryField)) ?? null;
const isoDate = (date: Date): string => date.toISOString().slice(0, 10);
const DAY = 24 * 3600 * 1000;

// 通知走两条路:通知日志(页面上看得见)+ 集成发件箱(邮件走 smtp 集成、短信走 sms 集成,凭据缺席时
// 发件箱记为待投递而不是假装发出)。
const OUTBOX_BY_CHANNEL: Record<string, string> = { 邮件: 'mail', 短信: 'sms' };
function notify(actor: DomainActor, data: { title: string; channel: string; payer?: string | null; tenant?: string | null; request?: string | null; body: string }): void {
  addRow('NotificationLog', { ...data, sentAt: new Date().toISOString(), delivery: '已发送' }, actor);
  const integration = OUTBOX_BY_CHANNEL[data.channel];
  if (!integration) return;
  const payer = data.payer ? findRow('Payer', data.payer, 'fullName') : null;
  try {
    enqueueOutbox((domainPlan as { integrations?: readonly IntegrationDeclaration[] }).integrations ?? [], {
      integration, title: data.title, body: data.body,
      payload: { channel: data.channel, to: payer ? text(payer.fullName) : '', payer: data.payer ?? null, request: data.request ?? null },
    });
  } catch { /* 发件箱不可用不该拦住业务写入;通知日志已经落了 */ }
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity !== 'PaymentRequest') return;
    if (String(context.actor.id).startsWith('system')) return;
    // 邮件/短信链接的 token 与 7 天有效期,创建即铸出;应用内登录不受此限。
    const now = Date.now();
    return { ...input, payLinkToken: randomBytes(12).toString('hex'), linkExpiresAt: new Date(now + 7 * DAY).toISOString(), status: text(input.status) || '待支付' };
  },
  afterCreate(record, context) {
    if (context.entity !== 'PaymentRequest' || String(context.actor.id).startsWith('system')) return;
    const payer = findRow('Payer', record.payer, 'fullName'); const tenant = findRow('Tenant', record.tenant, 'name');
    for (const channel of ['邮件', '短信']) {
      notify(context.actor, { title: `付款请求 ${text(record.requestNo)}：€${num(record.amount).toFixed(2)}，${text(record.dueDate)} 到期`, channel,
        payer: payer?.id ?? null, tenant: tenant?.id ?? null, request: record.id,
        body: `${tenant ? text(tenant.brandName) || text(tenant.name) : '债权人'} 向您发起 ${text(record.requestType)} 付款请求，金额 €${num(record.amount).toFixed(2)}。支付链接 token ${text(record.payLinkToken)}，${text(record.linkExpiresAt).slice(0, 10)} 前有效（7 天）。付款由 CrockPay 处理（da stripe）。` });
    }
  },
  afterTransition(record, context) {
    const actor = context.actor;
    // 付款人关闭账户 → 通知经销商;已支付款项不可撤销。
    if (context.entity === 'Payer' && ['已关闭', '待关闭'].includes(text(record.accountStatus)) && text(context.record?.accountStatus) !== text(record.accountStatus)) {
      const tenant = findRow('Tenant', record.tenant, 'name');
      const delayed = text(record.accountStatus) === '待关闭';
      notify(actor, { title: `付款人 ${text(record.fullName)} ${delayed ? `申请 ${num(record.closeAfterMonths)} 个月后关闭账户` : '已关闭账户'}`, channel: '邮件',
        payer: record.id, tenant: tenant?.id ?? null, request: null,
        body: `${text(record.fullName)}（P.IVA ${text(record.vatNumber)}）${delayed ? `申请延迟关闭账户，将在 ${num(record.closeAfterMonths)} 个月后生效` : '已立即关闭账户'}。已支付的款项不可撤销，未支付的请求需另行处理。` });
      return;
    }
    if (context.entity !== 'PaymentRequest' || text(record.status) !== '支付中') return;
    // 智能钱包:按优先级尝试付款人的支付来源;「失效」的来源失败并自动切换到下一个;全部失败 → 未支付。
    const payer = findRow('Payer', record.payer, 'fullName'); const tenant = findRow('Tenant', record.tenant, 'name');
    const sources = rowsOf('PaymentSource').filter(source => payer && sameRecord(source.payer, payer, 'fullName') && text(source.status) !== '停用')
      .sort((a, b) => num(a.priority) - num(b.priority));
    const attempts: string[] = [];
    let winner: Row | null = null;
    for (const source of sources) {
      if (text(source.status) === '失效') { attempts.push(`优先级 ${num(source.priority)} ${text(source.label)}：失败（来源失效），自动切换`); continue; }
      attempts.push(`优先级 ${num(source.priority)} ${text(source.label)}：成功`); winner = source; break;
    }
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
    if (!winner) {
      const reason = sources.length === 0 ? '付款人没有可用的支付来源' : '所有支付来源均失败';
      saveRow('PaymentRequest', { ...record, status: '未支付', attemptLog: `${stamp} ${reason}：\n${attempts.join('\n') || '（无来源）'}\n可在钱包添加/重新验证来源后手动重试。` });
      for (const channel of ['邮件', '短信']) notify(actor, { title: `付款请求 ${text(record.requestNo)} 支付失败`, channel, payer: payer?.id ?? null, tenant: tenant?.id ?? null, request: record.id,
        body: `${reason}。请在智能钱包中添加或重新验证支付来源后，对该请求点「手动重试支付」。` });
      return;
    }
    const paidAt = new Date(); const payout = isoDate(new Date(paidAt.getTime() + 2 * DAY));
    const reference = `PAY-${paidAt.toISOString().slice(0, 10).replace(/-/g, '')}-${randomBytes(3).toString('hex').toUpperCase()}`;
    addRow('PaymentRecord', { reference, request: record.id, payer: payer?.id ?? null, tenant: tenant?.id ?? null, source: winner.id,
      amount: num(record.amount), paidAt: paidAt.toISOString(), dueDate: record.dueDate ?? null, payoutDate: payout, outcome: '成功' }, actor);
    saveRow('PaymentRequest', { ...record, status: '已支付', paidAt: paidAt.toISOString(), paymentReference: reference, payoutDate: payout,
      attemptLog: `${stamp} 支付成功（${text(winner.kind)} · ${text(winner.label)}）：\n${attempts.join('\n')}\n收据 ${reference}，payout ${payout}。已支付款项不可撤销。` });
    notify(actor, { title: `收据 ${reference}：€${num(record.amount).toFixed(2)} 已支付给 ${tenant ? text(tenant.brandName) || text(tenant.name) : '债权人'}`, channel: '邮件',
      payer: payer?.id ?? null, tenant: tenant?.id ?? null, request: record.id,
      body: `付款请求 ${text(record.requestNo)} 已通过 ${text(winner.label)} 支付 €${num(record.amount).toFixed(2)}（da stripe）。债权人：${tenant ? `${text(tenant.name)}，${text(tenant.contactEmail)} ${text(tenant.contactPhone)}` : ''}。payout 日期 ${payout}。` });
  },
};
