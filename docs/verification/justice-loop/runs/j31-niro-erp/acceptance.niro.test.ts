// Niro ERP kuralları, gerçek depo (repository) üzerinden — tRPC'nin kullandığı yol.
// Her senaryo bir SAVEPOINT içinde koşar; test veritabanı boş başlar, kayıtlar burada üretilir.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';

const planner = { id: 'planner-probe', role: 'planner' };
const worker = { id: 'worker-probe', role: 'worker' };
const operator = { id: 'operator-probe', role: 'operator' };
const accountant = { id: 'accountant-probe', role: 'accountant' };
const supervisor = { id: 'supervisor-probe', role: 'cutting_supervisor' };
const num = (value: unknown): number => Number(value) || 0;
let counter = 0;
const suffix = () => ' T' + Date.now().toString(36) + (counter++).toString(36);
const rowsOf = (entity: string) => domainRepository.list(entity, planner) as unknown as Array<Record<string, unknown>>;
const product = (kind = 'hammadde') => domainRepository.create('Product', { code: 'P' + suffix(), name: 'Ürün' + suffix(), unit: 'adet', kind }, planner);
const center = (name: string, operationType: string, isCutting: boolean) => domainRepository.create('WorkCenter', { name: name + suffix(), operationType, isCutting }, planner);
const lot = (productId: string, quantity: number, dims: Record<string, unknown> = {}) => domainRepository.create('Lot', { product: productId, quantity, origin: 'satin_alma', status: 'kullanilabilir', length: 3000, width: 1500, thickness: 2, density: 7850, ...dims }, planner);
const customer = () => domainRepository.create('Customer', { name: 'Müşteri' + suffix() }, planner);

/** Bir mamul, üç operasyonlu reçete (kesim → bükme → montaj) ve iki parça ihtiyacı. */
function bom() {
  const output = product('mamul'); const sheet = product('hammadde'); const bolt = product('hammadde');
  const cut = center('Lazer', 'kesim', true); const bend = center('Abkant', 'bukme', false); const assemble = center('Montaj', 'montaj', false);
  const recipe = domainRepository.create('Recipe', { name: 'Reçete' + suffix(), outputProduct: output.id, isPhantom: false }, planner);
  domainRepository.create('RecipeOperation', { name: 'Kesim', recipe: recipe.id, workCenter: cut.id, sequence: 1, component: sheet.id, quantityPerUnit: 2 }, planner);
  domainRepository.create('RecipeOperation', { name: 'Bükme', recipe: recipe.id, workCenter: bend.id, sequence: 2 }, planner);
  domainRepository.create('RecipeOperation', { name: 'Montaj', recipe: recipe.id, workCenter: assemble.id, sequence: 3, component: bolt.id, quantityPerUnit: 4 }, planner);
  return { output, sheet, bolt, cut, bend, assemble, recipe };
}
const workOrder = (recipeId: string, productId: string, quantity: number) => domainRepository.create('WorkOrder', { recipe: recipeId, product: productId, quantity, status: 'taslak' }, planner);
const move = (entity: string, id: string, to: string, actor = planner) => {
  const current = domainRepository.get(entity, id, planner);
  return domainRepository.transition(entity, id, to, num(current.version), actor);
};

