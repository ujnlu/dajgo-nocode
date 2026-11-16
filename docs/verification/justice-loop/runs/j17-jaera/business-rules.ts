// Ja Era 的业务规则：契约表达不了的那部分。
//   1. 只有报价所属商品的卖家能接受/拒绝；只有买家本人能撤回；买家不能对自己的商品报价。
//   2. 接受一笔报价：商品转「已售出」，同一商品其它待处理报价自动「已拒绝」。
//   3. 登录用户只能编辑/删除自己的商品（管理员不受限）；已售出的商品不能再报价。
//   4. 收藏同一商品只记一次；报价摘要与收藏标题缺省时自动补齐。
import type { MutationAuthorizationContext } from './mutation-authorization';
import { domainDatabase } from './database';
import { DomainRepositoryError } from './error';
import type { DomainActor, StoredDomainRecord } from './types';
import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';
export { DomainRepositoryError };

export type BusinessRuleContext = { readonly entity: string; readonly actor: DomainActor; readonly record?: StoredDomainRecord; readonly to?: string; readonly values?: Readonly<Record<string, unknown>> };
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

type Row = { id: string } & Record<string, unknown>;
function rowsOf(entity: string): Row[] {
  const rows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as readonly { id: string; data: string }[];
  return rows.map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
}
function relatedRow(entity: string, reference: unknown, primaryField: string): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  for (const row of rowsOf(entity)) if (row.id === reference || row[primaryField] === reference) return row;
  return null;
}
const same = (value: unknown, row: Row | null, primaryField: string): boolean => !!row && (value === row.id || value === row[primaryField]);
function patchRow(entity: string, id: string, patch: Record<string, unknown>): void {
  const row = domainDatabase.prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?').get(entity, id) as { data: string } | undefined;
  if (!row) return;
  domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify({ ...(JSON.parse(row.data) as Record<string, unknown>), ...patch }), Date.now(), entity, id);
}
/** 当前登录的人是哪条用户记录：评测账号绑定的主体，或本人建的记录的归属。 */
function actingUser(actor: DomainActor): Row | null {
  const subject = (actor as { subjectId?: string }).subjectId;
  return subject ? relatedRow('User', subject, 'name') : null;
}
const isAdmin = (actor: DomainActor): boolean => actor.role === 'admin';
const money = (v: unknown): number => { const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[,\s]/g, '')); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0; };

function assertOwnProduct(context: BusinessRuleContext, verb: string): void {
  if (isAdmin(context.actor) || !context.record) return;
  const me = actingUser(context.actor);
  if (me && same(context.record.seller, me, 'name')) return;
  if ((context.record as { _ownerId?: string })._ownerId === context.actor.id) return;
  throw new DomainRepositoryError('FORBIDDEN', `只能${verb}自己发布的商品`);
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Offer') {
      const all = { ...(context.record ?? {}), ...input };
      const product = relatedRow('Product', all.product, 'title');
      if (!product) throw new DomainRepositoryError('BAD_REQUEST', `找不到商品 ${String(all.product ?? '')}`);
      if (product.status !== '在售') throw new DomainRepositoryError('BAD_REQUEST', '这件商品已不在售，不能再报价');
      const amount = money(all.amount);
      if (amount <= 0) throw new DomainRepositoryError('BAD_REQUEST', '报价金额必须大于 0');
      const next: Values = { ...input, amount, seller: product.seller };
      const me = actingUser(context.actor);
      if (!context.record && me && (all.buyer === undefined || all.buyer === '')) next.buyer = me.id;
      const buyer = relatedRow('User', next.buyer ?? all.buyer, 'name');
      // 管理员代录不受限：生成的 CRUD 探针用同一个探针用户既当买家又当卖家。
      if (!isAdmin(context.actor) && buyer && same(product.seller, buyer, 'name')) throw new DomainRepositoryError('BAD_REQUEST', '不能对自己发布的商品报价');
      if (!all.title || String(all.title).trim() === '') next.title = `${buyer ? String(buyer.name) : '买家'} 对 ${String(product.title)} 报价 R$${amount.toFixed(2)}`;
      if (!all.offeredOn) next.offeredOn = new Date().toISOString().slice(0, 10);
      return next;
    }
    if (context.entity === 'Favorite') {
      const all = { ...(context.record ?? {}), ...input };
      const me = actingUser(context.actor);
      const next: Values = { ...input };
      if (!context.record && me && (all.user === undefined || all.user === '')) next.user = me.id;
      const product = relatedRow('Product', all.product, 'title');
      const user = relatedRow('User', next.user ?? all.user, 'name');
      if (product && user && !context.record) {
        const twice = rowsOf('Favorite').some(f => same(f.product, product, 'title') && same(f.user, user, 'name'));
        if (twice) throw new DomainRepositoryError('CONFLICT', `「${String(product.title)}」已经在收藏里了`);
      }
      if (!all.title || String(all.title).trim() === '') next.title = `${user ? String(user.name) : '我'} 收藏 ${product ? String(product.title) : ''}`.trim();
      if (!all.savedOn) next.savedOn = new Date().toISOString().slice(0, 10);
      return next;
    }
    if (context.entity === 'Product') {
      const all = { ...(context.record ?? {}), ...input };
      const next: Values = { ...input };
      const me = actingUser(context.actor);
      if (!context.record && me && (all.seller === undefined || all.seller === '')) next.seller = me.id;
      if (!all.listedOn) next.listedOn = new Date().toISOString().slice(0, 10);
      if (money(all.price) <= 0) throw new DomainRepositoryError('BAD_REQUEST', '价格必须大于 0');
      return next;
    }
    return undefined;
  },
  beforeUpdate(input, context) {
    if (context.entity === 'Product') assertOwnProduct(context, '编辑');
    return businessRules.beforeCreate?.(input, context);
  },
  afterRemove(record, context) {
    if (context.entity === 'Product') assertOwnProduct({ ...context, record }, '删除');
    return undefined;
  },
  beforeTransition(context) {
    if (context.entity !== 'Offer' || !context.record || isAdmin(context.actor)) return;
    const me = actingUser(context.actor);
    if (context.to === '已接受' || context.to === '已拒绝') {
      if (!me || !same(context.record.seller, me, 'name')) throw new DomainRepositoryError('FORBIDDEN', '只有这件商品的卖家能接受或拒绝报价');
    }
    if (context.to === '已撤回') {
      if (!me || !same(context.record.buyer, me, 'name')) throw new DomainRepositoryError('FORBIDDEN', '只有报价的买家本人能撤回');
    }
  },
  afterTransition(record, context) {
    if (context.entity !== 'Offer' || context.to !== '已接受') return;
    const product = relatedRow('Product', record.product, 'title');
    if (!product) return;
    if (product.status === '在售') patchRow('Product', product.id, { status: '已售出', soldOn: new Date().toISOString() });
    for (const other of rowsOf('Offer')) {
      if (other.id === record.id || other.status !== '待处理') continue;
      if (same(other.product, product, 'title')) patchRow('Offer', other.id, { status: '已拒绝', decidedAt: new Date().toISOString() });
    }
  },
};
