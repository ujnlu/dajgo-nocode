import type { MutationAuthorizationContext } from './mutation-authorization';
// The rules this business has that no contract can state -- and the one file in
// `server/manus-domain/` the compiler never rewrites.
//
// Everything else in this directory is copied out of the provider adapter on every
// `scaffold`, `force: true`, so an edit there is not overwritten so much as deleted.
// A real run learned that the expensive way: it wrote ~200 lines of a barbershop's own
// rules -- overlapping-appointment refusal, marking a slot reserved when it is booked and
// free again when the booking is cancelled, opening a profile for a new account -- into
// `repository.ts`, and then had to `cp` the file to /tmp and back around each of the two
// rebuilds that followed. Every static gate passed either way; the rules would have been
// gone on the next scaffold with nothing reporting their absence.
//
// So the rules live here and `repository.ts` calls them. That split is what lets both
// halves keep moving: the compiler goes on shipping fixes to `repository.ts` (permission
// scopes, version conflicts, the audit trail), and this file stays yours.
//
// What belongs here is what the contract cannot say: a refusal that has to read other
// rows (does this appointment overlap another one for the same barber), a value derived
// from a related record (the end time is the slot's start plus the service's duration), a
// side effect on a *different* record (the slot this booking consumes). What does not
// belong here is anything the payload can already declare -- permissions, state machines,
// assignment rules, `generatedOnCreate`, workflow steps. A rule written here is invisible
// to `verify`, so a rule the contract could have carried is one the gates stopped seeing.
//
// Refuse by throwing `DomainRepositoryError`; the code chooses the HTTP status the client
// sees -- `CONFLICT` for a double booking (409), `FORBIDDEN` for an authority the roles
// grant too broadly (403), `BAD_REQUEST` for values that do not fit each other (400).
// Anything else thrown here is a 500, which is the honest answer for a bug in a rule.
import { DomainRepositoryError } from './error';
import type { DomainActor, StoredDomainRecord } from './types';

import type { ScheduledJob } from './scheduled-job-types';
import { randomUUID } from 'node:crypto';
import { domainDatabase } from './database';
export type { ScheduledJob } from './scheduled-job-types';

export { DomainRepositoryError };

/** Which write is running, and against what. `record`/`to` are absent on a create. */
export type BusinessRuleContext = {
  readonly entity: string;
  readonly actor: DomainActor;
  /** The stored row before this write. Absent on create. */
  readonly record?: StoredDomainRecord;
  /** The state being moved to. Present on a transition, a state-moving action or primary-state update. */
  readonly to?: string;
  /** Normalized candidate values for this transition; record remains the stored row. */
  readonly values?: Readonly<Record<string, unknown>>;
};

type Values = Record<string, unknown>;

export type BusinessRules = {
  /** Optional restricted system maintenance; ordinary products schedule nothing. */
  readonly scheduledJobs?: readonly ScheduledJob[];
  authorizeMutation?(context: MutationAuthorizationContext): boolean;
  /**
   * The values a create will be prepared from. Return a replacement to derive fields the
   * client did not send (or must not choose); return nothing to leave them as submitted.
   * Runs after the permission check, so a denied actor never reaches it.
   */
  beforeCreate?(input: Values, context: BusinessRuleContext): Values | void;
  /** The record exists. Side effects on other entities go here; it is re-read afterwards. */
  afterCreate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  /** Same contract as `beforeCreate`, with `context.record` carrying the stored row. */
  beforeUpdate?(input: Values, context: BusinessRuleContext): Values | void;
  /**
   * Ordinary update is persisted; context.record is the old row, record is the new row.
   * Runs before transitioned-record workflows. Synchronous only: throwing rolls back
   * the write and same-database effects. Does not cover internal action/transition writes.
   */
  afterUpdate?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  /**
   * Ordinary remove succeeded; record and context.record carry the deleted row.
   * Synchronous only, in the same transaction: throwing rolls back deletion and effects.
   * Queue external work in the database; never start asynchronous work in either hook.
   */
  /**
   * The row is about to be removed: authorization has passed, the referential check has
   * not run yet. This is where a rule releases what it created for this row -- an
   * afterCreate that wrote a dependent (the cleaning task a booking spawns, the ledger
   * line a sale opens) leaves a required reference behind, and without this hook every
   * such parent answers 409「还有 N 条记录引用它」forever, with no seam to let go of the
   * rows that never started. Delete or detach the dependents here; leave the ones that
   * did start and the referential check will still name them. Same transaction, so a
   * throw rolls back everything and a refusal thrown here is the answer the client sees.
   */
  beforeRemove?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  /** After a successful deletion, inside the same transaction. */
  afterDelete?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  /**
   * A state move the machine allows and the roles permit. Throw to refuse it for a reason
   * only this business knows. Covers `transition`, a command whose workflow moves
   * the state, and ordinary update of the entity's primary state field.
   */
  beforeTransition?(context: BusinessRuleContext): void;
  /** The move is persisted. Side effects on other records go here. */
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};

