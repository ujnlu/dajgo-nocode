import fs from 'node:fs';
const D = process.argv[2]; const load = f => JSON.parse(fs.readFileSync(f, 'utf8')); const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 1));
const ed = (e, fn) => { const o = load(`${D}/${e}.json`); o.records.forEach((r, i) => fn(r, i, o)); save(`${D}/${e}.json`, o); };
const day = (m, d) => new Date(Date.UTC(2026, m - 1, d)).toISOString().slice(0, 10);
const iso = (m, d, h, mi = 0) => new Date(Date.UTC(2026, m - 1, d, h, mi, 0)).toISOString();
const money = v => Math.round(v * 100) / 100;
const fee = (minutes, t) => minutes <= t.tol ? 0 : minutes > 300 ? t.daily : money(Math.ceil(minutes / 60) * t.hourly);

// 操作员 4:评测主体 Marco Rossi 在第 0 位。
const operators = [['Marco Rossi', 'OP001', '在职'], ['Giulia Bianchi', 'OP002', '在职'], ['Luca Ferrari', 'OP003', '在职'], ['Sara Conti', 'OP004', '停用']];
ed('Operator', (r, i) => { const o = operators[i]; r.name = o[0]; r.loginCode = o[1]; r.status = o[2]; });

// 车型价格 6(F1–F5 + 电动车 F1)。[label, code, hourly, daily, wash, charge, tol]
const types = [
  ['Auto（轿车）', 'F1', 2.5, 15, 12, 0, 4], ['Moto（摩托）', 'F2', 1.5, 8, 8, 0, 4], ['Autocarro（货车）', 'F3', 4, 25, 20, 0, 4],
  ['Camper（房车）', 'F4', 5, 30, 25, 0, 4], ['Bus（大巴）', 'F5', 8, 50, 35, 0, 4], ['Auto elettrica（电动轿车）', 'F1', 2.5, 15, 12, 9, 4],
];
ed('VehicleType', (r, i) => { const t = types[i]; r.label = t[0]; r.code = t[1]; r.hourlyPrice = t[2]; r.dailyPrice = t[3]; r.washPrice = t[4]; r.chargePrice = t[5]; r.toleranceMinutes = t[6]; });
const T = types.map(t => ({ hourly: t[2], daily: t[3], wash: t[4], charge: t[5], tol: t[6] }));

// 车牌 6(车型 i 位置配对)。
const plates = [
  ['FG789KL', '无', 'Paolo Verdi', 'OP001', '常客，工作日停车。'], ['GH890LM', 'Residente', 'Anna Russo', 'OP002', '居民授权，免费进出。'], ['HI901MN', 'Autocarro', 'Trasporti Neri', 'OP001', '送货车辆。'],
  ['IJ012NO', 'Abbonato', 'Camper Club', 'OP003', '月度订阅。'], ['JK123OP', '无', 'Autolinee Sud', 'OP002', '旅游大巴，按天计费。'], ['KL234PQ', 'Disabile', 'Elena Greco', 'OP001', '残障授权。'],
];
ed('Plate', (r, i) => { const p = plates[i]; r.plate = p[0]; r.authorization = p[1]; r.ownerName = p[2]; r.author = p[3]; r.note = p[4]; r.lastSeenAt = iso(9, 1 + i, 8 + i); });

// 班次 12:操作员 i%4;最后一只(今天)进行中。汇总按下面的通行/充值算。
const shiftDays = Array.from({ length: 12 }, (_, i) => [8, 26 + i]);

