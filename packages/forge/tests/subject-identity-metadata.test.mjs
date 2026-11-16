import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,readFile,mkdir,writeFile} from 'node:fs/promises';import path from 'node:path';import {deriveDomain} from '../scripts/derive-domain.mjs';
const rootBase=path.resolve(process.env.DAJGO_TEST_TMPDIR ?? path.join(import.meta.dirname,'..','..','.test-artifacts'));
await mkdir(rootBase,{recursive:true});
for(const [entity,tenantField] of [['CrewMember','company'],['ClinicAccount','clinic']])test(`${entity} preserves tenant and activation metadata`,async()=>{
 const root=await mkdtemp(path.join(rootBase,'subject-proof-'));await mkdir(path.join(root,'forge'));await writeFile(path.join(root,'forge/brief.json'),JSON.stringify({domain:{generationLocale:{locale:'en-US'}}}));
 const subject={entity,roleField:'role',tenantField,activeWhen:{field:'status',values:['active']},bindRelations:false};
 const result=await deriveDomain(root,{name:'Workspace',locale:'en-US',entities:[{name:entity,label:entity,fields:[{name:'name',label:'Name',type:'text'},{name:tenantField,label:'Organization',type:'text'},{name:'role',label:'Role',type:'text'},{name:'status',label:'Status',type:'text'}]}],roles:{admin:{access:'*',subject}}},{prompt:entity});
 const definition=JSON.parse(await readFile(path.join(result.packDir,'app-definition.json'),'utf8'));assert.deepEqual(definition.app.roles.roles.admin.subject,subject);
});
test('ordinary role subject remains unchanged without tenant or active constraint',async()=>{
 const root=await mkdtemp(path.join(rootBase,'subject-proof-'));await mkdir(path.join(root,'forge'));await writeFile(path.join(root,'forge/brief.json'),JSON.stringify({domain:{generationLocale:{locale:'en-US'}}}));
 const subject={entity:'Editor',roleField:'role'};
 const result=await deriveDomain(root,{name:'Publication',locale:'en-US',entities:[{name:'Editor',label:'Editor',fields:[{name:'name',label:'Name',type:'text'}]}],roles:{admin:{access:'*',subject}}},{prompt:'Editor'});
 const definition=JSON.parse(await readFile(path.join(result.packDir,'app-definition.json'),'utf8'));assert.deepEqual(definition.app.roles.roles.admin.subject,subject);
});