// Niro ERP — kurallar (sözleşmenin söyleyemediği kısım):
//  1. Varyant kodu ürün içinde tekil (ProductId + VariantCode), ürünler arasında tekrar edebilir; varyant oluşturulmadan önce stok kontrol edilir (hasStock).
//  2. Aynı ürün için aynı seri numarası iki siparişte → uyarı bayrağı (serialDuplicate), engel değil.
//  3. İş emri: «Malzeme kontrolü» geçişi reçetedeki parçaların stokunu (kullanılabilir lotlar) miktarla çarpıp rapor yazar;
//     eksik varsa aynı parça birleştirilerek alt iş emirleri açılır ve iş emri taslağa döner; serbest bırakma yalnız «yeterli» ile mümkündür.
//  4. Serbest bırakılan iş emri reçete operasyonlarından atölye görevlerini üretir (phantom şablonun operasyonları da düzleştirilir);
//     kesim merkezindeki görevler kesim kuyruğuna girer (isCutting).
//  5. Operasyon başlatmadan önce geçerli bir stok partisi (Lot) olmalı; kesim → bükme → montaj sırası korunur, diğer parçalar paralel.
//  6. Yerleşim raporu «Kesildi» olunca kullanılan sac partiden düşülür, artık malzeme aynı ölçüdeki artık partiyle birleştirilir ya da yeni parti olarak stoklanır.
type Row = { id: string } & Record<string, unknown>;
const selectRows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?');
const writeRow = domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?');
const insertRow = domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)');
const rowsOf = (entity: string): Row[] => (selectRows.all(entity) as { id: string; data: string }[])
  .map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const saveRow = (entity: string, row: Row): void => { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); };
const addRow = (entity: string, data: Record<string, unknown>, actor: DomainActor): Row => {
  const id = randomUUID(); const now = Date.now();
  insertRow.run(entity, id, actor.id ?? null, actor.tenantId ?? null, JSON.stringify(data), now, now);
  return { ...data, id };
};
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value) || 0);
const text = (value: unknown): string => (value === null || value === undefined ? '' : String(value)).trim();
/** Bir ilişki değeri satır id'si ya da hedefin primaryField'ı olarak gelir: ikisi de geçerli. */
const sameRecord = (row: Row, reference: unknown, identity: string): boolean => {
  const key = text(reference); return key !== '' && (row.id === key || text(row[identity]) === key);
};
const findRow = (entity: string, reference: unknown, identity: string): Row | undefined => rowsOf(entity).find(row => sameRecord(row, reference, identity));
const nowIso = (): string => new Date().toISOString();
/** Sunucunun otomatik numara biçimiyle aynı: aynı öneki taşıyan en büyük değerin bir fazlası. */
function nextNumber(entity: string, field: string, prefix: string): string {
  const year = new Date().getUTCFullYear();
  const pattern = new RegExp(`^${prefix}-(\\d{4})-(\\d+)$`, 'u');
  let max = 0;
  for (const row of rowsOf(entity)) { const m = pattern.exec(text(row[field])); if (m && Number(m[1]) === year) max = Math.max(max, Number(m[2])); }
  return `${prefix}-${year}-${String(max + 1).padStart(4, '0')}`;
}

