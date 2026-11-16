import fs from 'node:fs';
const D = process.argv[2]; const load = f => JSON.parse(fs.readFileSync(f, 'utf8')); const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 1));
const ed = (e, fn) => { const o = load(`${D}/${e}.json`); o.records.forEach((r, i) => fn(r, i, o)); save(`${D}/${e}.json`, o); };
const day = (m, d) => new Date(Date.UTC(2026, m - 1, d)).toISOString().slice(0, 10);
const money = v => Math.round(v * 100) / 100;

const suppliers = [
  ['Ege Elektrik', 'Murat Aksoy', '+905321100201', 'İzmir'], ['Boğaz Mobilya', 'Selin Yıldız', '+905321100202', 'İstanbul'], ['Doğu Tekstil', 'Kadir Şen', '+905321100203', 'Bursa'],
  ['Karadeniz Ahşap', 'Nur Demir', '+905321100204', 'Kocaeli'], ['Anadolu Aydınlatma', 'Emre Kaya', '+905321100205', 'Ankara'], ['Akdeniz Bahçe', 'Pınar Ateş', '+905321100206', 'Antalya'],
  ['Marmara Aksesuar', 'Tolga Uçar', '+905321100207', 'İstanbul'], ['Trakya Mutfak', 'Gül Yaman', '+905321100208', 'İstanbul'], ['İç Anadolu Metal', 'Onur Baş', '+905321100209', 'Ankara'], ['Ege Cam', 'Leyla Öztürk', '+905321100210', 'İzmir'],
];
ed('Supplier', (r, i) => { const s = suppliers[i]; r.name = s[0]; r.contactName = s[1]; r.phone = s[2]; r.city = s[3]; });

// Ürünler (6): tedarikçi i (konumsal eşleme). [ad, grup, birim, satış fiyatı, maliyet, açıklama]
const products = [
  ['Ofis koltuğu Ergo Pro', 'Mobilya', 'Adet', 4200, 2650, 'Fileli sırt, ayarlanabilir kol.'],
  ['LED panel 60×60 40W', 'Aydınlatma', 'Adet', 780, 430, '4000K, 3600 lm.'],
  ['Perde kumaşı blackout', 'Tekstil', 'Metre', 240, 135, '280 cm en, gri.'],
  ['Toplantı masası 240 cm', 'Mobilya', 'Adet', 9800, 6100, 'Meşe kaplama, kablo kanalı.'],
  ['Sarkıt armatür bakır', 'Aydınlatma', 'Adet', 1450, 820, 'E27, 30 cm çap.'],
  ['Bahçe seti 4 kişilik', 'Dış mekân', 'Takım', 12500, 8200, 'Alüminyum, su geçirmez minder.'],
];
ed('Product', (r, i) => { const p = products[i]; r.name = p[0]; r.productGroup = p[1]; r.unit = p[2]; r.listPrice = p[3]; r.costPrice = p[4]; r.description = p[5]; });

