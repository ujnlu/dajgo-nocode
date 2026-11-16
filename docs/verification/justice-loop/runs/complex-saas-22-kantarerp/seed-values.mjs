import fs from 'node:fs';
const D = process.argv[2]; const load = f => JSON.parse(fs.readFileSync(f, 'utf8')); const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 1));
const ed = (e, fn) => { const o = load(`${D}/${e}.json`); o.records.forEach((r, i) => fn(r, i, o)); save(`${D}/${e}.json`, o); };
const day = (m, d) => new Date(Date.UTC(2026, m - 1, d)).toISOString().slice(0, 10); // 溢出的日子自动进位
const iso = (m, d, h, mi = 0) => new Date(Date.UTC(2026, m - 1, d, h, mi, 0)).toISOString();
const money = v => Math.round(v * 100) / 100;

// 往来账户 4:评测客户主体在第 0 位。
const accounts = [
  ['Marmara İnşaat A.Ş.', '客户', '1234567890', '伊斯坦布尔', 'Selin Aydın', '905321234567', 800000, 214500, '活跃', '大型基建客户，月均 40 车碎石。'],
  ['Ege Beton Ltd.', '客户', '2345678901', '伊兹密尔', 'Burak Şahin', '905339876543', 350000, 96000, '活跃', '混凝土搅拌站，需 0-4mm 砂与 5-15mm 碎石。'],
  ['Anadolu Nakliyat', '供应商', '3456789012', '安卡拉', 'Hakan Öz', '905551122334', 0, 0, '活跃', '柴油与轮胎供应商。'],
  ['Karadeniz Madencilik', 'Rödovans', '4567890123', '科贾埃利', 'Deniz Kurt', '905427788990', 120000, 0, '停用', '2025 年合同到期，待续签。'],
];
ed('Account', (r, i) => { const a = accounts[i]; r.name = a[0]; r.kind = a[1]; r.taxNo = a[2]; r.city = a[3]; r.contactName = a[4]; r.contactPhone = a[5]; r.creditLimit = a[6]; r.balance = a[7]; r.status = a[8]; r.note = a[9]; });

// 内部员工 12:评测管理员主体 Ayşe Demir 在第 0 位。
const employees = [
  ['Ayşe Demir', 'ayse.demir', 'admin', '管理', '在职', true, day(9, 5), day(2, 3)],
  ['Mehmet Yılmaz', 'mehmet.yilmaz', 'accountant', '财务', '在职', true, day(9, 4), day(3, 10)],
  ['Fatma Kaya', 'fatma.kaya', 'operator', '运营', '在职', true, day(9, 5), day(4, 1)],
  ['Ali Çelik', 'ali.celik', 'chef', '食堂', '在职', true, day(9, 3), day(5, 12)],
  ['Zeynep Arslan', 'zeynep.arslan', 'accountant', '财务', '在职', false, null, day(8, 20)],
  ['Mustafa Doğan', 'mustafa.dogan', 'operator', '运营', '在职', true, day(9, 2), day(1, 15)],
  ['Elif Koç', 'elif.koc', 'operator', '运营', '停用', true, day(6, 30), day(2, 24)],
  ['Emre Aksoy', 'emre.aksoy', 'operator', '运营', '在职', true, day(9, 1), day(7, 7)],
  ['Hülya Polat', 'hulya.polat', 'accountant', '财务', '在职', true, day(8, 29), day(3, 18)],
  ['Can Yıldız', 'can.yildiz', 'admin', '管理', '在职', true, day(9, 4), day(1, 8)],
  ['Seda Güneş', 'seda.gunes', 'chef', '食堂', '停用', false, null, day(6, 2)],
  ['Okan Erdem', 'okan.erdem', 'operator', '运营', '在职', true, day(9, 5), day(8, 11)],
];
ed('Employee', (r, i) => { const e = employees[i]; r.fullName = e[0]; r.username = e[1]; r.email = `${e[1]}@kantar-erp.test`; r.role = e[2]; r.department = e[3]; r.status = e[4]; r.hasActivity = e[5]; if (e[6]) r.lastActiveAt = new Date(`${e[6]}T08:30:00Z`).toISOString(); else delete r.lastActiveAt; r.joinedOn = e[7]; });

