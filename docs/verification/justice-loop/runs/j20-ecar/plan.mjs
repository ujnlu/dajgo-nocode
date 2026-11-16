import fs from 'node:fs';
const p = process.argv[2] || '/tmp/j20/app/generated-app/industry/fixture-plan.json';
const plan = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : { entities: [] };
plan.entities ??= [];
const E = n => { let e = plan.entities.find(x => x.entity === n); if (!e) { e = { entity: n }; plan.entities.push(e); } return e; };
const day = offset => { const d = new Date(Date.UTC(2026, 8, 6)); d.setUTCDate(d.getUTCDate() - offset); return d.toISOString().slice(0, 10); };
const at = (offset, h) => `${day(offset)}T${String(h).padStart(2, '0')}:${String((offset * 7) % 60).padStart(2, '0')}:00.000Z`;
const users = [
  ['Marina Ribeiro', 'marina', 'admin', 'Macaé', 'Piracicaba', at(0, 9), false, '启用'],
  ['Rafael Souza', 'rafael', 'it', 'Macaé', '', at(0, 8), false, '启用'],
  ['Paola Lima', 'paola', 'sales', 'Macaé', '', at(1, 14), true, '启用'],
  ['Marcus Andrade', 'marcus', 'sales', 'Piracicaba', '', at(1, 16), true, '启用'],
  ['Juliana Costa', 'juliana', 'sales', 'Macaé', '', at(3, 11), false, '启用'],
  ['Thiago Nunes', 'thiago', 'sales', 'Piracicaba', '', at(20, 10), false, '停用'],
];
Object.assign(E('User'), { identityField: 'name', stateField: 'status', expectedStates: ['启用', '停用'], mode: 'initial-data',
  records: users.map(([name, login, role, city, extraCities, lastSeenAt, mustChangePassword, status]) => ({ name, login, role, city, extraCities, lastSeenAt, mustChangePassword, status })) });
const suppliers = [
  ['Auto Peças Macaé', 'Macaé', 'Carlos Mendes', '(22) 99812-3344', '12.345.678/0001-90'],
  ['Pneus Norte Fluminense', 'Macaé', 'Ana Beatriz', '(22) 99770-1201', '23.456.789/0001-01'],
  ['Distribuidora Rio Peças', 'Macaé', 'Jorge Tavares', '(22) 98111-5566', '34.567.890/0001-12'],
  ['Lubrificantes Costa Azul', 'Macaé', 'Renata Dias', '(22) 99655-7788', '45.678.901/0001-23'],
  ['Peças Piracicaba Ltda', 'Piracicaba', 'Fernando Rocha', '(19) 99123-4567', '56.789.012/0001-34'],
  ['Pneus Noroeste Paulista', 'Piracicaba', 'Camila Prado', '(19) 98876-5432', '67.890.123/0001-45'],
  ['Elétrica Automotiva Pira', 'Piracicaba', 'Luís Otávio', '(19) 99341-2233', '78.901.234/0001-56'],
  ['Distribuidora Vale do Piracicaba', 'Piracicaba', 'Patrícia Melo', '(19) 99555-6677', '89.012.345/0001-67'],
];
Object.assign(E('Supplier'), { identityField: 'name', stateField: null, expectedStates: [], mode: 'initial-data',
  records: suppliers.map(([name, city, contact, phone, cnpj]) => ({ name, city, contact, phone, cnpj, notes: `${city} 本地供应商，工作日 8:00–18:00 送货。` })) });
