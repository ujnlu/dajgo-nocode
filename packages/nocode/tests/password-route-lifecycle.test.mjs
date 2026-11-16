import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { sharedFile, scratchDir, tsxRuntimeRequire, tsxRuntimeRoot } from './paths.mjs';

// Real tRPC caller, SQLite, scrypt and session registry; unrelated business I/O is isolated.
// 依赖从被测应用自己的树里来，只认 `NOCODE_TSX_RUNTIME`——没声明就整批跳过，不去环境里捡。
// 声明了却装不全仍然是配置错误：下面的 require 直接抛，不退化成 skip。
const require = tsxRuntimeRequire();
let build;
if (require) {
  ({ build } = require('esbuild'));
  require.resolve('@trpc/server');
  require.resolve('zod');
}
const needsRuntime = build ? {} : {
  skip: 'Password route integration NOT VERIFIED: set NOCODE_TSX_RUNTIME to an installed app (esbuild, @trpc/server, zod required).',
};
const base = path.dirname(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/router.ts'));
const original = 'SyntheticRouteOriginal!';
const replacement = 'SyntheticRouteReplacement!';
const idleMs = 60_000;
let sequence = 0;
async function fixture({ pin = false, database, entityAccount = false } = {}) {
  const dir = await scratchDir('password-route-');
  database ??= path.join(dir, 'app.sqlite');
  const accounts = ['alpha', 'beta', 'gamma', 'delta'].map((name, i) => ({ identifier: `${name}@example.test`, role: `role${i < 2 ? 1 : i}` }));
  const plan = { evalAccess: { accounts, passcode: original, idleMs, ...(pin ? { pinHash: (await import(pathToFileURL(path.join(base, 'account-sign-in.ts')))).hashAccountPasscode('2468'), credentialAdminRoles: ['role1'] } : {}) }, policies: [1, 2, 3].map(n => ({ kind: 'role', id: `role${n}`, definition: {} })), entities: [], authorization: { defaultRole: 'role3', localDemoRole: 'role3' }, documents: [] };
  const rows = entityAccount ? [{id:'entity-a',email:accounts[0].identifier,password:'EntityDifferentSecret!',version:1},{id:'entity-b',email:'entity-only@example.test',password:'EntityDifferentSecret!',version:1}] : [];
  if(entityAccount) {
    plan.policies[0].definition.subject={entity:'Member'};
    plan.entities=[{name:'Member',fields:[{name:'email',sourceType:'email'},{name:'password',sourceType:'text'}]}];
  }
  const stubs = {
    './plan': `export const domainPlan=${JSON.stringify(plan)};`,
    '../_core/trpc': `import {initTRPC} from '@trpc/server'; const t=initTRPC.create(); export const publicProcedure=t.procedure; export const router=t.router;`,
    './repository': `export const domainRepository={rows:()=>${JSON.stringify(rows)},subject:()=>null,permissions:()=>({canRead:false}),migrateAccountPasscode:()=>{}};`,
    './demo-seed': 'export const ensureLocalInitialData=()=>{}; export const refreshDemoIdentityIfStale=()=>{}; export const demoDefaultOwners=new Map(),demoPersonaSubjects=new Map(),demoPersonaTenants=new Map();',
    './outbox-sweep': 'export const startOutboxSweep=()=>{},sweepOutbox=()=>{};',
    './scheduled-jobs': 'export const startScheduledJobs=()=>{};',
    './integrations': 'export const getOutbox=()=>{},listOutbox=()=>[],retryOutbox=()=>{},enqueueOutbox=()=>{};',
    './document-model': 'export const buildRecordDocument=()=>{};',
    './period-report': 'export const buildPeriodReport=()=>{};',
    './upload-values': 'export const templateTextFromUpload=()=>{};',
    './field-translation': 'export const translateFieldText=()=>{};',
  };
  const output = path.join(dir, 'fixture.mjs');
  await build({ stdin: { contents: `export {manusDomainRouter} from './router'; export * from './eval-session'; export {domainDatabase} from './database'; export {CredentialStore} from './credential-store'; export {hashAccountPasscode,verifyAccountPasscode} from './account-sign-in';`, resolveDir: base, loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', define: {
    'process.env.APP_DATA_DIR': JSON.stringify(path.dirname(database)),
    'process.env.DATABASE_PROVIDER': JSON.stringify('local-sqlite'),
    'process.env.VITEST': 'undefined',
  }, outfile: output, nodePaths: [path.join(tsxRuntimeRoot(), 'node_modules')], plugins: [{ name: 'isolate-business-io', setup(b) { b.onResolve({filter: /.*/}, args => stubs[args.path] ? {path: args.path, namespace: 'fixture'} : undefined); b.onLoad({filter: /.*/, namespace: 'fixture'}, args => ({contents: stubs[args.path], loader:'ts', resolveDir:base})); } }] });
  const mod = await import(pathToFileURL(output));
  function caller(session, address = `fixture-${++sequence}`, user = null) {
    const headers = {};
    return { api: mod.manusDomainRouter.createCaller({ req: {headers: {'x-manus-test-persona':session}, socket:{remoteAddress:address}}, res:{setHeader:(name,value)=>{headers[name]=value;}}, user }), headers };
  }
  const login = async (identifier = accounts[0].identifier, passcode = original) => (await caller().api.evalSignIn({identifier,passcode,...(pin ? {pin:'2468'} : {})})).session;
  return { ...mod, accounts, plan, database, caller, login, close:()=>mod.domainDatabase.close() };
}

test('all roles self-change their own persistent credential; same-role peers and actor ownership survive', needsRuntime, async () => {
  const f = await fixture();
  try {
    const peer = await f.login(f.accounts[1].identifier);
    for (const i of [0,2,3]) {
      const identifier = f.accounts[i].identifier;
      const a = await f.login(identifier), b = await f.login(identifier);
      assert.equal(f.resolveEvalSession(a).id, `persona-${f.accounts[i].role}`);
      const c = f.caller(a);
      assert.equal((await c.api.actor()).security.canChangeOwnPassword, true);
      await assert.rejects(c.api.changeOwnPassword({currentPassword:'wrong',newPassword:replacement}));
      await c.api.changeOwnPassword({currentPassword:original,newPassword:replacement,identifier:f.accounts[1].identifier});
      assert.match(c.headers['Set-Cookie'], /Max-Age=0/);
      for(const old of [a,b]) assert.equal((await f.caller(old).api.actor()).authentication.state,'expired');
      await assert.rejects(f.login(identifier,original));
      assert.ok(await f.login(identifier,replacement));
    }
    assert.equal((await f.caller(peer).api.actor()).signedIn,true);
    assert.equal((await f.caller(peer).api.actor()).security.canManageCredentials,false);
    await assert.rejects(f.caller(peer).api.changeCredentials({identifier:f.accounts[0].identifier,password:original}));
    const serialized=JSON.stringify(f.domainDatabase.prepare('SELECT * FROM manus_security_audit').all());
    assert.equal(serialized.includes(original)||serialized.includes(replacement)||serialized.includes('scrypt-v1'),false);
    const restarted=await fixture({database:f.database});
    try { await assert.rejects(restarted.login(f.accounts[0].identifier,original)); assert.ok(await restarted.login(f.accounts[0].identifier,replacement)); } finally {restarted.close();}
  } finally {f.close();}
});

test('no-PIN idle never locks; stale versions expire on actor/touch/unlock; PIN unlock preserves credential', needsRuntime, async () => {
  for(const pin of [false,true]) {
    const f=await fixture({pin});
    try {
      const session=await f.login();
      const actor=f.resolveEvalSession(session);
      assert.equal(actor.id,pin?'eval:alpha@example.test':'persona-role1');
      const credential=f.resolveEvalCredential(session);
      assert.ok(credential);
      const idle=f.mintEvalSession(actor,{now:Date.now() - 2 * idleMs,credential});
      const status=await f.caller(idle).api.actor();
      assert.equal(status.security.pinRequired,pin);
      assert.equal(status.security.pinLocked,pin);
      assert.equal(status.signedIn,!pin);
      if(pin) {
        const unlocked=await f.caller(idle).api.evalUnlock({pin:'2468'});
        assert.deepEqual(f.resolveEvalCredential(unlocked.session),credential);
      } else await f.caller(idle).api.evalTouch();
      const stale=f.mintEvalSession(actor,{now:Date.now() - 2 * idleMs,credential});
      const staleUnlock=f.mintEvalSession(actor,{now:Date.now() - 2 * idleMs,credential});
      f.domainDatabase.prepare('UPDATE manus_credentials SET credential_version=credential_version+1 WHERE identifier=?').run(credential.identifier);
      assert.equal((await f.caller(stale).api.actor()).authentication.state,'expired');
      await assert.rejects(f.caller(session).api.evalTouch());
      await assert.rejects(f.caller(staleUnlock).api.evalUnlock({pin:'2468'}));
    } finally { f.close(); }
  }
});

test('legacy/OAuth cannot self-change, validation and failed audit have zero credential/session side effects', needsRuntime, async () => {
  const f=await fixture();
  try {
    const legacy=f.mintEvalSession({id:'persona-role1',role:'role1'});
    for(const c of [f.caller(legacy),f.caller(undefined,'oauth',{openId:'oauth-user',role:'admin'})]) {
      assert.equal((await c.api.actor()).security.canChangeOwnPassword,false);
      await assert.rejects(c.api.changeOwnPassword({currentPassword:original,newPassword:replacement}));
    }
    const session=await f.login();const c=f.caller(session);
    for(const newPassword of ['', 'short','x'.repeat(201),original]) await assert.rejects(c.api.changeOwnPassword({currentPassword:original,newPassword}));
    const before=JSON.stringify(f.domainDatabase.prepare('SELECT * FROM manus_credentials').all());
    f.domainDatabase.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON manus_security_audit BEGIN SELECT RAISE(ABORT,'private backend detail'); END");
    await assert.rejects(c.api.changeOwnPassword({currentPassword:original,newPassword:replacement}),e=>!e.message.includes('private backend detail'));
    assert.equal(JSON.stringify(f.domainDatabase.prepare('SELECT * FROM manus_credentials').all()),before);
    assert.equal((await c.api.actor()).signedIn,true);
    assert.equal(c.headers['Set-Cookie'],undefined);
  } finally {f.close();}
});

test('self-change rate limit holds across different source addresses',needsRuntime,async()=>{
  const f=await fixture();try {
    const session=await f.login();
    for(let n=0;n<5;n++) await assert.rejects(f.caller(session,`source-${n}`).api.changeOwnPassword({currentPassword:'wrong',newPassword:replacement}));
    await assert.rejects(f.caller(session,'sixth-source').api.changeOwnPassword({currentPassword:original,newPassword:replacement}),e=>e.code==='TOO_MANY_REQUESTS');
  }finally{f.close();}
});

test('static match never falls back to same-name entity; entity-only authentication cannot self-change',needsRuntime,async()=>{
  const f=await fixture({entityAccount:true});try {
    await assert.rejects(f.login(f.accounts[0].identifier,'EntityDifferentSecret!'),e=>e.code==='UNAUTHORIZED');
    const staticSession=await f.login();
    assert.equal(f.resolveEvalSession(staticSession).id,'account:Member:entity-a');
    const entitySession=await f.login('entity-only@example.test','EntityDifferentSecret!');
    assert.equal((await f.caller(entitySession).api.actor()).security.canChangeOwnPassword,false);
    await assert.rejects(f.caller(entitySession).api.changeOwnPassword({currentPassword:'EntityDifferentSecret!',newPassword:replacement}));
  }finally{f.close();}
});

test('PIN manager reset revokes only target principal and retains PIN login requirement',needsRuntime,async()=>{
  const f=await fixture({pin:true});try {
    const manager=await f.login();const target=await f.login(f.accounts[1].identifier);
    const target2=await f.login(f.accounts[1].identifier);
    const otherRole=await f.login(f.accounts[2].identifier);
    await assert.rejects(f.caller(otherRole).api.changeCredentials({identifier:f.accounts[1].identifier,password:replacement}));
    await f.caller(manager).api.changeCredentials({identifier:' BETA@EXAMPLE.TEST ',password:replacement});
    for(const old of [target,target2]) assert.equal((await f.caller(old).api.actor()).signedIn,false);
    assert.equal((await f.caller(manager).api.actor()).signedIn,true);
    assert.equal((await f.caller(otherRole).api.actor()).signedIn,true);
    await assert.rejects(f.caller().api.evalSignIn({identifier:f.accounts[1].identifier,passcode:replacement}));
    assert.ok(await f.login(f.accounts[1].identifier,replacement));
  }finally{f.close();}
});
