import fs from 'node:fs';
const p = process.argv[2] || '/tmp/j21/app/generated-app/industry/fixture-plan.json';
const plan = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : { entities: [] };
plan.entities ??= [];
const E = n => { let e = plan.entities.find(x => x.entity === n); if (!e) { e = { entity: n }; plan.entities.push(e); } return e; };
const set = (n, identityField, stateField, expectedStates, records) => Object.assign(E(n), { identityField, stateField, expectedStates, mode: 'initial-data', records });
const day = offset => { const d = new Date(Date.UTC(2026, 8, 6)); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
const at = (offset, h, m = 0) => `${day(offset)}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`;
const url = id => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=800&q=60`;
const photos = ['photo-1507525428034-b723cf961d3e', 'photo-1499856871958-5b9627545d1a', 'photo-1523906834658-6e24ef2386f9', 'photo-1516483638261-f4dbaf036963', 'photo-1534430480872-3498386e7856', 'photo-1467269204594-9661b134dd2b', 'photo-1530521954074-e64f6810b32d', 'photo-1512100356356-de1b84283e18', 'photo-1566073771259-6a8506099945', 'photo-1542314831-068cd1dbfeeb', 'photo-1520250497591-112f2f40a3f4', 'photo-1445019980597-93fa8acb246c', 'photo-1551882547-ff40c63fe5fa', 'photo-1571896349842-33c89424de2d', 'photo-1582719508461-905c673771fd', 'photo-1436491865332-7a61a109cc05'];
const destinations = [
  ['马略卡', '西班牙', '地中海', '阳光海滩与卡尔佩海湾，家庭度假首选。', true, true],
  ['克里特', '希腊', '地中海', '米诺斯文明与蓝色海岸。', true, false],
  ['蒂罗尔', '奥地利', '阿尔卑斯', '夏季徒步、冬季滑雪的山谷。', true, false],
  ['阿尔加维', '葡萄牙', '伊比利亚', '悬崖海滩与高尔夫。', false, true],
  ['特内里费', '西班牙', '加那利群岛', '全年温暖的火山岛。', true, true],
  ['杜布罗夫尼克', '克罗地亚', '巴尔干', '亚得里亚海的石城。', false, false],
];
set('Destination', 'name', null, [], destinations.map(([name, country, region, summary, inspiration, lastMinute], i) => ({ name, country, region, summary, inspiration, lastMinute, photo: url(photos[i]) })));
const hotels = [
  ['Hotel Playa Sol', '马略卡', 4, 95, 'DOEL', '在售'], ['Cala Blava Resort', '马略卡', 5, 180, 'DeltaPax', '在售'],
  ['Minoa Palace', '克里特', 5, 160, 'DOEL', '在售'], ['Elounda Bay Studios', '克里特', 3, 68, '直签', '在售'],
  ['Alpenhof Tirol', '蒂罗尔', 4, 120, 'DeltaPax', '在售'], ['Praia Verde Hotel', '阿尔加维', 4, 88, 'DOEL', '在售'],
  ['Teide Sunrise', '特内里费', 4, 105, 'DOEL', '在售'], ['Stari Grad Boutique', '杜布罗夫尼克', 3, 74, '直签', '下架'],
];
set('Hotel', 'name', 'status', ['在售', '下架'], hotels.map(([name, destination, stars, pricePerNight, supplier, status], i) => ({ name, destination, stars, pricePerNight, supplier, status, photo: url(photos[(i + 6) % photos.length]), summary: `${destination} 的 ${stars} 星酒店，${supplier} 供应。` })));
const rooms = []; hotels.forEach(([hotel, , , base]) => { rooms.push({ name: `${hotel} · 标准双人间`, hotel, capacity: 2, pricePerNight: base, board: '含早餐' }, { name: `${hotel} · 家庭套房`, hotel, capacity: 4, pricePerNight: Math.round(base * 1.7), board: '半食宿' }); });
set('RoomType', 'name', null, [], rooms);
const flights = [
  ['XT101', 'Eurowings', 'DUS 杜塞尔多夫', '马略卡', 3, 6, 149, 24, 'DOEL', '正常'], ['XT102', 'Condor', 'FRA 法兰克福', '马略卡', 5, 7, 169, 12, 'DeltaPax', '正常'],
  ['XT210', 'Aegean', 'MUC 慕尼黑', '克里特', 4, 8, 199, 9, 'DOEL', '变更'], ['XT305', 'Austrian', 'HAM 汉堡', '蒂罗尔', 2, 9, 129, 30, 'DeltaPax', '正常'],
  ['XT410', 'TAP', 'BER 柏林', '阿尔加维', 6, 10, 189, 5, 'DOEL', '正常'], ['XT520', 'Vueling', 'CGN 科隆', '特内里费', 7, 11, 219, 18, 'DeltaPax', '正常'],
  ['XT611', 'Croatia Airlines', 'STR 斯图加特', '杜布罗夫尼克', 9, 12, 159, 0, '直签', '取消'], ['XT103', 'Eurowings', 'DUS 杜塞尔多夫', '马略卡', 10, 13, 139, 40, 'DOEL', '正常'],
];
set('Flight', 'flightNo', 'status', ['正常', '变更', '取消'], flights.map(([flightNo, airline, origin, destination, d, h, price, seatsLeft, supplier, status]) => ({ flightNo, airline, origin, destination, departAt: at(d, h), arriveAt: at(d, h + 2, 30), price, seatsLeft, supplier, status })));
const packages = [
  ['马略卡 7 晚阳光套餐', '套餐', '马略卡', 'Hotel Playa Sol', 'XT101', 7, 699, 3, true, true, '在售'], ['马略卡 Cala Blava 豪华 5 晚', '套餐', '马略卡', 'Cala Blava Resort', 'XT102', 5, 1190, 5, false, false, '在售'],
  ['克里特 Minoa 7 晚', '套餐', '克里特', 'Minoa Palace', 'XT210', 7, 1090, 4, false, false, '在售'], ['克里特 Elounda 仅酒店', '仅酒店', '克里特', 'Elounda Bay Studios', null, 5, 340, 14, true, false, '在售'],
  ['蒂罗尔徒步周', '套餐', '蒂罗尔', 'Alpenhof Tirol', 'XT305', 6, 780, 2, true, false, '在售'], ['阿尔加维 Last Minute 4 晚', '套餐', '阿尔加维', 'Praia Verde Hotel', 'XT410', 4, 449, 6, false, true, '在售'],
  ['特内里费仅航班', '仅航班', '特内里费', null, 'XT520', 0, 219, 7, true, true, '在售'], ['杜布罗夫尼克城市短假', '套餐', '杜布罗夫尼克', 'Stari Grad Boutique', 'XT611', 3, 390, 9, false, false, '售罄'],
];
set('TourPackage', 'name', 'status', ['在售', '售罄'], packages.map(([name, tripType, destination, hotel, flight, nights, pricePerPerson, d, flexibleDates, lastMinute, status], i) => ({ name, tripType, destination, hotel, flight, nights, pricePerPerson, departureDate: day(d), flexibleDates, lastMinute, status, photo: url(photos[(i + 3) % photos.length]), summary: `${destination} · ${tripType}${nights ? ` · ${nights} 晚` : ''}` })));
const agents = [['Sonnenreisen GmbH', 'Sonnenreisen GmbH', '旅行社', 10, '+49 211 555 0101', '7F3A', '合作中'], ['Alpen Travel Partner', 'Alpen Travel Partner AG', '合作伙伴代理', 8, '+43 512 555 0202', 'B21C', '合作中'], ['Reiseklub Nord', 'Reiseklub Nord e.V.', '联盟伙伴', 6, '+49 40 555 0303', '9D0E', '暂停']];
set('Agent', 'name', 'status', ['合作中', '暂停'], agents.map(([name, company, kind, commissionPct, contactPhone, apiKeyHint, status]) => ({ name, company, kind, commissionPct, contactPhone, apiKeyHint, status })));
const customers = [['Lena Hoffmann', 'lena.hoffmann@example.test', '+49 170 555 1001', '家庭', '德国', null], ['Jonas Weber', 'jonas.weber@example.test', '+49 171 555 1002', 'Last Minute', '德国', 'Sonnenreisen GmbH'], ['Sophie Bauer', 'sophie.bauer@example.test', '+43 660 555 1003', '高级客户', '奥地利', 'Sonnenreisen GmbH'], ['Marco Ricci', 'marco.ricci@example.test', '+39 333 555 1004', '家庭', '意大利', 'Alpen Travel Partner'], ['Anna Kowalski', 'anna.kowalski@example.test', '+48 600 555 1005', 'Last Minute', '波兰', null], ['Peter de Vries', 'peter.devries@example.test', '+31 6 555 1006', '高级客户', '荷兰', 'Reiseklub Nord']];
set('Customer', 'name', null, [], customers.map(([name, contactEmail, phone, segment, country, agent]) => ({ name, contactEmail, phone, segment, country, agent })));
const bookings = [
  ['套餐', 'Lena Hoffmann', null, '马略卡 7 晚阳光套餐', '马略卡', 'Hotel Playa Sol', 'Hotel Playa Sol · 家庭套房', 'XT101', 3, 10, 4, '接送机、旅行保险', 2796, 2100, '差別課税（§25 UStG）', '已确认'],
  ['仅酒店', 'Lena Hoffmann', null, '克里特 Elounda 仅酒店', '克里特', 'Elounda Bay Studios', 'Elounda Bay Studios · 标准双人间', null, 14, 19, 2, '', 680, 520, '差別課税（§25 UStG）', '待支付'],
  ['套餐', 'Jonas Weber', 'Sonnenreisen GmbH', '阿尔加维 Last Minute 4 晚', '阿尔加维', 'Praia Verde Hotel', 'Praia Verde Hotel · 标准双人间', 'XT410', 6, 10, 2, '', 898, 700, '差別課税（§25 UStG）', '已支付'],
  ['套餐', 'Sophie Bauer', 'Sonnenreisen GmbH', '马略卡 Cala Blava 豪华 5 晚', '马略卡', 'Cala Blava Resort', 'Cala Blava Resort · 家庭套房', 'XT102', 5, 10, 2, '机场贵宾厅', 2380, 1800, '差別課税（§25 UStG）', '已确认'],
  ['套餐', 'Marco Ricci', 'Alpen Travel Partner', '蒂罗尔徒步周', '蒂罗尔', 'Alpenhof Tirol', 'Alpenhof Tirol · 家庭套房', 'XT305', 2, 8, 4, '向导徒步', 3120, 2400, '差別課税（§25 UStG）', '已确认'],
  ['仅航班', 'Anna Kowalski', null, '特内里费仅航班', '特内里费', null, null, 'XT520', 7, null, 1, '', 219, 170, '标准税率', '已支付'],
  ['套餐', 'Peter de Vries', 'Reiseklub Nord', '克里特 Minoa 7 晚', '克里特', 'Minoa Palace', 'Minoa Palace · 标准双人间', 'XT210', 4, 11, 2, '晚餐升级', 2180, 1650, '差別課税（§25 UStG）', '待支付'],
  ['套餐', 'Jonas Weber', 'Sonnenreisen GmbH', '马略卡 7 晚阳光套餐', '马略卡', 'Hotel Playa Sol', 'Hotel Playa Sol · 标准双人间', 'XT103', 10, 17, 2, '', 1398, 1050, '差別課税（§25 UStG）', '待支付'],
  ['套餐', 'Sophie Bauer', 'Sonnenreisen GmbH', '杜布罗夫尼克城市短假', '杜布罗夫尼克', 'Stari Grad Boutique', 'Stari Grad Boutique · 标准双人间', 'XT611', 9, 12, 2, '', 780, 600, '差別課税（§25 UStG）', '已取消'],
  ['仅酒店', 'Marco Ricci', 'Alpen Travel Partner', null, '特内里费', 'Teide Sunrise', 'Teide Sunrise · 家庭套房', null, 12, 17, 4, '', 890, 690, '差別課税（§25 UStG）', '已确认'],
  ['套餐', 'Lena Hoffmann', null, '特内里费仅航班', '特内里费', 'Teide Sunrise', 'Teide Sunrise · 标准双人间', 'XT520', 7, 12, 2, '', 1490, 1120, '差別課税（§25 UStG）', '已支付'],
  ['仅航班', 'Anna Kowalski', null, null, '马略卡', null, null, 'XT101', 3, null, 2, '行李', 298, 230, '标准税率', '已确认'],
];
set('Booking', 'code', 'status', ['待支付', '已支付', '已确认', '已取消'], bookings.map(([tripType, customer, agent, pkg, destination, hotel, roomType, flight, d, dOut, travelers, extras, totalPrice, cost, vatScheme, status], i) => ({ code: `XT-${String(10001 + i)}`, tripType, customer, agent, package: pkg, destination, hotel, roomType, flight, checkIn: day(d), checkOut: dOut === null ? null : day(dOut), travelers, extras, totalPrice, cost, vatScheme, status, notes: '' })));
const payments = [[0, 2796, 'Stripe', -12, '成功'], [2, 898, 'PayPal', -3, '成功'], [3, 2380, 'Klarna', -9, '成功'], [4, 3120, '银行转账', -15, '成功'], [5, 219, 'Stripe', -2, '成功'], [8, 780, 'PayPal', -20, '已退款'], [9, 890, 'Stripe', -6, '成功'], [10, 1490, 'Klarna', -4, '成功'], [11, 298, 'Stripe', -8, '成功'], [1, 680, 'Stripe', -1, '失败'], [6, 2180, 'PayPal', 0, '待处理']];
set('Payment', 'code', 'status', ['待处理', '成功', '失败', '已退款'], payments.map(([b, amount, method, d, status], i) => ({ code: `PAY-${String(20001 + i)}`, booking: `XT-${String(10001 + b)}`, amount, method, paidAt: status === '待处理' ? null : at(d, 10 + i), reference: `sbx_${method.toLowerCase()}_${String(7000 + i)}`, status })));
const invoices = [[0, 2796, -12, '已支付'], [2, 898, -3, '已支付'], [3, 2380, -9, '已支付'], [4, 3120, -15, '已支付'], [8, 780, -20, '已作废'], [9, 890, -6, '已开具'], [10, 1490, -4, '已支付']];
set('Invoice', 'number', 'status', ['已开具', '已支付', '已作废'], invoices.map(([b, amount, d, status], i) => ({ number: `INV-2026-${String(i + 1).padStart(4, '0')}`, booking: `XT-${String(10001 + b)}`, amount, issuedOn: day(d), vatNote: 'Sonderregelung für Reiseleistungen (§25 UStG)', status })));
const cases = [['XT210 航班变更通知（EU261）', 6, 'Peter de Vries', 'EU261 航班变更', 1, '处理中'], ['改签到 XT103', 7, 'Jonas Weber', '改签', 2, '新建'], ['杜布罗夫尼克退款进度', 8, 'Sophie Bauer', '退款', -1, '已解决'], ['机场关闭协助', 4, 'Marco Ricci', '危机协助', 0, '处理中'], ['发票抬头修改', 0, 'Lena Hoffmann', '其他', 3, '新建']];
set('SupportCase', 'code', 'status', ['新建', '处理中', '已解决'], cases.map(([subject, b, customer, kind, d, status], i) => ({ code: `SC-${String(3001 + i)}`, subject, booking: `XT-${String(10001 + b)}`, customer, kind, slaDueAt: at(d, 18), detail: `${kind}：${subject}。`, status })));
set('ApiStatus', 'name', 'status', ['正常', '降级', '故障'], [{ name: 'DOEL 酒店/航班 API', kind: 'XML', latencyMs: 420, lastCheckedAt: at(0, 8, 5), uptimePct: 99.7, status: '正常' }, { name: 'DeltaPax 套餐 API', kind: 'REST', latencyMs: 1350, lastCheckedAt: at(0, 8, 5), uptimePct: 98.9, status: '降级' }, { name: 'SOAP 出票服务', kind: 'SOAP', latencyMs: 0, lastCheckedAt: at(0, 7, 50), uptimePct: 97.2, status: '故障' }]);
plan.pendingEntityNames = [];
fs.writeFileSync(p, JSON.stringify(plan, null, 2));
console.log('plan written', plan.entities.map(e => e.entity + ':' + e.records.length).join(' '));
