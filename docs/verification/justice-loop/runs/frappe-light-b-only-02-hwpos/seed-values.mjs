import fs from 'node:fs';
const D = process.argv[2]; const load = f => JSON.parse(fs.readFileSync(f, 'utf8')); const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 1));
const ed = (e, fn) => { const o = load(`${D}/${e}.json`); o.records.forEach((r, i) => fn(r, i, o)); save(`${D}/${e}.json`, o); };
const day = (m, d) => new Date(Date.UTC(2026, m - 1, d)).toISOString().slice(0, 10);
const iso = (m, d, h, mi = 0) => new Date(Date.UTC(2026, m - 1, d, h, mi, 0)).toISOString();
const money = v => Math.round(v * 100) / 100;

const suppliers = [
  ['Truper S.A. de C.V.', 'Laura Gómez', '528112345601', '墨西哥城', 5], ['Urrea Herramientas', 'Carlos Ruiz', '523312345602', '瓜达拉哈拉', 7], ['Comex Pinturas', 'Ana Torres', '525512345603', '墨西哥城', 3],
  ['Condumex Cables', 'Jorge Peña', '524412345604', '克雷塔罗', 10], ['Rotoplas', 'María López', '528112345605', '蒙特雷', 6], ['Fester Impermeabilizantes', 'Luis Hernández', '522212345606', '普埃布拉', 4],
  ['Cemex Distribuidora', 'Sofía Díaz', '528112345607', '蒙特雷', 2], ['Bosch Herramientas MX', 'Diego Castro', '525512345608', '墨西哥城', 12], ['Helvex Grifería', 'Elena Vargas', '525512345609', '墨西哥城', 8],
  ['Panel Rey', 'Raúl Medina', '528112345610', '蒙特雷', 5], ['Tornillos del Norte', 'Paty Salinas', '528112345611', '蒙特雷', 3], ['3M México', 'Iván Flores', '525512345612', '墨西哥城', 9],
];
ed('Supplier', (r, i) => { const s = suppliers[i]; r.name = s[0]; r.contactName = s[1]; r.phone = s[2]; r.city = s[3]; r.leadDays = s[4]; });

// 产品 12(供应商 i 位置配对)。
const products = [
  ['螺丝刀套装 6 件 Truper', '手工具', '件', 189, 24, 5, 'A-01', '7501206612345', '一字/十字各三支，铬钒钢。'],
  ['电钻 550W Urrea', '电动工具', '件', 1290, 6, 2, 'B-03', '7501206612352', '13mm 夹头，正反转。'],
  ['乳胶漆 Comex Vinimex 19L 白', '油漆', '件', 1650, 9, 3, 'C-02', '7501206612369', '内墙用，可水洗。'],
  ['电线 THW 12 AWG', '电气', '米', 18.5, 480, 100, 'D-01', '7501206612376', '600V，铜芯。'],
  ['水箱 Rotoplas 1100L', '管道', '件', 3890, 3, 1, 'E-05', '7501206612383', '三层抗菌。'],
  ['防水涂料 Fester 4L', '油漆', '件', 720, 14, 4, 'C-04', '7501206612390', '屋顶防水，白色。'],
  ['水泥 CPC 30R 50kg', '建材', '件', 245, 60, 20, 'F-01', '7501206612406', '袋装，通用型。'],
  ['角磨机 Bosch GWS 700', '电动工具', '件', 1480, 5, 2, 'B-04', '7501206612413', '4½ 英寸，710W。'],
  ['厨房水龙头 Helvex', '管道', '件', 980, 7, 2, 'E-02', '7501206612420', '单把，镀铬。'],
  ['石膏板 Panel Rey 1/2"', '建材', '件', 210, 40, 10, 'F-03', '7501206612437', '1.22 × 2.44 m。'],
  ['六角螺栓 M8×40 盒 100 支', '紧固件', '盒', 165, 30, 8, 'A-06', '7501206612444', '镀锌，8.8 级。'],
  ['电工胶带 3M Scotch 33+', '电气', '件', 68, 90, 20, 'D-04', '7501206612451', '19mm × 20m。'],
];
ed('Product', (r, i) => { const p = products[i]; r.name = p[0]; r.category = p[1]; r.unit = p[2]; r.unitPrice = p[3]; r.stock = p[4]; r.minStock = p[5]; r.location = p[6]; r.barcode = p[7]; r.description = p[8]; });

const customers = [
  ['Juan Martínez', '零售', '528181112201', 'MAGJ850312AB1', '蒙特雷', '常客，周末装修。'], ['Constructora Ríos S.A.', '承包商', '528181112202', 'CRI010203XY2', '蒙特雷', '月结客户。'],
  ['María Fernández', '零售', '528181112203', 'FEMM900715CD3', '瓜达拉哈拉', ''], ['Plomería García', '承包商', '528181112204', 'PGA150420EF4', '蒙特雷', '水管工程。'],
  ['Hotel Plaza Real', '企业', '528181112205', 'HPR980101GH5', '蒙特雷', '维修部采购。'], ['Pedro Sánchez', '零售', '528181112206', 'SAPP780925IJ6', '普埃布拉', ''],
  ['Eléctrica Norte', '承包商', '528181112207', 'ENO120606KL7', '蒙特雷', '电气工程。'], ['Ana Ramírez', '零售', '528181112208', 'RAAA920830MN8', '克雷塔罗', ''],
  ['Escuela Benito Juárez', '企业', '528181112209', 'EBJ850901OP9', '蒙特雷', '校舍维护。'], ['Luis Torres', '零售', '528181112210', 'TOLL880214QR1', '蒙特雷', ''],
  ['Pinturas y Acabados MX', '承包商', '528181112211', 'PAM160707ST2', '瓜达拉哈拉', '油漆工程。'], ['Carmen Ortiz', '零售', '528181112212', 'OICC950505UV3', '蒙特雷', ''],
];
ed('Customer', (r, i) => { const c = customers[i]; r.name = c[0]; r.kind = c[1]; r.phone = c[2]; r.rfc = c[3]; r.city = c[4]; if (c[5]) r.note = c[5]; else delete r.note; });

