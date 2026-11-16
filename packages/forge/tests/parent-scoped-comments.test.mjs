import test from 'node:test';
import assert from 'node:assert/strict';
import {register} from 'node:module';
process.env.VITEST='1';register('./adapter-resolver.mjs',import.meta.url);
const dir='../../shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const {domainPlan:plan}=await import(dir+'plan.ts');
plan.entities.push({name:'Comment',label:'Comment',primaryField:'body',fields:[{name:'body',sourceType:'text',logicalType:'text',nullable:false},{name:'task',sourceType:'relation',logicalType:'relation',relation:'Task',nullable:false}]});
for(const policy of plan.policies.filter(p=>['member','operator'].includes(p.id))){policy.definition.entities??={};policy.definition.entities.Comment={read:true,create:true,update:'own',parentScope:'task'};}
const {domainRepository:repo}=await import(dir+'repository.ts');
const operator={id:'op',role:'operator'},a={id:'a',role:'member'},b={id:'b',role:'member'};
test('participants see each other comments only while they can read the parent',()=>{
 const task=repo.create('Task',{title:'Discussion',status:'pending'},a);
 const response=repo.create('Comment',{body:'Reviewer response',task:task.id},operator);
 assert.equal(repo.get('Comment',response.id,a).body,'Reviewer response');assert.equal(repo.list('Comment',a).length,1);assert.throws(()=>repo.get('Comment',response.id,b));assert.throws(()=>repo.history('Comment',response.id,b));assert.equal(repo.list('Comment',b).length,0);
 const count=repo.rows('Comment').length;assert.throws(()=>repo.create('Comment',{body:'Cross-event intrusion',task:task.id},b));assert.equal(repo.rows('Comment').length,count);
 repo.remove('Task',task.id,task.version,operator);assert.throws(()=>repo.get('Comment',response.id,a));
});
test('editing a comment cannot move it to an unreadable parent',()=>{
 const own=repo.create('Task',{title:'Own',status:'pending'},a),other=repo.create('Task',{title:'Other',status:'pending'},b);
 const comment=repo.create('Comment',{body:'Own comment',task:own.id},a);
 assert.throws(()=>repo.update('Comment',comment.id,{task:other.id},comment.version,a));assert.equal(repo.get('Comment',comment.id,a).task,own.id);
});