// Rödovans 公司 12:评测主体在第 0 位。
const firms = [
  ['Taş Ocakları Rödovans Ltd.', 'IR-104233', 'Gebze 1 号采石场', 8, 'Deniz Kurt', '有效'],
  ['Kuzey Agrega A.Ş.', 'IR-118902', 'Şile 北区采石场', 6.5, 'Murat Ak', '有效'],
  ['Marmara Taş Ltd.', 'IR-120451', 'Çatalca 采石场', 7, 'Leyla Öztürk', '有效'],
  ['Bursa Mermer San.', 'IR-093377', 'İnegöl 大理石矿', 10, 'Serkan Uçar', '暂停'],
  ['Ege Kalker A.Ş.', 'IR-131208', 'Bergama 石灰岩矿', 5.5, 'Gül Yaman', '有效'],
  ['Trakya Bazalt Ltd.', 'IR-127640', 'Edirne 玄武岩矿', 9, 'Cem Bulut', '有效'],
  ['Sakarya Kum Ocağı', 'IR-110935', 'Karasu 砂矿', 4, 'Nur Şimşek', '有效'],
  ['Anadolu Granit A.Ş.', 'IR-088214', 'Kırşehir 花岗岩矿', 11, 'Tolga Kaplan', '有效'],
  ['Akdeniz Kireç Ltd.', 'IR-142771', 'Antalya 石灰石矿', 6, 'Ece Turan', '暂停'],
  ['Doğu Taş Madencilik', 'IR-099560', 'Erzurum 采石场', 7.5, 'Kadir Sönmez', '有效'],
  ['Yeşil Vadi Agrega', 'IR-135118', 'Bolu 骨料矿', 8.5, 'Pınar Ateş', '有效'],
  ['Karya Mermer A.Ş.', 'IR-123890', 'Muğla 大理石矿', 12, 'Onur Baş', '有效'],
];
ed('RodovansFirm', (r, i) => { const f = firms[i]; r.name = f[0]; r.licenseNo = f[1]; r.quarry = f[2]; r.royaltyRate = f[3]; r.contactName = f[4]; r.status = f[5]; });

// 物料 12。
const materials = [
  ['碎石 5-15mm', '碎石', '吨', 1850, 500, 420], ['碎石 15-25mm', '碎石', '吨', 1420, 500, 410], ['碎石 25-40mm', '碎石', '吨', 960, 300, 395],
  ['洗砂 0-4mm', '砂', '吨', 2200, 600, 480], ['天然砂 0-2mm', '砂', '吨', 740, 300, 455], ['石粉 0-1mm', '石粉', '吨', 1330, 400, 260],
  ['块石 100-300mm', '块石', '吨', 610, 200, 340], ['护岸块石 300-600mm', '块石', '吨', 380, 150, 360], ['混凝土骨料 混合级配', '混凝土骨料', '吨', 1580, 500, 505],
  ['道砟 25-63mm', '碎石', '吨', 890, 300, 430], ['回填料 0-40mm', '混凝土骨料', '立方米', 1170, 400, 210], ['机制砂 0-4mm', '砂', '吨', 1990, 600, 470],
];
ed('Material', (r, i) => { const m = materials[i]; r.name = m[0]; r.category = m[1]; r.unit = m[2]; r.stockQty = m[3]; r.minStock = m[4]; r.basePrice = m[5]; });

// 承运商 4。
const carriers = [
  ['Yıldız Nakliyat', '34 YN 4521', 'Ramazan Koç', '905331112233', 32, '可用'],
  ['Boğaz Lojistik', '41 BL 887', 'İsmail Tunç', '905442233445', 40, '可用'],
  ['Kartal Taşımacılık', '34 KT 1290', 'Hasan Ünal', '905553344556', 28, '可用'],
  ['Öz Trakya Nakliye', '59 OT 66', 'Veli Aydın', '905324455667', 36, '停用'],
];
ed('Carrier', (r, i) => { const c = carriers[i]; r.name = c[0]; r.plateNo = c[1]; r.driver = c[2]; r.driverPhone = c[3]; r.capacityTon = c[4]; r.status = c[5]; });

// 价格 6:0、1 为客户协议价(位置配对到账户 0、1),其余通用价(去掉 account)。
const prices = [
  ['碎石 5-15mm · Marmara 协议价', '协议价', 398, day(1, 1), day(12, 31)], ['碎石 15-25mm · Ege 协议价', '协议价', 392, day(3, 1), day(12, 31)],
  ['碎石 25-40mm · 通用价', '通用', 395, day(1, 1), null], ['洗砂 0-4mm · 通用价', '通用', 480, day(1, 1), null],
  ['天然砂 0-2mm · 秋季促销', '促销价', 430, day(9, 1), day(10, 31)], ['石粉 0-1mm · 通用价', '通用', 260, day(1, 1), null],
];
ed('PriceList', (r, i) => { const p = prices[i]; r.title = p[0]; r.tier = p[1]; r.unitPrice = p[2]; r.validFrom = p[3]; if (p[4]) r.validTo = p[4]; else delete r.validTo; if (i > 1) delete r.account; });

