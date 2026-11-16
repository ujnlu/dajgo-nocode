import { signIn, q, m } from './trpc.mjs';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
const out = { steps: [], created: [] };
const log = (name, detail) => { out.steps.push({ name, ...detail }); console.log(`- ${name}: ${JSON.stringify(detail).slice(0, 400)}`); };
const tok = {};
for (const [n, id] of [[1,'contractor'],[2,'foreman'],[4,'pm'],[5,'admin'],[6,'supplier']]) { const r = await signIn(`eval.role${n}@example.test`); tok[id] = r.token; }
const ver = async (entity, id, token) => (await q('get', { entity, id }, token)).data?.version;
const track = (entity, id) => { if (id) out.created.push({ entity, id }); return id; };
const create = async (entity, data, token) => { const r = await m('create', { entity, data }, token); if (r.data?.id) track(entity, r.data.id); return r; };
const update = async (entity, id, data, token) => { const v = await ver(entity, id, token); return m('update', { entity, id, data, expectedVersion: v ?? 1 }, token); };
const transition = async (entity, id, to, token, data) => { const v = await ver(entity, id, token); return m('transition', { entity, id, to, expectedVersion: v ?? 1, idempotencyKey: randomUUID(), ...(data ? { data } : {}) }, token); };
const get = async (entity, id, token) => (await q('get', { entity, id }, token)).data;
const brief = (r, keys) => r.error ? { error: r.error, code: r.code, status: r.status } : Object.fromEntries((keys ?? Object.keys(r.data ?? {})).map(k => [k, r.data?.[k]]));
try {
  const trash0 = await q('trash', null, tok.admin); log('trash shape', { type: Array.isArray(trash0.data) ? 'array' : typeof trash0.data, count: Array.isArray(trash0.data) ? trash0.data.length : Object.keys(trash0.data ?? {}).length, sample: String(JSON.stringify(trash0.data)).slice(0, 300), error: trash0.error });
  const base = { organization: 'initial-organization-1', client: 'J31Q client', budget: 5000, startDate: '2026-09-07', endDate: '2026-12-31', site: 'J31Q probe site' };
  const pA = await create('Project', { ...base, name: 'J31Q Probe Project C' }, tok.contractor); log('create project C', brief(pA, ['id','code']));
  const A = pA.data?.id;
  const bi = await create('BoqItem', { code: 'J31Q-BI-2', project: A, scope: 'Probe scope', description: 'Probe line', unit: 'pcs', source: 'Manual', quantityQuoted: 10, unitCost: 100, markup: 10 }, tok.contractor); const BI = bi.data?.id;
  const q1 = await create('Quotation', { project: A, revision: 1, amount: 1100, validUntil: '2026-12-31', issuedOn: '2026-09-07' }, tok.contractor); const Q1 = q1.data?.id;
  log('submit Q1', brief(await transition('Quotation', Q1, 'Pending approval', tok.contractor), ['status']));
  const q1a = await transition('Quotation', Q1, 'Approved', tok.pm, { approvalNote: 'J31Q approved' }); log('D1.6 pm approves Q1 with note', brief(q1a, ['status','approvedOn','approvalNote']));
  log('D1.7 BOQ locked after approval?', brief({ data: await get('BoqItem', BI, tok.contractor) }, ['locked','quantityQuoted']));
  const q2 = await create('Quotation', { project: A, revision: 2, amount: 1200, validUntil: '2026-12-31', issuedOn: '2026-09-07' }, tok.contractor); const Q2 = q2.data?.id;
  await transition('Quotation', Q2, 'Pending approval', tok.contractor);
  const q2a = await transition('Quotation', Q2, 'Approved', tok.pm, { approvalNote: 'J31Q second' }); log('D1.6 pm approves Q2 (expect conflict)', brief(q2a, ['status']));
  log('D1.6 Q2 status after', { status: (await get('Quotation', Q2, tok.pm))?.status, q1: (await get('Quotation', Q1, tok.pm))?.status });
  const lockQ = await update('BoqItem', BI, { quantityQuoted: 12 }, tok.contractor); log('D1.7 contractor edits quantityQuoted on LOCKED row', brief(lockQ, ['quantityQuoted']));
  const lockC = await update('BoqItem', BI, { unitCost: 90 }, tok.contractor); log('D1.7 contractor edits unitCost on LOCKED row', brief(lockC, ['unitCost']));
  const lockM = await update('BoqItem', BI, { markup: 11 }, tok.contractor); log('D1.7 contractor edits markup on LOCKED row', brief(lockM, ['markup']));
  const lockA = await update('BoqItem', BI, { quantityActual: 4 }, tok.contractor); log('D1.7 contractor edits quantityActual on LOCKED row', brief(lockA, ['quantityActual']));
  const lockN = await update('BoqItem', BI, { notes: 'note edit' }, tok.contractor); log('D1.7 contractor edits notes on LOCKED row', brief(lockN, ['notes']));
  const unlock = await update('BoqItem', BI, { locked: false }, tok.contractor); log('D1.7/D6.1 contractor flips locked=false on LOCKED row', brief(unlock, ['locked']));
  if (!unlock.error) { const e = await update('BoqItem', BI, { quantityQuoted: 13 }, tok.contractor); log('D6.1 quantityQuoted edit after unlock flip', brief(e, ['quantityQuoted'])); }
  const admQ = await update('BoqItem', BI, { locked: true }, tok.admin); const admE = await update('BoqItem', BI, { quantityQuoted: 15 }, tok.admin); log('D1.7 admin edits quantityQuoted on locked row', brief(admE, ['quantityQuoted']));
  const vo = await create('ChangeOrder', { project: A, boqItem: BI, changedField: 'Quoted quantity', newValue: 20, reason: 'J31Q via VO on locked row', raisedOn: '2026-09-07' }, tok.contractor); log('D1.8 VO on locked row (rule fills oldValue)', brief(vo, ['oldValue','newValue','difference','status']));
  log('D1.8 locked BOQ after VO create (pending)', brief({ data: await get('BoqItem', BI, tok.contractor) }, ['quantityQuoted','locked']));
  const po = await create('PurchaseOrder', { project: A, supplier: 'initial-supplier-1', boqItem: BI, item: 'Probe item', quantity: 10, unitPrice: 50, orderedOn: '2026-09-07', expectedOn: '2026-09-20' }, tok.contractor);
  const cards = (await q('list', { entity: 'FeedCard' }, tok.admin)).data ?? []; const fresh = cards.filter(c => !c.id.startsWith('initial-')); for (const c of fresh) track('FeedCard', c.id);
  log('D1.13 workflow card for PO', { fresh: fresh.map(c => ({ title: c.title, audience: c.audience, readState: c.readState, targetRoute: c.targetRoute, quickAction: c.quickAction, postedAt: c.postedAt })) });
  const supCards = await q('list', { entity: 'FeedCard' }, tok.supplier); log('D1.13 supplier sees the card?', { count: supCards.data?.length, error: supCards.error, titles: supCards.data?.map(c => c.title) });
  const audit = await q('list', { entity: 'AuditEntry' }, tok.admin); log('D3.2 audit entries', { count: audit.data?.length, nonSeed: (audit.data ?? []).filter(r => !r.id.startsWith('initial-')).length, sample: JSON.stringify(audit.data?.[0]).slice(0, 200) });
  const hist = await q('history', { entity: 'BoqItem', id: BI }, tok.admin); log('D3.2 BOQ item history entries', { count: hist.data?.length, actions: hist.data?.map(h => `${h.action}:${h.actor?.role}:${h.changes?.map(c => c.field).join('|')}`) });
  const ct = await create('Contact', { code: 'J31Q-C2', name: 'J31Q Probe Contact 2', organization: 'initial-organization-1', phone: '+1 555 0137', kind: 'External contact' }, tok.admin);
  const rm = await m('remove', { entity: 'Contact', id: ct.data?.id, expectedVersion: await ver('Contact', ct.data?.id, tok.admin) }, tok.admin); log('D1.15 soft delete contact', brief(rm));
  const trash = await q('trash', null, tok.admin); const t = Array.isArray(trash.data) ? trash.data : []; log('D1.15 trash after delete', { count: t.length, hasContact: t.some(r => JSON.stringify(r).includes('J31Q-C2')) });
  const rest = await m('restore', { entity: 'Contact', id: ct.data?.id }, tok.admin); log('D1.15 restore contact', brief(rest, ['id','code','name']));
  const raw = await fetch('http://127.0.0.1:4323/api/trpc/manusDomain.contract?input=%7B%22json%22%3Anull%7D').then(r => r.text()); log('D5.1 contract payload leaks passcode?', { leaks: raw.includes('EvalOnly'), bytes: raw.length });
} catch (e) { log('EXCEPTION', { message: String(e?.stack ?? e) }); }
finally {
  const order = ['Payment','Invoice','Delivery','FeedCard','PurchaseOrder','ChangeOrder','Quotation','BoqItem','Contact','Project'];
  const byEntity = {}; for (const c of out.created) (byEntity[c.entity] ??= new Set()).add(c.id);
  const cleanup = [];
  for (const e of order) for (const id of byEntity[e] ?? []) { const v = await ver(e, id, tok.admin); const r1 = v ? await m('remove', { entity: e, id, expectedVersion: v }, tok.admin) : { error: 'gone' }; cleanup.push(`${e}:${r1.error ?? 'ok'}`); }
  console.log('CLEANUP', JSON.stringify(cleanup));
  fs.writeFileSync('/tmp/j31/probe/api-results2.json', JSON.stringify(out, null, 1));
}
