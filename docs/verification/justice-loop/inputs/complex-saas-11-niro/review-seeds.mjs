// Niro ERP — 11 lot review (tr-TR). Positional relations: Recipe i → Product i; RecipeItem i → Recipe i, Product i, WorkCenter i;
// SalesOrder i → Product i; WorkOrder i → SO/Recipe/Product (i%12,i%6,i%12), worker Employee (i%12); Lot i → Product i, report i;
// NestingReport i → WO i, WC (i%6); OperationLog i → WO i, WC i, Employee i, Lot i; UnplannedPart i → Product i, report i; Employee i → WC (i%6).
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2] ?? '/tmp/r15-niro/app';
const dir = path.join(root, 'generated-app/industry/fixture-review');
const read = name => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
const write = (name, shard) => fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(shard, null, 2) + '\n');
const plusDays = (from, days) => { const d = new Date(`${from}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const take = (arr, n) => Array.from({ length: n }, (_, i) => arr[i % arr.length]);

// ---- Product ×12
const products = read('Product');
const PRODUCTS = [['PNL-400', 'Elektrik panosu 400A gövde', 'STD', 'Mamul', 'adet'], ['PNL-400', 'Elektrik panosu 400A gövde', 'IP65', 'Mamul', 'adet'], ['KPK-400', 'Pano kapağı 400', 'IP65', 'Yarı mamul', 'adet'], ['GVD-400', 'Pano gövde sacı (bükülmüş)', 'STD', 'Yarı mamul', 'adet'], ['SAC-DKP-2', 'DKP sac 2 mm 1500×3000', 'STD', 'Sac hammadde', 'levha'], ['SAC-DKP-3', 'DKP sac 3 mm 1500×3000', 'STD', 'Sac hammadde', 'levha'], ['SAC-GLV-15', 'Galvaniz sac 1,5 mm 1250×2500', 'STD', 'Sac hammadde', 'levha'], ['MNT-M8', 'Menteşe seti M8', 'STD', 'Satın alınan parça', 'adet'], ['KLT-01', 'Kilit takımı', 'STD', 'Satın alınan parça', 'adet'], ['RAY-DIN', 'DIN rayı 35 mm', 'STD', 'Satın alınan parça', 'm'], ['CNT-600', 'Kablo kanalı 600', 'STD', 'Mamul', 'adet'], ['CNT-600', 'Kablo kanalı 600', 'GLV', 'Mamul', 'adet']];
products.records = take(PRODUCTS, products.records.length).map(([code, name, variantCode, kind, unit], i) => ({ sku: `${code}/${variantCode}`, code, name, variantCode, kind, unit, active: i !== 9, createdOn: plusDays('2026-01-05', i * 9) }));
write('Product', products);

// ---- WorkCenter ×6
const wcs = read('WorkCenter');
const WCS = [['Lazer kesim 1', 'LZR-01', true, 'Kesim', 480, 1, 'Aktif'], ['Lazer kesim 2', 'LZR-02', true, 'Kesim', 480, 1, 'Bakımda'], ['Abkant büküm', 'BKM-01', false, 'Büküm', 450, 2, 'Aktif'], ['Kaynak hattı', 'KYN-01', false, 'Kaynak', 420, 2, 'Aktif'], ['Montaj hattı A', 'MNT-A', false, 'Montaj', 460, 3, 'Aktif'], ['Toz boya', 'BOY-01', false, 'Boya', 400, 3, 'Devre dışı']];
wcs.records = take(WCS, wcs.records.length).map(([name, code, isCutting, operationType, capacityPerShift, sequence, status]) => ({ name, code, isCutting, operationType, capacityPerShift, sequence, status }));
write('WorkCenter', wcs);

// ---- Employee ×12 (1 = worker eval, 2 = operator eval)
const emps = read('Employee');
const EMPS = [['Can Doğan', 'can.dogan@niro.com.tr', 'worker', 'Sabah', '2024-03-04'], ['Ayşe Yılmaz', 'ayse.yilmaz@niro.com.tr', 'operator', 'Sabah', '2023-09-11'], ['Merve Koç', 'merve.koc@niro.com.tr', 'operator', 'Öğle', '2025-01-20'], ['Mehmet Şahin', 'mehmet.sahin@niro.com.tr', 'worker', 'Gece', '2022-06-01'], ['Elif Çelik', 'elif.celik@niro.com.tr', 'operator', 'Sabah', '2024-11-15'], ['Burak Öztürk', 'burak.ozturk@niro.com.tr', 'worker', 'Öğle', '2023-02-27'], ['Zeynep Arslan', 'zeynep.arslan@niro.com.tr', 'operator', 'Gece', '2025-05-05'], ['Emre Kaya', 'emre.kaya@niro.com.tr', 'worker', 'Sabah', '2021-10-18'], ['Selin Aydın', 'selin.aydin@niro.com.tr', 'operator', 'Öğle', '2024-08-08'], ['Hakan Güneş', 'hakan.gunes@niro.com.tr', 'worker', 'Gece', '2022-12-12'], ['Deniz Işık', 'deniz.isik@niro.com.tr', 'operator', 'Sabah', '2025-03-03'], ['Gökhan Ünal', 'gokhan.unal@niro.com.tr', 'worker', 'Öğle', '2023-07-24']];
emps.records = take(EMPS, emps.records.length).map(([fullName, email, role, shift, hiredOn], i) => ({ fullName, email, password: `Nro#${2111 + i}`, role, shift, hiredOn }));
write('Employee', emps);

// ---- Recipe ×6 (→ Product i)
const recipes = read('Recipe');
const RECIPES = [['PNL-400 STD reçetesi', false, null, 3, 'Onaylı'], ['PNL-400 IP65 reçetesi (Aselsan özel)', false, 'Aselsan', 2, 'Onaylı'], ['KPK-400 kapak reçetesi', false, null, 1, 'Onaylı'], ['GVD-400 gövde phantom şablonu', true, null, 4, 'Onaylı'], ['SAC-DKP-2 taslak', false, null, 1, 'Taslak'], ['SAC-DKP-3 eski reçete', false, null, 1, 'Arşiv']];
recipes.records = take(RECIPES, recipes.records.length).map(([name, isPhantom, customer, revision, status], i) => { const rec = { name, isPhantom, revision, status, updatedOn: plusDays('2026-05-01', i * 12) }; if (customer) rec.customer = customer; return rec; });
write('Recipe', recipes);

// ---- RecipeItem ×6 (→ Recipe i, Product i, WC i)
const items = read('RecipeItem');
const ITEMS = [['10', 'Gövde', 'Sabit', 1, 'Kesim', 10], ['20', 'Kapak', 'Varyant', 1, 'Kesim', 20], ['30', 'Gövde', 'Sabit', 1, 'Büküm', 30], ['40', 'Bağlantı', 'Phantom referansı', 1, 'Kaynak', 40], ['50', 'Elektrik', 'Opsiyonel', 4, 'Montaj', 50], ['60', 'Ambalaj', 'Sabit', 1, 'Boya', 60]];
items.records = take(ITEMS, items.records.length).map(([line, group, partType, quantityPer, operation, sequence]) => ({ line, group, partType, quantityPer, operation, sequence }));
write('RecipeItem', items);

// ---- SalesOrder ×12 (→ Product i)
const orders = read('SalesOrder');
const CUSTOMERS = ['Aselsan', 'Siemens Türkiye', 'Schneider Elektrik', 'Arçelik', 'TEİAŞ', 'Enerjisa', 'Vestel', 'Ford Otosan', 'Tüpraş', 'Baykar', 'BEDAŞ', 'Zorlu Enerji'];
const OSTAT = ['Üretimde', 'Açık', 'Teslim edildi', 'Üretimde', 'Açık', 'Kapatıldı', 'Açık', 'Üretimde', 'Teslim edildi', 'İptal', 'Açık', 'Kapatıldı'];
orders.records = take(OSTAT, orders.records.length).map((status, i) => { const createdOn = plusDays('2026-07-01', i * 5); const rec = { customer: CUSTOMERS[i], serialNo: `SN-26${String(1000 + i * 17)}`, quantity: [12, 4, 20, 6, 8, 15, 3, 10, 25, 2, 6, 9][i], dueDate: plusDays(createdOn, 45), status, createdOn }; if (status === 'Teslim edildi' || status === 'Kapatıldı') rec.deliveredOn = plusDays(createdOn, 40); if (status === 'Kapatıldı') rec.closedOn = plusDays(createdOn, 43); rec.orderNo = `SO-${String(i + 1).padStart(4, '0')}`; return rec; });
write('SalesOrder', orders);

// ---- WorkOrder ×14
const wos = read('WorkOrder');
const WSTAT = ['Kesimde', 'Taslak', 'Tamamlandı', 'Bükümde', 'Serbest', 'Tamamlandı', 'Taslak', 'Montajda', 'Tamamlandı', 'Beklemede', 'Serbest', 'Tamamlandı', 'Taslak', 'Kesimde'];
wos.records = take(WSTAT, wos.records.length).map((status, i) => { const q = [12, 4, 20, 6, 8, 15, 3, 10, 25, 2, 6, 9, 5, 7][i]; const start = plusDays('2026-08-10', i * 3); const rec = { woNo: `WO-${String(i + 1).padStart(4, '0')}`, quantity: q, plannedStart: start, status, materialsAvailable: status === 'Taslak' || status === 'Beklemede' ? 'kontrol edilmedi' : `${q + 4} / ${q} (yeterli)` }; if (['Kesimde', 'Bükümde', 'Montajda', 'Tamamlandı'].includes(status)) rec.startedAt = `${start}T06:30:00.000Z`; if (status === 'Tamamlandı') rec.endedAt = `${plusDays(start, 4)}T15:10:00.000Z`; if (i === 12) rec.parentWoNo = 'WO-0002'; return rec; });
write('WorkOrder', wos);

// ---- Lot ×12 (→ Product i, report i)
const lots = read('Lot');
const LSTAT = ['Uygun', 'Uygun', 'Rezerve', 'Uygun', 'Uygun', 'Uygun', 'Uygun', 'Tüketildi', 'Uygun', 'Rezerve', 'Uygun', 'Uygun'];
lots.records = take(LSTAT, lots.records.length).map((status, i) => ({ lotNo: `LOT-${String(i + 1).padStart(4, '0')}`, width: [1500, 1500, 1500, 1500, 1500, 1500, 1250, 0, 0, 0, 600, 600][i], length: [3000, 3000, 3000, 3000, 3000, 3000, 2500, 0, 0, 0, 2000, 2000][i], thickness: [2, 2, 2, 2, 2, 3, 1.5, 0, 0, 0, 1.5, 1.5][i], density: 7.85, quantity: [40, 25, 18, 30, 62, 44, 36, 0, 120, 15, 22, 19][i], receiptNo: `IRS-2026-${String(300 + i * 7)}`, status, receivedOn: plusDays('2026-06-01', i * 7) }));
write('Lot', lots);

// ---- NestingReport ×12 (→ WO i, WC i%6)
const reports = read('NestingReport');
const NSTAT = ['Kesiliyor', 'Hazır', 'Kesildi', 'Kesildi', 'Hazır', 'Kesildi', 'Hazır', 'Kesildi', 'Kesildi', 'İptal', 'Hazır', 'Kesildi'];
reports.records = take(NSTAT, reports.records.length).map((status, i) => { const rec = { reportNo: `NR-${String(i + 1).padStart(4, '0')}`, sheetsPlanned: [6, 2, 10, 3, 4, 8, 2, 5, 12, 1, 3, 5][i], partsPlanned: [48, 16, 80, 24, 32, 60, 16, 40, 100, 8, 24, 36][i], tools: ['Lazer 2 mm nozul 1.5', 'Lazer 2 mm nozul 1.5', 'Lazer 3 mm nozul 2.0', 'Lazer 2 mm nozul 1.5', 'Lazer 1.5 mm nozul 1.0', 'Lazer 3 mm nozul 2.0'][i % 6], estimatedMinutes: [90, 30, 150, 45, 60, 120, 30, 75, 180, 15, 45, 80][i], status, createdOn: plusDays('2026-08-11', i * 3) }; if (status === 'Kesildi') { rec.sheetsActual = rec.sheetsPlanned; rec.partsActual = rec.partsPlanned + (i % 2); rec.scrapKg = [0, 0, 6.5, 2.1, 0, 4.8, 0, 3.2, 7.9, 0, 0, 2.6][i]; } return rec; });
write('NestingReport', reports);

// ---- UnplannedPart ×4 (→ Product i, report i)
const parts = read('UnplannedPart');
parts.records = take([['Yan kapak 400 — levha doldurma', 6, 'Levha doldurma', 'Tamponda'], ['Braket 40×60', 12, 'Fire azaltma', 'Tamponda'], ['Kapak menteşe plakası', 8, 'Yedek', 'Kullanıldı'], ['Gövde taban sacı', 3, 'Levha doldurma', 'Tamponda']], parts.records.length).map(([label, quantity, reason, status], i) => ({ label, quantity, reason, status, cutOn: plusDays('2026-08-14', i * 6) }));
write('UnplannedPart', parts);

// ---- OperationLog ×6 (→ WO i, WC i, Employee i, Lot i)
const ops = read('OperationLog');
const OPS = [['Kesim', 12, 0], ['Kesim', 4, 1], ['Büküm', 20, 0], ['Kaynak', 6, 0], ['Montaj', 8, 0], ['Boya', 15, 1]];
ops.records = take(OPS, ops.records.length).map(([operation, goodQty, scrapQty], i) => ({ label: `WO-${String(i + 1).padStart(4, '0')} · ${operation} · ${plusDays('2026-08-12', i * 3)}`, operation, startedAt: `${plusDays('2026-08-12', i * 3)}T06:30:00.000Z`, endedAt: `${plusDays('2026-08-12', i * 3)}T09:${String(10 + i * 5).padStart(2, '0')}:00.000Z`, goodQty, scrapQty }));
write('OperationLog', ops);
console.log('reviewed shards written');
