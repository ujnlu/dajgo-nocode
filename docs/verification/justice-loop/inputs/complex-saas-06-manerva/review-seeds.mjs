// MANERVA — review of 13 shards (en-US product). Relations are positional: Project i → Organization i; BoqItem/Quotation/ChangeOrder/PO/Invoice i → Project i;
// PO i → Supplier i, BoqItem i; Delivery i → PO i; Payment i → Invoice i; Sprint i → Project i; FeedCard i → Project i; ChangeOrder i → BoqItem i.
// Usage: node review-seeds.mjs <root>
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2] ?? '/tmp/r15-manerva/app';
const dir = path.join(root, 'generated-app/industry/fixture-review');
const read = name => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
const write = (name, shard) => fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(shard, null, 2) + '\n');
const plusDays = (from, days) => { const d = new Date(`${from}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const take = (arr, n) => Array.from({ length: n }, (_, i) => arr[i % arr.length]);
const round2 = v => Math.round(v * 100) / 100;

// ---- Organization ×12
const orgs = read('Organization');
const ORGS = [
  ['Al Bina Contracting Co.', 'ABC', 'Projects, BOQ, Quotations, Procurement, Deliveries, Invoices, Payments, Sprints, Marketplace', 'Enterprise', 'Active', '2025-09-01'],
  ['Desert Line Builders', 'DLB', 'Projects, BOQ, Quotations, Procurement, Invoices', 'Professional', 'Active', '2025-10-14'],
  ['Northgate Engineering', 'NGE', 'Projects, BOQ, Sprints', 'Professional', 'Active', '2025-11-02'],
  ['Riyadh Steel Works', 'RSW', 'Marketplace', 'Free', 'Active', '2025-11-20'],
  ['Coastal Villas Ltd', 'CVL', 'Projects, BOQ, Quotations, Invoices, Payments', 'Professional', 'Active', '2025-12-08'],
  ['Hamdan Infrastructure', 'HMI', 'Projects, Procurement, Deliveries, Sprints', 'Enterprise', 'Active', '2026-01-12'],
  ['Green Oasis Landscaping', 'GOL', 'Projects, BOQ', 'Free', 'Suspended', '2026-02-03'],
  ['Falcon MEP Services', 'FMS', 'Projects, BOQ, Procurement, Deliveries', 'Professional', 'Active', '2026-02-25'],
  ['Summit Interiors', 'SMI', 'Projects, Quotations, Invoices', 'Professional', 'Active', '2026-03-17'],
  ['Blue Harbour Marine Works', 'BHM', 'Projects, BOQ, Sprints, Payments', 'Enterprise', 'Active', '2026-04-09'],
  ['Independent Engineer — Yousef Al Amri', 'YAA', 'Projects, BOQ, Quotations', 'Free', 'Active', '2026-05-21'],
  ['Pioneer Precast', 'PPC', 'Marketplace, Procurement', 'Professional', 'Suspended', '2026-06-30'],
];
orgs.records = ORGS.map(([name, code, modules, plan, status, createdOn]) => ({ name, code, modules, plan, status, createdOn }));
write('Organization', orgs);

// ---- Project ×12 (Project i → Organization i)
const projects = read('Project');
const PROJECTS = [
  ['Al Nakheel Residential Tower', 'Al Nakheel Development', 'King Fahd Rd, Riyadh', 8500000, '2026-03-01', '2027-08-31', 'In progress'],
  ['Desert Line Logistics Warehouse', 'Saudi Freight Co.', 'Industrial City 2, Dammam', 3200000, '2026-04-15', '2026-12-20', 'In progress'],
  ['Northgate Office Fit-out', 'Northgate Holdings', 'Olaya District, Riyadh', 1450000, '2026-05-10', '2026-11-30', 'Planning'],
  ['Steel Yard Expansion', 'Riyadh Steel Works', 'Sudair Industrial Zone', 980000, '2026-06-01', '2026-10-15', 'In progress'],
  ['Coastal Villas Phase 2', 'Coastal Villas Ltd', 'Corniche, Jeddah', 6100000, '2026-02-20', '2027-03-31', 'In progress'],
  ['Hamdan Ring Road Culverts', 'Ministry of Transport', 'Ring Road Section 4', 4750000, '2026-01-25', '2026-12-31', 'On hold'],
  ['Green Oasis Park', 'Riyadh Municipality', 'Al Yasmin', 620000, '2026-03-12', '2026-09-30', 'Completed'],
  ['Falcon Hospital MEP Package', 'Falcon Health Group', 'Al Khobar', 2900000, '2026-05-05', '2027-02-28', 'In progress'],
  ['Summit Hotel Interiors', 'Summit Hospitality', 'Madinah Rd, Jeddah', 2100000, '2026-06-18', '2027-01-15', 'Planning'],
  ['Blue Harbour Jetty Repair', 'Port Authority', 'Yanbu Port', 1750000, '2026-04-02', '2026-10-31', 'In progress'],
  ['Al Amri Villa Renovation', 'Private client', 'Al Malqa, Riyadh', 380000, '2026-07-01', '2026-11-15', 'Planning'],
  ['Precast Plant Foundations', 'Pioneer Precast', 'Jubail', 1320000, '2026-02-10', '2026-08-30', 'Completed'],
];
projects.records = PROJECTS.map(([name, client, site, budget, startDate, endDate, status], i) => ({ code: `P-${String(i + 1).padStart(4, '0')}`, name, client, site, budget, startDate, endDate, status }));
write('Project', projects);

// ---- BoqItem ×12 (BoqItem i → Project i)
const boq = read('BoqItem');
const BOQ = [
  ['Substructure', 'C40 reinforced concrete — raft foundation', 'm³', 'System library (SL)', 1850, 1720, 420, 15, true],
  ['Superstructure', 'Structural steel portal frames incl. erection', 'ton', 'Organization library (OL)', 260, 0, 6800, 18, false],
  ['Fit-out', 'Raised access flooring 600×600', 'm²', 'Organization library (OL)', 2400, 0, 145, 20, false],
  ['Civil works', 'Excavation and disposal', 'm³', 'System library (SL)', 5200, 5200, 38, 12, true],
  ['Finishes', 'Porcelain floor tiles 60×60 incl. adhesive', 'm²', 'Organization library (OL)', 3100, 900, 165, 22, true],
  ['Drainage', 'Precast box culvert 2×2 m', 'm', 'System library (SL)', 640, 210, 3900, 15, true],
  ['Landscape', 'Irrigation network incl. controllers', 'lot', 'Manual', 1, 1, 185000, 10, true],
  ['MEP', 'Chilled water piping 200 mm insulated', 'm', 'Organization library (OL)', 1800, 350, 480, 18, true],
  ['Interiors', 'Gypsum ceilings with acoustic panels', 'm²', 'Organization library (OL)', 4200, 0, 210, 25, false],
  ['Marine', 'Sheet piling repair and cathodic protection', 'm', 'Manual', 320, 120, 2650, 15, true],
  ['Renovation', 'Kitchen and bathroom fit-out package', 'lot', 'Manual', 1, 0, 145000, 20, false],
  ['Foundations', 'Precast plant machine foundations', 'm³', 'System library (SL)', 780, 780, 510, 12, true],
];
boq.records = BOQ.map(([scope, description, unit, source, quantityQuoted, quantityActual, unitCost, markup, locked], i) => ({
  code: `BI-${String(i + 1).padStart(4, '0')}`, scope, description, unit, source, quantityQuoted, quantityActual, unitCost, markup, locked,
  ...(i === 1 ? { notes: 'Mill certificates required with every delivery.' } : {}),
}));
write('BoqItem', boq);

// ---- Quotation ×12 (Quotation i → Project i)
const quotes = read('Quotation');
const QSTAT = ['Approved', 'Pending approval', 'Draft', 'Approved', 'Approved', 'Approved', 'Approved', 'Approved', 'Draft', 'Approved', 'Rejected', 'Approved'];
quotes.records = QSTAT.map((status, i) => {
  const [, , , , qty, , cost, markup] = BOQ[i];
  const amount = round2(qty * cost * (1 + markup / 100));
  const issuedOn = plusDays(PROJECTS[i][4], -20);
  const rec = { number: `QT-${String(i + 1).padStart(4, '0')}`, revision: i % 3 + 1, amount, issuedOn, validUntil: plusDays(issuedOn, 45), status };
  if (status === 'Approved') { rec.approvedOn = plusDays(issuedOn, 6); rec.approvalNote = 'Approved by PM; BOQ locked for this revision.'; }
  if (status === 'Rejected') rec.approvalNote = 'Markup above the 15% ceiling agreed with the client; resubmit.';
  return rec;
});
write('Quotation', quotes);

// ---- ChangeOrder ×12 (ChangeOrder i → Project i, BoqItem i)
const vos = read('ChangeOrder');
const VOSTAT = ['Pending approval', 'Approved', 'Rejected', 'Approved', 'Pending approval', 'Approved', 'Approved', 'Pending approval', 'Rejected', 'Approved', 'Pending approval', 'Approved'];
const VOREASON = ['Client added two basement levels', 'Steel tonnage revised after structural review', 'Raised floor scope reduced by tenant', 'Rock encountered during excavation', 'Tile specification upgraded by client', 'Culvert length extended at chainage 4+200', 'Additional irrigation zone for the east lawn', 'Route change around existing services', 'Ceiling height increased in lobby', 'Additional sheet piles after survey', 'Client removed guest bathroom', 'Second machine line added'];
vos.records = VOSTAT.map((status, i) => {
  const qty = BOQ[i][4]; const cost = BOQ[i][6]; const byCost = i % 4 === 3;
  const oldValue = byCost ? cost : qty; const newValue = byCost ? round2(cost * 1.08) : Math.round(qty * (i % 2 ? 0.9 : 1.15));
  return { number: `VO-${String(i + 1).padStart(4, '0')}`, changedField: byCost ? 'Unit cost' : 'Quoted quantity', oldValue, newValue, reason: VOREASON[i], status, raisedOn: plusDays(PROJECTS[i][4], 30 + i) };
});
write('ChangeOrder', vos);

// ---- Supplier ×12 (row 1 = eval.role6 subject)
const suppliers = read('Supplier');
const SUPPLIERS = [
  ['Riyadh Steel Works', 'Steel', 'Omar Al Harbi', '+966 55 210 3301', 'omar@riyadhsteel.sa', 'Riyadh', 'Active', '2025-11-20'],
  ['Saudi Readymix', 'Concrete', 'Faisal Al Qahtani', '+966 55 210 3302', 'faisal@saudireadymix.sa', 'Dammam', 'Active', '2025-12-01'],
  ['Alfanar Electric Trading', 'Electrical', 'Sara Al Dossary', '+966 55 210 3303', 'sara@alfanartrading.sa', 'Riyadh', 'Active', '2026-01-08'],
  ['Gulf Pipes & Fittings', 'Plumbing', 'Khalid Nasser', '+966 55 210 3304', 'khalid@gulfpipes.sa', 'Jubail', 'Active', '2026-01-22'],
  ['Al Jazeera Tiles', 'Finishes', 'Maha Al Otaibi', '+966 55 210 3305', 'maha@aljazeeratiles.sa', 'Jeddah', 'Active', '2026-02-05'],
  ['Zamil Cranes Rental', 'Equipment rental', 'Yasser Zamil', '+966 55 210 3306', 'yasser@zamilcranes.sa', 'Dammam', 'Active', '2026-02-19'],
  ['Desert Green Nurseries', 'Finishes', 'Noura Al Saud', '+966 55 210 3307', 'noura@desertgreen.sa', 'Riyadh', 'Active', '2026-03-03'],
  ['Cool Air HVAC Supplies', 'Plumbing', 'Tariq Hussain', '+966 55 210 3308', 'tariq@coolairhvac.sa', 'Al Khobar', 'Active', '2026-03-17'],
  ['Gypsum Board Arabia', 'Finishes', 'Lina Farouk', '+966 55 210 3309', 'lina@gypsumarabia.sa', 'Jeddah', 'Active', '2026-04-01'],
  ['Marine Steel Solutions', 'Steel', 'Hassan Al Amoudi', '+966 55 210 3310', 'hassan@marinesteel.sa', 'Yanbu', 'Active', '2026-04-15'],
  ['Home Fit Kitchens', 'Finishes', 'Reem Al Ghamdi', '+966 55 210 3311', 'reem@homefit.sa', 'Riyadh', 'Deactivated', '2026-04-29'],
  ['Pioneer Precast', 'Concrete', 'Adel Mansour', '+966 55 210 3312', 'adel@pioneerprecast.sa', 'Jubail', 'Active', '2026-05-13'],
];
suppliers.records = SUPPLIERS.map(([name, category, contactName, phone, email, city, status, joinedOn], i) => ({ name, category, contactName, phone, email, password: `Sup#${2051 + i}`, role: 'supplier', city, status, joinedOn }));
write('Supplier', suppliers);

// ---- MarketItem (n from shard; item i → Supplier i)
const items = read('MarketItem');
const ITEMS = [
  ['Rebar B500B 16 mm', 'Steel', 'ton', 2950, 'Deformed reinforcing bar, 12 m lengths, mill certificate included.'],
  ['C40 Ready-mix concrete', 'Concrete', 'm³', 265, 'Pumpable mix, 28-day strength 40 MPa, delivered within 60 km.'],
  ['LV switchgear panel 400 A', 'Electrical', 'pcs', 18500, 'Form 2 panel with MCCBs, factory tested.'],
  ['HDPE pipe DN200 PN16', 'Plumbing', 'm', 96, 'Butt-fusion joints, 12 m sticks.'],
  ['Porcelain tile 60×60 matte', 'Finishes', 'm²', 88, 'Rectified edges, grade AA.'],
  ['Mobile crane 50 t (daily)', 'Equipment rental', 'lot', 4200, 'Operator and rigger included.'],
  ['Date palm 4 m', 'Finishes', 'pcs', 1350, 'Field-grown, root ball wrapped.'],
  ['Pre-insulated chilled water pipe 200 mm', 'Plumbing', 'm', 410, 'PUR insulation, HDPE jacket.'],
  ['Gypsum board 12.5 mm fire-rated', 'Finishes', 'm²', 24, '1200×2400 sheets.'],
  ['Sheet pile AZ 26', 'Steel', 'm', 1850, 'Hot-rolled Z sections, 12 m.'],
  ['Kitchen cabinet set (MDF)', 'Finishes', 'lot', 24000, 'Modular, soft-close hardware.'],
  ['Precast box culvert 2×2 m', 'Concrete', 'm', 3600, 'Reinforced, with joint sealant.'],
];
const PHOTOS = items.records.map(r => r.photo).filter(Boolean);
items.records = take(ITEMS, items.records.length).map(([name, category, unit, unitPrice, description], i) => ({ name, category, unit, unitPrice, description, available: i !== 5, listedOn: plusDays('2026-06-01', i * 9), ...(PHOTOS[i] ? { photo: PHOTOS[i] } : {}) }));
write('MarketItem', items);

// ---- PurchaseOrder ×12 (PO i → Project i, Supplier i, BoqItem i)
const pos = read('PurchaseOrder');
const POSTAT = ['Confirmed', 'Partially delivered', 'Sent', 'Closed', 'Partially delivered', 'Confirmed', 'Closed', 'Confirmed', 'Sent', 'Partially delivered', 'Cancelled', 'Closed'];
const POITEM = ['Rebar B500B 16 mm', 'Structural steel sections', 'Raised access floor panels', 'Excavator hire (monthly)', 'Porcelain tile 60×60', 'Precast box culvert 2×2 m', 'Irrigation controllers', 'Pre-insulated CHW pipe 200 mm', 'Gypsum board 12.5 mm FR', 'Sheet pile AZ 26', 'Kitchen cabinet set', 'C40 ready-mix'];
const POQTY = [120, 60, 800, 3, 1200, 200, 12, 600, 1500, 120, 1, 400];
const POPRICE = [2950, 6800, 145, 38000, 88, 3600, 5200, 410, 24, 1850, 24000, 265];
pos.records = POSTAT.map((status, i) => ({ number: `PO-${String(i + 1).padStart(4, '0')}`, item: POITEM[i], quantity: POQTY[i], unitPrice: POPRICE[i], status, orderedOn: plusDays(PROJECTS[i][4], 15), expectedOn: plusDays(PROJECTS[i][4], 45) }));
write('PurchaseOrder', pos);

// ---- Delivery (n from shard; Delivery i → PO i)
const dels = read('Delivery');
const DPHOTOS = dels.records.map(r => r.photo).filter(Boolean);
const DELIV = [[40, 'Amelia Ross'], [20, 'Sultan Al Harbi'], [800, 'Musa Ibrahim'], [3, 'Fahad Al Zahrani'], [400, 'Nabil Karim'], [200, 'Rashid Ali'], [12, 'Omar Sheikh'], [150, 'Ahmed Saleh'], [0, ''], [50, 'Ali Hamdan'], [0, ''], [400, 'Adel Mansour']];
dels.records = dels.records.map((_, i) => { const [quantity, receivedBy] = DELIV[i % DELIV.length]; return { number: `DN-${String(i + 1).padStart(4, '0')}`, quantity: quantity || 10, deliveredOn: plusDays(PROJECTS[i % 12][4], 40 + i), receivedBy: receivedBy || 'Site store keeper', notes: 'Checked against PO; quantities counted on site.', ...(DPHOTOS[i] ? { photo: DPHOTOS[i] } : {}) }; });
write('Delivery', dels);

// ---- Invoice ×12 (Invoice i → Project i)
const invs = read('Invoice');
const INVSTAT = ['Partially paid', 'Paid in full', 'Unpaid', 'Paid in full', 'Unpaid', 'Partially paid', 'Paid in full', 'Unpaid', 'Unpaid', 'Partially paid', 'Void', 'Paid in full'];
const INVKIND = ['Supplier → Contractor', 'Contractor → Client', 'Supplier → Contractor', 'Contractor → Client', 'Subcontractor → Contractor', 'Supplier → Contractor', 'Contractor → Client', 'Supplier → Contractor', 'Contractor → Client', 'Supplier → Contractor', 'Subcontractor → Contractor', 'Contractor → Client'];
invs.records = INVSTAT.map((status, i) => { const amount = round2(POQTY[i] * POPRICE[i]); const issuedOn = plusDays(PROJECTS[i][4], 50 + i); const counterparty = INVKIND[i].startsWith('Supplier') ? SUPPLIERS[i][0] : INVKIND[i].startsWith('Contractor') ? PROJECTS[i][1] : `${['Al Salam', 'Nour', 'Tamkeen'][i % 3]} Subcontracting`; return { number: `INV-${String(i + 1).padStart(4, '0')}`, kind: INVKIND[i], counterparty, amount, issuedOn, dueDate: plusDays(issuedOn, 30), status }; });
write('Invoice', invs);

// ---- Payment (n from shard; Payment i → Invoice i): partial for i=0, full for i=1, full for i=2 → adjust status coherence above (INV-0003 is Unpaid → make payment tiny? keep as partial)
const pays = read('Payment');
pays.records = pays.records.map((_, i) => { const amount = round2(POQTY[i] * POPRICE[i]); const st = INVSTAT[i]; const paid = st === 'Paid in full' ? amount : st === 'Void' ? round2(amount * 0.1) : st === 'Unpaid' ? round2(amount * 0.25) : round2(amount * 0.4); return { receipt: `RC-${String(i + 1).padStart(4, '0')}`, amount: paid, paidOn: plusDays(PROJECTS[i][4], 70 + i), method: st === 'Unpaid' ? 'Cheque' : ['Bank transfer', 'Cheque', 'Bank transfer'][i % 3], reference: st === 'Void' ? 'REFUNDED — invoice voided' : st === 'Unpaid' ? 'Post-dated cheque, not yet cleared' : `TRX-2026${String(8100 + i * 37)}`, evidence: `bank-advice-${String(i + 1).padStart(3, '0')}.pdf` }; });
write('Payment', pays);
// invoices with a payment but status Unpaid → make them Partially paid for coherence
// Unpaid invoices keep their state: the payment row against them is an uncleared post-dated cheque.

// ---- Sprint (n from shard; Sprint i → Project i)
const sprints = read('Sprint');
const SPR = [['Sprint 1 — Raft foundation pour', 1850, 1720, true, 'In progress'], ['Sprint 1 — Steel erection zone A', 260, 0, false, 'Planned'], ['Sprint 1 — Raised floor level 1', 2400, 0, false, 'Planned'], ['Sprint 2 — Bulk excavation', 5200, 5200, true, 'Completed'], ['Sprint 3 — Tiling villas 1–6', 3100, 900, false, 'In progress'], ['Sprint 2 — Culverts CH 4+000–4+640', 640, 210, true, 'In progress']];
sprints.records = sprints.records.map((_, i) => { const [name, plannedQty, actualQty, milestone, status] = SPR[i % SPR.length]; return { name, startDate: plusDays(PROJECTS[i % 12][4], 10), endDate: plusDays(PROJECTS[i % 12][4], 70), plannedQty, actualQty, milestone, status }; });
write('Sprint', sprints);

// ---- FeedCard (n from shard; FeedCard i → Project i)
const cards = read('FeedCard');
const CARDS = [['Quotation QT-0002 rev 2 pending approval: 3,326,400', 'Project manager', 'Approving locks the project BOQ.', 'Unread'], ['Delivery DN-0002 recorded: 20 ton (PO-0002)', 'Accountant', 'Received by Sultan Al Harbi; use it to reconcile the supplier invoice.', 'Unread'], ['Invoice INV-0004 paid in full', 'Contractor', 'Receipt RC-0004 issued; project P-0004 fully settled.', 'Handled'], ['Sprint 2 — Bulk excavation confirmed as milestone', 'Foreman', 'Record actual quantities for Sprint 3 before Thursday.', 'Unread']];
cards.records = cards.records.map((_, i) => { const [title, audience, body, status] = CARDS[i % CARDS.length]; return { title, audience, body, postedAt: `2026-09-0${1 + i}T08:${String(10 + i * 7).padStart(2, '0')}:00.000Z`, status }; });
write('FeedCard', cards);
console.log('reviewed shards written');