// ---- stok ---------------------------------------------------------------------------------------
const usableLots = (): Row[] => rowsOf('Lot').filter(lot => text(lot.status) === 'kullanilabilir' && num(lot.quantity) > 0);
const stockOfProduct = (product: Row): number => usableLots().filter(lot => sameRecord(product, lot.product, 'code')).reduce((sum, lot) => sum + num(lot.quantity), 0);
function refreshVariantStock(reference: unknown): void {
  const variant = findRow('ProductVariant', reference, 'sku'); if (!variant) return;
  const stock = usableLots().filter(lot => sameRecord(variant, lot.variant, 'sku')).reduce((sum, lot) => sum + num(lot.quantity), 0);
  saveRow('ProductVariant', { ...variant, hasStock: stock > 0 });
}

// ---- reçete ----------------------------------------------------------------------------------------
/** Bir reçetenin operasyonları; phantom şablona referans varsa onunkiler de düzleştirilerek eklenir (döngü korumalı). */
function recipeOperations(recipe: Row, seen = new Set<string>()): Row[] {
  if (seen.has(recipe.id)) return []; seen.add(recipe.id);
  const own = rowsOf('RecipeOperation').filter(op => sameRecord(recipe, op.recipe, 'name'));
  const template = text(recipe.phantomTemplate) ? findRow('Recipe', recipe.phantomTemplate, 'name') : undefined;
  return [...(template ? recipeOperations(template, seen) : []), ...own].sort((a, b) => num(a.sequence) - num(b.sequence));
}
/** Reçetenin parça ihtiyacı: parça → birim başına miktar toplamı. */
function componentNeeds(recipe: Row): Map<string, { product: Row; perUnit: number }> {
  const needs = new Map<string, { product: Row; perUnit: number }>();
  const products = rowsOf('Product');
  for (const op of recipeOperations(recipe)) {
    const product = products.find(p => sameRecord(p, op.component, 'code')); if (!product) continue;
    const current = needs.get(product.id) ?? { product, perUnit: 0 };
    current.perUnit += num(op.quantityPerUnit) || 1; needs.set(product.id, current);
  }
  return needs;
}

