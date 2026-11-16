import { signIn, q, m } from './trpc.mjs';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
const out = { steps: [], created: [] };
const log = (name, detail) => { out.steps.push({ name, ...detail }); console.log(`- ${name}: ${JSON.stringify(detail).slice(0, 400)}`); };
const tok = {};
for (const [n, id] of [[1,'contractor'],[4,'pm'],[5,'admin']]) { const r = await signIn(`eval.role${n}@example.test`); tok[id] = r.token; }
const ver = async (entity, id, token) => (await q('get', { entity, id }, token)).data?.version;
const track = (entity, id) => { if (id) out.created.push({ entity, id }); return id; };
const create = async (entity, data, token) => { const r = await m('create', { entity, data }, token); if (r.data?.id) track(entity, r.data.id); return r; };
const update = async (entity, id, data, token) => { const v = await ver(entity, id, token); return m('update', { entity, id, data, expectedVersion: v ?? 1 }, token); };
const transition = async (entity, id, to, token, data) => { const v = await ver(entity, id, token); return m('transition', { entity, id, to, expectedVersion: v ?? 1, idempotencyKey: randomUUID(), ...(data ? { data } : {}) }, token); };
const action = async (entity, id, actionId, token) => { const v = await ver(entity, id, token); return m('action', { entity, id, actionId, expectedVersion: v ?? 1, idempotencyKey: randomUUID() }, token); };
const get = async (entity, id, token) => (await q('get', { entity, id }, token)).data;
const brief = (r, keys) => r.error ? { error: r.error, code: r.code, status: r.status } : Object.fromEntries((keys ?? Object.keys(r.data ?? {})).map(k => [k, r.data?.[k]]));
try {
  const base = { organization: 'initial-organization-1', client: 'J31Q client', budget: 5000, startDate: '2026-09-07', endDate: '2026-12-31', site: 'J31Q probe site' };
  const pA = await create('Project', { ...base, name: 'J31Q Probe Project D' }, tok.contractor); const A = pA.data?.id; log('project D', brief(pA, ['code']));
  const bi = await create('BoqItem', { code: 'J31Q-BI-3', project: A, scope: 'Probe scope', description: 'Probe line', unit: 'pcs', source: 'Manual', quantityQuoted: 10, unitCost: 100, markup: 10 }, tok.contractor); const BI = bi.data?.id;
  const q1 = await create('Quotation', { project: A, revision: 1, amount: 1100, validUntil: '2026-12-31', issuedOn: '2026-09-07' }, tok.contractor); const Q1 = q1.data?.id;
  await transition('Quotation', Q1, 'Pending approval', tok.contractor);
  const q1act = await action('Quotation', Q1, 'approveQuotation', tok.pm); log('D1.6 pm approves Q1 via ACTION approveQuotation', brief(q1act, ['status','approvalNote','approvedOn']));
  log('D1.6 Q1 status after action', { status: (await get('Quotation', Q1, tok.pm))?.status });
  log('D1.7 BOQ locked after action-approval?', brief({ data: await get('BoqItem', BI, tok.contractor) }, ['locked','quantityQuoted']));
  const q2 = await create('Quotation', { project: A, revision: 2, amount: 1200, validUntil: '2026-12-31', issuedOn: '2026-09-07' }, tok.contractor); const Q2 = q2.data?.id;
  await transition('Quotation', Q2, 'Pending approval', tok.contractor);
  const q2act = await action('Quotation', Q2, 'approveQuotation', tok.pm); log('D1.6 pm approves Q2 via ACTION (expect conflict)', brief(q2act, ['status']));
  log('D1.6 Q2 status after action', { status: (await get('Quotation', Q2, tok.pm))?.status });
  const q2tr = await transition('Quotation', Q2, 'Approved', tok.pm, { approvalNote: 'via transition' }); log('D1.6 pm approves Q2 via TRANSITION (expect conflict)', brief(q2tr, ['status']));
  log('D1.6 both approved?', { q1: (await get('Quotation', Q1, tok.pm))?.status, q2: (await get('Quotation', Q2, tok.pm))?.status });
  const locked = await get('BoqItem', BI, tok.contractor);
  if (locked?.locked !== true) { await update('BoqItem', BI, { locked: true }, tok.admin); log('D1.7 (admin set locked=true manually for the flip test)', {}); }
  const flip = await update('BoqItem', BI, { locked: false }, tok.contractor); log('D1.7/D6.1 contractor flips locked=false on a truly locked row', brief(flip, ['locked']));
  const flipEdit = await update('BoqItem', BI, { quantityQuoted: 33 }, tok.contractor); log('D6.1 contractor edits quantityQuoted after the flip', brief(flipEdit, ['quantityQuoted','locked']));
  const pmFlip = await update('BoqItem', BI, { locked: true }, tok.pm); log('D1.17 pm (read-only on BoqItem) sets locked', brief(pmFlip, ['locked']));
  const sp = await action('Sprint', 'initial-sprint-4', 'confirmMilestone', tok.pm); log('D1.12 confirmMilestone ACTION on seeded sprint-4', brief(sp, ['confirmedBy','percentComplete','actualQty','status']));
  log('D1.12 sprint-4 after action', brief({ data: await get('Sprint', 'initial-sprint-4', tok.pm) }, ['confirmedBy','percentComplete','actualQty','status']));
  await update('Sprint', 'initial-sprint-4', { confirmedBy: '', actualQty: 88 }, tok.pm); log('D1.12 sprint-4 restored', brief({ data: await get('Sprint', 'initial-sprint-4', tok.pm) }, ['confirmedBy','percentComplete','actualQty']));
  const pli = await get('ProjectLibraryItem', 'initial-projectlibraryitem-2', tok.contractor); log('PL-0002 before UI save-back', { oldCost: pli?.oldCost, newCost: pli?.newCost, syncState: pli?.syncState, version: pli?.version });
} catch (e) { log('EXCEPTION', { message: String(e?.stack ?? e) }); }
finally {
  const order = ['FeedCard','Quotation','BoqItem','Project'];
  const cards = (await q('list', { entity: 'FeedCard' }, tok.admin)).data ?? []; for (const c of cards) if (!c.id.startsWith('initial-')) track('FeedCard', c.id);
  const byEntity = {}; for (const c of out.created) (byEntity[c.entity] ??= new Set()).add(c.id);
  const cleanup = [];
  for (const e of order) for (const id of byEntity[e] ?? []) { const v = await ver(e, id, tok.admin); const r1 = v ? await m('remove', { entity: e, id, expectedVersion: v }, tok.admin) : { error: 'gone' }; cleanup.push(`${e}:${r1.error ?? 'ok'}`); }
  console.log('CLEANUP', JSON.stringify(cleanup));
  fs.writeFileSync('/tmp/j31/probe/api-results3.json', JSON.stringify(out, null, 1));
}