// 通行 12:车牌 i%6、预付卡 i(位置配对)、班次 i。[停留分钟, 状态, 支付方式]
const passagePlan = [
  [125, '已支付', '现金'], [200, '免费放行', ''], [45, '已支付', 'POS'], [90, '免费放行', ''], [400, '已支付', '预付卡'], [180, '免费放行', ''],
  [30, '已支付', '预付卡'], [70, '待付款', ''], [310, '已支付', 'POS'], [3, '免费放行', ''], [240, '已支付', '现金'], [0, '在场', ''],
];
const passageAmount = [];
ed('Passage', (r, i, o) => { const [m, d] = shiftDays[i]; const [minutes, status, method] = passagePlan[i]; const plateIdx = i % 6; const t = T[plateIdx];
  const free = ['Residente', 'Disabile', 'Abbonato'].includes(plates[plateIdx][1]);
  const amount = status === '在场' ? 0 : free || status === '免费放行' ? 0 : fee(minutes, t);
  r.entryAt = iso(m, d, 8 + (i % 6), (i * 7) % 60);
  if (status !== '在场') { r.exitAt = new Date(Date.parse(r.entryAt) + minutes * 60000).toISOString(); r.durationMinutes = minutes; } else { delete r.exitAt; delete r.durationMinutes; }
  r.amount = amount; r.status = status;
  if (method) r.paymentMethod = method; else delete r.paymentMethod;
  if (status === '已支付') r.paidAt = new Date(Date.parse(r.exitAt) + 3 * 60000).toISOString(); else delete r.paidAt;
  if (method !== '预付卡') delete o.pairing[i].prepaidCard;
  r.note = status === '免费放行' ? (free ? '授权/订阅车辆，免费放行。' : '容忍时间内出场，免费。') : status === '在场' ? '车辆在场。' : status === '待付款' ? '等待收款。' : `已收款（${method}）。`;
  passageAmount[i] = { amount, status, method }; });

// 票据 12:车牌 i%6、通行 i(位置配对)。
ed('Ticket', (r, i) => { const p = passageAmount[i]; r.kind = i % 4 === 0 ? '收据' : i % 4 === 1 ? '迷你票' : '主票'; r.amount = p.amount; r.um = '€'; r.printedAt = iso(...shiftDays[i], 9 + (i % 6), 30); r.noteIo = p.status === '免费放行' ? '免费放行凭证' : p.method ? `收款 ${p.method}` : '入场凭证'; });

// 订阅 12:车牌 i%6。
ed('Subscription', (r, i) => { r.price = [60, 45, 120, 90, 300, 40][i % 6]; r.startsOn = day(1 + (i % 8), 1); r.endsOn = i % 3 === 1 ? day(8, 1 + i) : day(12, 31); r.paidOn = day(1 + (i % 8), 2); r.status = i % 3 === 1 ? '已过期' : i === 9 ? '已取消' : '有效'; });

// 预付卡 12:车牌 i%6。余额 res1;累计与状态自洽。
const cardBalance = [35.5, 12, 80, 5, 150, 19.5, 60, 0, 42, 8.5, 100, 25];
ed('PrepaidCard', (r, i) => { r.cardNo = `TP${String(567890 + i * 111111 % 400000).padStart(6, '0')}`; r.holder = ['Paolo Verdi', 'Anna Russo', 'Trasporti Neri', 'Camper Club', 'Autolinee Sud', 'Elena Greco', 'Mario Longo', 'Chiara Sala', 'Davide Riva', 'Elisa Fontana', 'Fabio Marino', 'Laura Gatti'][i]; r.balance = cardBalance[i]; r.status = i === 7 ? '已停用' : cardBalance[i] < 20 ? '余额不足' : '正常'; r.issuedOn = day(1 + (i % 9), 5 + i); });

// 充值 12:预付卡 i、班次 i(位置配对)。
const topUpAmounts = [50, 20, 100, 10, 200, 30, 80, 20, 60, 10, 120, 40];
ed('TopUp', (r, i) => { const [m, d] = shiftDays[i]; r.amount = topUpAmounts[i]; r.method = i % 2 === 0 ? '现金' : 'POS'; r.paidAt = iso(m, d, 10, (i * 11) % 60); r.balanceAfter = money(cardBalance[i] + (i % 3 === 0 ? 0 : 0)); r.balanceAfter = cardBalance[i]; });