const customers = [
  ['Gizem Karaca', '+905301000101', 'İstanbul', 'Levent Mah. Büyükdere Cad. No:12 Şişli', 'Karaca Tasarım Ltd. Şti.', '4560012345', 'Aynı adres'],
  ['Kerem Bulut', '+905301000102', 'Ankara', 'Çankaya, Tunalı Hilmi Cad. 45/3', 'Bulut Mimarlık A.Ş.', '1890034567', 'Şantiye: Eskişehir Yolu 9. km'],
  ['Esra Tekin', '+905301000103', 'İzmir', 'Alsancak, Kıbrıs Şehitleri Cad. 88', 'Tekin Kafe', '8770056789', 'Aynı adres'],
  ['Serkan Güneş', '+905301000104', 'Bursa', 'Nilüfer, FSM Bulvarı 210', 'Güneş Otelcilik', '3450078901', 'Otel resepsiyonu'],
  ['Deniz Aydın', '+905301000105', 'Antalya', 'Lara, Güzeloba Mah. 2140 Sk.', 'Aydın Turizm', '6780090123', 'Depo girişi'],
  ['Merve Çelik', '+905301000106', 'İstanbul', 'Kadıköy, Bağdat Cad. 300', 'Çelik Hukuk Bürosu', '2340011223', 'Aynı adres'],
  ['Barış Koç', '+905301000107', 'Kocaeli', 'İzmit, Yenişehir Mah. 12', 'Koç Lojistik', '5670033445', 'Depo B kapısı'],
  ['Ayşe Doğan', '+905301000108', 'İstanbul', 'Beşiktaş, Akaretler 7', 'Doğan Butik', '9010055667', 'Aynı adres'],
  ['Cem Arslan', '+905301000109', 'Ankara', 'Kızılay, Atatürk Bulvarı 120', 'Arslan Yazılım', '1230077889', 'Ofis 4. kat'],
  ['Zeynep Şahin', '+905301000110', 'İzmir', 'Bornova, Kazımdirik 55', 'Şahin Eğitim Kurumları', '4450099001', 'Okul bahçe kapısı'],
];
ed('Customer', (r, i) => { const c = customers[i]; r.name = c[0]; r.phone = c[1]; r.city = c[2]; r.address = c[3]; r.invoiceTitle = c[4]; r.taxNo = c[5]; r.deliveryAddress = c[6]; });

// Teklifler (12): müşteri i%10 (konumsal). Revizyon yalnızca 11 → 0 (ETA-…-0001'in revizyonu).
const quotes = [
  ['Ofis yenileme – 2. kat', 'Aktif', 'Standart', 'Onaylandı', 5, 0, 0], ['Mimarlık ofisi aydınlatma', 'Aktif', 'Bayi kampanyası', 'Siparişe dönüştü', 10, 2, 0], ['Kafe perde ve armatür', 'Pasif', 'Yaz kampanyası', 'Onaylandı', 0, 0, 0],
  ['Otel lobi mobilya', 'Aktif', 'Fuar özel', 'Onaylandı', 8, 3, 500], ['Turizm ofisi bahçe seti', 'Aktif', 'Standart', 'Siparişe dönüştü', 0, 0, 0], ['Hukuk bürosu toplantı masası', 'Aktif', 'Standart', 'Onaylandı', 5, 0, 0],
  ['Lojistik ofis LED', 'Pasif', 'Bayi kampanyası', 'Taslak', 0, 0, 0], ['Butik vitrin aydınlatma', 'Aktif', 'Standart', 'Taslak', 0, 5, 0], ['Yazılım ofisi koltuk', 'Aktif', 'Yaz kampanyası', 'Geri alındı', 12, 0, 0],
  ['Okul öğretmenler odası', 'Aktif', 'Standart', 'İptal', 0, 0, 0], ['Tasarım stüdyosu perde', 'Pasif', 'Standart', 'Taslak', 3, 0, 0], ['Ofis yenileme – 2. kat (rev.1)', 'Aktif', 'Standart', 'Taslak', 5, 2, 0],
];
// Kalemler (6, konumsal): kalem i → teklif i, ürün i. [teklif idx, ürün idx, miktar, satır isk.]
const items = [[0, 0, 6, 5], [1, 1, 24, 10], [2, 2, 40, 0], [3, 3, 2, 8], [4, 4, 4, 0], [5, 5, 1, 5]];
const quoteItems = Array.from({ length: 12 }, () => []);
items.forEach(([q, p, qty, disc]) => { const price = products[p][3]; const listTotal = money(qty * price); const lineTotal = money(qty * price * (1 - disc / 100)); const lineCost = money(qty * products[p][4]); quoteItems[q].push({ p, qty, disc, price, listTotal, lineTotal, lineCost }); });
const totalsOf = (q) => { const its = quoteItems[q]; const [, , , , gen, cash, extra] = quotes[q]; const listTotal = money(its.reduce((s, x) => s + x.listTotal, 0)); const afterLines = money(its.reduce((s, x) => s + x.lineTotal, 0)); const lineDiscountTotal = money(listTotal - afterLines); const afterGeneral = money(afterLines * (1 - gen / 100)); const afterCash = money(afterGeneral * (1 - cash / 100)); const netTotal = money(Math.max(0, afterCash - extra)); const vatAmount = money(netTotal * 0.10); const cost = money(its.reduce((s, x) => s + x.lineCost, 0)); return { listTotal, lineDiscountTotal, netTotal, vatAmount, grandTotal: money(netTotal + vatAmount), grossProfit: money(netTotal - cost) }; };
const quoteTotals = quotes.map((_, q) => totalsOf(q));
ed('Quote', (r, i, o) => { const q = quotes[i]; const t = quoteTotals[i]; r.title = q[0]; r.kind = q[1]; r.campaign = q[2]; r.status = q[3]; r.generalDiscountRate = q[4]; r.cashDiscountRate = q[5]; r.extraDiscount = q[6]; r.vatRate = 10;
  r.quoteDate = day(8, 3 + i * 2); r.validUntil = day(9, 3 + i * 2); Object.assign(r, t); r.revisionNo = i === 11 ? 1 : 0;
  if (i === 11) o.pairing[i].revisionOf = 'ETA-202609-0001'; else delete o.pairing[i].revisionOf;
  r.internalNote = ['Nakliye dahil fiyat, montaj ayrı.', 'Bayi indirimi uygulandı.', 'Müşteri renk seçeneği bekliyor.', 'Fuar fiyatı 30 gün geçerli.', 'Fuar sonrası sipariş.', 'Teslimat 3 hafta.', 'Bütçe onayı bekleniyor.', 'Vitrin ölçüsü teyit edilecek.', 'Müşteri projeyi erteledi; sipariş geri alındı.', 'Rakip teklif tercih edildi.', 'Kumaş numunesi gönderildi.', '0001 numaralı teklifin revizyonu: sarkıt eklendi.'][i];
  if (['Onaylandı', 'Siparişe dönüştü', 'Geri alındı'].includes(q[3])) r.approvedAt = `${day(8, 5 + i * 2)}T10:30:00.000Z`; else delete r.approvedAt;
  if (q[3] === 'Geri alındı') r.withdrawReason = 'Müşteri projeyi erteledi; sipariş geri alındı (geri_alindi).'; else delete r.withdrawReason; });

