import test from 'node:test';
import assert from 'node:assert/strict';
import {register} from 'node:module';
process.env.VITEST='1';register('./adapter-resolver.mjs',import.meta.url);
const dir='../../shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const {domainPlan:plan}=await import(dir+'plan.ts');
plan.entities[0].fields.push({name:'privateKey',sourceType:'text',logicalType:'text',nullable:true,sensitive:true});
plan.entities[0].fields.push(
 {name:'publicLink',sourceType:'url',logicalType:'string',nullable:true,derived:true,valueTemplate:'{{ $app.publicUrl }}/tasks/{{ $record.title | urlencode }}'},
 {name:'privateLeak',sourceType:'text',logicalType:'string',nullable:true,derived:true,valueTemplate:'secret={{ $record.privateKey }}'},
 {name:'restrictedLabel',sourceType:'text',logicalType:'string',nullable:true,derived:true,restricted:true,valueTemplate:'ID-{{ $record.title }}'},
);
plan.policies.push({kind:'role',id:'template_reader',definition:{entities:{Task:{read:true,readFields:['title','restrictedLabel']}}}});
const {domainRepository:repo}=await import(dir+'repository.ts');
test('sensitive fields are omitted on create/get/list even without rollup fields',()=>{
 const actor={id:'reader',role:'operator'};const created=repo.create('Task',{title:'Private material',privateKey:'test-only-secret',status:'pending'},actor);
 assert.equal(repo.rows('Task').find(r=>r.id===created.id).privateKey,'test-only-secret');
 for(const row of [created,repo.get('Task',created.id,actor),repo.list('Task',actor).find(r=>r.id===created.id)])assert.equal(Object.hasOwn(row,'privateKey'),false);
});
test('derived links change deployment on existing SQLite rows and never expose sensitive source fields',()=>{
 const before=process.env.APP_PUBLIC_URL;const actor={id:'reader',role:'operator'};
 try {
  process.env.APP_PUBLIC_URL='https://public.example.org';
  const created=repo.create('Task',{title:'A public task',privateKey:'test-only-secret',status:'pending'},actor);
  assert.equal(created.publicLink,'https://public.example.org/tasks/A%20public%20task');
  assert.equal(created.privateLeak,null);
  const stored=JSON.stringify(repo.rows('Task').find(r=>r.id===created.id));
  process.env.APP_PUBLIC_URL='https://replacement.example.org/base';
  const read=repo.get('Task',created.id,actor);
  assert.equal(read.publicLink,'https://replacement.example.org/base/tasks/A%20public%20task');
  assert.equal(read.privateLeak,null);
  assert.equal(JSON.stringify(repo.rows('Task').find(r=>r.id===created.id)),stored);
  delete process.env.APP_PUBLIC_URL;
  assert.equal(repo.get('Task',created.id,actor).publicLink,null);
 } finally {if(before===undefined)delete process.env.APP_PUBLIC_URL;else process.env.APP_PUBLIC_URL=before;}
});
test('derived outputs retain restricted masks and cannot restore fields outside the read grant',()=>{
 const created=repo.create('Task',{title:'Private label material',status:'pending'},{id:'writer',role:'operator'});
 assert.equal(created.restrictedLabel,'ID-Private label material');
 const read=repo.get('Task',created.id,{id:'reader',role:'template_reader'});
 assert.notEqual(read.restrictedLabel,created.restrictedLabel);
 assert.match(read.restrictedLabel,/\*/u);
 assert.equal(Object.hasOwn(read,'publicLink'),false);
 assert.equal(Object.hasOwn(read,'privateLeak'),false);
});