// 报价 12(客户 i、产品 i 位置配对)。含税合计 = 数量 × 单价 × 1.16。i%3==0 的四张已转换为销售。
const qty = [2, 1, 1, 50, 1, 2, 10, 1, 1, 12, 3, 6];
const quoteTotal = [];
ed('Quote', (r, i) => { const p = products[i]; r.quantity = qty[i]; r.unitPrice = p[3]; r.total = money(qty[i] * p[3] * 1.16); r.validUntil = day(9, 10 + i);
  const converted = i % 3 === 0; r.status = converted ? '已转换' : i === 4 || i === 7 ? '已过期' : i === 10 ? '已拒绝' : '待处理';
  if (converted) r.convertedAt = iso(9, 3 + Math.floor(i / 3), 11, (i * 7) % 60); else delete r.convertedAt;
  r.note = converted ? '客户确认，已在当日结账中转换为销售。' : r.status === '已过期' ? '超过有效期未回复。' : r.status === '已拒绝' ? '客户选择了别家。' : `报价有效至 ${r.validUntil}，含 16% IVA。`; quoteTotal[i] = r.total; });

// 抽屉 12:8 月 26 日至 9 月 6 日每天一只,各记一笔销售(位置配对),最后一只(今天)开启中。
const opening = [1000, 1000, 1200, 1000, 1500, 1000, 1200, 1000, 1500, 1500, 2000, 1500];
const registerSales = Array.from({ length: 12 }, () => []); // 每只抽屉的销售金额与来源
const saleOf = i => { const p = products[i]; const q = qty[i]; const subtotal = money(q * p[3]); const tax = money(subtotal * 0.16); return { q, price: p[3], subtotal, tax, total: money(subtotal + tax), converted: i % 3 === 0, cancelled: i === 5 }; };
for (let i = 0; i < 12; i += 1) if (!saleOf(i).cancelled) registerSales[i].push(saleOf(i)); // 位置配对:销售 i 记在抽屉 i;已取消的不计入结账
const regDay = i => [8, 26 + i]; // 8/26 … 9/6 → Date.UTC 会自动进位到 9 月
ed('CashRegister', (r, i) => { const [m, d] = regDay(i); const sales = registerSales[i]; const salesTotal = money(sales.reduce((s, x) => s + x.total, 0)); const conv = sales.filter(x => x.converted);
  r.openedAt = iso(m, d, 8, 30); r.openingAmount = opening[i]; r.cashier = i % 2 === 0 ? 'Rosa Jiménez' : 'Miguel Ángel Soto';
  r.convertedCount = conv.length; r.convertedTotal = money(conv.reduce((s, x) => s + x.total, 0)); r.expectedAmount = money(opening[i] + salesTotal);
  if (i === 11) { r.status = '开启'; delete r.closingAmount; delete r.difference; delete r.closedAt; delete r.closingNote; }
  else { r.status = '已关闭'; const drift = i === 9 ? -50 : i === 10 ? 20 : 0; r.closingAmount = money(r.expectedAmount + drift); r.difference = drift; r.closedAt = iso(m, d, 20, 5 + i);
    r.closingNote = drift === 0 ? `结账一致：开启 ${opening[i]} + 销售 ${salesTotal}（其中报价转换 ${conv.length} 笔 ${r.convertedTotal}）= 应有 ${r.expectedAmount}，实际 ${r.closingAmount}。` : `⚠ 结账不一致：应有 ${r.expectedAmount}，实际 ${r.closingAmount}，差异 ${drift > 0 ? '+' : ''}${drift}，请核对。`; } });

// 销售 12:抽屉 i、客户 i、产品 i(位置配对);i%3==0 来自报价 i。
ed('Sale', (r, i, o) => { const s = saleOf(i); const [m, d] = regDay(i);
  r.quantity = s.q; r.unitPrice = s.price; r.subtotal = s.subtotal; r.tax = s.tax; r.total = s.total; r.source = s.converted ? '报价转换' : '直接销售';
  if (!s.converted) delete o.pairing[i].quote;
  r.paidWith = ['现金', '银行卡', '转账', '现金'][i % 4]; r.soldAt = iso(m, d, 9 + (i % 8), (i * 13) % 60); r.status = s.cancelled ? '已取消' : '已完成'; });

// 采购 12(供应商 i、产品 i 位置配对)。
ed('Purchase', (r, i) => { const p = products[i]; const q = [12, 4, 6, 200, 2, 8, 40, 3, 4, 20, 20, 48][i]; const cost = money(p[3] * 0.62); r.quantity = q; r.unitCost = cost; r.total = money(q * cost); r.orderedOn = day(8, 10 + i * 2);
  r.status = i % 4 === 3 ? '待收货' : i === 6 ? '已取消' : '已入库'; if (r.status === '已入库') r.receivedAt = iso(8, 14 + i * 2, 15, (i * 5) % 60); else delete r.receivedAt; });
console.log('hwpos seeds merged');