// 运单 12:账户 i%4、物料 i、承运商 i%4(位置配对)。金额 = 数量 × 单价。
const wb = [
  [28, '草稿', 'Marmara 工地 A 区', 'KT-260901-01'], [32, '已发出', 'Ege 搅拌站 1 号', 'KT-260901-02'], [24, '已送达', 'Anadolu 仓库', 'KT-260902-01'], [30, '已开票', 'Karadeniz 码头', 'KT-260902-02'],
  [26, '已开票', 'Marmara 工地 B 区', 'KT-260903-01'], [35, '已发出', 'Ege 搅拌站 2 号', 'KT-260903-02'], [22, '已送达', 'Anadolu 车队场', 'KT-260904-01'], [31, '已开票', 'Karadeniz 堆场', 'KT-260904-02'],
  [29, '已送达', 'Marmara 工地 C 区', 'KT-260905-01'], [33, '已发出', 'Ege 预制厂', 'KT-260905-02'], [27, '草稿', 'Anadolu 中转站', 'KT-260906-01'], [36, '已开票', 'Karadeniz 装船点', 'KT-260906-02'],
];
const wbAmount = []; const wbQty = [];
ed('Waybill', (r, i) => { const w = wb[i]; const price = materials[i][5]; r.quantity = w[0]; r.unitPrice = price; r.amount = money(w[0] * price); r.status = w[1]; r.destination = w[2]; r.weighbridgeNo = w[3]; r.shipDate = day(9, 1 + Math.floor(i / 2));
  if (w[1] === '已送达' || w[1] === '已开票') r.deliveredAt = iso(9, 1 + Math.floor(i / 2), 14, (i * 7) % 60); else delete r.deliveredAt;
  r.note = w[1] === '草稿' ? '等待承运商确认车次。' : w[1] === '已发出' ? `${carriers[i % 4][1]} 已过磅出场。` : `签收人：${accounts[i % 4][4]}。`; wbAmount[i] = r.amount; wbQty[i] = w[0]; });

// 发票 12:账户 i%4、运单 i(位置配对)。税额/合计按税率算出。
const inv = ['已支付', '已发送', '草稿', '已支付', '已支付', '已发送', '草稿', '已支付', '已逾期', '已发送', '已逾期', '已发送'];
const invTotal = [];
ed('Invoice', (r, i) => { const rate = i % 3 === 0 ? 20 : i % 3 === 1 ? 10 : 1; const net = wbAmount[i]; const vat = money(net * rate / 100); r.netAmount = net; r.vatRate = String(rate); r.vatAmount = vat; r.total = money(net + vat); r.status = inv[i]; r.issueDate = day(8, 3 + i * 2); r.dueDate = day(9, 3 + i * 2);
  if (inv[i] !== '草稿') { r.sentAt = iso(8, 3 + i * 2, 10, (i * 13) % 60); r.netteFaturaRef = `NF-2026${String(100 + i)}${String(7 * i + 11).padStart(3, '0')}`; } else { delete r.sentAt; delete r.netteFaturaRef; }
  if (inv[i] === '已支付') r.paidAt = iso(8, 10 + i * 2, 16, (i * 17) % 60); else delete r.paidAt; invTotal[i] = r.total; });

// 收款 12:账户 i%4、发票 i(位置配对)。已支付的发票收足,其余为部分预收。
const methods = ['银行转账', '现金', '信用卡', '支票'];
ed('Payment', (r, i) => { const full = inv[i] === '已支付'; r.amount = full ? invTotal[i] : money(invTotal[i] * (0.2 + (i % 3) * 0.15)); r.method = methods[i % 4]; r.paidOn = day(8, 10 + i * 2); r.status = full || i % 4 === 1 ? '已确认' : '待核对'; r.bankRef = r.method === '银行转账' ? `TR${String(33000000 + i * 4157)}` : r.method === '支票' ? `ÇEK-${String(5100 + i)}` : `POS-${String(88000 + i * 31)}`; });

// 库存变动 12:物料 i、运单 i(位置配对);出库数量 = 运单吨数,变动后库存 = 当前库存。
ed('StockMovement', (r, i) => { const kind = i % 4 === 3 ? '入库' : i % 6 === 5 ? '盘点调整' : '出库'; const qty = kind === '出库' ? wbQty[i] : kind === '入库' ? 120 + i * 15 : materials[i][3]; r.kind = kind; r.quantity = qty; r.stockAfter = kind === '盘点调整' ? qty : materials[i][3]; r.movedOn = day(9, 1 + Math.floor(i / 2)); r.note = kind === '出库' ? `随运单出场，地磅 ${wb[i][3]}。` : kind === '入库' ? '破碎线当班产量入库。' : '月末盘点，按实盘数调整。'; if (kind !== '出库') delete r.waybill; });

