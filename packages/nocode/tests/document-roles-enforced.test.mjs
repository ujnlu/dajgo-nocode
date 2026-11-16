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
let sequence = 0;
// `documents[].roles` is enforced twice in `router.ts`: the chooser (`actor.documents`) is
// filtered by it, and `document` refuses a layout id the role was never offered. Commit
// `c91bccdf` said it added `tests/document-roles-enforced.test.mjs` for both halves; the file
// never landed. This is that file: the real tRPC caller over the real router, business I/O
// stubbed, so it says what the endpoint answers rather than what the source contains.
async function fixture() {
  const dir = await scratchDir('document-roles-');
  const database = path.join(dir, 'app.sqlite');
  const accounts = [['arzt', 'arzt'], ['patient', 'patient']].map(([name, role]) => ({ identifier: `${name}@example.test`, role }));
  const plan = {
    evalAccess: { accounts, passcode: original, idleMs: 1000 },
    policies: ['arzt', 'patient'].map(id => ({ kind: 'role', id, definition: { entities: { Rezept: { read: true } } } })),
    entities: [{ name: 'Rezept', primaryField: 'nummer', fields: [{ name: 'nummer', sourceType: 'text', logicalType: 'string', nullable: true }] }],
    authorization: { defaultRole: 'patient', localDemoRole: 'patient' },
    documents: [
      { id: 'arztbrief', entity: 'Rezept', kind: 'receipt', label: 'Arztbrief', fields: [], roles: ['arzt'] },
      { id: 'quittung', entity: 'Rezept', kind: 'receipt', label: 'Quittung', fields: [] },
    ],
  };
  const stubs = {
    './plan': `export const domainPlan=${JSON.stringify(plan)};`,
    '../_core/trpc': `import {initTRPC} from '@trpc/server'; const t=initTRPC.create(); export const publicProcedure=t.procedure; export const router=t.router;`,
    './repository': `export const domainRepository={rows:()=>[],subject:()=>null,permissions:()=>({canRead:true}),get:(entity,id)=>({id,version:1}),list:()=>[],migrateAccountPasscode:()=>{}};`,
    './demo-seed': 'export const ensureLocalInitialData=()=>{}; export const refreshDemoIdentityIfStale=()=>{}; export const demoDefaultOwners=new Map(),demoPersonaSubjects=new Map(),demoPersonaTenants=new Map();',
    './outbox-sweep': 'export const startOutboxSweep=()=>{},sweepOutbox=()=>{};',
    './scheduled-jobs': 'export const startScheduledJobs=()=>{};',
    './integrations': 'export const getOutbox=()=>{},listOutbox=()=>[],retryOutbox=()=>{},enqueueOutbox=()=>{};',
    './document-model': 'export const buildRecordDocument=(plan,spec,id)=>({filename:`${spec.id}-${id}`,fields:[["marker","BUILT"]]});',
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
  const login = async identifier => (await caller().api.evalSignIn({identifier, passcode: original})).session;
  return { accounts, caller, login, close: () => mod.domainDatabase.close() };
}

test('a layout naming roles is offered to and served for those roles only; an unrestricted one for every reader', needsRuntime, async () => {
  const f = await fixture();
  try {
    const arzt = f.caller(await f.login('arzt@example.test')).api;
    const patient = f.caller(await f.login('patient@example.test')).api;
    assert.deepEqual((await arzt.actor()).documents.map(d => d.id).sort(), ['arztbrief', 'quittung']);
    assert.deepEqual((await patient.actor()).documents.map(d => d.id), ['quittung']);
    assert.equal((await arzt.document({ entity: 'Rezept', id: 'r1', layoutId: 'arztbrief' })).filename, 'arztbrief-r1');
    assert.equal((await patient.document({ entity: 'Rezept', id: 'r1', layoutId: 'quittung' })).filename, 'quittung-r1');
    // The id is a string a client can send without ever having been offered it.
    await assert.rejects(patient.document({ entity: 'Rezept', id: 'r1', layoutId: 'arztbrief' }), error => /restricted/u.test(String(error?.message)) && /FORBIDDEN/u.test(String(error?.code ?? error?.cause?.code ?? error?.message)));
    await assert.rejects(patient.document({ entity: 'Rezept', id: 'r1', layoutId: 'ghost' }), /not found/iu);
  } finally { f.close(); }
});