ed('QuoteItem', (r, i) => { const [q, p, qty, disc] = items[i]; const it = quoteItems[q][0]; r.lineTitle = `KLM-${String(i + 1).padStart(4, '0')}`; r.quantity = qty; r.unitPrice = it.price; r.lineDiscountRate = disc; r.lineTotal = it.lineTotal; r.lineCost = it.lineCost; r.sortOrder = 1; });

// Sözleşmeler (12): teklif i, müşteri i%10 (konumsal). Yalnızca onaylı/siparişe dönmüş tekliflerde anlamlı; diğerleri feshedilmiş kabul.
const signedQuotes = [0, 1, 2, 3, 4, 5];
ed('Contract', (r, i) => { const t = quoteTotals[i]; const live = signedQuotes.includes(i); r.contractDate = day(8, 6 + i * 2); r.specialDiscount = i === 3 ? 500 : 0; r.amount = money(t.grandTotal - r.specialDiscount); r.paymentTerms = ['Peşin', '%50 peşin %50 teslimatta', '3 taksit', '6 taksit'][i % 4];
  r.status = !live ? 'Feshedildi' : i % 2 === 0 ? 'İmzalandı' : 'Hazırlandı'; if (r.status === 'İmzalandı') r.signedAt = `${day(8, 8 + i * 2)}T14:00:00.000Z`; else delete r.signedAt; r.notes = live ? `${quotes[i][0]} — ${r.paymentTerms}.` : 'Teklif onaylanmadı; sözleşme feshedildi.'; });