const plates = ['RJX2A45', 'KWQ7B19', 'LMN4C88', 'QAZ9D03', 'MCE1E77', 'PIR3F21', 'SAO5G64', 'BRA8H90', 'FGH6J12', 'JKL0K33', 'TYU2L58', 'VBN7M46'];
const vehicles = ['Fiat Strada 2021', 'VW Gol 2019', 'Toyota Corolla 2022', 'Chevrolet Onix 2020', 'Hyundai HB20 2021', 'Renault Kwid 2023', 'Honda Civic 2018', 'Jeep Renegade 2022', 'Ford Ka 2019', 'Nissan Kicks 2021', 'Fiat Argo 2020', 'VW T-Cross 2023'];
const statuses = ['已批准', '已发送', '草稿', '已批准', '已拒绝', '已发送'];
const quotes = [];
for (let i = 0; i < 12; i++) {
  const city = i < 6 ? 'Macaé' : 'Piracicaba';
  const seq = (i % 6) + 1;
  const citySuppliers = suppliers.filter(s => s[1] === city);
  quotes.push({ number: `${city}-${String(seq).padStart(4, '0')}`, city, supplier: citySuppliers[i % citySuppliers.length][0], plate: plates[i], vehicle: vehicles[i], quoteDate: day(28 - i * 2), ownerName: city === 'Macaé' ? (i % 2 ? 'Juliana Costa' : 'Paola Lima') : 'Marcus Andrade', notes: i % 3 === 0 ? '客户要求本周内交付。' : '', status: statuses[i % 6] });
}
Object.assign(E('Quote'), { identityField: 'number', stateField: 'status', expectedStates: ['草稿', '已发送', '已批准', '已拒绝'], mode: 'initial-data', records: quotes });
const parts = [['刹车片（前）', 'FRE', 180, 320], ['刹车盘', 'DSC', 260, 430], ['机油滤清器', 'FIL', 28, 55], ['空气滤清器', 'FAR', 35, 69], ['火花塞（4 支）', 'VEL', 120, 210], ['正时皮带', 'COR', 150, 290], ['减震器（后）', 'AMT', 310, 520], ['水泵', 'BOM', 240, 410], ['轮胎 185/65 R15', 'PNE', 380, 480], ['电瓶 60Ah', 'BAT', 420, 640], ['前大灯总成', 'FAR2', 520, 860], ['离合器套件', 'EMB', 690, 1100]];
const items = [];
quotes.forEach((q, qi) => {
  for (let k = 0; k < 3; k++) {
    const [description, prefix, cost, sale] = parts[(qi * 3 + k) % parts.length];
    const jitter = 1 + ((qi + k) % 5) * 0.03;
    const c = Math.round(cost * jitter * 100) / 100; const sp = Math.round(sale * jitter * 100) / 100;
    items.push({ code: `${prefix}-${String(1000 + qi * 10 + k)}`, description, quote: q.number, plate: q.plate, supplier: q.supplier, city: q.city, quoteDate: q.quoteDate, quantity: k === 2 ? 2 : 1, cost: c, salePrice: sp, freight: Math.round((12 + k * 6) * 100) / 100, tax: Math.round(sp * 0.08 * 100) / 100, status: q.status === '已批准' && k < 2 ? '已采购' : '待采购' });
  }
});
Object.assign(E('QuoteItem'), { identityField: 'code', stateField: 'status', expectedStates: ['待采购', '已采购'], mode: 'initial-data', records: items });
const TARGET = { 轮胎: 20, 其他: 30 }; const money = v => Math.round(v * 100) / 100;
const scenario = (title, category, quantity, cost, fixedCost, taxRatePct, discountPct, suggested = null, approved = null) => {
  const target = TARGET[category]; const fixedShare = fixedCost / quantity; const taxRate = taxRatePct / 100; const discount = discountPct / 100;
  const suggestedPrice = suggested ?? money((cost + fixedShare) / Math.max(0.01, 1 - target / 100 - taxRate));
  const unitPrice = money(suggestedPrice * (1 - discount)); const totalPrice = money(unitPrice * quantity); const tax = unitPrice * taxRate;
  const marginEcar = money((unitPrice - cost - tax - fixedShare) * quantity); const marginPct = Math.round(((unitPrice - cost - tax - fixedShare) / unitPrice) * 1000) / 10;
  const minSuggestedPrice = money((cost + fixedShare) / Math.max(0.01, 1 - target / 100 - taxRate));
  return { title, category, targetMarginPct: target, quantity, cost, fixedCost, taxRatePct, discountPct, minSuggestedPrice, suggestedPrice, approvedPrice: approved ?? unitPrice, unitPrice, totalPrice, marginEcar, marginPct };
};
Object.assign(E('CalculatorScenario'), { identityField: 'title', stateField: null, expectedStates: [], mode: 'initial-data', records: [
  scenario('轮胎 4 条 · Kwid', '轮胎', 4, 380, 60, 20, 0), scenario('刹车套件 · Corolla', '其他', 1, 440, 30, 20, 5), scenario('电瓶 60Ah · Onix', '其他', 1, 420, 0, 20, 0, 900), scenario('轮胎 2 条 · Strada', '轮胎', 2, 410, 40, 20, 3),
] });
Object.assign(E('DailySummary'), { identityField: 'day', stateField: null, expectedStates: [], mode: 'initial-data', records: [
  { day: day(0), summary: '批准 Macaé-0004 报价单；Piracicaba 两单进入采购。', decisions: '轮胎类目目标利润率维持 20%。', deliverables: '批量购买清单（6 项）已发供应商。' },
  { day: day(1), summary: '新增供应商 Elétrica Automotiva Pira；Paola 首次登录并修改密码。', decisions: '供应商按城市过滤在创建报价时生效。', deliverables: '供应商 CSV 导入模板。' },
  { day: day(2), summary: '计算器新增固定成本分摊；Corolla 刹车套件推演更新。', decisions: '折扣基于销售价值而非成本。', deliverables: '计算器推演 2 条。' },
  { day: day(3), summary: 'Macaé-0002 被客户拒绝，重新编辑后再发送。', decisions: '拒绝的报价单可回到草稿。', deliverables: '更新的报价单 PDF。' },
  { day: day(4), summary: '完成本周 Piracicaba 报价盘点。', decisions: '编号按城市独立序列。', deliverables: '周报。' },
] });
plan.pendingEntityNames = [];
fs.writeFileSync(p, JSON.stringify(plan, null, 2));
console.log('plan written', plan.entities.map(e => e.entity + ':' + e.records.length).join(' '));
