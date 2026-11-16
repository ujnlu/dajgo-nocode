import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import test from 'node:test';
process.env.MANUS_SESSION_SECRET='local-regression-only-32-byte-key-no-real-secrets';
const {mintEvalSession,resolveEvalSession,revokeEvalSession,resetEvalSessions}=await import('../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/eval-session.ts');
test('session carries a verifiable HS256 JWT with bounded claims',()=>{
 resetEvalSessions();const token=mintEvalSession({id:'account-1',role:'reader'},{now:100000}).split(':')[0];const parts=token.split('.');assert.equal(parts.length,3);assert.deepEqual(JSON.parse(Buffer.from(parts[0],'base64url')),{alg:'HS256',typ:'JWT'});const claims=JSON.parse(Buffer.from(parts[1],'base64url'));assert.equal(claims.sub,'account-1');assert.equal(claims.role,'reader');assert.equal(claims.iat,100);assert.equal(claims.exp,43300);assert.equal(parts[2],createHmac('sha256',process.env.MANUS_SESSION_SECRET).update(parts.slice(0,2).join('.')).digest('base64url'));assert.equal(resolveEvalSession(token,{now:100001}).role,'reader');
});
test('JWT tampering, expiration and logout revoke access',()=>{
 resetEvalSessions();const token=mintEvalSession({id:'account-1',role:'reader'},{now:100000}).split(':')[0];const parts=token.split('.');const payload=Buffer.from(JSON.stringify({sub:'account-1',role:'admin',exp:999999})).toString('base64url');assert.equal(resolveEvalSession([parts[0],payload,parts[2]].join('.'),{now:100001}),null);assert.equal(resolveEvalSession(token,{now:43300001}),null);const fresh=mintEvalSession({id:'account-2',role:'reader'});revokeEvalSession(fresh);assert.equal(resolveEvalSession(fresh),null);
});
