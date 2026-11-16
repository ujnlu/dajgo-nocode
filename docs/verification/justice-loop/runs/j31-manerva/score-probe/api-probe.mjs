import { signIn, q, m } from './trpc.mjs';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
const out = { steps: [], created: [] };
const log = (name, detail) => { out.steps.push({ name, ...detail }); console.log(`- ${name}: ${JSON.stringify(detail).slice(0, 420)}`); };
const tok = {};
for (const [n, id] of [[1,'contractor'],[2,'foreman'],[3,'accountant'],[4,'pm'],[5,'admin'],[6,'supplier']]) {
  const r = await signIn(`eval.role${n}@example.test`);
  tok[id] = r.token; log(`signIn role${n}`, { role: r.role, status: r.status, error: r.error });
}
const ver = async (entity, id, token) => (await q('get', { entity, id }, token)).data?.version;
const track = (entity, id) => { if (id) out.created.push({ entity, id }); return id; };
const create = async (entity, data, token) => { const r = await m('create', { entity, data }, token); if (r.data?.id) track(entity, r.data.id); return r; };
const update = async (entity, id, data, token) => { const v = await ver(entity, id, token); return m('update', { entity, id, data, expectedVersion: v ?? 1 }, token); };
const transition = async (entity, id, to, token) => { const v = await ver(entity, id, token); return m('transition', { entity, id, to, expectedVersion: v ?? 1, idempotencyKey: randomUUID() }, token); };
const get = async (entity, id, token) => (await q('get', { entity, id }, token)).data;
const brief = (r, keys) => r.error ? { error: r.error, code: r.code, status: r.status } : Object.fromEntries((keys ?? Object.keys(r.data ?? {})).map(k => [k, r.data?.[k]]));
const sm = JSON.parse(fs.readFileSync('/tmp/j31/contract.json','utf8')); const machines = (sm.contract ?? sm).stateMachines;
log('stateMachine Quotation', { transitions: machines.find(x => x.entity === 'Quotation')?.transitions });
log('stateMachine PurchaseOrder', { transitions: machines.find(x => x.entity === 'PurchaseOrder')?.transitions });
log('stateMachine Sprint', { transitions: machines.find(x => x.entity === 'Sprint')?.transitions });
try {
  // B. project code generation (contractor)
  const base = { organization: 'initial-organization-1', client: 'J31Q client', budget: 5000, startDate: '2026-09-07', endDate: '2026-12-31', site: 'J31Q probe site' };
  const pA = await create('Project', { ...base, name: 'J31Q Probe Project A' }, tok.contractor); log('D1.1 create project A (no code)', brief(pA, ['id','code','name','status']));
  const pB = await create('Project', { ...base, name: 'J31Q Probe Project B' }, tok.contractor); log('D1.1 create project B (no code)', brief(pB, ['id','code']));
  const pBad = await create('Project', { ...base, name: 'J31Q bad code', code: 'ABCD' }, tok.contractor); log('D1.1/D5.2 create project code=ABCD', brief(pBad, ['id','code']));
  const pDup = await create('Project', { ...base, name: 'J31Q dup code', code: pA.data?.code }, tok.contractor); log('D1.1 create project duplicate code', brief(pDup, ['id','code']));
  const p5 = await create('Project', { ...base, name: 'J31Q five digits', code: '12345' }, tok.contractor); log('D1.1 create project code=12345', brief(p5, ['id','code']));
  const A = pA.data?.id;
  // tenant / role scoping
  const orgsC = await q('list', { entity: 'Organization' }, tok.contractor); log('D1.16 contractor lists organizations', { count: orgsC.data?.length, error: orgsC.error, names: orgsC.data?.slice(0,3).map(o => o.name) });
  const projC = await q('list', { entity: 'Project' }, tok.contractor); log('D1.16 contractor lists projects (all orgs?)', { count: projC.data?.length, orgs: [...new Set((projC.data ?? []).map(p => p.organization))].length });
  const projS = await q('list', { entity: 'Project' }, tok.supplier); log('D1.17 supplier lists projects (readFields)', { count: projS.data?.length, keys: Object.keys(projS.data?.[0] ?? {}).filter(k => !k.startsWith('_')) });
  const poS = await q('list', { entity: 'PurchaseOrder' }, tok.supplier); log('D1.17 supplier lists POs (own only?)', { count: poS.data?.length, suppliers: [...new Set((poS.data ?? []).map(p => p.supplier))] });
  const invS = await q('list', { entity: 'Invoice' }, tok.supplier); log('D1.17 supplier lists invoices', brief(invS));
  const invF = await create('Invoice', { project: A, kind: 'Supplier → Contractor', counterparty: 'x', amount: 10, issuedOn: '2026-09-07', dueDate: '2026-10-07' }, tok.foreman); log('D1.17 foreman creates invoice', brief(invF, ['id']));
  const boqAcc = await update('BoqItem', 'initial-boqitem-2', { notes: 'J31Q' }, tok.accountant); log('D1.17 accountant updates BOQ item', brief(boqAcc, ['id']));
  // BOQ item (contractor)
  const bi = await create('BoqItem', { code: 'J31Q-BI-1', project: A, scope: 'Probe scope', description: 'Probe line', unit: 'pcs', source: 'Manual', quantityQuoted: 10, unitCost: 100, markup: 10, notes: 'probe notes' }, tok.contractor);
  log('D1.3 create BOQ item (formulas)', brief(bi, ['id','code','quantityQuoted','unitCost','markup','unitPrice','totalCost','totalPrice','locked']));
  const BI = bi.data?.id;
  const foreQ = await update('BoqItem', BI, { quantityQuoted: 11 }, tok.foreman); log('D1.17 foreman edits quantityQuoted (not in updateFields)', brief(foreQ, ['id','quantityQuoted']));
  const foreA = await update('BoqItem', BI, { quantityActual: 3 }, tok.foreman); log('D1.17 foreman edits quantityActual (allowed field)', brief(foreA, ['id','quantityActual']));
  // Quotation single approval + lock
  const q1 = await create('Quotation', { project: A, revision: 1, amount: 1100, validUntil: '2026-12-31', issuedOn: '2026-09-07' }, tok.contractor); log('D1.6 create quotation Q1', brief(q1, ['id','number','status','_transitions']));
  const Q1 = q1.data?.id;
  const q1p = await transition('Quotation', Q1, 'Pending approval', tok.contractor); log('D1.6 contractor submits Q1', brief(q1p, ['status']));
  const q1c = await transition('Quotation', Q1, 'Approved', tok.contractor); log('D1.17 contractor tries to approve Q1', brief(q1c, ['status']));
  const q1u = await update('Quotation', Q1, { status: 'Approved' }, tok.contractor); log('D1.17 contractor approves via plain update', brief(q1u, ['status']));
  const q1a = await transition('Quotation', Q1, 'Approved', tok.pm); log('D1.6 pm approves Q1', brief(q1a, ['status','approvedOn']));
  const biAfter = await get('BoqItem', BI, tok.contractor); log('D1.7 BOQ item locked after approval?', { locked: biAfter?.locked });
  const q2 = await create('Quotation', { project: A, revision: 2, amount: 1200, validUntil: '2026-12-31', issuedOn: '2026-09-07' }, tok.contractor);
  const Q2 = q2.data?.id; await transition('Quotation', Q2, 'Pending approval', tok.contractor);
  const q2a = await transition('Quotation', Q2, 'Approved', tok.pm); log('D1.6 pm approves second quotation Q2 (expect conflict)', brief(q2a, ['status']));
  log('D1.6 Q2 status after attempt', { status: (await get('Quotation', Q2, tok.pm))?.status });
  const q2u = await update('Quotation', Q2, { status: 'Approved' }, tok.pm); log('D1.6 pm approves Q2 via plain update (expect conflict)', brief(q2u, ['status']));
  log('D1.6 Q2 status after update attempt', { status: (await get('Quotation', Q2, tok.pm))?.status });
  // locked BOQ edits
  const lockQ = await update('BoqItem', BI, { quantityQuoted: 12 }, tok.contractor); log('D1.7 contractor edits quantityQuoted on locked row', brief(lockQ, ['quantityQuoted']));
  const lockC = await update('BoqItem', BI, { unitCost: 90 }, tok.contractor); log('D1.7 contractor edits unitCost on locked row', brief(lockC, ['unitCost']));
  const lockA = await update('BoqItem', BI, { quantityActual: 4 }, tok.contractor); log('D1.7 contractor edits quantityActual on locked row', brief(lockA, ['quantityActual']));
  const unlock = await update('BoqItem', BI, { locked: false }, tok.contractor); log('D1.7/D6.1 contractor unlocks by editing locked=false', brief(unlock, ['locked']));
  if (!unlock.error) { const e = await update('BoqItem', BI, { quantityQuoted: 13 }, tok.contractor); log('D6.1 manual quantityQuoted edit after unlock', brief(e, ['quantityQuoted'])); await update('BoqItem', BI, { quantityQuoted: 10, locked: true }, tok.contractor); }
  const unlocked = await update('BoqItem', 'initial-boqitem-2', { quantityQuoted: 68 }, tok.contractor); log('D6.1 manual edit of quantityQuoted on an unlocked seeded row (same value)', brief(unlocked, ['quantityQuoted','locked']));
  // change order timing
  const vo = await create('ChangeOrder', { project: A, boqItem: BI, changedField: 'Quoted quantity', oldValue: 10, newValue: 14, reason: 'J31Q probe', raisedOn: '2026-09-07' }, tok.contractor);
  log('D1.8 create VO (pending)', brief(vo, ['id','number','oldValue','newValue','difference','status']));
  log('D1.8 BOQ quantityQuoted right after VO creation (before approval)', { quantityQuoted: (await get('BoqItem', BI, tok.contractor))?.quantityQuoted });
  const VO = vo.data?.id;
  const voR = await transition('ChangeOrder', VO, 'Rejected', tok.pm); log('D1.8 pm rejects VO', brief(voR, ['status']));
  log('D1.8 BOQ quantityQuoted after VO rejected', { quantityQuoted: (await get('BoqItem', BI, tok.contractor))?.quantityQuoted });
  const vo2 = await create('ChangeOrder', { project: A, boqItem: BI, changedField: 'Unit cost', newValue: 120, reason: 'J31Q probe 2', raisedOn: '2026-09-07' }, tok.contractor);
  log('D1.8 create VO2 without oldValue (rule fills?)', brief(vo2, ['id','oldValue','newValue','difference','status']));
  const vo2a = await transition('ChangeOrder', vo2.data?.id, 'Approved', tok.pm); log('D1.8 pm approves VO2', brief(vo2a, ['status']));
  log('D1.8 BOQ after VO2 approval', brief({ data: await get('BoqItem', BI, tok.contractor) }, ['quantityQuoted','unitCost','locked']));
  // PO lifecycle
  const cardsBefore = (await q('list', { entity: 'FeedCard' }, tok.admin)).data?.length;
  const po = await create('PurchaseOrder', { project: A, supplier: 'initial-supplier-1', boqItem: BI, item: 'Probe item', quantity: 10, unitPrice: 50, orderedOn: '2026-09-07', expectedOn: '2026-09-20' }, tok.contractor);
  log('D1.9 create PO', brief(po, ['id','number','status','total','_transitions']));
  const PO = po.data?.id;
  const cardsAfter = (await q('list', { entity: 'FeedCard' }, tok.admin)).data; log('D1.13 workflow feed card after PO create', { before: cardsBefore, after: cardsAfter?.length, newest: cardsAfter?.filter(c => /PO-/.test(c.title)).slice(-1).map(c => ({ title: c.title, audience: c.audience, targetRoute: c.targetRoute, readState: c.readState })) });
  for (const c of cardsAfter ?? []) if (!c.id.startsWith('initial-')) track('FeedCard', c.id);
  const poSup = await transition('PurchaseOrder', PO, 'Confirmed', tok.supplier); log('D1.9 supplier confirms PO', brief(poSup, ['status','_transitions']));
  const poBack = await transition('PurchaseOrder', PO, 'Sent', tok.contractor); log('D1.9 transition back to Sent (expect refusal)', brief(poBack, ['status']));
  const poBackU = await update('PurchaseOrder', PO, { status: 'Sent' }, tok.contractor); log('D1.9 update status back to Sent (expect refusal)', brief(poBackU, ['status']));
  const poBackA = await update('PurchaseOrder', PO, { status: 'Sent' }, tok.admin); log('D1.9 admin update status back to Sent', brief(poBackA, ['status']));
  log('D1.9 PO status now', { status: (await get('PurchaseOrder', PO, tok.contractor))?.status });
  // deliveries (foreman)
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const d1 = await create('Delivery', { purchaseOrder: PO, quantity: 4, deliveredOn: '2026-09-07', receivedBy: 'J31Q foreman', notes: 'first drop', photo: png }, tok.foreman);
  log('D1.10 foreman delivery 1 (with data-url photo)', brief(d1, ['id','number','quantity','project','receivedBy','photo']));
  const d1b = d1.error ? await create('Delivery', { purchaseOrder: PO, quantity: 4, deliveredOn: '2026-09-07', receivedBy: 'J31Q foreman', notes: 'first drop' }, tok.foreman) : d1;
  if (d1.error) log('D1.10 foreman delivery 1 retry without photo', brief(d1b, ['id','number','quantity','project']));
  const d2 = await create('Delivery', { purchaseOrder: PO, quantity: 3, deliveredOn: '2026-09-07', receivedBy: 'J31Q foreman', notes: 'second drop' }, tok.foreman); log('D1.10 foreman delivery 2', brief(d2, ['id','number','quantity']));
  log('D1.10 PO after two deliveries', brief({ data: await get('PurchaseOrder', PO, tok.contractor) }, ['deliveredQty','remainingQty','status']));
  const d3 = await create('Delivery', { purchaseOrder: PO, quantity: 10, deliveredOn: '2026-09-07', receivedBy: 'J31Q foreman', notes: 'over-delivery' }, tok.foreman); log('D1.10 over-delivery (10 > remaining 3)', brief(d3, ['id','quantity']));
  const dget = await get('Delivery', d1b.data?.id, tok.foreman); log('D4.2 delivery readback', { quantity: dget?.quantity, deliveredOn: dget?.deliveredOn, notes: dget?.notes, receivedBy: dget?.receivedBy, photo: typeof dget?.photo === 'string' ? dget.photo.slice(0, 30) : dget?.photo, purchaseOrder: dget?.purchaseOrder });
  const hist = await q('history', { entity: 'Delivery', id: d1b.data?.id }, tok.admin); log('D1.10/D3.2 delivery history (creator recorded?)', { error: hist.error, sample: JSON.stringify(hist.data).slice(0, 300) });
  const dDel = await m('remove', { entity: 'Delivery', id: d2.data?.id, expectedVersion: await ver('Delivery', d2.data?.id, tok.foreman) }, tok.foreman); log('D1.17 foreman deletes delivery (no delete verb)', brief(dDel, ['id']));
  // invoices/payments
  const inv = await create('Invoice', { project: A, kind: 'Supplier → Contractor', counterparty: 'Halden Supply', amount: 1000, issuedOn: '2026-09-07', dueDate: '2026-10-07' }, tok.accountant); log('D1.11 accountant creates invoice', brief(inv, ['id','number','status','paidAmount','balance']));
  const INV = inv.data?.id;
  const pOver = await create('Payment', { invoice: INV, amount: 1200, paidOn: '2026-09-07', method: 'Bank transfer', reference: 'J31Q over' }, tok.accountant); log('D4.1 overpayment 1200 on 1000 invoice', brief(pOver, ['id']));
  const pOk = await create('Payment', { invoice: INV, amount: 400, paidOn: '2026-09-07', method: 'Bank transfer', reference: 'J31Q part' }, tok.accountant); log('D1.11 payment 400', brief(pOk, ['id','receipt','amount']));
  log('D1.11 invoice after payment', brief({ data: await get('Invoice', INV, tok.accountant) }, ['paidAmount','balance','status','_transitions']));
  const pOver2 = await create('Payment', { invoice: INV, amount: 700, paidOn: '2026-09-07', method: 'Cash' }, tok.accountant); log('D4.1 second payment 700 (400+700>1000)', brief(pOver2, ['id']));
  const pZero = await create('Payment', { invoice: INV, amount: 0, paidOn: '2026-09-07', method: 'Cash' }, tok.accountant); log('D5.2 payment amount 0', brief(pZero, ['id']));
  const PAY = pOk.data?.id;
  const payUpdAcc = await update('Payment', PAY, { amount: 401 }, tok.accountant); log('D4.4 accountant edits payment amount', brief(payUpdAcc, ['amount']));
  const payDelAcc = await m('remove', { entity: 'Payment', id: PAY, expectedVersion: await ver('Payment', PAY, tok.accountant) }, tok.accountant); log('D4.4 accountant deletes payment', brief(payDelAcc, ['id']));
  const payUpdAdm = await update('Payment', PAY, { amount: 401 }, tok.admin); log('D4.4 admin edits payment amount', brief(payUpdAdm, ['amount']));
  const payGet = await get('Payment', PAY, tok.admin); log('D4.4 payment amount now', { amount: payGet?.amount, _canUpdate: payGet?._canUpdate, _canDelete: payGet?._canDelete });
  // Sprint slider (derived percentComplete)
  const sp = await get('Sprint', 'initial-sprint-4', tok.pm); log('D1.12 sprint-4 before', { plannedQty: sp?.plannedQty, actualQty: sp?.actualQty, percentComplete: sp?.percentComplete, confirmedBy: sp?.confirmedBy, version: sp?.version });
  const spU = await update('Sprint', 'initial-sprint-4', { percentComplete: 55 }, tok.pm); log('D1.12/D2.8 pm writes percentComplete=55 (slider Save)', brief(spU, ['percentComplete','actualQty']));
  const sp2 = await get('Sprint', 'initial-sprint-4', tok.pm); log('D1.12 sprint-4 after slider write', { actualQty: sp2?.actualQty, percentComplete: sp2?.percentComplete });
  const spM = await update('Sprint', 'initial-sprint-4', { confirmedBy: 'pm', percentComplete: 100 }, tok.pm); log('D1.12 confirm milestone write', brief(spM, ['confirmedBy','percentComplete']));
  const sp3 = await get('Sprint', 'initial-sprint-4', tok.pm); log('D1.12 sprint-4 after milestone confirm', { actualQty: sp3?.actualQty, percentComplete: sp3?.percentComplete, confirmedBy: sp3?.confirmedBy });
  if (sp3?.confirmedBy) { await update('Sprint', 'initial-sprint-4', { confirmedBy: '' , actualQty: 88 }, tok.pm); }
  const spF = await update('Sprint', 'initial-sprint-4', { actualQty: 121 }, tok.foreman); log('D1.12 foreman writes actualQty (allowed field)', brief(spF, ['actualQty','percentComplete']));
  await update('Sprint', 'initial-sprint-4', { actualQty: 88 }, tok.foreman);
  log('D1.12 sprint-4 restored', brief({ data: await get('Sprint', 'initial-sprint-4', tok.pm) }, ['actualQty','percentComplete','confirmedBy']));
  // feed card permissions
  const fcPm = await update('FeedCard', 'initial-feedcard-4', { readState: 'Read' }, tok.pm); log('D1.13 pm marks own-audience card read', brief(fcPm, ['readState']));
  await update('FeedCard', 'initial-feedcard-4', { readState: 'Unread' }, tok.pm);
  const fcC = await update('FeedCard', 'initial-feedcard-4', { readState: 'Read' }, tok.contractor); log('D1.13 contractor marks PM card (row scope, expect refusal)', brief(fcC, ['readState']));
  const fcList = await q('list', { entity: 'FeedCard' }, tok.accountant); log('D1.13 accountant sees only own-audience cards', { count: fcList.data?.length, audiences: [...new Set((fcList.data ?? []).map(c => c.audience))] });
  // invalid inputs
  const badQ = await create('BoqItem', { code: 'J31Q-BI-neg', project: A, scope: 's', description: 'd', unit: 'pcs', source: 'Manual', quantityQuoted: -5, unitCost: 1, markup: 0 }, tok.contractor); log('D5.2 BOQ quantityQuoted=-5', brief(badQ, ['id']));
  const badT = await create('BoqItem', { code: 'J31Q-BI-str', project: A, scope: 's', description: 'd', unit: 'pcs', source: 'Manual', quantityQuoted: 'abc', unitCost: 1, markup: 0 }, tok.contractor); log('D5.2 BOQ quantityQuoted="abc"', brief(badT, ['id','quantityQuoted']));
  const badU = await create('BoqItem', { code: 'J31Q-BI-unit', project: A, scope: 's', description: 'd', unit: 'furlong', source: 'Manual', quantityQuoted: 1, unitCost: 1, markup: 0 }, tok.contractor); log('D5.2 BOQ unit outside option set', brief(badU, ['id','unit']));
  const badPO = await create('PurchaseOrder', { project: A, supplier: 'initial-supplier-1', item: 'x', quantity: 0, unitPrice: 1, orderedOn: '2026-09-07', expectedOn: '2026-09-20' }, tok.contractor); log('D5.2 PO quantity=0', brief(badPO, ['id']));
  const badS = await create('Quotation', { project: A, revision: 3, amount: 5, validUntil: '2026-12-31', issuedOn: '2026-09-07', status: 'Bogus' }, tok.contractor); log('D5.2 quotation with unknown status', brief(badS, ['id','status']));
  const xss = await create('Project', { ...base, name: 'J31Q <img src=x onerror=alert(1)> \'--; DROP TABLE manus_records;' }, tok.contractor); log('D5.2 project name with html/sql payload (stored as text?)', brief(xss, ['id','name','code']));
  const badRel = await create('Delivery', { purchaseOrder: 'no-such-po', quantity: 1, deliveredOn: '2026-09-07', receivedBy: 'x' }, tok.foreman); log('D5.2 delivery pointing to a non-existent PO', brief(badRel, ['id']));
  // contact soft delete
  const ct = await create('Contact', { code: 'J31Q-C1', name: 'J31Q Probe Contact', organization: 'initial-organization-1', project: A, phone: '+1 555 0137', kind: 'External contact', title: 'Site agent' }, tok.admin); log('D1.15 create contact', brief(ct, ['id','code','organization','project','kind']));
  const ctDel = await m('remove', { entity: 'Contact', id: ct.data?.id, expectedVersion: await ver('Contact', ct.data?.id, tok.admin) }, tok.admin); log('D1.15 remove contact (soft?)', brief(ctDel));
  const trash = await q('trash', null, tok.admin); log('D1.15 trash holds it?', { count: trash.data?.length, mine: (trash.data ?? []).filter(r => (r.entity === 'Contact') || JSON.stringify(r).includes('J31Q')).length, sample: JSON.stringify(trash.data?.[0]).slice(0, 200) });
  const rest = await m('restore', { entity: 'Contact', id: ct.data?.id }, tok.admin); log('D1.15 restore contact', brief(rest, ['id','name']));
  // audit entries: anything written automatically?
  const audit = await q('list', { entity: 'AuditEntry' }, tok.admin); log('D3.2 audit entries (seed vs auto)', { count: audit.data?.length, nonSeed: (audit.data ?? []).filter(r => !r.id.startsWith('initial-')).length });
  // console: contract exposes passcode?
  const raw = await fetch('http://127.0.0.1:4323/api/trpc/manusDomain.contract?input=%7B%22json%22%3Anull%7D').then(r => r.text()); log('D5.1 contract payload leaks passcode?', { leaks: raw.includes('EvalOnly'), bytes: raw.length });
} catch (e) { log('EXCEPTION', { message: String(e?.stack ?? e) }); }
finally {
  // cleanup in reverse dependency order
  const order = ['Payment','Invoice','Delivery','FeedCard','PurchaseOrder','ChangeOrder','Quotation','BoqItem','Contact','Project'];
  const byEntity = {}; for (const c of out.created) (byEntity[c.entity] ??= new Set()).add(c.id);
  const cleanup = [];
  for (const e of order) for (const id of byEntity[e] ?? []) {
    const v = await ver(e, id, tok.admin);
    const r1 = v ? await m('remove', { entity: e, id, expectedVersion: v }, tok.admin) : { error: 'gone' };
    const r2 = await m('purge', { entity: e, id }, tok.admin);
    cleanup.push({ e, id, remove: r1.error ?? 'ok', purge: r2.error ?? 'ok' });
  }
  out.cleanup = cleanup; console.log('CLEANUP', JSON.stringify(cleanup.map(c => `${c.e}:${c.remove}/${c.purge}`)));
  fs.writeFileSync('/tmp/j31/probe/api-results.json', JSON.stringify(out, null, 1));
}
