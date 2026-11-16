// منصة سند — مراجعة 12 لوطاً. العلاقات موضعية: المزرعة i → العضو i؛ المهمة i → المزرعة/المكلّف (i%5)، المشرف (i+1)%5؛
// المزاد i → المزرعة/السوق/الدلال (i%5)؛ اللوط i → المزاد i، المشتري (i%5)؛ القيد i → المزاد (i%8)؛ الإشعار i → العضو i؛ السياسة/المادة → السوق 1 / المزرعة 1.
// Usage: node review-seeds.mjs <root>
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2] ?? '/tmp/r15-sanad/app';
const dir = path.join(root, 'generated-app/industry/fixture-review');
const read = name => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
const write = (name, shard) => fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(shard, null, 2) + '\n');
const plusDays = (from, days) => { const d = new Date(`${from}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const take = (arr, n) => Array.from({ length: n }, (_, i) => arr[i % arr.length]);

// ---- Member ×5 (1 مزارع = role1، 2 عامل = role2، 3 مشترٍ = role3، 4 دلال = role4، 5 محاسب = role6)
const members = read('Member');
const MEMBERS = [['عبدالله بن سعد العنزي', 'abdullah.alanazi@sanad.sa', 'farmer', '+966 55 310 4401', 'القصيم', 'نشط', '2025-11-02'], ['محمد رمضان', 'mohamed.ramadan@sanad.sa', 'worker', '+966 55 310 4402', 'القصيم', 'نشط', '2026-01-10'], ['شركة تمور الجزيرة للتجارة', 'buyer@aljazeeradates.sa', 'buyer', '+966 55 310 4403', 'الرياض', 'نشط', '2026-02-14'], ['سلطان الدلال الحربي', 'sultan.dallal@sanad.sa', 'broker', '+966 55 310 4404', 'القصيم', 'نشط', '2025-12-01'], ['نورة المحاسبة الشمري', 'noura.accounts@sanad.sa', 'accountant', '+966 55 310 4405', 'الرياض', 'نشط', '2026-03-05'], ['م. فهد المهندس الزراعي', 'fahad.agri@sanad.sa', 'accountant', '+966 55 310 4406', 'القصيم', 'نشط', '2026-04-01']];
members.records = MEMBERS.slice(0, members.records.length).map(([fullName, email, role, phone, region, , joinedOn], i) => ({ fullName, email, password: `Snd#${2101 + i}`, role, phone, region, joinedOn }));
write('Member', members);

// ---- Farm ×5 (المزرعة i → العضو i)
const farms = read('Farm');
const FARMS = [['مزرعة العنزي للنخيل — بريدة', 'القصيم', 42, 3800, 'نشطة', '2025-11-03'], ['مزرعة الوادي الأخضر', 'القصيم', 12, 900, 'نشطة', '2026-01-15'], ['مزرعة الجزيرة التجريبية', 'الرياض', 8, 450, 'نشطة', '2026-02-20'], ['مزرعة الحربي — عنيزة', 'القصيم', 25, 2100, 'نشطة', '2025-12-10'], ['مزرعة الشمري القديمة', 'الجوف', 15, 1200, 'مؤرشفة', '2024-06-01']];
farms.records = FARMS.map(([name, region, areaHectares, palmCount, status, createdOn]) => ({ name, region, areaHectares, palmCount, status, createdOn }));
write('Farm', farms);

// ---- Market ×5 (المدير i → العضو i)
const markets = read('Market');
const MARKETS = [['سوق بريدة المركزي للتمور', 'القصيم', 5, true, 80, 'مفتوح', '2025-09-01'], ['سوق عنيزة للخضار والفواكه', 'القصيم', 4, false, 65, 'مفتوح', '2025-10-12'], ['سوق الرياض للمواشي والأعلاف', 'الرياض', 6, true, 70, 'مفتوح', '2025-11-20'], ['سوق الأحساء للتمور', 'الأحساء', 5, false, 55, 'مفتوح', '2026-01-08'], ['سوق دومة الجندل الموسمي', 'الجوف', 3, false, 30, 'مغلق', '2026-02-01']];
markets.records = MARKETS.map(([name, region, commissionRate, deferredPaymentAllowed, coverageRate, status, openedOn]) => ({ name, region, commissionRate, deferredPaymentAllowed, coverageRate, status, openedOn }));
write('Market', markets);

// ---- CommissionPolicy ×6 (السوق 1)
const policies = read('CommissionPolicy');
const POLICIES = [['بريدة — تمور', 'سوق + فئة', 'تمور', 4.5, true, '2026-01-01'], ['بريدة — خضروات', 'سوق + فئة', 'خضروات', 6, true, '2026-01-01'], ['بريدة — عام للسوق', 'سوق', null, 5, true, '2026-01-01'], ['فئة المواشي (كل الأسواق)', 'فئة', 'مواشي', 7, true, '2026-02-01'], ['السياسة العامة للمنصة', 'عام', null, 5.5, true, '2025-09-01'], ['حملة الأعلاف الموسمية (منتهية)', 'فئة', 'أعلاف', 3, false, '2025-11-01']];
policies.records = POLICIES.map(([name, scope, category, rate, active, effectiveFrom]) => { const rec = { name, scope, rate, active, effectiveFrom }; if (category) rec.category = category; return rec; });
write('CommissionPolicy', policies);

// ---- Task ×7 (المزرعة/المكلّف i%5، المشرف (i+1)%5)
const tasks = read('Task');
const PHOTOS = tasks.records.map(r => r.evidencePhoto).filter(Boolean);
const TASKS = [['ري القطاع الشرقي — دورة الصباح', 'ري', '2026-09-08', 1, 'يومي', null, 'ACTIVE'], ['تسميد نخيل السكري — الصف 12 إلى 20', 'تسميد', '2026-09-04', 2, 'مرة واحدة', null, 'OVERDUE'], ['رش مبيد ضد سوسة النخيل الحمراء', 'رش مبيد', '2026-09-06', 0, 'أسبوعي', null, 'AWAITING_CONFIRMATION'], ['قياس نسبة الرطوبة في التربة — القطاع الغربي', 'قياس', '2026-09-05', 1, 'أسبوعي', 38, 'COMPLETED'], ['حصاد تمور الخلاص — الجولة الأولى', 'حصاد', '2026-09-12', 3, 'مرة واحدة', null, 'DORMANT'], ['صيانة مضخة الري رقم 2', 'صيانة', '2026-08-30', 0, 'مرة واحدة', null, 'CRITICAL_CONFIRMATION'], ['تنظيف قنوات الصرف بعد الأمطار', 'صيانة', '2026-08-20', 2, 'مرة واحدة', null, 'CANCELLED']];
tasks.records = TASKS.map(([title, kind, dueDate, graceDays, recurrence, measurement, status], i) => { const rec = { title, kind, dueDate, graceDays, recurrence, status }; if (measurement !== null) rec.measurement = measurement; if (PHOTOS.length) rec.evidencePhoto = PHOTOS[i % PHOTOS.length].replace(/&sig=\d+/u, '') + `&sig=${i + 1}`; if (status === 'CRITICAL_CONFIRMATION') rec.notes = 'تجاوزت فترة السماح وصُعِّدت إلى المالك.'; return rec; });
write('Task', tasks);

// ---- Auction ×8 (المزرعة/السوق/الدلال i%5)
const auctions = read('Auction');
const AUCTIONS = [['مزاد تمور السكري — الدفعة الأولى', 'تمور', 'نقدي', null, '2026-09-10T16:00:00.000Z', 3, 4.5, 'جارٍ'], ['مزاد خضار الوادي الأخضر — طماطم وخيار', 'خضروات', 'نقدي', null, '2026-09-06T05:00:00.000Z', 2, 4, 'مغلق'], ['مزاد أعلاف الجزيرة', 'أعلاف', 'مؤجل', 30, '2026-09-15T15:00:00.000Z', 2, 6, 'مسودة'], ['مزاد تمور الخلاص — عنيزة', 'تمور', 'نقدي', null, '2026-09-03T16:00:00.000Z', 4, 5, 'مغلق'], ['مزاد مواشي دومة الجندل', 'مواشي', 'نقدي', null, '2026-08-20T14:00:00.000Z', 1, 7, 'ملغى'], ['مزاد تمور البرحي المبكر', 'تمور', 'مؤجل', 15, '2026-09-20T16:00:00.000Z', 3, 4.5, 'مسودة'], ['مزاد فواكه الوادي — رمان وتين', 'فواكه', 'نقدي', null, '2026-09-08T05:00:00.000Z', 2, 4, 'جارٍ'], ['مزاد تمور الجزيرة التجريبي', 'تمور', 'نقدي', null, '2026-08-28T16:00:00.000Z', 2, 6, 'مغلق']];
auctions.records = AUCTIONS.map(([title, category, paymentTerms, deferredDays, startsAt, roundsCount, commissionRate, status]) => { const rec = { title, category, paymentTerms, startsAt, roundsCount, commissionRate, status }; if (deferredDays) rec.deferredDays = deferredDays; if (status === 'مغلق') rec.closedAt = startsAt.replace('T', 'T').replace(/T(\d\d)/, (m, h) => `T${String(Number(h) + 3).padStart(2, '0')}`); return rec; });
write('Auction', auctions);

// ---- AuctionLot ×8 (المزاد i، المشتري i%5)
const lots = read('AuctionLot');
const LOTS = [['تمور سكري درجة أولى — 40 صندوق', 40, 'صندوق', 1, 6000, 7200, 'مباع'], ['طماطم بلدية — 500 كجم', 500, 'كجم', 1, 1500, 1850, 'مباع'], ['برسيم مضغوط — 200 حزمة', 200, 'حزمة', 1, 4000, null, 'متاح'], ['تمور خلاص فاخرة — 60 صندوق', 60, 'صندوق', 2, 9000, 11400, 'مباع'], ['خراف نعيمي — 12 رأس', 12, 'رأس', 1, 18000, null, 'غير مباع'], ['تمور برحي مبكر — 30 صندوق', 30, 'صندوق', 1, 5400, null, 'متاح'], ['رمان — 300 كجم (تلف جزئي)', 300, 'كجم', 2, 2400, null, 'متضرر'], ['تمور سكري تجريبية — 15 صندوق', 15, 'صندوق', 1, 2100, 2500, 'مباع']];
lots.records = LOTS.map(([description, quantity, unit, round, startingPrice, hammerPrice, status]) => { const rec = { description, quantity, unit, round, startingPrice, status }; if (hammerPrice) rec.hammerPrice = hammerPrice; if (status === 'متضرر') rec.damageNote = 'تلف نحو 20% من الكمية أثناء النقل — سُجّل قبل الرسو.'; return rec; });
write('AuctionLot', lots);

// ---- JournalEntry ×12 (المزاد i%8)
const journal = read('JournalEntry');
const JE = [['تسوية مزاد خضار الوادي الأخضر — إجمالي اللوطات المباعة', 'مزاد', 'النقدية', 'إيراد مزادات', 1850, 0, '2026-09-06', 'مرحّل'], ['عمولة المنصة 4% + ضريبة 15% — مزاد خضار الوادي الأخضر', 'مزاد', 'النقدية', 'إيراد عمولة المنصة', 85.1, 11.1, '2026-09-06', 'مرحّل'], ['تسوية مزاد تمور الخلاص — عنيزة', 'مزاد', 'النقدية', 'إيراد مزادات', 11400, 0, '2026-09-03', 'مرحّل'], ['عمولة المنصة 5% + ضريبة 15% — مزاد تمور الخلاص', 'مزاد', 'النقدية', 'إيراد عمولة المنصة', 655.5, 85.5, '2026-09-03', 'مرحّل'], ['تسوية مزاد تمور الجزيرة التجريبي', 'مزاد', 'النقدية', 'إيراد مزادات', 2500, 0, '2026-08-28', 'مرحّل'], ['عمولة المنصة 6% + ضريبة 15% — مزاد الجزيرة التجريبي', 'مزاد', 'النقدية', 'إيراد عمولة المنصة', 172.5, 22.5, '2026-08-28', 'مرحّل'], ['أجور عمال الري — أغسطس', 'أجور', 'مصروف أجور', 'النقدية', 9600, 0, '2026-08-31', 'مرحّل'], ['أتعاب استشارة مهندس زراعي — فحص سوسة النخيل', 'استشارة', 'مصروف استشارات', 'النقدية', 1500, 225, '2026-08-25', 'مرحّل'], ['قيد يدوي — تسوية فرق عملة', 'يدوي', 'النقدية', 'إيراد مزادات', 120, 0, '2026-08-27', 'معكوس'], ['عكس القيد اليدوي رقم 9', 'يدوي', 'النقدية', 'إيراد مزادات', 120, 0, '2026-08-27', 'مرحّل'], ['أجور فريق الحصاد — دفعة مقدمة', 'أجور', 'مصروف أجور', 'النقدية', 4200, 0, '2026-09-02', 'مرحّل'], ['ضريبة القيمة المضافة المستحقة — أغسطس', 'يدوي', 'النقدية', 'ضريبة القيمة المضافة المستحقة', 344.1, 344.1, '2026-09-01', 'مرحّل']];
journal.records = JE.map(([description, source, debitAccount, creditAccount, amount, vatAmount, entryDate, status], i) => ({ entryNo: `JE-${String(i + 1).padStart(4, '0')}`, entryDate, description, source, debitAccount, creditAccount, amount, vatAmount, status }));
write('JournalEntry', journal);

// ---- BazaarListing ×n (البائع i%5)
const bazaar = read('BazaarListing');
const BPHOTOS = bazaar.records.map(r => r.photo).filter(Boolean);
const BAZ = [['تمور سكري مفتّل — كرتون 5 كجم', 'تمور', 95, 'كرتون', 'نشط', 'تمور موسم 2026، تعبئة فاخرة، توصيل داخل القصيم.'], ['سماد عضوي معالج — كيس 25 كجم', 'أعلاف', 38, 'كيس', 'مباع', 'من مخلفات النخيل المعالجة، مناسب للخضروات.'], ['خيار بيت محمي — صندوق 8 كجم', 'خضروات', 42, 'صندوق', 'مخفي', 'إنتاج يومي، حجز مسبق.']];
bazaar.records = take(BAZ, bazaar.records.length).map(([title, category, price, unit, status, description], i) => ({ title, category, price, unit, status, description, listedOn: plusDays('2026-08-20', i * 4), ...(BPHOTOS[i] ? { photo: BPHOTOS[i] } : {}) }));
write('BazaarListing', bazaar);

// ---- Notification ×4 (العضو i)
const notes = read('Notification');
const NOTES = [['أُغلق المزاد «مزاد تمور الخلاص — عنيزة»', 'مزاد', 'إجمالي المبيعات 11400 ر.س، العمولة 570 ر.س، الضريبة 85.5 ر.س — تم توليد قيود اليومية.', '2026-09-03T19:05:00.000Z', 'مقروء'], ['مهمة جديدة: تسميد نخيل السكري — الصف 12 إلى 20', 'مهمة', 'تسميد في مزرعة العنزي — الاستحقاق 2026-09-04، فترة السماح 2 يوم', '2026-09-01T06:00:00.000Z', 'غير مقروء'], ['فاتورة مشترياتك من مزاد الخلاص جاهزة', 'فاتورة', 'المبلغ 11400 ر.س — الدفع نقدي خلال 3 أيام.', '2026-09-03T19:10:00.000Z', 'غير مقروء'], ['رسالة: طلب تأكيد الجولة الثانية', 'رسالة', 'المزارع يطلب إعادة فتح الجولة الثانية للوط تمور الخلاص.', '2026-09-03T15:40:00.000Z', 'مقروء']];
notes.records = notes.records.map((_, i) => { const [title, kind, body, sentAt, status] = NOTES[i % NOTES.length]; return { title, kind, body, sentAt, status }; });
write('Notification', notes);

// ---- GreenhousePlan ×8 (المزرعة i%5)
const plans = read('GreenhousePlan');
const PLANS = [['خيار — بيت محمي 1', 'خيار هجين F1', 'نمو', '2026-08-01', 4200, null, 6000, 78], ['طماطم — بيت محمي 2', 'طماطم عنقودية', 'زراعة', '2026-08-25', 5600, null, 5000, 62], ['فلفل ألوان — بيت 3', 'فلفل ألوان', 'تخطيط', '2026-10-01', 2100, null, 3500, 45], ['تمور سكري — القطاع الشرقي', 'سكري', 'حصاد', '2026-03-01', 38000, 36500, 30000, 90], ['تمور خلاص — القطاع الغربي', 'خلاص', 'حصاد', '2026-03-01', 25000, 24100, 40000, 88], ['برسيم — الحقل المفتوح', 'برسيم حجازي', 'نمو', '2026-06-15', 18000, null, 20000, 70], ['رمان — البستان الجنوبي', 'رمان طائفي', 'نمو', '2026-04-10', 3200, null, 2500, 55], ['تين — التجريبي', 'تين براون تركي', 'زراعة', '2026-09-01', 900, null, 2000, 40]];
plans.records = PLANS.map(([name, crop, stage, plantedOn, expectedYieldKg, actualYieldKg, demandTargetKg, confidence]) => { const rec = { name, crop, stage, plantedOn, expectedYieldKg, demandTargetKg, confidence }; if (actualYieldKg) rec.actualYieldKg = actualYieldKg; return rec; });
write('GreenhousePlan', plans);

// ---- Chemical ×6 (المزرعة 1)
const chems = read('Chemical');
const CHEMS = [['إيمامكتين بنزوات (سوسة النخيل)', 120, 1.5, '2026-08-28', '2026-09-11'], ['كبريت ميكروني', 300, 4, '2026-08-15', '2026-09-15'], ['مبيد أعشاب غليفوسات', 80, 2, '2026-07-30', '2026-09-30'], ['سماد ورقي NPK 20-20-20', 200, 3, '2026-09-01', '2026-09-08'], ['زيت معدني صيفي', 60, 2.5, '2026-08-20', '2026-09-20'], ['مبيد فطري مانكوزيب', 45, 2, '2026-08-10', '2026-09-10']];
chems.records = CHEMS.map(([name, stockLiters, dosePerHectare, lastSprayOn, nextSprayOn], i) => ({ name, stockLiters, dosePerHectare, lastSprayOn, nextSprayOn, ...(i === 0 ? { notes: 'يُرش بعد المغرب، مع تجهيزات الحماية.' } : {}) }));
write('Chemical', chems);
console.log('reviewed shards written');