describe('Niro ERP — üretim kuralları', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT niro_probe'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO SAVEPOINT niro_probe'); domainDatabase.exec('RELEASE SAVEPOINT niro_probe'); });

  it('varyant kodu ürün içinde tekil, ürünler arasında serbest; stok kontrolü hasStock olarak yazılır', () => {
    const a = product('mamul'); const b = product('mamul');
    const v1 = domainRepository.create('ProductVariant', { variantCode: 'RAL9005', product: a.id }, planner);
    expect(v1.hasStock).toBe(false);
    expect(String(v1.sku)).toBe(`${String(a.code)}-RAL9005`);
    expect(() => domainRepository.create('ProductVariant', { variantCode: 'RAL9005', product: a.id }, planner)).toThrow(/tekil/u);
    const v2 = domainRepository.create('ProductVariant', { variantCode: 'RAL9005', product: b.id }, planner);
    expect(v2.variantCode).toBe('RAL9005');
    lot(b.id, 5, { variant: v2.id });
    expect(domainRepository.get('ProductVariant', v2.id, planner).hasStock).toBe(true);
    expect(num(domainRepository.get('ProductVariant', v2.id, planner).stockQuantity)).toBe(5);
  });

  it('aynı ürün için tekrar eden seri numarası uyarı bayrağı alır, sipariş yine de kaydedilir', () => {
    const c = customer(); const p = product('mamul');
    const first = domainRepository.create('SalesOrder', { orderNumber: 'SO' + suffix(), customer: c.id, product: p.id, serialNumber: 'SN-1001', quantity: 1, orderDate: '2026-09-01', status: 'acik' }, planner);
    expect(first.serialDuplicate).toBe(false);
    const second = domainRepository.create('SalesOrder', { orderNumber: 'SO' + suffix(), customer: c.id, product: p.id, serialNumber: 'SN-1001', quantity: 1, orderDate: '2026-09-02', status: 'acik' }, planner);
    expect(second.serialDuplicate).toBe(true);
  });

  it('teslim edilen siparişi yalnız muhasebe kapatır; kapatılan sipariş değiştirilemez', () => {
    const c = customer(); const p = product('mamul');
    const order = domainRepository.create('SalesOrder', { orderNumber: 'SO' + suffix(), customer: c.id, product: p.id, quantity: 2, orderDate: '2026-09-01', status: 'acik' }, planner);
    move('SalesOrder', order.id, 'uretimde'); const delivered = move('SalesOrder', order.id, 'teslim_edildi');
    expect(String(delivered.deliveryDate)).toMatch(/^\d{4}-\d{2}-\d{2}/u);
    expect(() => domainRepository.transition('SalesOrder', order.id, 'kapandi', num(delivered.version), planner)).toThrow();
    const closed = domainRepository.transition('SalesOrder', order.id, 'kapandi', num(delivered.version), accountant);
    expect(closed.status).toBe('kapandi');
    expect(() => domainRepository.update('SalesOrder', order.id, { quantity: 9 }, num(closed.version), planner)).toThrow();
  });

  it('malzeme kontrolü: stok yetersizse rapor EKSİK der, aynı parça birleştirilerek alt iş emri açılır ve serbest bırakma engellenir', () => {
    const { output, sheet, bolt, recipe } = bom();
    const subRecipe = domainRepository.create('Recipe', { name: 'Sac reçetesi' + suffix(), outputProduct: sheet.id, isPhantom: false }, planner);
    expect(subRecipe.id).toBeTruthy();
    lot(sheet.id, 3); lot(bolt.id, 100);
    const wo = workOrder(recipe.id, output.id, 5); // 5 adet → 10 sac gerekir, 3 var; 20 cıvata gerekir, 100 var
    expect(() => domainRepository.transition('WorkOrder', wo.id, 'serbest', num(wo.version), planner)).toThrow(); // taslak → serbest doğrudan yok: önce malzeme kontrolü
    move('WorkOrder', wo.id, 'kontrol_edildi');
    const checked = domainRepository.get('WorkOrder', wo.id, planner);
    expect(checked.status).toBe('taslak');
    expect(checked.materialStatus).toBe('eksik');
    expect(String(checked.materialReport)).toMatch(/EKSİK 7/u);
    const subs = rowsOf('WorkOrder').filter(row => row.parentWorkOrder === wo.id);
    expect(subs.length).toBe(1);
    expect(subs[0].product).toBe(sheet.id);
    expect(num(subs[0].quantity)).toBe(7);
    expect(() => move('WorkOrder', wo.id, 'serbest')).toThrow(/Invalid state transition/u); // taslağa döndü: serbest bırakma sunulmaz
    // ikinci kontrol aynı alt emri yeniden açmaz
    move('WorkOrder', wo.id, 'kontrol_edildi');
    expect(rowsOf('WorkOrder').filter(row => row.parentWorkOrder === wo.id).length).toBe(1);
  });

  it('malzeme yeterliyse serbest bırakılır: reçete operasyonları atölye görevlerine dönüşür, kesim merkezindekiler kuyruğa girer, sıra ve Lot kuralı işler', () => {
    const { output, sheet, bolt, recipe } = bom();
    lot(sheet.id, 20); lot(bolt.id, 100);
    const wo = workOrder(recipe.id, output.id, 5);
    move('WorkOrder', wo.id, 'kontrol_edildi');
    expect(domainRepository.get('WorkOrder', wo.id, planner).materialStatus).toBe('yeterli');
    const released = move('WorkOrder', wo.id, 'serbest');
    expect(released.status).toBe('serbest');
    const ops = rowsOf('WorkOrderOperation').filter(row => row.workOrder === wo.id).sort((a, b) => num(a.sequence) - num(b.sequence));
    expect(ops.map(op => [op.name, op.operationType, op.isCutting])).toEqual([['Kesim', 'kesim', true], ['Bükme', 'bukme', false], ['Montaj', 'montaj', false]]);
    // sıra: bükme kesimden önce başlayamaz
    expect(() => move('WorkOrderOperation', String(ops[1].id), 'devam_ediyor', worker)).toThrow(/Sıra korunur/u);
    move('WorkOrderOperation', String(ops[0].id), 'devam_ediyor', worker);
    move('WorkOrderOperation', String(ops[0].id), 'bitti', worker);
    expect(num(domainRepository.get('WorkOrder', wo.id, planner).progress)).toBe(33);
    const bending = move('WorkOrderOperation', String(ops[1].id), 'devam_ediyor', operator);
    expect(String(bending.startedAt)).toMatch(/^\d{4}/u);
    move('WorkOrderOperation', String(ops[1].id), 'bitti', operator);
    move('WorkOrderOperation', String(ops[2].id), 'devam_ediyor', operator); move('WorkOrderOperation', String(ops[2].id), 'bitti', operator);
    expect(num(domainRepository.get('WorkOrder', wo.id, planner).progress)).toBe(100);
    const done = move('WorkOrder', wo.id, 'devam_ediyor', worker);
    const finished = domainRepository.transition('WorkOrder', wo.id, 'tamamlandi', num(done.version), worker);
    expect(num(domainRepository.get('WorkOrder', wo.id, planner).completedQuantity)).toBe(5);
    expect(finished.status).toBe('tamamlandi');
  });

  it('operasyon, geçerli bir Lot olmadan başlatılamaz', () => {
    const { output, recipe, cut } = bom();
    const wo = workOrder(recipe.id, output.id, 1);
    // reçete parça istiyor ama stok yok → kontrol eksik der; operasyonu elle açıp Lot kuralını sınıyoruz
    const op = domainRepository.create('WorkOrderOperation', { name: 'Kesim', workOrder: wo.id, workCenter: cut.id, sequence: 1, status: 'bekliyor' }, planner);
    expect(op.isCutting).toBe(true);
    expect(() => move('WorkOrderOperation', op.id, 'devam_ediyor', worker)).toThrow(/Lot/u);
  });

  it('yerleşim raporu kesildi: sac partisinden düşülür, artık malzeme aynı ölçüdeki artıkla birleşir ya da yeni parti olur', () => {
    const sheet = product('hammadde');
    const source = lot(sheet.id, 10, { length: 3000, width: 1500, thickness: 2 });
    const { output, recipe } = bom();
    const wo = workOrder(recipe.id, output.id, 1);
    const report = domainRepository.create('NestingReport', { workOrder: wo.id, lot: source.id, plannedSheets: 4, plannedParts: 40, tool: 'Fiber lazer', estimatedMinutes: 90, status: 'planlandi' }, supervisor);
    const withActuals = domainRepository.update('NestingReport', report.id, { actualSheets: 4, actualParts: 38, remnantLength: 800, remnantWidth: 1500, remnantQuantity: 2 }, num(report.version), supervisor);
    domainRepository.transition('NestingReport', report.id, 'kesildi', num(withActuals.version), operator);
    expect(num(domainRepository.get('Lot', source.id, planner).quantity)).toBe(6);
    const remnants = rowsOf('Lot').filter(row => row.origin === 'artik' && row.product === sheet.id);
    expect(remnants.length).toBe(1);
    expect(num(remnants[0].quantity)).toBe(2);
    expect(String(remnants[0].lotNumber)).toMatch(/^LOT-\d{4}-\d{4}$/u);
    expect(num(domainRepository.get('WorkOrder', wo.id, planner).completedQuantity)).toBe(1);
    // ikinci kesim aynı ölçüde artık bırakır → aynı partiyle birleşir
    const second = domainRepository.create('NestingReport', { workOrder: wo.id, lot: source.id, plannedSheets: 2, plannedParts: 20, status: 'planlandi', actualSheets: 2, actualParts: 20, remnantLength: 800, remnantWidth: 1500, remnantQuantity: 3 }, supervisor);
    domainRepository.transition('NestingReport', second.id, 'kesildi', num(second.version), operator);
    const merged = rowsOf('Lot').filter(row => row.origin === 'artik' && row.product === sheet.id);
    expect(merged.length).toBe(1);
    expect(num(merged[0].quantity)).toBe(5);
    expect(num(domainRepository.get('Lot', source.id, planner).quantity)).toBe(4);
  });
  it('phantom reçete: şablonun operasyonları düz listede saklanır ve serbest bırakmada ana reçetenin önüne eklenir (ekranda ağaç, veride düz)', () => {
    const output = product('mamul'); const sheet = product('hammadde'); lot(sheet.id, 50);
    const cut = center('Lazer', 'kesim', true); const weld = center('Kaynak', 'diger', false);
    const phantom = domainRepository.create('Recipe', { name: 'Gövde phantom' + suffix(), outputProduct: output.id, isPhantom: true }, planner);
    domainRepository.create('RecipeOperation', { name: 'Gövde kesim (phantom)', recipe: phantom.id, workCenter: cut.id, sequence: 1, component: sheet.id, quantityPerUnit: 1 }, planner);
    const main = domainRepository.create('Recipe', { name: 'Ana reçete' + suffix(), outputProduct: output.id, isPhantom: false, phantomTemplate: phantom.id }, planner);
    domainRepository.create('RecipeOperation', { name: 'Kaynak', recipe: main.id, workCenter: weld.id, sequence: 1 }, planner);
    const wo = workOrder(main.id, output.id, 2);
    move('WorkOrder', wo.id, 'kontrol_edildi');
    expect(domainRepository.get('WorkOrder', wo.id, planner).materialStatus).toBe('yeterli');
    move('WorkOrder', wo.id, 'serbest');
    const ops = rowsOf('WorkOrderOperation').filter(row => row.workOrder === wo.id).sort((a, b) => num(a.sequence) - num(b.sequence));
    expect(ops.map(op => [op.name, op.isCutting])).toEqual([['Gövde kesim (phantom)', true], ['Kaynak', false]]);
  });

  it('istasyon görevlerini yalnız yetkili roller yürütür: izleyici ve muhasebe reddedilir, operatör başlatır', () => {
    const { output, sheet, bolt, recipe } = bom();
    lot(sheet.id, 20); lot(bolt.id, 100);
    const wo = workOrder(recipe.id, output.id, 1);
    move('WorkOrder', wo.id, 'kontrol_edildi'); move('WorkOrder', wo.id, 'serbest');
    const cutOp = rowsOf('WorkOrderOperation').find(row => row.workOrder === wo.id && row.operationType === 'kesim');
    expect(cutOp).toBeTruthy();
    const viewer = { id: 'viewer-probe', role: 'viewer' };
    expect(() => domainRepository.transition('WorkOrderOperation', String(cutOp?.id), 'devam_ediyor', num(cutOp?.version), viewer)).toThrow();
    expect(() => domainRepository.transition('WorkOrderOperation', String(cutOp?.id), 'devam_ediyor', num(cutOp?.version), accountant)).toThrow();
    const started = domainRepository.transition('WorkOrderOperation', String(cutOp?.id), 'devam_ediyor', num(cutOp?.version), operator);
    expect(started.status).toBe('devam_ediyor');
    expect(domainRepository.get('WorkOrderOperation', String(cutOp?.id), planner).status).toBe('devam_ediyor');
  });
});
