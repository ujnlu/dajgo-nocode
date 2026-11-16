// tRPC helper: superjson envelope, GET for queries, POST for mutations.
export const BASE = process.env.J31_URL || 'http://127.0.0.1:4323';
export async function signIn(identifier, passcode = 'EvalOnly!2026') {
  const r = await fetch(`${BASE}/api/trpc/manusDomain.evalSignIn`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ json: { identifier, passcode } }) });
  const j = await r.json();
  if (j.error) return { error: j.error.json?.message ?? JSON.stringify(j.error), status: r.status };
  return { token: j.result.data.json.session, role: j.result.data.json.role, status: r.status };
}
export async function q(name, input, token) {
  const url = `${BASE}/api/trpc/manusDomain.${name}?input=${encodeURIComponent(JSON.stringify({ json: input ?? null }))}`;
  const r = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const j = await r.json();
  if (j.error) return { error: j.error.json?.message ?? JSON.stringify(j.error), code: j.error.json?.data?.code, status: r.status };
  return { data: j.result.data.json, status: r.status };
}
export async function m(name, input, token) {
  const r = await fetch(`${BASE}/api/trpc/manusDomain.${name}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ json: input ?? null }) });
  const j = await r.json();
  if (j.error) return { error: j.error.json?.message ?? JSON.stringify(j.error), code: j.error.json?.data?.code, status: r.status };
  return { data: j.result.data.json, status: r.status };
}
