// 套餐与配额 —— 两张表、一条判据、一个挂在仓储 create 入口上的钩子。
//
// `manus_plans` 是可选的几档(席位、记录、附件字节、功能开关),`manus_subscription` 是这份产品
// **现在**在哪一档、什么状态、到期、走哪个支付适配器。出厂播两档:`free`(5 席、5000 条、1 GB)
// 与 `pro`(全无上限)。默认订阅在 `free` —— 一份生成出来的产品先按最小的那档跑,管理员要更多就
// 切档,而不是反过来先给无限再想起来收窄。
//
// `quotaCheck(kind)` 是唯一一条判据,三种 kind 各数各的:
// - `users`:identity 的 `usersCount()`(可选导入;没有就数 `manus_accounts`;那张表也没有就数
//   契约里的评测账号)。identity 在邀请入口调它。
// - `records`:`manus_records` 的总行数(所有实体加起来)。`repository.ts` 的 create 入口调
//   `assertRecordQuota()`,超限以 `PRECONDITION_FAILED` 拒。
// - `storage`:`manus_files` 的字节总和(platform 的表;没有就是 0),`extraBytes` 是这次要写进去的。
//
// 支付是适配器模式,而只有 `manual` 与 `mock` 真的在这里:`manual` 是管理员点了就生效(线下
// 收款的产品就是这样);`mock` 是切档先停在一个假的确认上,再点一次才生效 —— 它存在是为了让
// 「两步付款」这条路在没有任何支付商的机器上也走得通、测得到。`stripe` 只留接口和一句可读的
// 拒绝:接真支付要 Webhook 回调与密钥,那不是一份模板能替产品决定的事。
//
// 不 import `../_core/*`,不 import `./repository`(它反过来 import 这里),也不 import `zod`:
// `repository.ts` 加载这个文件,而适配器测试在没有 zod 的目录里直接跑 repository.ts。过程在
// `engagement-router.ts`。
import { randomUUID } from 'node:crypto';
import { domainDatabase } from './database';
import { domainPlan } from './plan';
import { DomainRepositoryError } from './error';

export type QuotaKind = 'users' | 'records' | 'storage';
export type SubscriptionStatus = 'trial' | 'active' | 'past_due' | 'cancelled';
export type PaymentAdapterId = 'manual' | 'mock' | 'stripe';

export type Plan = {
  id: string;
  name: string;
  /** null = 无上限。 */
  seatLimit: number | null;
  recordLimit: number | null;
  storageLimitBytes: number | null;
  features: Record<string, boolean>;
  priceNote: string;
};

export type Subscription = {
  planId: string;
  status: SubscriptionStatus;
  expiresAt: number | null;
  paymentAdapter: PaymentAdapterId;
  changedAt: number;
  /** mock 适配器停在确认上的那一次切档;确认或取消后清空。 */
  pendingChange: { confirmationId: string; planId: string; requestedAt: number } | null;
};

export type QuotaResult = { ok: boolean; used: number; limit: number | null; message: string };

domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS manus_plans (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    seat_limit INTEGER,
    record_limit INTEGER,
    storage_limit_bytes INTEGER,
    features TEXT NOT NULL DEFAULT '{}',
    price_note TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS manus_subscription (
    id TEXT PRIMARY KEY,
    plan_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    expires_at INTEGER,
    payment_adapter TEXT NOT NULL DEFAULT 'manual',
    pending_change TEXT,
    changed_at INTEGER NOT NULL
  );
`);

const GIGABYTE = 1024 * 1024 * 1024;

const DEFAULT_PLANS: Plan[] = [
  // `priceNote` 空着:这是给写了自己价目的产品留的一行字,而随包发的两档没有价格 —— 收款方式
  // 是 manual/mock。印一个「0」或「contact」是拿占位符冒充信息,页面上就成了套餐名下面孤零零
  // 一个 0(实测截图)。没有就不印。
  { id: 'free', name: 'Free', seatLimit: 5, recordLimit: 5000, storageLimitBytes: GIGABYTE, features: { export: true, api: false, webhooks: false }, priceNote: '' },
  { id: 'pro', name: 'Pro', seatLimit: null, recordLimit: null, storageLimitBytes: null, features: { export: true, api: true, webhooks: true }, priceNote: '' },
];

{
  const insert = domainDatabase.prepare(`INSERT OR IGNORE INTO manus_plans (id, name, seat_limit, record_limit, storage_limit_bytes, features, price_note, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  DEFAULT_PLANS.forEach((plan, index) => insert.run(plan.id, plan.name, plan.seatLimit, plan.recordLimit, plan.storageLimitBytes, JSON.stringify(plan.features), plan.priceNote, index));
  const current = domainDatabase.prepare("SELECT id FROM manus_subscription WHERE id = 'current'").get();
  if (!current) {
    domainDatabase.prepare("INSERT INTO manus_subscription (id, plan_id, status, expires_at, payment_adapter, pending_change, changed_at) VALUES ('current', ?, 'active', NULL, 'manual', NULL, ?)")
      .run(process.env.MANUS_DEFAULT_PLAN || 'free', Date.now());
  }
}

/* ---------------------------------------------------------------- plans */

type PlanRow = { id: string; name: string; seat_limit: number | null; record_limit: number | null; storage_limit_bytes: number | null; features: string; price_note: string };

function planOf(row: PlanRow): Plan {
  let features: Record<string, boolean> = {};
  try {
    const parsed = JSON.parse(row.features || '{}') as Record<string, unknown>;
    features = Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, value === true]));
  } catch { features = {}; }
  const limit = (value: number | null) => (value === null || value === undefined ? null : Number(value));
  return { id: row.id, name: row.name, seatLimit: limit(row.seat_limit), recordLimit: limit(row.record_limit), storageLimitBytes: limit(row.storage_limit_bytes), features, priceNote: row.price_note ?? '' };
}

export function listPlans(): Plan[] {
  return (domainDatabase.prepare('SELECT * FROM manus_plans ORDER BY sort_order ASC, id ASC').all() as PlanRow[]).map(planOf);
}

export function getPlan(id: string): Plan | null {
  const row = domainDatabase.prepare('SELECT * FROM manus_plans WHERE id = ?').get(id) as PlanRow | undefined;
  return row ? planOf(row) : null;
}

/** 增改一档(管理员)。 */
export function upsertPlan(plan: Plan): Plan {
  domainDatabase.prepare(`INSERT INTO manus_plans (id, name, seat_limit, record_limit, storage_limit_bytes, features, price_note, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT sort_order FROM manus_plans WHERE id = ?), (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM manus_plans)))
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, seat_limit = excluded.seat_limit, record_limit = excluded.record_limit,
      storage_limit_bytes = excluded.storage_limit_bytes, features = excluded.features, price_note = excluded.price_note`)
    .run(plan.id, plan.name, plan.seatLimit, plan.recordLimit, plan.storageLimitBytes, JSON.stringify(plan.features), plan.priceNote, plan.id);
  return getPlan(plan.id) as Plan;
}

/* --------------------------------------------------------- subscription */

type SubscriptionRow = { plan_id: string; status: string; expires_at: number | null; payment_adapter: string; pending_change: string | null; changed_at: number };

const STATUSES: readonly SubscriptionStatus[] = ['trial', 'active', 'past_due', 'cancelled'];
const ADAPTERS: readonly PaymentAdapterId[] = ['manual', 'mock', 'stripe'];

export function getSubscription(): Subscription {
  const row = domainDatabase.prepare("SELECT * FROM manus_subscription WHERE id = 'current'").get() as SubscriptionRow;
  let pending: Subscription['pendingChange'] = null;
  try {
    const parsed = row.pending_change ? JSON.parse(row.pending_change) as Record<string, unknown> : null;
    if (parsed && typeof parsed.confirmationId === 'string' && typeof parsed.planId === 'string') {
      pending = { confirmationId: parsed.confirmationId, planId: parsed.planId, requestedAt: Number(parsed.requestedAt ?? 0) };
    }
  } catch { pending = null; }
  return {
    planId: row.plan_id,
    status: (STATUSES as readonly string[]).includes(row.status) ? row.status as SubscriptionStatus : 'active',
    expiresAt: row.expires_at === null || row.expires_at === undefined ? null : Number(row.expires_at),
    paymentAdapter: (ADAPTERS as readonly string[]).includes(row.payment_adapter) ? row.payment_adapter as PaymentAdapterId : 'manual',
    changedAt: Number(row.changed_at),
    pendingChange: pending,
  };
}

