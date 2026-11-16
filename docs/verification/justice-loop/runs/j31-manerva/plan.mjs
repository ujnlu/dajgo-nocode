// 夹具审校的回填。三类：
//  1. 自环关系 —— 生成器把 `parentScope` / `dependsOn` 指回记录自己，于是范围树全是根、
//     依赖图没有边，WBS 的汇总和关键路径都算不出东西来。改成真的父子链与真的先后链。
//  2. 七处 `To be provided` 占位，逐字渲染到页面上。
//  3. 生成器点名不产值的几列（`unfillable-fields.json`：MarketItem.visualTags/whatsapp 等）——
//     视觉搜索与 WhatsApp 联系是这道题写死的两条需求，列空着等于功能不存在。
import { readFileSync, writeFileSync } from 'node:fs';

const path = '/tmp/j31/app/generated-app/industry/planning-response.json';
const plan = JSON.parse(readFileSync(path, 'utf8'));
// 审校是**增量**的：只有这一轮变化过的实体会出现在分片里，其余留在 `industry/fixture-plan.json`
// 中不动。所以每一段都要先问「这份分片里有没有这张表」，缺席不是错误。
const of = name => plan.fixtures.entities.find(entity => entity.entity === name);
const pick = (list, index) => list[index % list.length];

// —— 1. 范围树：四个项目各一棵三层树 ——
const SCOPES = [
  ['Substructure', 0], ['Piling', 0], ['Ground slab', 0],
  ['Superstructure', 0], ['Frame — levels 1-4', 3], ['Frame — levels 5-8', 3], ['Roof deck', 3],
  ['Envelope', 0], ['Curtain wall', 7], ['Roofing membrane', 7],
  ['Fit-out', 0], ['MEP first fix', 10],
];
{
  const scopes = of('ScopeNode') ?? { records: [] };
  scopes.records.forEach((record, index) => {
    const [name, parentIndex] = SCOPES[index];
    record.name = name;
    record.code = `SN-${String(index + 1).padStart(4, '0')}`;
    record.project = pick(['P-0001', 'P-0002', 'P-0003', 'P-0004'], Math.floor(index / 3));
    // 顶层节点的 `parentScope` 必须为空 —— 指回自己的那一版让每一行都成了根。
    if (index === parentIndex) delete record.parentScope;
    else record.parentScope = `SN-${String(parentIndex + 1).padStart(4, '0')}`;
    record.level = index === parentIndex ? 1 : 2;
    record.sortOrder = index + 1;
    record.estimatedCost = 0;   // 父节点的数字是子树汇总出来的，不是存下来的
  });
  // 同一个项目 —— 一棵树跨不了项目，父子必须同项目。
  const byCode = new Map(scopes.records.map(record => [record.code, record]));
  for (const record of scopes.records) {
    const parent = byCode.get(record.parentScope);
    if (parent) record.project = parent.project;
  }
}

// —— 2. Sprint：一条真链，前一个做完后一个才开始 ——
{
  const sprints = of('Sprint') ?? { records: [] };
  const NAMES = ['Site mobilisation', 'Piling complete', 'Frame to level 4', 'Frame topped out', 'Envelope watertight', 'Practical completion'];
  sprints.records.forEach((record, index) => {
    record.name = NAMES[index] ?? record.name;
    if (index === 0) delete record.dependsOn;
    else record.dependsOn = NAMES[index - 1];
    // 关键路径是算出来的,不是标出来的 —— 这一列只说「上一次算完是这样」,页面不读它。
    record.onCriticalPath = index <= 4;
    record.milestone = index === 1 || index === 3 || index === 5;
    const start = new Date(Date.UTC(2026, 2, 2 + index * 21));
    const end = new Date(Date.UTC(2026, 2, 2 + index * 21 + (14 + index * 3)));
    record.startDate = start.toISOString().slice(0, 10);
    record.endDate = end.toISOString().slice(0, 10);
    record.project = 'P-0001';
    record.plannedQty = 100 + index * 40;
    record.actualQty = index < 3 ? 100 + index * 40 : Math.round((100 + index * 40) * 0.4);
  });
}

