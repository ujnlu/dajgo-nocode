// 以内容编辑身份（开发态 persona 头）把真实的术语/符号/练习题写进产品；先删掉占位种子行。
const BASE = process.env.URL; const HEAD = { 'content-type': 'application/json' };
const signIn = await fetch(`${BASE}/api/trpc/manusDomain.evalSignIn?batch=1`, { method: 'POST', headers: HEAD, body: JSON.stringify({ 0: { json: { identifier: 'editor@example.test', passcode: 'EvalOnly!2026' } } }) });
const token = JSON.stringify(await signIn.json()).match(/[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/)?.[0];
if (!token) throw new Error('editor sign-in failed'); HEAD.authorization = `Bearer ${token}`;
const content = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('./content.json', import.meta.url), 'utf8'));
const call = async (proc, json, method = 'GET') => {
  const url = method === 'GET' ? `${BASE}/api/trpc/${proc}?batch=1&input=${encodeURIComponent(JSON.stringify({ 0: { json } }))}` : `${BASE}/api/trpc/${proc}?batch=1`;
  const res = await fetch(url, { method, headers: HEAD, body: method === 'GET' ? undefined : JSON.stringify({ 0: { json } }) });
  const body = await res.json().catch(() => null); return { status: res.status, data: body?.[0]?.result?.data?.json, error: body?.[0]?.error?.json?.message };
};
const list = async entity => (await call('manusDomain.list', { entity })).data ?? [];
let removed = 0;
for (const entity of ['Attempt', 'Question', 'Symbol', 'Term']) {
  for (const row of await list(entity)) { const r = await call('manusDomain.remove', { entity, id: row.id, expectedVersion: row.version }, 'POST'); if (r.status === 200) removed += 1; else console.log('remove failed', entity, row.id, r.error); }
}
console.log('removed placeholders:', removed);
const termIds = new Map(); let created = 0;
for (const t of content.terms) { const r = await call('manusDomain.create', { entity: 'Term', data: t }, 'POST'); if (r.status === 200) { termIds.set(t.name, r.data.id); created += 1; } else console.log('term failed', t.name, r.error); }
for (const s of content.symbols) { const r = await call('manusDomain.create', { entity: 'Symbol', data: { ...s, term: termIds.get(s.term) ?? null } }, 'POST'); if (r.status === 200) created += 1; else console.log('symbol failed', s.symbol, r.error); }
for (const q of content.questions) { const r = await call('manusDomain.create', { entity: 'Question', data: { ...q, term: termIds.get(q.term) ?? null } }, 'POST'); if (r.status === 200) created += 1; else console.log('question failed', q.prompt.slice(0,20), r.error); }
console.log('created:', created, '| terms', (await list('Term')).length, 'symbols', (await list('Symbol')).length, 'questions', (await list('Question')).length);