function writeSubscription(patch: Partial<{ planId: string; status: SubscriptionStatus; expiresAt: number | null; paymentAdapter: PaymentAdapterId; pendingChange: Subscription['pendingChange'] }>, now = Date.now()): Subscription {
  const current = getSubscription();
  const next = { ...current, ...patch };
  domainDatabase.prepare(`UPDATE manus_subscription SET plan_id = ?, status = ?, expires_at = ?, payment_adapter = ?, pending_change = ?, changed_at = ? WHERE id = 'current'`)
    .run(next.planId, next.status, next.expiresAt, next.paymentAdapter, next.pendingChange ? JSON.stringify(next.pendingChange) : null, now);
  return getSubscription();
}

/** 当前生效的套餐。订阅指向的档被删了、或状态是 cancelled / 过期,就按 `free` 算。 */
export function currentPlan(now = Date.now()): Plan {
  const subscription = getSubscription();
  const lapsed = subscription.status === 'cancelled' || (subscription.expiresAt !== null && subscription.expiresAt <= now);
  const plan = lapsed ? null : getPlan(subscription.planId);
  return plan ?? getPlan('free') ?? DEFAULT_PLANS[0];
}

/* ------------------------------------------------------------- payment */

export type PaymentOutcome =
  | { status: 'applied'; subscription: Subscription }
  | { status: 'pending'; confirmationId: string; subscription: Subscription };

export type PaymentAdapter = {
  id: PaymentAdapterId;
  /** 发起切档。`applied` 立即生效;`pending` 停在确认上,由 `confirm` 收尾。 */
  begin(planId: string, now: number): PaymentOutcome;
  /** 收尾一次 pending 的切档。 */
  confirm(confirmationId: string, now: number): Subscription;
};

const manualAdapter: PaymentAdapter = {
  id: 'manual',
  begin(planId, now) {
    return { status: 'applied', subscription: writeSubscription({ planId, status: 'active', paymentAdapter: 'manual', pendingChange: null }, now) };
  },
  confirm() { throw new DomainRepositoryError('BAD_REQUEST', 'The manual adapter applies changes at once and has nothing to confirm'); },
};

const mockAdapter: PaymentAdapter = {
  id: 'mock',
  begin(planId, now) {
    const confirmationId = `mock_${randomUUID()}`;
    const subscription = writeSubscription({ paymentAdapter: 'mock', pendingChange: { confirmationId, planId, requestedAt: now } }, now);
    return { status: 'pending', confirmationId, subscription };
  },
  confirm(confirmationId, now) {
    const pending = getSubscription().pendingChange;
    if (!pending || pending.confirmationId !== confirmationId) throw new DomainRepositoryError('NOT_FOUND', 'No pending plan change with that confirmation');
    return writeSubscription({ planId: pending.planId, status: 'active', paymentAdapter: 'mock', pendingChange: null }, now);
  },
};

// 占位:接口在,实现不在。要接 Stripe 需要 Checkout 会话 + Webhook 回调,这两样都要部署方的
// 密钥与公网地址;这里只把「为什么不行」说清楚。
const stripeAdapter: PaymentAdapter = {
  id: 'stripe',
  begin() { throw new DomainRepositoryError('BAD_REQUEST', 'Stripe is a placeholder in this build: set up a Checkout session and webhook, or use the manual adapter'); },
  confirm() { throw new DomainRepositoryError('BAD_REQUEST', 'Stripe is a placeholder in this build'); },
};

export function paymentAdapter(id: PaymentAdapterId): PaymentAdapter {
  return id === 'mock' ? mockAdapter : id === 'stripe' ? stripeAdapter : manualAdapter;
}

/** 切档。返回立即生效或停在确认上。 */
export function changePlan(planId: string, adapterId: PaymentAdapterId = getSubscription().paymentAdapter, now = Date.now()): PaymentOutcome {
  if (!getPlan(planId)) throw new DomainRepositoryError('NOT_FOUND', `Unknown plan ${planId}`);
  return paymentAdapter(adapterId).begin(planId, now);
}

export function confirmPlanChange(confirmationId: string, now = Date.now()): Subscription {
  const adapterId = getSubscription().paymentAdapter;
  return paymentAdapter(adapterId).confirm(confirmationId, now);
}

export function cancelPendingChange(now = Date.now()): Subscription {
  return writeSubscription({ pendingChange: null }, now);
}

/* --------------------------------------------------------------- usage */

type UsersModule = { usersCount?: () => unknown };
let usersModule: UsersModule | null = null;
const USERS_SPECIFIER = './users';
void import(/* @vite-ignore */ USERS_SPECIFIER).then(module => { usersModule = module as UsersModule; }).catch(() => { usersModule = null; });

