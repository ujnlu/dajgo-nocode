import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { sharedFile, templateFile, scratchDir, tsxRuntimeRoot, tsxRuntimeTypeScript,
  tsxRuntimeRequire, TSX_RUNTIME_SKIP } from './paths.mjs';

// 工具链只认 `NOCODE_TSX_RUNTIME`。声明了却少 typescript 或 tsx 是配置错误，由下面这两行抛。
const runtime = tsxRuntimeRoot();
const ts = runtime ? tsxRuntimeTypeScript() : null;
const tsx = runtime ? tsxRuntimeRequire().resolve('tsx/cli') : null;
const needsRuntime = ts && tsx ? {} : { skip: TSX_RUNTIME_SKIP };
const domainRoot = await sharedFile('ProviderAdapters', 'local-sqlite', 'server', 'manus-domain');

async function repositoryProbe(scenario) {
  const folder = await scratchDir('mutation-veto-runtime-');
  await fs.cp(domainRoot, path.join(folder, 'server', 'manus-domain'), { recursive: true });
  await fs.cp(await templateFile('shared'), path.join(folder, 'shared'), { recursive: true });
  const { compileDomainPlan } = await import(pathToFileURL(await sharedFile('scripts', 'domain-plan.mjs')).href);
  const entities = ['Asset', 'RestrictedAsset'].map(name => ({ name, primaryField: 'name', fields: [{ name: 'name', type: 'text' }, { name: 'amount', type: 'number' }] }));
  const plan = compileDomainPlan({ schemaVersion: 1, audience: 'tob', app: { entities, roles: { defaultRole: 'operator', roles: {
    operator: { entities: { Asset: { read: true, create: true, update: true, delete: true }, RestrictedAsset: { read: true } } },
    observer: { entities: { Asset: { read: true } } },
  } } } });
  await fs.writeFile(path.join(folder, 'package.json'), '{"type":"module"}');
  await fs.writeFile(path.join(folder, 'server', 'manus-domain', 'plan.ts'), `export const domainPlan = ${JSON.stringify(plan)};`);
  await fs.writeFile(path.join(folder, 'probe.ts'), `
import assert from 'node:assert/strict';
import {domainRepository as repo} from './server/manus-domain/repository';
import {domainDatabase as db} from './server/manus-domain/database';
import {businessRules} from './server/manus-domain/business-rules';
import {domainPlan} from './server/manus-domain/plan';
const actor={id:'operator-one',role:'operator',tenantId:'tenant-one'};
const now=Date.now();db.prepare('INSERT INTO manus_records(entity,id,owner_id,tenant_id,version,data,created_at,updated_at) VALUES(?,?,?,?,1,?,?,?)').run('Asset','asset-one',actor.id,actor.tenantId,JSON.stringify({name:'Independent asset',amount:3.125}),now,now);
const snapshot=()=>JSON.stringify({rows:db.prepare('SELECT * FROM manus_records ORDER BY entity,id').all(),audit:db.prepare('SELECT * FROM manus_audit ORDER BY id').all()});
const before=snapshot();const calls=[];
if(${JSON.stringify(scenario)}==='no-widen'){
 businessRules.authorizeMutation=ctx=>{calls.push(ctx.operation);return true;};
 assert.throws(()=>repo.update('Asset','asset-one',{amount:8},1,{...actor,role:'observer'}));
 assert.equal(snapshot(),before);assert.equal(calls.length,0,'a rejected base grant must not call the veto');
}else if(${JSON.stringify(scenario)}==='delete-veto'){
 businessRules.authorizeMutation=ctx=>{calls.push(ctx.operation+':'+ctx.phase);if(ctx.operation==='delete'&&ctx.phase==='mutation'){assert.equal(db.isTransaction,true);return false;}return true;};
 assert.equal(repo.get('Asset','asset-one',actor)._canDelete,true);
 assert.throws(()=>repo.remove('Asset','asset-one',1,actor));
 assert.equal(snapshot(),before);assert.ok(calls.includes('delete:mutation'));
}else if(${JSON.stringify(scenario)}==='batch-rollback'){
 assert.equal(typeof repo.writeBatch,'function');
 businessRules.authorizeMutation=ctx=>{if(ctx.phase==='mutation')calls.push(ctx.operation);return true;};
 assert.throws(()=>repo.writeBatch([{entity:'Asset',id:'asset-one',expectedVersion:1,data:{amount:8.875}},{entity:'RestrictedAsset',data:{name:'Denied second write',amount:2}}],actor));
 assert.deepEqual(calls,['update'],'the permitted first mutation must actually run before the second is denied');
 assert.equal(snapshot(),before,'second rejection must roll back first row AND audit');
}else if(${JSON.stringify(scenario)}==='readonly-veto'){
 for(const operation of ['create','update','delete'])for(const phase of ['capability','mutation']){
  if(operation==='create'&&phase==='capability')continue;
  for(const target of ['actor',...(operation==='create'?[]:['record']),...(operation==='delete'?[]:['input','nested-input'])]){
   const submitted={name:'Immutable request',amount:8,metadata:{items:[{value:1}]}};let attempted=0;
   businessRules.authorizeMutation=ctx=>{
    if(ctx.operation!==operation||ctx.phase!==phase)return true;
    attempted++;
    if(target==='actor')ctx.actor.role='observer';
    else if(target==='record')ctx.record.amount=99;
    else if(target==='input')ctx.input.amount=99;
    else ctx.input.metadata.items[0].value=99;
    return true;
   };
   // Capability calls have no input; those payload mutations belong to the write phase.
   if(phase==='capability'&&(target==='input'||target==='nested-input'))continue;
   assert.throws(()=>operation==='create'?repo.create('Asset',submitted,actor):operation==='update'?repo.update('Asset','asset-one',submitted,1,actor):repo.remove('Asset','asset-one',1,actor),operation+':'+phase+':'+target);
   assert.ok(attempted>0);assert.equal(snapshot(),before);assert.equal(actor.role,'operator');
   assert.equal(submitted.amount,8);assert.equal(submitted.metadata.items[0].value,1);
  }
 }
}else if(${JSON.stringify(scenario)}==='binding-order'){
 const field={name:'name',sourceType:'text',logicalType:'text',nullable:false};
 domainPlan.entities.push({name:'Reviewer',primaryField:'name',fields:[field]},{name:'ReviewRequest',primaryField:'name',fields:[field,{name:'requester',sourceType:'relation',logicalType:'relation',relation:'Reviewer',nullable:false}]});
 const grant={read:'record.requester == user.subjectId',create:true};
 domainPlan.policies.push({id:'reviewer-bound',kind:'role',definition:{subject:{entity:'Reviewer'},entities:{Reviewer:{read:true},ReviewRequest:grant}}});
 for(const id of ['own-reviewer','other-reviewer'])db.prepare('INSERT INTO manus_records(entity,id,owner_id,tenant_id,version,data,created_at,updated_at) VALUES(?,?,?,?,1,?,1,1)').run('Reviewer',id,'bound-login',null,JSON.stringify({name:id}));
 const boundActor={id:'bound-login',role:'reviewer-bound',subjectId:'own-reviewer'};
 const original=snapshot();let beforeCalls=0;const seen=[];
 businessRules.beforeCreate=input=>{beforeCalls++;assert.equal(input.requester,'own-reviewer');return {...input,requester:'other-reviewer'};};
 businessRules.authorizeMutation=ctx=>{if(ctx.operation==='create'&&ctx.phase==='mutation'){seen.push(ctx.input.requester);return !ctx.input.requester;}return true;};
 assert.throws(()=>repo.create('ReviewRequest',{name:'Spoof',requester:'other-reviewer'},boundActor));assert.equal(snapshot(),original);assert.equal(beforeCalls,0);assert.deepEqual(seen,['other-reviewer']);
 grant.createFields=['name'];assert.throws(()=>repo.create('ReviewRequest',{name:'Whitelist',requester:'own-reviewer'},boundActor));assert.equal(snapshot(),original);assert.equal(seen.length,1);
 const created=repo.create('ReviewRequest',{name:'Omitted subject'},boundActor);assert.equal(created.requester,'own-reviewer');assert.equal(beforeCalls,1);assert.deepEqual(seen,['other-reviewer',undefined]);assert.equal(repo.get('ReviewRequest',created.id,boundActor).requester,'own-reviewer');
}else{
 delete businessRules.authorizeMutation;
 assert.equal(repo.update('Asset','asset-one',{amount:4.625},1,actor).amount,4.625);
 assert.equal(repo.remove('Asset','asset-one',2,actor).success,true);
}
console.log(JSON.stringify({scenario:${JSON.stringify(scenario)},calls,verified:true}));
`);
  const result = spawnSync(process.execPath, [tsx, path.join(folder, 'probe.ts')], { cwd: folder, env: { ...process.env, APP_DATA_DIR: path.join(folder, 'data') }, encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.equal(JSON.parse(result.stdout.trim()).verified, true);
}
for (const scenario of ['no-widen', 'delete-veto', 'batch-rollback', 'no-hook', 'binding-order', 'readonly-veto']) {
  test(`actual SQLite repository: ${scenario}`, needsRuntime, () => repositoryProbe(scenario));
}

// Execute the actual TSX component with a deterministic host; this is not a browser claim.
test('actual period renderer preserves status/approval and refuses locked or missing declarations', needsRuntime, async () => {
  const source = await fs.readFile(new URL('../template-fragment/structures/periodic-grid.tsx', import.meta.url), 'utf8');
  const declarationSource = readFileSync(await templateFile('client/src/business/declared-state.ts'), 'utf8');
  const declared = {};
  vm.runInNewContext(ts.transpileModule(declarationSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: declared });
  const config = { rowEntity: 'Laboratory', rowContextField: 'round', contextEntity: 'SurveyRound', contextStartField: 'begin', contextEndField: 'finish', rowField: 'laboratory', dateField: 'day', identityField: 'name', valueFields: ['samples'], editableStates: ['draft'] };
  function render(stateField, state = 'draft', failed = false) {
    const period = { id: 'round-one', name: 'Independent survey', begin: '2035-02-05', finish: '2035-02-06', [stateField || 'status']: state, _createRelated: { 'Laboratory.round': true } };
    const jsx = (type, props) => ({ type, props });
    const externals = {
      react: { useState: initial => [initial, () => {}] }, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
      '@/business/declared-state': declared,
      '@/business': { useRecords: entity => ({ data: entity === 'SurveyRound' ? [period] : [], isLoading: false, isError: failed, refetch() {} }), usePermissions: () => ({ canCreate: true, canUpdate: true, readableFields: true }), useWriteRecordBatch: () => ({ write: async () => [] }), useCreateRecord: () => ({ create: async () => ({}) }), useUpdateRecord: () => ({}), fieldContract: () => ({ label: 'Samples' }), ViewRoot: 'root', readableEntityFields: () => [], useRelationOptions: () => ({}), useRelationStates: () => ({}) },
      './record-form-dialog': { RecordFormDialog: 'form' }, './load-failure': { LoadFailure: 'failure' },
      './contract-i18n': { CONTRACT: { entities: [{ name: 'SurveyRound', stateField, primaryField: 'name' }, { name: 'Laboratory', label: 'Laboratories' }], stateMachines: [], locale: 'en' } },
      './copy': { pick: value => value.en }, './design-system': { PRIMARY_ACTION: '', SECONDARY_ACTION: '', PAGE_PAD: '', TITLE_PAGE: '' },
    };
    const exports = {};
    vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: name => { assert.ok(name in externals, name); return externals[name]; } });
    const tree = exports.PeriodicGrid({ view: { id: 'survey', title: 'Survey', entities: ['SampleCount'], periodicGrid: config } });
    const forms = []; const failures = [];
    function visit(node) { if (Array.isArray(node)) node.forEach(visit); else if (node?.props) { if (node.type === 'form') forms.push(node); if (node.type === 'failure') failures.push(node); visit(node.props.children); } }
    visit(tree);return { forms: forms.length, failures: failures.length };
  }
  assert.equal(render('status').forms, 1);
  assert.equal(render('approval').forms, 1);
  assert.equal(render('approval', 'signed').forms, 0);
  assert.equal(render(undefined).forms, 0);
  assert.deepEqual(render('approval', 'draft', true), { forms: 0, failures: 1 });
});
