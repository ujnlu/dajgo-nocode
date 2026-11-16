import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import path from 'node:path';import {sharedFile,scratchDir,tsxRuntimeTypeScript} from './paths.mjs';import {spawnSync} from 'node:child_process';import {DatabaseSync} from 'node:sqlite';
const ts=tsxRuntimeTypeScript();
const needsRuntime=ts?{}:{skip:'NOT VERIFIED: TypeScript is unavailable; set NOCODE_TSX_RUNTIME to an installed generated app.'};
const base=await sharedFile('ProviderAdapters','local-sqlite','server','manus-domain');
function runtime(){
 const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(base,'actor-subject.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports});
 const router=fs.readFileSync(path.join(base,'router.ts'),'utf8');const source=router.slice(router.indexOf('function withDemoSubject('),router.indexOf('/** 演示身份要补齐'));
 return {model:exports,bind(plan,rows,actor){const context={exports:{},domainRepository:{subject:value=>exports.actorSubject(plan,value,entity=>rows[entity]??[]),rows:entity=>rows[entity]??[]},demoPersonaSubjects:new Map()};vm.runInNewContext(ts.transpileModule(source+'\nexport {withDemoSubject};',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,context);return context.exports.withDemoSubject(actor);}};
}
for(const [entity,role,field] of [['Operator','cashier','operator'],['Member','learner','student']])test(`${entity}: no-seed identity reads own persisted relation by id and alias`,needsRuntime,()=>{
 const {model,bind}=runtime();const plan={entities:[{name:entity,primaryField:'code',fields:[]}],policies:[{kind:'role',id:role,definition:{subject:{entity}}}]};const actor={id:'signed-user',role};const row={id:'subject-91',code:'KEY-37',_ownerId:'signed-user',createdAt:1};const bound=bind(plan,{[entity]:[row]},actor);
 assert.equal(bound.subjectId,row.id);assert.equal(bound.subjectIdentity,row.code);
 assert.equal(model.recordPermissionExpressionMatches(`record.${field} == user.subjectId`,{[field]:row.id},bound),true);
 assert.equal(model.recordPermissionExpressionMatches(`record.${field} == user.subjectId`,{[field]:row.code},bound),true);
 assert.equal(model.recordPermissionExpressionMatches(`record.${field} == user.subjectId`,{[field]:'someone-else'},bound),false);
 assert.equal(bind(plan,{[entity]:[{...row,_ownerId:'other-user'}]},actor).subjectId,undefined);
 assert.equal(bind(plan,{[entity]:[row]},{id:'signed-user',role:'unrelated-role'}).subjectId,undefined);
 assert.equal(bind(plan,{[entity]:[row,{...row,id:'ambiguous-second'}]},actor).subjectId,undefined);
 assert.equal(bind(plan,{[entity]:[]},actor).subjectId,undefined);
});
test('explicit subject is retained and renamed identity refreshed from persisted row',needsRuntime,()=>{const {bind}=runtime();const plan={entities:[{name:'Profile',primaryField:'name',fields:[]}],policies:[{kind:'role',id:'customer',definition:{subject:{entity:'Profile'}}}]};const actor={id:'u',role:'customer',subjectId:'account-7',subjectIdentity:'old'};const result=bind(plan,{Profile:[{id:'account-7',name:'renamed',_ownerId:'admin',createdAt:1}]},actor);assert.equal(result.subjectId,'account-7');assert.equal(result.subjectIdentity,'renamed');});

test('two cold no-seed processes recover both models from a read-only persisted database',needsRuntime,async()=>{
 const folder=await scratchDir('persisted-subject-');const file=path.join(folder,'subjects.sqlite');const db=new DatabaseSync(file);
 db.exec('CREATE TABLE subjects(entity TEXT, id TEXT, owner TEXT, data TEXT)');
 for(const entity of ['Operator','Member'])db.prepare('INSERT INTO subjects VALUES(?,?,?,?)').run(entity,entity+'-id','signed-'+entity,JSON.stringify({code:entity+'-code'}));db.close();
 const modelSource=ts.transpileModule(fs.readFileSync(path.join(base,'actor-subject.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const router=fs.readFileSync(path.join(base,'router.ts'),'utf8');const bindingSource=ts.transpileModule(router.slice(router.indexOf('function withDemoSubject('),router.indexOf('/** 演示身份要补齐'))+'\nexport {withDemoSubject};',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const worker=`const vm=require('node:vm'),{DatabaseSync}=require('node:sqlite');if(process.env.MANUS_INITIAL_DATA!=='0')throw Error('seeding enabled');const db=new DatabaseSync(process.argv[1],{readOnly:true});const exportsModel={};vm.runInNewContext(${JSON.stringify(modelSource)},{exports:exportsModel});const result=[];for(const entity of ['Operator','Member']){const plan={entities:[{name:entity,primaryField:'code',fields:[]}],policies:[{kind:'role',id:'member',definition:{subject:{entity}}}]};const rows=name=>db.prepare('SELECT * FROM subjects WHERE entity=?').all(name).map(r=>({...JSON.parse(r.data),id:r.id,_ownerId:r.owner,createdAt:1}));const context={exports:{},demoPersonaSubjects:new Map(),domainRepository:{rows,subject:a=>exportsModel.actorSubject(plan,a,rows)}};vm.runInNewContext(${JSON.stringify(bindingSource)},context);result.push(context.exports.withDemoSubject({id:'signed-'+entity,role:'member'}));}db.close();process.stdout.write(JSON.stringify(result));`;
 const before=fs.readFileSync(file);
 for(let restart=0;restart<2;restart++){const run=spawnSync(process.execPath,['-e',worker,file],{env:{...process.env,MANUS_INITIAL_DATA:'0'},encoding:'utf8'});assert.equal(run.status,0,run.stderr);const actors=JSON.parse(run.stdout);assert.deepEqual(actors.map(a=>a.subjectId),['Operator-id','Member-id']);assert.deepEqual(actors.map(a=>a.subjectIdentity),['Operator-code','Member-code']);}
 assert.deepEqual(fs.readFileSync(file),before);
});