function tableExists(name: string): boolean {
  return Boolean(domainDatabase.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}

function columnsOf(table: string): string[] {
  return (domainDatabase.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(column => column.name);
}

export function usedSeats(): number {
  // 「装了账号体系」和「账号表是空的」是两件事,而 0 只能回答后一件。
  //
  // 账号模块在场时,它的计数**就是**答案,包括 0 —— 一个刚交付、还没邀请过任何人的产品,席位
  // 用量真的是 0,而这是邀请第一个人时唯一说得通的答案(退到「契约有几个角色」会让 Free 档
  // 的 5 席位在第一封邀请之前就满,实测把邀请整条路堵死)。
  //
  // 只有账号模块与 `manus_accounts` 都不在时才回退:那种产品的「人」是交付说明里的评测账号,
  // 再没有就是契约声明的角色 —— 每个角色至少有一个人在扮演,否则它不会被声明。回 0 会把
  // 「席位 0/5」印在一份三个人天天登录的产品上。
  const count = usersModule?.usersCount;
  if (typeof count === 'function') {
    try { const value = Number(count()); if (Number.isFinite(value)) return value; } catch { /* 退到下面 */ }
  }
  if (tableExists('manus_accounts')) {
    const columns = columnsOf('manus_accounts');
    const active = columns.includes('status') ? "WHERE status <> 'disabled'" : columns.includes('disabled') ? 'WHERE disabled = 0' : '';
    return Number((domainDatabase.prepare(`SELECT COUNT(*) AS n FROM manus_accounts ${active}`).get() as { n: number }).n);
  }
  const declared = ((domainPlan as { evalAccess?: { accounts?: unknown[] } }).evalAccess?.accounts ?? []).length;
  if (declared > 0) return declared;
  return (domainPlan.policies ?? []).filter(policy => policy.kind === 'role' && policy.id !== '__unauthenticated__').length;
}


export function usedRecords(): number {
  return Number((domainDatabase.prepare('SELECT COUNT(*) AS n FROM manus_records').get() as { n: number }).n);
}

export function usedStorageBytes(): number {
  if (!tableExists('manus_files')) return 0;
  const columns = columnsOf('manus_files');
  const column = ['size', 'bytes', 'size_bytes', 'byte_size', 'length'].find(name => columns.includes(name));
  if (!column) return 0;
  return Number((domainDatabase.prepare(`SELECT COALESCE(SUM(${column}), 0) AS n FROM manus_files`).get() as { n: number }).n);
}

/** 三种配额各一句可读的话;超限时 `ok: false`。 */
export function quotaCheck(kind: QuotaKind, options: { extraBytes?: number; extra?: number } = {}, now = Date.now()): QuotaResult {
  const plan = currentPlan(now);
  const extra = kind === 'storage' ? Math.max(0, Number(options.extraBytes ?? 0)) : Math.max(0, Number(options.extra ?? 1));
  const used = kind === 'users' ? usedSeats() : kind === 'records' ? usedRecords() : usedStorageBytes();
  const limit = kind === 'users' ? plan.seatLimit : kind === 'records' ? plan.recordLimit : plan.storageLimitBytes;
  if (limit === null) return { ok: true, used, limit, message: '' };
  const ok = used + extra <= limit;
  const noun = kind === 'users' ? 'seats' : kind === 'records' ? 'records' : 'storage bytes';
  return {
    ok, used, limit,
    message: ok ? '' : `Plan ${plan.name} allows ${limit} ${noun}; ${used} in use. Change the plan in system settings to add more.`,
  };
}

/** `repository.ts` 的 create 入口挂的钩子:超限时以 PRECONDITION_FAILED 拒绝。 */
export function assertRecordQuota(): void {
  const result = quotaCheck('records');
  if (!result.ok) throw new DomainRepositoryError('PRECONDITION_FAILED', result.message);
}

export function quotaStatus(now = Date.now()) {
  const plan = currentPlan(now);
  const subscription = getSubscription();
  return {
    plan,
    subscription,
    plans: listPlans(),
    usage: {
      users: quotaCheck('users', { extra: 0 }, now),
      records: quotaCheck('records', { extra: 0 }, now),
      storage: quotaCheck('storage', { extraBytes: 0 }, now),
    },
    adapters: ADAPTERS,
  };
}
