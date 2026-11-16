import type { MutationAuthorizationContext } from './mutation-authorization';
// Niro ERP —— 契约说不出来的五条规则：
//   1. 变体码在同一产品内唯一（跨产品可重复）；同一产品的订单序列号重复 → 拒绝并提示（请求写「警告」，这里以拒绝呈现）；
//   2. 工单「Serbest bırak」（释放）：按输出产品的可用库存（Uygun 状态 Lot 数量之和）做物料可用性检查，写进 materialsAvailable；
//      库存不足时拒绝释放，并自动开一张同产品的子工单（parentWoNo 记本单号，数量 = 缺口）——相同零件合并到一张子单；
//   3. 已交付 / 已关闭的订单不可再修改；关闭订单只能在已交付之后（状态机保证），关闭时盖 closedOn，交付时盖 deliveredOn；
//   4. 操作开始前必须存在该产品的有效 Lot（Uygun/Rezerve），否则拒绝记录；工单进入 Kesimde 时盖 startedAt、Tamamlandı 时盖 endedAt；
//   5. 嵌套报告「Kesimi kaydet」后，残料（scrapKg > 0）作为新 Lot 入库并回指本报告。
import { DomainRepositoryError } from './error';
import { domainDatabase } from './database';
import type { DomainActor, StoredDomainRecord } from './types';

import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';

export { DomainRepositoryError };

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
  beforeRemove?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  afterDelete?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeTransition?(context: BusinessRuleContext): void;
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};

type Row = { id: string; data: Record<string, unknown> };
function rowsOf(entity: string): Row[] {
  return (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as readonly { id: string; data: string }[])
    .map(row => ({ id: row.id, data: JSON.parse(row.data) as Record<string, unknown> }));
}
function rowByReference(entity: string, primaryField: string, reference: unknown): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  return rowsOf(entity).find(row => row.id === reference || row.data[primaryField] === reference) ?? null;
}
const sameRef = (stored: unknown, row: Row, primaryField: string) => stored === row.id || stored === row.data[primaryField];
function num(value: unknown): number { const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[\s,]/gu, '')); return Number.isFinite(n) ? n : 0; }
function patch(entity: string, row: Row, values: Record<string, unknown>) {
  domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify({ ...row.data, ...values }), Date.now(), entity, row.id);
}
function insert(entity: string, data: Record<string, unknown>): string {
  const now = Date.now(); const id = crypto.randomUUID();
  domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)')
    .run(entity, id, null, null, JSON.stringify(data), now, now);
  return id;
}
function nextNumber(entity: string, field: string, prefix: string): string {
  const existing = rowsOf(entity).map(row => Number(String(row.data[field] ?? '').replace(/\D/gu, ''))).filter(Number.isFinite);
  return `${prefix}${String(Math.max(0, ...existing) + 1).padStart(4, '0')}`;
}
const today = () => new Date().toISOString().slice(0, 10);
const isBlank = (value: unknown) => value === undefined || value === null || value === '';
// 钩子跑在 BEGIN IMMEDIATE 事务里：拒绝（throw）会把同一事务内的 insert/patch 一起回滚。
// 「拒绝释放 + 自动开子工单」要求副作用活过拒绝，所以把写入排到事务结束之后的下一个宏任务（同步驱动，无并发）。
const afterRollback = (work: () => void) => { setTimeout(() => { try { work(); } catch (error) { console.error('[business-rules] deferred write failed', error); } }, 0); };

