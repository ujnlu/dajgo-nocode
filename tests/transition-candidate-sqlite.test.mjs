import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
process.env.VITEST='1';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {loadDomainModules} from './domain-modules.mjs';
const runtime=await mkdtemp(path.join(tmpdir(),'transition-candidate-runtime-'));
process.env.APP_DATA_DIR=path.join(runtime,'data');
// The domain modules import their siblings without an extension, which only the app's
// bundler resolves. Copying the tree verbatim stops working the moment one of them grows a
// value import of a sibling, so the shared loader supplies the rewritten closure instead.
const modules=await loadDomainModules(['repository','database','plan','business-rules']);
const {domainRepository:repo}=modules.repository;
const {domainDatabase:db}=modules.database;
const {domainPlan:plan}=modules.plan;
const {businessRules:rules}=modules['business-rules'];
const actor={id:'test-operator',role:'operator'};
const model=plan.entities.find(x=>x.name==='Task');
model.fields.push({name:'reason',label:'Reason',sourceType:'text',logicalType:'string',nullable:true},{name:'protectedMemo',label:'Memo',sourceType:'text',logicalType:'string',nullable:true});
const edge=plan.stateMachines.find(x=>x.entity==='Task').transitions[0];
const auditCount=()=>Number(db.prepare('SELECT count(*) n FROM manus_audit').get().n);
beforeEach(()=>{for(const k of Object.keys(rules))delete rules[k];db.exec('DELETE FROM manus_records; DELETE FROM manus_audit;');edge.requireFields=['reason'];});
function create(){return repo.create('Task',{title:'Candidate check',status:'pending',reason:'old reason',protectedMemo:'held'},actor);}
test('SQLite transition hook sees declared candidate fields and old record separately',()=>{
 const row=create();let seen;
 rules.beforeTransition=ctx=>{seen=ctx;assert.equal(ctx.values.reason,'new reason');assert.equal(ctx.values.status,'done');assert.equal(ctx.record.reason,'old reason');assert.equal(ctx.values.protectedMemo,'held');};
 repo.transition('Task',row.id,'done',row.version,actor,{reason:'new reason',protectedMemo:'forged'});
 assert.equal(repo.get('Task',row.id,actor).reason,'new reason');assert.equal(repo.get('Task',row.id,actor).protectedMemo,'held');assert.ok(seen);
});
test('undeclared transition input never reaches candidate or persisted row',()=>{
 edge.requireFields=[];const row=create();
 rules.beforeTransition=ctx=>assert.equal(ctx.values.reason,'old reason');
 repo.transition('Task',row.id,'done',row.version,actor,{reason:'forged'});
 assert.equal(repo.get('Task',row.id,actor).reason,'old reason');
});
test('candidate rejection rolls back related writes, original state and audit',()=>{
 const row=create();const count=auditCount();
 rules.beforeTransition=ctx=>{assert.equal(ctx.values.reason,'reject');db.prepare('UPDATE manus_records SET data=? WHERE entity=? AND id=?').run(JSON.stringify({title:'tampered',status:'done'}),'Task',row.id);throw Error('candidate refused');};
 assert.throws(()=>repo.transition('Task',row.id,'done',row.version,actor,{reason:'reject'}),/candidate refused/);
 const read=repo.get('Task',row.id,actor);assert.equal(read.title,'Candidate check');assert.equal(read.status,'pending');assert.equal(read.version,row.version);assert.equal(auditCount(),count);
});
test('afterUpdate and afterDelete still roll back record and audit',()=>{
 const row=create();const count=auditCount();
 rules.afterUpdate=()=>{throw Error('update refused');};
 assert.throws(()=>repo.update('Task',row.id,{title:'changed'},row.version,actor),/update refused/);
 assert.equal(repo.get('Task',row.id,actor).title,'Candidate check');assert.equal(auditCount(),count);
 rules.afterDelete=()=>{throw Error('delete refused');};
 assert.throws(()=>repo.remove('Task',row.id,row.version,actor),/delete refused/);
 assert.equal(repo.get('Task',row.id,actor).id,row.id);assert.equal(auditCount(),count);
});
plan.actions.push({id:'finish-candidate',entity:'Task',workflows:[],definition:{type:'update_status',statusField:'status',statusValue:'done'}});
test('command state move exposes normalized next state and previous row',()=>{
 const row=create();let seen;
 rules.beforeTransition=ctx=>{seen=ctx;assert.equal(ctx.record.status,'pending');assert.equal(ctx.values.status,'done');assert.equal(ctx.values.reason,'old reason');};
 repo.runAction('Task',row.id,'finish-candidate',row.version,actor);
 assert.ok(seen);assert.equal(repo.get('Task',row.id,actor).status,'done');
});
test('command candidate rejection preserves source and audit',()=>{
 const row=create();const count=auditCount();
 rules.beforeTransition=ctx=>{assert.equal(ctx.values.status,'done');throw Error('command refused');};
 assert.throws(()=>repo.runAction('Task',row.id,'finish-candidate',row.version,actor),/command refused/);
 assert.equal(repo.get('Task',row.id,actor).status,'pending');assert.equal(auditCount(),count);
});
