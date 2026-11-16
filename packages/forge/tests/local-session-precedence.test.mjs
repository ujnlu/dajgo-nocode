import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import {stripTypeScriptTypes} from 'node:module';
// The snippet is annotations only, so Node's own type stripping is the whole compile step
// (`process.features.typescript`, 22.18+) -- the same reason no test here installs a toolchain.
const text=fs.readFileSync(new URL('../../shared/ProviderAdapters/local-sqlite/server/manus-domain/router.ts',import.meta.url),'utf8');const fn=text.slice(text.indexOf('function evalSessionValue('),text.indexOf('\n\nconst entityInput',text.indexOf('function evalSessionValue(')));
function resolve(env,headers,token){const code=stripTypeScriptTypes(fn);return vm.runInNewContext(code+';evalSessionValue(req, token)',{req:{headers},token,process:{env:{NODE_ENV:env}}});}
for(const token of ['new-ticket:manager','different-ticket:reader'])test('local explicit issued session survives stale shared-host credentials '+token,()=>{assert.equal(resolve('development',{cookie:'manus_eval_session=old',authorization:'Bearer old-oauth'},token),token)});
test('production keeps HttpOnly cookie authority',()=>assert.equal(resolve('production',{cookie:'manus_eval_session=server-cookie'},'client-header'),'server-cookie'));
test('without explicit local ticket cookie still works',()=>assert.equal(resolve('development',{cookie:'manus_eval_session=cookie-value'},undefined),'cookie-value'));

test('invalid explicit local header never falls back to valid older cookie',()=>assert.equal(resolve('development',{cookie:'manus_eval_session=valid-admin-cookie'},'invalid-ticket'),'invalid-ticket'));
