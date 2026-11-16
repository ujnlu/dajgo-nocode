import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { deriveDomain } from '../scripts/derive-domain.mjs';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';
const payload={name:'Task desk',locale:'en-US',audience:'tob',entities:[{name:'Account',label:'Account',fields:[{name:'name',label:'Name',type:'text'}]},{name:'Task',label:'Task',fields:[{name:'name',label:'Name',type:'text'}]}]};
for(const shape of ['map','list'])test(`explicit subject and integration management survive ${shape} role normalization`,async()=>{
 const holder={label:'Worker',subject:{entity:'Account'},manageIntegrations:true,...(shape==='map'?{entities:{Task:{read:true,create:true}}}:{name:'worker',permissions:['Task:read','Task:create']})};
 const roles=shape==='map'?{defaultRole:'worker',roles:{worker:holder}}:[holder];
 const root=await mkdtemp(path.join(os.tmpdir(),'role-metadata-'));
 const result=await deriveDomain(root,{...payload,roles},{prompt:'Manage accounts and tasks'});
 const definition=JSON.parse(await readFile(path.join(result.packDir,'app-definition.json'),'utf8'));
 const role=compileDomainPlan(definition).policies.find(x=>x.kind==='role'&&x.id==='worker').definition;
 assert.deepEqual(role.subject,{entity:'Account'});assert.equal(role.manageIntegrations,true);
 assert.equal(role.entities.Task.read,true);assert.equal(role.access,undefined);
});