// —— 3. 库与项目库：物料叫物料的名字,不叫人名;差异要真的存在 ——
const MATERIALS = [
  ['Ready-mix concrete C30/37', 'Concrete', 'm³', 118.5],
  ['Reinforcement bar B500B 16mm', 'Steel', 'ton', 940],
  ['Structural steel beam UB 305x165', 'Steel', 'ton', 1385],
  ['Formwork panel 2.4m', 'Formwork', 'pcs', 46.75],
  ['Blockwork 140mm dense', 'Masonry', 'm²', 31.4],
  ['Curtain wall unit 1.5x3.6m', 'Envelope', 'pcs', 1890],
  ['Roofing membrane single-ply', 'Envelope', 'm²', 27.9],
  ['Rigid insulation 100mm', 'Envelope', 'm²', 18.6],
  ['Ductwork galvanised 400mm', 'MEP', 'm', 62.3],
  ['Cable tray 300mm', 'MEP', 'm', 24.15],
  ['Scaffold hire per week', 'Preliminaries', 'lot', 1250],
  ['Mobile crane 50t per day', 'Plant', 'lot', 980],
];
{
  const library = of('LibraryItem') ?? { records: [] };
  library.records.forEach((record, index) => {
    const [name, category, unit, cost] = MATERIALS[index];
    record.code = `LI-${String(index + 1).padStart(4, '0')}`;
    record.name = name;
    record.category = category;
    record.unit = unit;
    record.unitCost = cost;
    record.library = index % 3 === 2 ? 'System library' : 'Organization library';
    record.revision = `r${2 + (index % 3)}`;
  });

  const project = of('ProjectLibraryItem') ?? { records: [] };
  project.records.forEach((record, index) => {
    const [name, , unit, cost] = MATERIALS[index];
    // 快照与「库里现在的价」有出入的那几行,正是差异预览要给人看的。
    const drift = [0, 0.085, 0, -0.042, 0.13, 0, 0, 0.061, -0.03, 0, 0.19, 0][index];
    record.code = `PL-${String(index + 1).padStart(4, '0')}`;
    record.name = name;
    record.unit = unit;
    record.sourceItem = `LI-${String(index + 1).padStart(4, '0')}`;
    record.project = pick(['P-0001', 'P-0002', 'P-0003'], index % 3);
    record.oldCost = Number((cost * (1 - drift)).toFixed(2));
    record.newCost = cost;
    record.markup = [12, 15, 18, 15, 20, 15][index % 6];
    record.syncState = drift === 0 ? 'In sync' : 'Library changed';
    record.importedOn = `2026-0${3 + (index % 4)}-${String(4 + index).padStart(2, '0')}`;
  });
}

// —— 4. 七处占位 ——
const FILL = {
  Organization: { modules: ['BOQ, Quotations, Procurement', 'BOQ, Progress, Invoicing', 'Full suite', 'Marketplace only'] },
  Project: { client: ['Harbourline Developments', 'Northgate Housing Trust', 'Cavendish Retail Group', 'Meridian Health'] },
  Invoice: { counterparty: ['Harbourline Developments', 'Halden Supply', 'Vireo Trading Co.', 'Northgate Housing Trust'] },
  Supplier: {
    email: ['orders@haldensupply.example', 'sales@vireotrading.example', 'hello@brackenaggregates.example', 'contact@lomondsteel.example'],
    city: ['Leeds', 'Rotterdam', 'Gdańsk', 'Marseille'],
  },
  PurchaseOrder: { item: MATERIALS.map(([name]) => name) },
  BoqItem: { scope: SCOPES.map(([name]) => name) },
};
for (const [entityName, fields] of Object.entries(FILL)) {
  const entity = of(entityName);
  if (!entity) continue;
  entity.records.forEach((record, index) => {
    for (const [field, values] of Object.entries(fields)) {
      if (record[field] === undefined || String(record[field]) === 'To be provided') record[field] = pick(values, index);
    }
  });
}

// —— 5. BOQ 挂到范围节点上,并给它一条真正的物料描述 ——
{
  const boq = of('BoqItem') ?? { records: [] };
  boq.records.forEach((record, index) => {
    const [name, , unit, cost] = MATERIALS[index];
    record.scopeNode = `SN-${String((index % 12) + 1).padStart(4, '0')}`;
    record.scope = SCOPES[index % 12][0];
    record.description = name;
    record.unit = unit;
    record.unitCost = cost;
    record.quantityQuoted = [420, 68, 24, 310, 880, 46, 1240, 1580, 210, 340, 18, 12][index];
    record.quantityActual = Math.round(record.quantityQuoted * [1, 0.94, 1.08, 1, 0.97, 1.12, 1, 1, 0.9, 1.05, 1, 1][index]);
    record.markup = [12, 15, 18, 15, 20, 15, 12, 15, 18, 15, 20, 15][index];
    record.locked = index % 4 === 0;
  });
}