// ---- iş emri --------------------------------------------------------------------------------------
type Shortage = { product: Row; required: number; available: number; missing: number };
function materialCheck(order: Row): { report: string; shortages: Shortage[] } {
  const recipe = findRow('Recipe', order.recipe, 'name');
  if (!recipe) return { report: 'Reçete bulunamadı; malzeme kontrolü yapılamadı.', shortages: [] };
  const needs = componentNeeds(recipe); const shortages: Shortage[] = []; const lines: string[] = [];
  const quantity = Math.max(1, num(order.quantity));
  if (needs.size === 0) lines.push('Reçetede parça tanımlı değil; malzeme ihtiyacı yok.');
  for (const { product, perUnit } of needs.values()) {
    const required = perUnit * quantity; const available = stockOfProduct(product); const missing = Math.max(0, required - available);
    lines.push(`${text(product.code)} ${text(product.name)}: gerekli ${required} ${text(product.unit)}, kullanılabilir ${available} ${text(product.unit)}${missing > 0 ? ` → EKSİK ${missing}` : ' → yeterli'}`);
    if (missing > 0) shortages.push({ product, required, available, missing });
  }
  const header = shortages.length > 0 ? `Malzeme EKSİK (${shortages.length} parça) — ${nowIso().slice(0, 16).replace('T', ' ')}` : `Malzeme yeterli — ${nowIso().slice(0, 16).replace('T', ' ')}`;
  return { report: [header, ...lines].join('\n'), shortages };
}
/** Eksik parçalar için alt iş emri: aynı parça tek iş emrinde birleştirilir; zaten açık bir alt emir varsa tekrar açılmaz. */
function openSubWorkOrders(parent: Row, shortages: Shortage[], actor: DomainActor): string[] {
  const opened: string[] = [];
  const recipes = rowsOf('Recipe');
  for (const shortage of shortages) {
    const existing = rowsOf('WorkOrder').find(wo => sameRecord(parent, wo.parentWorkOrder, 'number') && sameRecord(shortage.product, wo.product, 'code') && text(wo.status) !== 'tamamlandi');
    if (existing) { opened.push(`${text(existing.number)} (mevcut)`); continue; }
    const recipe = recipes.find(r => sameRecord(shortage.product, r.outputProduct, 'code') && r.isPhantom !== true) ?? recipes.find(r => sameRecord(shortage.product, r.outputProduct, 'code'));
    if (!recipe) { opened.push(`${text(shortage.product.code)}: reçetesi yok, satın alma gerekir`); continue; }
    const row = addRow('WorkOrder', { number: nextNumber('WorkOrder', 'number', 'WO'), order: parent.order, recipe: recipe.id, product: shortage.product.id, parentWorkOrder: parent.id, quantity: shortage.missing, completedQuantity: 0, progress: 0, materialStatus: 'kontrol_edilmedi', materialReport: '', status: 'taslak', notes: `Ana iş emri ${text(parent.number)} için eksik parça: ${shortage.missing} ${text(shortage.product.unit)}` }, actor);
    opened.push(text(row.number));
  }
  return opened;
}
function refreshProgress(reference: unknown): void {
  const order = findRow('WorkOrder', reference, 'number'); if (!order) return;
  const ops = rowsOf('WorkOrderOperation').filter(op => sameRecord(order, op.workOrder, 'number'));
  if (ops.length === 0) return;
  const done = ops.filter(op => text(op.status) === 'bitti').length;
  saveRow('WorkOrder', { ...order, progress: Math.round(done / ops.length * 100) });
}
const CHAIN: Record<string, number> = { kesim: 1, bukme: 2, montaj: 3 };

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    switch (context.entity) {
      case 'ProductVariant': {
        const code = text(input.variantCode);
        const product = findRow('Product', input.product, 'code');
        if (rowsOf('ProductVariant').some(v => text(v.variantCode) === code && (text(v.product) === text(input.product) || (product !== undefined && sameRecord(product, v.product, 'code'))))) {
          throw new DomainRepositoryError('CONFLICT', `Varyant kodu ${code} bu üründe zaten var (ProductId + VariantCode tekil olmalı)`);
        }
        // Varyant çözümleyici: ProductId + VariantCode birleşimi tek bir SKU verir; ürünler arasında aynı kod serbesttir.
        const sku = text(input.sku) || `${text(product?.code) || text(input.product)}-${code}`;
        return { ...input, sku, hasStock: product ? stockOfProduct(product) > 0 : false };
      }
      case 'SalesOrder': {
        const serial = text(input.serialNumber);
        const duplicate = serial !== '' && rowsOf('SalesOrder').some(o => text(o.serialNumber) === serial && text(o.product) === text(input.product));
        return { ...input, serialDuplicate: duplicate };
      }
      case 'WorkOrder': return { ...input, materialStatus: text(input.materialStatus) || 'kontrol_edilmedi', progress: num(input.progress), completedQuantity: num(input.completedQuantity) };
      case 'WorkOrderOperation': {
        const center = findRow('WorkCenter', input.workCenter, 'name');
        return { ...input, isCutting: center ? center.isCutting === true : false, operationType: text(input.operationType) || text(center?.operationType) || 'diger' };
      }
      default: return input;
    }
  },
  afterCreate(record, context) {
    const row = record as Row;
    if (context.entity === 'Lot') refreshVariantStock(row.variant);
    if (context.entity === 'WorkOrderOperation') refreshProgress(row.workOrder);
  },
  beforeUpdate(input, context) {
    const current = context.record as Row | undefined;
    switch (context.entity) {
      case 'ProductVariant': {
        if (!current) return input;
        const code = text(input.variantCode ?? current.variantCode); const productRef = input.product ?? current.product;
        const product = findRow('Product', productRef, 'code');
        if (rowsOf('ProductVariant').some(v => v.id !== current.id && text(v.variantCode) === code && (text(v.product) === text(productRef) || (product !== undefined && sameRecord(product, v.product, 'code'))))) {
          throw new DomainRepositoryError('CONFLICT', `Varyant kodu ${code} bu üründe zaten var (ProductId + VariantCode tekil olmalı)`);
        }
        return ('variantCode' in input || 'product' in input) ? { ...input, sku: `${text(product?.code) || text(productRef)}-${code}` } : input;
      }
      case 'SalesOrder': {
        if (!current) return input;
        // Teslim edilen (ve kapatılan) sipariş değiştirilemez; yalnız durum geçişi (muhasebenin kapatması) kalır.
        if (['teslim_edildi', 'kapandi'].includes(text(current.status)) && Object.keys(input).some(key => key !== 'status')) {
          throw new DomainRepositoryError('BAD_REQUEST', `Sipariş ${text(current.orderNumber)} teslim edildi/kapatıldı: alanları değiştirilemez`);
        }
        const serial = text(input.serialNumber ?? current.serialNumber); const product = text(input.product ?? current.product);
        const duplicate = serial !== '' && rowsOf('SalesOrder').some(o => o.id !== current.id && text(o.serialNumber) === serial && text(o.product) === product);
        return { ...input, serialDuplicate: duplicate };
      }
      case 'WorkOrderOperation': {
        if (!current || !('workCenter' in input)) return input;
        const center = findRow('WorkCenter', input.workCenter, 'name');
        return { ...input, isCutting: center ? center.isCutting === true : false };
      }
      default: return input;
    }
  },
  afterUpdate(record, context) {
    const row = record as Row;
    if (context.entity === 'Lot') { refreshVariantStock(row.variant); const before = context.record as Row | undefined; if (before && text(before.variant) !== text(row.variant)) refreshVariantStock(before.variant); }
    return undefined;
  },
  afterDelete(record, context) {
    const row = record as Row;
    if (context.entity === 'Lot') refreshVariantStock(row.variant);
    if (context.entity === 'WorkOrderOperation') refreshProgress(row.workOrder);
  },
  beforeTransition(context) {
    const row = context.record as Row | undefined; if (!row) return;
    if (context.entity === 'WorkOrder' && context.to === 'serbest') {
      if (text(row.materialStatus) !== 'yeterli') {
        throw new DomainRepositoryError('BAD_REQUEST', text(row.materialStatus) === 'eksik'
          ? 'Malzeme eksik: iş emri serbest bırakılamaz. Alt iş emirleri tamamlanınca malzeme kontrolünü yeniden çalıştırın.'
          : 'Önce «Malzeme kontrolü (rapor al)» çalıştırın; rapor yeterli demeden iş emri serbest bırakılamaz.');
      }
    }
    if (context.entity === 'WorkOrderOperation' && context.to === 'devam_ediyor') {
      const order = findRow('WorkOrder', row.workOrder, 'number');
      if (order) {
        const recipe = findRow('Recipe', order.recipe, 'name');
        const wanted = new Set<string>([text(order.product), ...(recipe ? [...componentNeeds(recipe).values()].map(n => n.product.id) : [])]);
        const products = rowsOf('Product');
        const hasLot = usableLots().some(lot => products.some(p => wanted.has(p.id) && sameRecord(p, lot.product, 'code')));
        if (!hasLot) throw new DomainRepositoryError('BAD_REQUEST', `Geçerli stok partisi (Lot) yok: ${text(order.number)} için kullanılabilir malzeme bulunmadan operasyon başlatılamaz`);
        const rank = CHAIN[text(row.operationType)] ?? 0;
        if (rank > 0) {
          const blocking = rowsOf('WorkOrderOperation').filter(op => op.id !== row.id && sameRecord(order, op.workOrder, 'number') && (CHAIN[text(op.operationType)] ?? 0) > 0 && (CHAIN[text(op.operationType)] ?? 0) < rank && text(op.status) !== 'bitti');
          if (blocking.length > 0) throw new DomainRepositoryError('BAD_REQUEST', `Sıra korunur (kesim → bükme → montaj): önce ${blocking.map(op => text(op.name)).join(', ')} bitmeli`);
        }
      }
    }
  },
  afterTransition(record, context) {
    const row = record as Row;
    if (context.entity === 'WorkOrder' && context.to === 'kontrol_edildi') {
      const { report, shortages } = materialCheck(row);
      if (shortages.length === 0) { saveRow('WorkOrder', { ...row, materialStatus: 'yeterli', materialReport: report }); return; }
      const opened = openSubWorkOrders(row, shortages, context.actor);
      saveRow('WorkOrder', { ...row, status: 'taslak', materialStatus: 'eksik', materialReport: `${report}\nAçılan alt iş emirleri: ${opened.join(', ')}` });
      return;
    }
    if (context.entity === 'WorkOrder' && context.to === 'serbest') {
      const recipe = findRow('Recipe', row.recipe, 'name'); if (!recipe) return;
      const centers = rowsOf('WorkCenter');
      const existing = rowsOf('WorkOrderOperation').filter(op => sameRecord(row, op.workOrder, 'number'));
      if (existing.length > 0) return;
      let sequence = 0;
      for (const op of recipeOperations(recipe)) {
        const center = centers.find(c => sameRecord(c, op.workCenter, 'name')); sequence += 1;
        addRow('WorkOrderOperation', { name: text(op.name), workOrder: row.id, workCenter: center?.id ?? text(op.workCenter), sequence, operationType: text(center?.operationType) || 'diger', isCutting: center?.isCutting === true, status: 'bekliyor', completedQuantity: 0 }, context.actor);
      }
      refreshProgress(row.id);
      return;
    }
    if (context.entity === 'WorkOrder' && context.to === 'tamamlandi') {
      saveRow('WorkOrder', { ...row, completedQuantity: num(row.completedQuantity) > 0 ? num(row.completedQuantity) : num(row.quantity), progress: 100 });
      return;
    }
    if (context.entity === 'WorkOrderOperation') { refreshProgress(row.workOrder); return; }
    if (context.entity === 'Lot') { refreshVariantStock(row.variant); return; }
    if (context.entity === 'NestingReport' && context.to === 'kesildi') {
      const lot = findRow('Lot', row.lot, 'lotNumber');
      if (lot) {
        const left = Math.max(0, num(lot.quantity) - num(row.actualSheets));
        saveRow('Lot', { ...lot, quantity: left, status: left > 0 ? 'kullanilabilir' : 'tukendi' });
        if (num(row.remnantQuantity) > 0) {
          const twin = rowsOf('Lot').find(l => l.id !== lot.id && text(l.status) === 'kullanilabilir' && text(l.origin) === 'artik' && text(l.product) === text(lot.product)
            && num(l.length) === num(row.remnantLength) && num(l.width) === num(row.remnantWidth) && num(l.thickness) === num(lot.thickness));
          if (twin) saveRow('Lot', { ...twin, quantity: num(twin.quantity) + num(row.remnantQuantity) });
          else addRow('Lot', { lotNumber: nextNumber('Lot', 'lotNumber', 'LOT'), product: lot.product, variant: lot.variant, receipt: lot.receipt, length: num(row.remnantLength), width: num(row.remnantWidth), thickness: num(lot.thickness), density: num(lot.density), quantity: num(row.remnantQuantity), origin: 'artik', status: 'kullanilabilir' }, context.actor);
        }
        refreshVariantStock(lot.variant);
      }
      const order = findRow('WorkOrder', row.workOrder, 'number');
      if (order && num(row.actualParts) > 0) saveRow('WorkOrder', { ...order, completedQuantity: Math.min(num(order.quantity), num(order.completedQuantity) + num(row.actualParts)) });
    }
  },
};