// 矿权使用费结算 12:公司 i(位置配对)。金额 = 吨数 × 每吨使用费。
const roy = ['已支付', '已开票', '已核算', '草稿', '已支付', '已开票', '已核算', '草稿', '已支付', '已开票', '已核算', '草稿'];
ed('RoyaltyStatement', (r, i) => { const ton = 1200 + i * 175; const unit = money(firms[i][3] * 4.2); r.period = `2026-${String(4 + (i % 5)).padStart(2, '0')}`; r.tonnage = ton; r.unitRoyalty = unit; r.amount = money(ton * unit); r.status = roy[i]; r.dueDate = day(5 + (i % 5), 25);
  if (roy[i] === '已开票' || roy[i] === '已支付') r.invoicedAt = iso(5 + (i % 5), 8, 9, (i * 9) % 60); else delete r.invoicedAt;
  if (roy[i] === '已支付') r.paidAt = iso(5 + (i % 5), 20, 11, (i * 19) % 60); else delete r.paidAt;
  r.note = roy[i] === '草稿' ? '等待地磅月度吨数汇总。' : roy[i] === '已核算' ? '吨数已与 Kantar 同步数据核对。' : roy[i] === '已开票' ? 'NetteFatura 已开具，等待付款。' : '款项已到账，凭证归档。'; });

// Kantar 同步 12。
const sources = ['Kantar 地磅', 'NetteFatura', '银行对账'];
const sync = ['成功', '成功', '失败', '成功', '运行中', '成功', '成功', '失败', '成功', '成功', '运行中', '成功'];
ed('SyncRun', (r, i) => { r.source = sources[i % 3]; r.status = sync[i]; r.startedAt = iso(9, 1 + Math.floor(i / 3), 6 + (i % 3) * 4, (i * 5) % 60); r.recordCount = sync[i] === '失败' ? 0 : 40 + i * 23;
  if (sync[i] !== '运行中') r.finishedAt = iso(9, 1 + Math.floor(i / 3), 6 + (i % 3) * 4, 12 + (i * 5) % 40); else delete r.finishedAt;
  r.message = sync[i] === '成功' ? `${r.recordCount} 条记录已同步。` : sync[i] === '失败' ? (i % 3 === 1 ? 'NetteFatura SOAP 网关超时（30s）。' : '地磅串口无响应，稍后重试。') : '正在拉取数据…'; });
// 系统公告 12。
const notices = [
  ['9 月运价调整通知', '客户', '自 9 月 15 日起，5-15mm 碎石通用价上调 3%，协议价客户不受影响。', 1, true],
  ['NetteFatura 电子发票维护窗口', '内部员工', '9 月 8 日 22:00–24:00 NetteFatura 网关维护，期间发票发送将排队。', 2, true],
  ['Rödovans 结算周期提醒', 'Rödovans 公司', '8 月结算单已核算完毕，请于 9 月 25 日前确认付款。', 3, false],
  ['地磅系统固件升级', '内部员工', 'Kantar 地磅 9 月 10 日升级固件，当日同步可能延迟 2 小时。', 4, false],
  ['新增承运商准入流程', '内部员工', '新承运商须提交车辆保险与司机资质后方可分配运单。', 5, false],
  ['客户门户上线', '客户', '客户可在门户中查看运单、发票与收款记录，问题请联系客服。', 6, true],
  ['安全生产月活动', '全体', '9 月为安全生产月，采石场作业区须全程佩戴防护装备。', 7, false],
  ['库存盘点安排', '内部员工', '9 月 30 日全场盘点，当日暂停出库。', 8, false],
  ['Rödovans 许可证年检', 'Rödovans 公司', '许可证年检材料请于 10 月 15 日前提交管理员。', 9, false],
  ['节假日发货安排', '客户', '10 月 29 日共和国日休假一天，运单顺延。', 10, false],
  ['价格矩阵更新', '内部员工', '价格矩阵已按最新协议价刷新，报价前请核对。', 11, false],
  ['食堂菜单征集', '全体', '食堂 10 月菜单征集意见，请于本周五前反馈。', 12, false],
];
ed('Notice', (r, i) => { const n = notices[i]; r.title = n[0]; r.audience = n[1]; r.body = n[2]; r.publishedOn = day(9, n[3]); r.pinned = n[4]; });
console.log('kantar seeds merged');
