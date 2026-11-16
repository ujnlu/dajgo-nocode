const BASE = process.env.URL;
const call = async (proc, json, token, method = 'GET') => {
  const url = method === 'GET' ? `${BASE}/api/trpc/${proc}?batch=1&input=${encodeURIComponent(JSON.stringify({ 0: { json } }))}` : `${BASE}/api/trpc/${proc}?batch=1`;
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: method === 'GET' ? undefined : JSON.stringify({ 0: { json } }) });
  let body; try { body = await res.json(); } catch { body = null; }
  return { status: res.status, body };
};
const signIn = async (identifier) => { const r = await call('manusDomain.evalSignIn', { identifier, passcode: 'EvalOnly!2026' }, null, 'POST'); const text = JSON.stringify(r.body); const token = text.match(/"(?:ticket|token|session|sessionToken)":"([^"]+)"/)?.[1] ?? text.match(/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/)?.[0]; return { status: r.status, token, keys: r.body?.[0]?.result?.data?.json ? Object.keys(r.body[0].result.data.json) : null }; };
const payer = await signIn('eval.role1@example.test'); console.log('payer sign-in:', payer.status, payer.keys, 'token?', Boolean(payer.token));
const actor1 = await call('manusDomain.actor', null, payer.token); console.log('actor before:', actor1.status);
const got = await call('manusDomain.get', { entity: 'Payer', id: 'initial-payer-1' }, payer.token); const version = got.body?.[0]?.result?.data?.json?.version; console.log('get own payer:', got.status, 'version', version);
const upd = await call('manusDomain.update', { entity: 'Payer', id: 'initial-payer-1', data: { companyName: `宏图科技 ${Date.now() % 1000}` }, expectedVersion: version }, payer.token, 'POST'); console.log('self update:', upd.status, JSON.stringify(upd.body).slice(0, 160));
const actor2 = await call('manusDomain.actor', null, payer.token); console.log('actor after self-update:', actor2.status, JSON.stringify(actor2.body).slice(0, 120));
// admin edits the payer row, then the payer's session
const payerB = await signIn('eval.role1@example.test'); const admin = await signIn('eval.role3@example.test');
const got2 = await call('manusDomain.get', { entity: 'Payer', id: 'initial-payer-1' }, admin.token); const v2 = got2.body?.[0]?.result?.data?.json?.version;
const upd2 = await call('manusDomain.update', { entity: 'Payer', id: 'initial-payer-1', data: { companyName: `宏图科技 A${Date.now() % 1000}` }, expectedVersion: v2 }, admin.token, 'POST'); console.log('admin update:', upd2.status);
const actor3 = await call('manusDomain.actor', null, payerB.token); console.log('payer actor after ADMIN update:', actor3.status);
// no-op: payer lists after a fresh sign-in without any update
const payerC = await signIn('eval.role1@example.test'); const l = await call('manusDomain.list', { entity: 'PaymentRequest' }, payerC.token); console.log('fresh payer list:', l.status);
console.log('---- states');
const state = async (token) => (await call('manusDomain.actor', null, token)).body?.[0]?.result?.data?.json?.authentication?.state;
const p1 = await signIn('eval.role1@example.test'); console.log('fresh:', await state(p1.token));
const a1 = await signIn('eval.role3@example.test'); const g = await call('manusDomain.get', { entity: 'Payer', id: 'initial-payer-1' }, a1.token); await call('manusDomain.update', { entity: 'Payer', id: 'initial-payer-1', data: { companyName: `宏图 B${Date.now() % 1000}` }, expectedVersion: g.body[0].result.data.json.version }, a1.token, 'POST');
console.log('payer state after ADMIN updated payer row:', await state(p1.token));
const p2 = await signIn('eval.role1@example.test');
const cs = await call('manusDomain.create', { entity: 'PaymentSource', data: { label: `实验卡 ${Date.now() % 1000}`, kind: 'PayPal', priority: 5, status: '启用' } }, p2.token, 'POST'); console.log('payer creates PaymentSource:', cs.status);
console.log('payer state after creating a source:', await state(p2.token));
const p3 = await signIn('eval.role1@example.test');
const g3 = await call('manusDomain.get', { entity: 'Payer', id: 'initial-payer-1' }, p3.token); const u3 = await call('manusDomain.update', { entity: 'Payer', id: 'initial-payer-1', data: { vatNumber: 'IT12345678901' }, expectedVersion: g3.body[0].result.data.json.version }, p3.token, 'POST'); console.log('self update vatNumber:', u3.status);
console.log('payer state after self-update:', await state(p3.token));
console.log('---- transitions');
const p4 = await signIn('eval.role1@example.test'); const g4 = await call('manusDomain.get', { entity: 'Payer', id: 'initial-payer-1' }, p4.token); const row4 = g4.body[0].result.data.json;
if (row4.accountStatus === '待关闭') { const a4 = await signIn('eval.role3@example.test'); const back = await call('manusDomain.transition', { entity: 'Payer', id: 'initial-payer-1', to: '正常', expectedVersion: row4.version }, a4.token, 'POST'); console.log('admin reverts to 正常:', back.status); }
const p5 = await signIn('eval.role1@example.test'); const g5 = await call('manusDomain.get', { entity: 'Payer', id: 'initial-payer-1' }, p5.token); const v5 = g5.body[0].result.data.json.version;
const tr = await call('manusDomain.transition', { entity: 'Payer', id: 'initial-payer-1', to: '待关闭', expectedVersion: v5, data: { closeAfterMonths: 2 } }, p5.token, 'POST'); console.log('payer delayed closure:', tr.status, JSON.stringify(tr.body).slice(0,120));
console.log('payer state after delayed closure:', await state(p5.token));
const a6 = await signIn('eval.role3@example.test'); const g6 = await call('manusDomain.get', { entity: 'Payer', id: 'initial-payer-1' }, a6.token); const v6 = g6.body[0].result.data.json.version;
const cl = await call('manusDomain.transition', { entity: 'Payer', id: 'initial-payer-1', to: '已关闭', expectedVersion: v6 }, a6.token, 'POST'); console.log('admin closes account:', cl.status);
console.log('payer state after account closed:', await state(p5.token));
const g7 = await call('manusDomain.get', { entity: 'Payer', id: 'initial-payer-1' }, a6.token); const v7 = g7.body[0].result.data.json.version; console.log('restore for probe:', (await call('manusDomain.update', { entity: 'Payer', id: 'initial-payer-1', data: { accountStatus: '正常' }, expectedVersion: v7 }, a6.token, 'POST')).status);