// 洗车 12:车牌 i%6、通行 i、班次 i(位置配对)。金额 = 车型洗车价 ×(内外 1.5 / 打蜡 2) + 配件 5 + 产品 3。
ed('CarWash', (r, i) => { const t = T[i % 6]; const service = ['外部洗车', '内外洗车', '打蜡', '充电'][i % 4]; const accessory = ['无', '内饰清洁', '轮毂清洁', '无'][i % 4]; const product = ['无', '玻璃水', '无', '轮胎光亮剂'][i % 4];
  const base = service === '充电' ? (t.charge || 9) : t.wash * (service === '内外洗车' ? 1.5 : service === '打蜡' ? 2 : 1); const extra = (accessory !== '无' ? 5 : 0) + (product !== '无' ? 3 : 0);
  r.service = service; r.accessory = accessory; r.product = product; r.amount = money(base + extra); r.status = i % 5 === 4 ? '已取消' : i === 11 ? '已登记' : '已完成'; if (r.status === '已完成') r.completedAt = iso(...shiftDays[i], 11, 15); else delete r.completedAt; });

// 班次 12:汇总 = 该班次的通行 i(现金/POS/预付卡)+ 充值 i。
ed('Shift', (r, i) => { const [m, d] = shiftDays[i]; const p = passageAmount[i]; const cash = p.status === '已支付' && p.method === '现金' ? p.amount : 0; const pos = p.status === '已支付' && p.method === 'POS' ? p.amount : 0; const prepaid = p.status === '已支付' && p.method === '预付卡' ? p.amount : 0;
  r.startedAt = iso(m, d, 7, 0); r.status = i === 11 ? '进行中' : '已结束'; r.configVersion = i < 6 ? 'v3.1' : 'v3.2'; r.cashTotal = cash; r.posTotal = pos; r.topUpTotal = topUpAmounts[i]; r.prepaidUsedTotal = prepaid;
  if (r.status === '已结束') { r.endedAt = iso(m, d, 19, 0); r.summary = `轮班摘要 ${r.code}（costanti.tct ${r.configVersion}）：通行 1 笔，洗车/充电 1 笔。现金 ${cash.toFixed(2)} €，POS ${pos.toFixed(2)} €，充值 ${topUpAmounts[i].toFixed(2)} €（分别统计）。Utilizzo tess.prep（预付卡抵扣）${prepaid.toFixed(2)} €，已从 res1 扣除，不计入其他累计。`; } else { delete r.endedAt; delete r.summary; } });

// 远程配置 5。
const config = [
  ['costanti.version', '价格', 'v3.2', false, '当前 costanti.tct 版本（班次开始时通过 FTP 核对）'],
  ['welcome.message', '欢迎消息', 'Benvenuti al Garage Centrale — buona sosta!', false, 'VFD 欢迎消息，60 秒保持后滚动'],
  ['accessory.interior', '配件', '5.00', false, '内饰清洁加价（€）'],
  ['ftp.host', 'FTP', 'ftp.garage-centrale.it', true, 'FTP 主机（敏感，仅 IT 可见）'],
  ['printer.width', '打印机', '58mm', false, 'ESC/POS 票据纸宽'],
];
ed('ConfigItem', (r, i) => { const c = config[i]; r.key = c[0]; r.group = c[1]; r.value = c[2]; r.sensitive = c[3]; r.description = c[4]; delete r.updatedBy; });

// 数据清理 12。
ed('CleanupJob', (r, i) => { r.kind = ['定期清理（90 天）', '部分重置', '定期清理（90 天）', '完全重置'][i % 4]; r.scope = ['图片', '票据', '收据', '订阅', '全部', '图片'][i % 6]; r.requestedAt = iso(6 + Math.floor(i / 4), 3 + (i % 4) * 7, 2); r.status = i < 8 ? '已执行' : i === 10 ? '已取消' : '待执行';
  if (r.status === '已执行') { r.executedAt = iso(6 + Math.floor(i / 4), 3 + (i % 4) * 7, 3); r.deletedCount = [412, 96, 380, 12, 1520, 305, 77, 9][i]; r.note = '按策略执行，车牌与通行记录保留。'; } else { delete r.executedAt; delete r.deletedCount; r.note = r.status === '已取消' ? 'IT 取消：等待备份完成。' : '待 IT 执行。'; } });
console.log('anpr seeds merged');