// Makbuzlar (12): teklif i, müşteri i%10. Onaylı tekliflere taksitli tahsilat; diğerleri iptal.
const receiptAmounts = [];
ed('Receipt', (r, i) => { const t = quoteTotals[i]; const live = signedQuotes.includes(i); const amount = live ? money(t.grandTotal * (i % 3 === 0 ? 0.5 : i % 3 === 1 ? 1 / 3 : 1)) : money(t.grandTotal * 0.2); r.amount = amount; r.installment = i % 3 === 0 ? '1/3' : i % 3 === 1 ? '1/3' : 'Tek ödeme'; if (i % 3 === 0) r.installment = '1/3'; r.paidOn = day(8, 10 + i * 2); r.method = ['Havale/EFT', 'Nakit', 'Kredi kartı', 'Çek'][i % 4]; r.specialDiscount = i === 8 ? 250 : 0; r.status = live ? 'Kaydedildi' : 'İptal'; r.accountingNote = live ? `Banka dekontu ${r.paidOn} — ${r.method}.` : 'Teklif geri alındı, makbuz iptal.'; receiptAmounts[i] = { amount, live, special: r.specialDiscount }; });

// Cari hareketler (12): müşteri i%10. Onaylı teklif → borç; makbuz → alacak. source_type + source_id tekil.
const quoteCodes = load(`${D}/Quote.json`).records.map(q => q.code); const receiptCodes = load(`${D}/Receipt.json`).records.map(q => q.code);
ed('CustomerTransaction', (r, i) => { const t = quoteTotals[i]; const live = signedQuotes.includes(i);
  if (live && i % 2 === 0) { r.sourceType = 'teklif'; r.sourceId = quoteCodes[i]; r.transactionType = 'borc'; r.amount = t.grandTotal; r.description = `Teklif ${quoteCodes[i]} onaylandı`; }
  else if (live) { r.sourceType = 'tahsilat'; r.sourceId = receiptCodes[i]; r.transactionType = 'alacak'; r.amount = money(receiptAmounts[i].amount + receiptAmounts[i].special); r.description = `Tahsilat ${receiptCodes[i]}`; }
  else { r.sourceType = 'manuel'; r.sourceId = `MAN-${String(i + 1).padStart(3, '0')}`; r.transactionType = i % 2 === 0 ? 'alacak' : 'borc'; r.amount = [150, 320, 75, 480, 260, 90][i % 6]; r.description = i % 2 === 0 ? 'Devir bakiyesi düzeltme' : 'Nakliye farkı'; }
  r.transactionDate = day(8, 6 + i * 2); });

// Ödemeler (12): tedarikçi i%10.
ed('Payment', (r, i) => { r.paidOn = day(8, 2 + i * 2); r.provider = [suppliers[i % 10][0], 'Aras Kargo', 'Ofis kirası', 'SGK', 'Türk Telekom'][i % 5]; r.amount = [18500, 2400, 32000, 14750, 890, 6200, 9800, 1250, 27000, 4300, 760, 15400][i]; r.accountingCategory = ['Mal alımı', 'Nakliye', 'Kira', 'Personel', 'Diğer'][i % 5]; r.note = ['Fatura no 2026-0812', 'Sevkiyat 3 koli', 'Eylül kirası', 'Ağustos primi', 'İnternet + hat'][i % 5]; });

// Görevler (12): müşteri i%10, tedarikçi i%10.
const taskTitles = ['Teklif sunumu', 'Numune teslimi', 'Ölçü alma', 'Sözleşme imzası', 'Tahsilat hatırlatma', 'Tedarikçi fiyat teyidi', 'Montaj randevusu', 'Revize teklif gönder', 'Teslimat planı', 'Vitrin keşfi', 'Fuar daveti', 'Yıl sonu mutabakat'];
ed('Task', (r, i, o) => { r.title = taskTitles[i]; r.dueOn = day(9, 1 + i); r.status = i % 4 === 3 ? 'Tamamlandı' : 'Bekliyor'; if (r.status === 'Tamamlandı') r.completedAt = `${day(9, 1 + i)}T16:00:00.000Z`; else delete r.completedAt; r.notes = i % 2 === 0 ? `${customers[i % 10][0]} ile görüşme.` : `${suppliers[i % 10][0]} ile teyit.`; if (i % 2 === 0) delete o.pairing[i].supplier; else delete o.pairing[i].customer; });
console.log('eta seeds merged');
