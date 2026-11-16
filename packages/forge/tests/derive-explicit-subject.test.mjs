import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {deriveDomain} from '../scripts/derive-domain.mjs';
const entities=[{name:'Person',label:'Person',primaryField:'name',fields:[{name:'name',label:'Name',type:'text'}]},{name:'WorkItem',label:'Work item',primaryField:'title',fields:[{name:'title',label:'Title',type:'text'},{name:'requester',label:'Requester',type:'relation',relationEntity:'Person'}]}];
async function compile(roles){const root=await mkdtemp(path.join(tmpdir(),'derive-subject-'));await mkdir(path.join(root,'forge'));await writeFile(path.join(root,'forge/brief.json'),JSON.stringify({domain:{generationLocale:{locale:'en-US',languageSource:'script'}}}));await deriveDomain(root,{name:'Work requests',locale:'en-US',audience:'tob',entities,roles},{prompt:'Build a work item system with people and requesters'});return JSON.parse(await readFile(path.join(root,'local-packs/tob/work-requests/app-definition.json'),'utf8'));}
for(const [name,roles] of Object.entries({map:{requester:{label:'Requester',subject:{entity:'Person'},entities:{Person:{read:'record.id == user.subjectId'},WorkItem:{read:'record.requester == user.subjectId',create:true}}}},list:[{name:'requester',label:'Requester',subject:{entity:'Person'},permissions:['Person:read','WorkItem:read','WorkItem:create']}]})){
 test('explicit actor subject survives '+name+' role normalization',async()=>{const d=await compile(roles);assert.deepEqual(d.app.roles.roles.requester.subject,{entity:'Person'});});
}
test('an explicit subject must refer to a declared entity',async()=>{await assert.rejects(()=>compile({requester:{subject:{entity:'Missing'},entities:{WorkItem:{read:true}}}}),/subject.*Missing.*declared/i);});
test('shared account role discriminator and explicit binding opt-out survive compilation',async()=>{
 const d=await compile({requester:{subject:{entity:'Person',roleField:'role',bindRelations:false},entities:{WorkItem:{read:true}}}});
 assert.deepEqual(d.app.roles.roles.requester.subject,{entity:'Person',roleField:'role',bindRelations:false});
});
