import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {compileDomainPlan} from '../../shared/scripts/domain-plan.mjs';
import {deriveDomain} from '../scripts/derive-domain.mjs';
function declaration(){
 const entities=[{name:'Account',label:'Accounts',primaryField:'name',fields:[
  {name:'name',type:'text'},{name:'email',type:'email'},{name:'password',type:'text'},
  {name:'access',type:'text',options:[{value:'member'},{value:'manager'}]},
  {name:'approval',type:'text',options:[{value:'approved'},{value:'pending'}]},
  {name:'office',type:'text'},
 ]},{name:'Work',label:'Work',primaryField:'name',fields:[{name:'name',type:'text'},{name:'account',type:'relation',relationEntity:'Account'}]}];
 for(const entity of entities)for(const field of entity.fields)field.label=field.name;
 const subject={entity:'Account',roleField:'access',tenantField:'office',activeWhen:{field:'approval',values:['approved']}};
 return {name:'Account desk',locale:'en-US',audience:'tob',entities,roles:{defaultRole:'member',roles:{
  member:{subject:structuredClone(subject),entities:{Account:{read:'record.id == user.subjectId',update:true,updateFields:['name','password']},Work:{create:true,read:'record.ownerId == user.id'}}},
  manager:{subject:structuredClone(subject),entities:{Account:{read:true,create:true,update:true,scope:'tenant',manageRoles:['member']}}},
 }}};
}
function compile(payload){return compileDomainPlan({audience:'tob',app:payload});}
test('account role and state metadata survives derivation even when subject inference finds the same entity',async()=>{
 const payload=declaration();const root=await mkdtemp(path.join(os.tmpdir(),'account-policy-derive-'));
 const result=await deriveDomain(root,payload,{prompt:'A member manages their own work and a manager creates office accounts.'});
 const def=JSON.parse(await readFile(path.join(result.packDir,'app-definition.json'),'utf8'));
 const roles=compileDomainPlan(def).policies.filter(p=>p.kind==='role');
 assert.deepEqual(roles.find(p=>p.id==='member').definition.subject,payload.roles.roles.member.subject);
 assert.deepEqual(roles.find(p=>p.id==='manager').definition.entities.Account.manageRoles,['member']);
});
test('compiler rejects invalid account role, state and tenant declarations before generation',()=>{
 for(const edit of [
  p=>{p.roles.roles.member.subject.roleField='unknown';},
  p=>{p.roles.roles.member.subject.tenantField='unknown';},
  p=>{p.roles.roles.member.subject.activeWhen.field='unknown';},
  p=>{p.roles.roles.member.subject.activeWhen.values=[];},
  p=>{p.roles.roles.manager.subject.roleField='name';},
  p=>{p.roles.roles.manager.entities.Account.manageRoles=['undeclared'];},
  p=>{p.roles.roles.manager.entities.Account.manageRoles='member';},
  p=>{delete p.roles.roles.manager.subject.roleField;},
 ]){const p=declaration();edit(p);assert.throws(()=>compile(p),/DOMAIN_PLAN_UNSUPPORTED.*account/i);}
 assert.doesNotThrow(()=>compile(declaration()));
});
