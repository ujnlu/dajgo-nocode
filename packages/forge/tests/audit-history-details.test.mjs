import test from 'node:test';
import assert from 'node:assert/strict';
import {register} from 'node:module';
process.env.VITEST='1';register('./adapter-resolver.mjs',import.meta.url);
const dir='../../shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const {domainPlan:plan}=await import(dir+'plan.ts');
plan.policies.find(p=>p.id==='operator').definition.label='Safety officer';
plan.entities[0].fields.push({name:'secret',label:'Private credential',sourceType:'text',logicalType:'text',nullable:true,sensitive:true});
plan.entities[0].fields.push({name:'phone',label:'Private contact',sourceType:'text',logicalType:'text',nullable:true,restricted:true});
const {domainRepository:repo}=await import(dir+'repository.ts');
test('history includes human actor and real changes without sensitive values',()=>{
 const actor={id:'persona-operator',role:'operator'};
 let task=repo.create('Task',{title:'Initial report',status:'pending',secret:'do-not-publish'},actor);
 task=repo.update('Task',task.id,{title:'Reviewed report',secret:'still-private'},task.version,actor);
 const history=repo.history('Task',task.id,actor);const update=history.at(-1);
 assert.equal(update.actor.label,'Safety officer');assert.deepEqual(update.changes.find(c=>c.field==='title'),{field:'title',before:'Initial report',after:'Reviewed report'});
 assert.ok(!JSON.stringify(history).includes('do-not-publish'));assert.ok(!JSON.stringify(history).includes('still-private'));assert.ok(!update.changes.some(c=>c.field==='secret'));
});
test('read-only audit never reveals restricted values masked by ordinary record reads',()=>{
 const role=plan.policies.find(p=>p.id==='operator');
 const viewer=structuredClone(role);viewer.id='audit-viewer';viewer.definition={label:'Audit viewer',entities:{Task:{read:true,create:false,update:false,delete:false}}};plan.policies.push(viewer);
 const task=repo.create('Task',{title:'Private contact report',status:'pending',phone:'15550001234'},{id:'persona-operator',role:'operator'});
 const history=repo.history('Task',task.id,{id:'persona-audit-viewer',role:'audit-viewer'});
 assert.ok(!JSON.stringify(history).includes('15550001234'));
});
