import { signIn, q, m } from './trpc.mjs';
const adm = (await signIn('eval.role5@example.test')).token;
const rm = async (e, row) => { const r = await m('remove', { entity: e, id: row.id, expectedVersion: row.version }, adm); return `${e}:${row.id.slice(0,8)}:${r.error ?? 'removed'}`; };
const out = [];
const rules = { ScopeNode: r => /J31Q/.test(r.name ?? ''), Delivery: r => /J31Q/.test(r.receivedBy ?? ''), ProjectLibraryItem: r => /^PL-LI-/.test(r.code ?? ''), Payment: r => /J31Q/.test(r.reference ?? ''), Project: r => /J31Q/.test(r.name ?? ''), BoqItem: r => /J31Q/.test(r.code ?? ''), Contact: r => /J31Q/.test(r.name ?? ''), Quotation: r => false, FeedCard: r => !r.id.startsWith('initial-'), ChangeOrder: r => /J31Q/.test(r.reason ?? ''), PurchaseOrder: r => /Probe item/.test(r.item ?? ''), Invoice: r => /J31Q|Halden Supply/.test(r.counterparty ?? '') && !r.id.startsWith('initial-') };
for (const [e, test] of Object.entries(rules)) { const rows = (await q('list', { entity: e }, adm)).data ?? []; for (const r of rows) if (test(r)) out.push(await rm(e, r)); }
console.log(out.join('\n') || '(nothing to remove)');
const counts = {}; for (const e of ['Project','ScopeNode','BoqItem','ProjectLibraryItem','Quotation','ChangeOrder','PurchaseOrder','Delivery','Invoice','Payment','Sprint','FeedCard','Contact']) counts[e] = (await q('list', { entity: e }, adm)).data?.length;
console.log('counts after cleanup', JSON.stringify(counts));
const inv = (await q('get', { entity: 'Invoice', id: 'initial-invoice-1' }, adm)).data; console.log('INV-0001 paidAmount/balance', inv?.paidAmount, inv?.balance);
const pl = (await q('list', { entity: 'ProjectLibraryItem' }, adm)).data ?? []; console.log('PL drifted seeds', pl.filter(r => r.oldCost !== r.newCost).map(r => `${r.code}:${r.oldCost}->${r.newCost}:${r.syncState}:project=${r.project}`));
const sn = (await q('list', { entity: 'ScopeNode' }, adm)).data ?? []; console.log('ScopeNode parent values', sn.slice(0,3).map(r => `${r.id}:parent=${r.parentScope}`));
const sp = (await q('list', { entity: 'Sprint' }, adm)).data ?? []; console.log('Sprint dependsOn values', sp.slice(0,3).map(r => `${r.id}:dependsOn=${r.dependsOn}`));