function availableStock(product: Row): number {
  return rowsOf('Lot').filter(row => sameRef(row.data.product, product, 'sku') && row.data.status === 'Uygun').reduce((sum, row) => sum + num(row.data.quantity), 0);
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Product') {
      const clash = rowsOf('Product').find(row => row.data.code === input.code && row.data.variantCode === input.variantCode);
      if (clash) throw new DomainRepositoryError('CONFLICT', `«${String(input.code)}» ürünü için «${String(input.variantCode)}» varyant kodu zaten var (varyant kodu ürün içinde benzersiz olmalı)`);
    }
    if (context.entity === 'Recipe' && input.isPhantom !== true && isBlank(input.outputProduct)) {
      // Fantom（şablon）reçete stok ürünü olmadan yaşar；diğerlerinde çıktı ürünü zorunlu。
      throw new DomainRepositoryError('BAD_REQUEST', 'Fantom olmayan reçete için çıktı ürünü zorunludur (fantom şablonlarda boş bırakılabilir)');
    }
    if (context.entity === 'SalesOrder') {
      const product = rowByReference('Product', 'sku', input.product);
      const duplicate = product && rowsOf('SalesOrder').find(row => sameRef(row.data.product, product, 'sku') && row.data.serialNo === input.serialNo);
      if (duplicate && context.actor.role !== 'admin') throw new DomainRepositoryError('CONFLICT', `Uyarı: «${String(product!.data.code)}» ürünü için «${String(input.serialNo)}» seri numarası ${String(duplicate.data.orderNo)} siparişinde zaten kullanılmış`);
    }
    if (context.entity === 'WorkOrder') {
      const product = rowByReference('Product', 'sku', input.product);
      const stock = product ? availableStock(product) : 0;
      return { ...input, materialsAvailable: product ? `${stock} / ${num(input.quantity)} (${stock >= num(input.quantity) ? 'yeterli' : 'eksik'})` : 'ürün bulunamadı' };
    }
    if (context.entity === 'OperationLog') {
      const workOrder = rowByReference('WorkOrder', 'woNo', input.workOrder);
      if (!workOrder) throw new DomainRepositoryError('BAD_REQUEST', `İş emri bulunamadı: ${String(input.workOrder)}`);
      const product = rowByReference('Product', 'sku', workOrder.data.product);
      const lots = product ? rowsOf('Lot').filter(row => sameRef(row.data.product, product, 'sku') && (row.data.status === 'Uygun' || row.data.status === 'Rezerve') && num(row.data.quantity) > 0) : [];
      if (lots.length === 0 && context.actor.role !== 'admin') throw new DomainRepositoryError('BAD_REQUEST', `Operasyon başlatılamaz: «${String(product?.data.code ?? workOrder.data.product)}» için geçerli (Uygun/Rezerve) stok lotu yok`);
      const label = isBlank(input.label) ? `${String(workOrder.data.woNo)} · ${String(input.operation ?? '')} · ${today()}` : input.label;
      return { ...input, label, lot: isBlank(input.lot) && lots[0] ? lots[0].id : input.lot };
    }
  },
  beforeUpdate(input, context) {
    if (context.entity === 'SalesOrder') {
      const status = String(context.record?.status ?? '');
      if (status === 'Teslim edildi' || status === 'Kapatıldı') {
        const changed = Object.keys(input).filter(key => key !== 'status' && input[key] !== context.record?.[key]);
        if (changed.length > 0) throw new DomainRepositoryError('BAD_REQUEST', `Teslim edilen / kapatılan sipariş değiştirilemez (${changed.join(', ')})`);
      }
    }
  },
  beforeTransition(context) {
    if (context.entity === 'WorkOrder' && context.to === 'Serbest') {
      const record = context.record; if (!record) return;
      const product = rowByReference('Product', 'sku', record.product);
      const need = num(record.quantity);
      const stock = product ? availableStock(product) : 0;
      if (stock < need) {
        const workOrder = rowByReference('WorkOrder', 'woNo', record.id);
        const shortfall = need - stock;
        // 相同零件合并：本单已有同产品的子单则累加，否则新开一张（写入推迟到拒绝回滚之后）。
        const parentWoNo = workOrder ? String(workOrder.data.woNo) : null;
        const productRef = record.product; const salesOrder = record.salesOrder; const recipe = record.recipe; const parentId = String(record.id);
        if (workOrder && parentWoNo) afterRollback(() => {
          const parent = rowByReference('WorkOrder', 'woNo', parentId); if (!parent) return;
          const existingChild = rowsOf('WorkOrder').find(row => row.data.parentWoNo === parentWoNo && row.data.product === productRef && row.data.status !== 'Tamamlandı');
          if (existingChild) patch('WorkOrder', existingChild, { quantity: shortfall, materialsAvailable: `alt iş emri — ${parentWoNo} için eksik ${shortfall} (güncellendi)` });
          else insert('WorkOrder', { woNo: nextNumber('WorkOrder', 'woNo', 'WO-'), salesOrder, recipe, product: productRef, parentWoNo, quantity: shortfall, plannedStart: today(), status: 'Taslak', materialsAvailable: `alt iş emri — ${parentWoNo} için eksik ${shortfall}` });
          patch('WorkOrder', parent, { materialsAvailable: `${stock} / ${need} (eksik ${shortfall} — alt iş emri açıldı)` });
        });
        throw new DomainRepositoryError('BAD_REQUEST', `Malzeme yetersiz: «${String(product?.data.code ?? record.product)}» için uygun stok ${stock}, gereken ${need}. Eksik ${shortfall} adet için alt iş emri açıldı; ana emir serbest bırakılmadı.`);
      }
    }
  },
  afterTransition(record, context) {
    if (context.entity === 'WorkOrder') {
      const workOrder = rowByReference('WorkOrder', 'woNo', record.id); if (!workOrder) return;
      const product = rowByReference('Product', 'sku', record.product);
      if (context.to === 'Serbest') patch('WorkOrder', workOrder, { materialsAvailable: `${product ? availableStock(product) : 0} / ${num(record.quantity)} (yeterli)` });
      if (context.to === 'Kesimde') patch('WorkOrder', workOrder, { startedAt: new Date().toISOString() });
      if (context.to === 'Tamamlandı') patch('WorkOrder', workOrder, { endedAt: new Date().toISOString() });
    }
    if (context.entity === 'SalesOrder') {
      const order = rowByReference('SalesOrder', 'orderNo', record.id); if (!order) return;
      if (context.to === 'Teslim edildi') patch('SalesOrder', order, { deliveredOn: today() });
      if (context.to === 'Kapatıldı') patch('SalesOrder', order, { closedOn: today() });
    }
    if (context.entity === 'NestingReport' && context.to === 'Kesildi') {
      const report = rowByReference('NestingReport', 'reportNo', record.id); if (!report) return;
      const scrap = num(record.scrapKg);
      if (scrap > 0) {
        const workOrder = rowByReference('WorkOrder', 'woNo', record.workOrder);
        const product = workOrder ? rowByReference('Product', 'sku', workOrder.data.product) : null;
        const template = product ? rowsOf('Lot').find(row => sameRef(row.data.product, product, 'sku')) : null;
        const dims = { width: template ? num(template.data.width) : 0, length: template ? Math.round(num(template.data.length) / 4) : 0, thickness: template ? num(template.data.thickness) : 0 };
        const quantity = Math.max(1, Math.round(scrap));
        // 相同尺寸（en × boy × kalınlık）的可用残料批次合并，不再开新批次；否则残料作为新批次入库并回指本报告。
        const sameSize = product ? rowsOf('Lot').find(row => sameRef(row.data.product, product, 'sku') && row.data.status === 'Uygun' && String(row.data.receiptNo ?? '').startsWith('ARTIK-') && num(row.data.width) === dims.width && num(row.data.length) === dims.length && num(row.data.thickness) === dims.thickness) : null;
        if (sameSize) patch('Lot', sameSize, { quantity: num(sameSize.data.quantity) + quantity, receiptNo: `${String(sameSize.data.receiptNo)}+${String(record.id)}`, sourceReport: report.id, receivedOn: today() });
        else insert('Lot', { lotNo: nextNumber('Lot', 'lotNo', 'LOT-'), product: product?.id ?? workOrder?.data.product ?? null, ...dims, density: template ? num(template.data.density) : 7.85, quantity, receiptNo: `ARTIK-${String(record.id)}`, sourceReport: report.id, status: 'Uygun', receivedOn: today() });
      }
    }
  },
};