// —— 6. 生成器不产值的几列。视觉搜索与 WhatsApp 是写死的需求,列空着等于没有功能 ——
{
  const market = of('MarketItem') ?? { records: [] };
  const LISTING = [
    ['Ready-mix concrete C30/37', 'Concrete', 'm³', 118.5, 'concrete, grey, bulk, pour', '+31 20 555 0142'],
    ['Reinforcement bar B500B 16mm', 'Steel', 'ton', 940, 'steel, bar, ribbed, bundle', '+44 113 555 0198'],
    ['Curtain wall unit 1.5x3.6m', 'Finishes', 'pcs', 1890, 'glass, aluminium, panel, glazing', '+48 58 555 0117'],
    ['Scaffold hire per week', 'Equipment rental', 'lot', 1250, 'steel, tube, frame, temporary', '+33 4 91 555 0166'],
    ['Structural steel beam UB 305x165', 'Steel', 'ton', 1385, 'steel, beam, bundle, ribbed', '+44 113 555 0198'],
    ['Blockwork 140mm dense', 'Concrete', 'm²', 31.4, 'block, grey, stacked, masonry', '+31 20 555 0142'],
    ['Ductwork galvanised 400mm', 'Plumbing', 'm', 62.3, 'duct, metal, round, silver', '+48 58 555 0117'],
    ['Cable tray 300mm', 'Electrical', 'm', 24.15, 'tray, perforated, steel, run', '+44 113 555 0198'],
    ['Rigid insulation 100mm', 'Finishes', 'm²', 18.6, 'board, foam, yellow, stacked', '+33 4 91 555 0166'],
    ['Mobile crane 50t per day', 'Equipment rental', 'lot', 980, 'crane, yellow, boom, site', '+31 20 555 0142'],
  ];
  market.records.forEach((record, index) => {
    if (index >= LISTING.length) throw new Error(`LISTING is shorter than the seeded record count (${index + 1})`);
    const [name, category, unit, price, tags, whatsapp] = LISTING[index];
    record.name = name;
    record.category = category;
    record.unit = unit;
    record.unitPrice = price;
    record.visualTags = tags;
    record.whatsapp = whatsapp;
    record.description = `Listed by the supplier; collection or delivery to site. Priced per ${unit}.`;
  });

  const feed = of('FeedCard') ?? { records: [] };
  const CARDS = [
    ['Quotation Q-0002 is waiting for your approval', 'Contractor', 'Open quotations', '/quotations', 'Unread',
      'The revised quotation for Harbourline came back 8.5% above the BOQ estimate.'],
    ['Delivery recorded against PO-0004', 'Foreman', 'Open deliveries', '/deliveries', 'Unread',
      'Two of the four bundles arrived; the balance is expected on Thursday.'],
    ['Invoice INV-0003 is 14 days overdue', 'Accountant', 'Open invoices', '/invoices', 'Read',
      'Northgate has not settled the second application for payment.'],
    ['Library prices moved on 4 items', 'Project manager', 'Review the diff', '/library-sync', 'Unread',
      'Concrete and scaffold both moved since the project library was imported.'],
  ];
  feed.records.forEach((record, index) => {
    const [title, audience, quickAction, targetRoute, readState, body] = CARDS[index % CARDS.length];
    record.title = title;
    record.audience = audience;
    record.quickAction = quickAction;
    record.targetRoute = targetRoute;
    record.readState = readState;
    record.body = body;
  });

  const contacts = of('Contact') ?? { records: [] };
  const PEOPLE = [
    ['Site manager', '+44 113 555 0201'], ['Commercial manager', '+44 113 555 0202'],
    ['Quantity surveyor', '+31 20 555 0203'], ['Foreman', '+44 113 555 0204'],
    ['Buyer', '+48 58 555 0205'], ['Accounts payable', '+33 4 91 555 0206'],
  ];
  contacts.records.forEach((record, index) => {
    const [title, phone] = PEOPLE[index % PEOPLE.length];
    record.title = title;
    record.phone = phone;
  });

  // 审计：三项差异要真的是同一件事的旧值/新值/差额。
  const audit = of('AuditEntry') ?? { records: [] };
  const TRAIL = [
    ['Quotation approved', 'Q-0002', '128,400.00', '139,310.00', '+10,910.00'],
    ['BOQ quantity revised by VO', 'BI-0005', '880 m²', '944 m²', '+64 m²'],
    ['Purchase order confirmed', 'PO-0004', 'Sent', 'Confirmed', 'status'],
    ['Payment recorded', 'INV-0003', '0.00', '42,000.00', '+42,000.00'],
    ['Library price accepted', 'PL-0011', '1,050.00', '1,250.00', '+200.00'],
    ['Milestone confirmed', 'Frame topped out', '40%', '100%', '+60pp'],
  ];
  audit.records.forEach((record, index) => {
    const [action, subject, oldValue, newValue, difference] = TRAIL[index % TRAIL.length];
    record.action = action;
    record.subject = subject;
    record.oldValue = oldValue;
    record.newValue = newValue;
    record.difference = difference;
    record.actorRole = pick(['pm', 'contractor', 'accountant', 'foreman'], index);
  });
}

writeFileSync(path, JSON.stringify(plan, null, 1));
const placeholders = plan.fixtures.entities.flatMap(entity =>
  entity.records.flatMap(record => Object.entries(record).filter(([, value]) => String(value) === 'To be provided')));
console.log('placeholders left', placeholders.length);
