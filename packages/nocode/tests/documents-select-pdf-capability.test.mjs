import test from 'node:test';import assert from 'node:assert/strict';import {capabilityPlan} from '../scripts/lib/capability-plan.mjs';
test('declared receipt and label documents compile their PDF implementation without prose keywords',()=>{for(const contract of [{documents:[{id:'dispatch-slip',entity:'Shipment',kind:'receipt'}]},{app:{documents:[{id:'sample-label',entity:'LabSample',kind:'label'}]}}]){const p=capabilityPlan({contract,request:'运营管理'});assert.ok(p.capabilities.includes('document.pdf'));assert.ok(p.packages.includes('pdf-lib@1.17.1'))}});
test('ordinary unrelated models and empty document declarations do not add PDF',()=>{for(const contract of [{entities:[{name:'PdfArticle'}]},{documents:[]},{documents:'PDF'}])assert.ok(!capabilityPlan({contract}).capabilities.includes('document.pdf'))});

import {mkdir, writeFile, readFile, rm} from 'node:fs/promises';
import path from 'node:path';
import {scratchDir} from './paths.mjs';
import {refreshDocumentCapabilities} from '../scripts/lib/capability-plan.mjs';
test('render refresh reads service-side document declarations and declares dependencies without erasing other capabilities',async()=>{
 const root=await scratchDir('document-capability-');
 try {await mkdir(path.join(root,'industry'));await mkdir(path.join(root,'.manus'));
 await writeFile(path.join(root,'package.json'),'{}');
 await writeFile(path.join(root,'.manus/capability-plan.json'),JSON.stringify({capabilities:['import.xlsx'],packages:['xlsx@0.18.5'],languagePacks:[]}));
 await writeFile(path.join(root,'industry/final-app-definition.json'),JSON.stringify({app:{documents:[{id:'sample',entity:'Sample',kind:'label'}]}}));
 const plan=await refreshDocumentCapabilities(root);
 assert.deepEqual(plan.capabilities,['document.pdf','import.xlsx']);
 assert.equal(JSON.parse(await readFile(path.join(root,'package.json'),'utf8')).dependencies['pdf-lib'],'1.17.1');
 await writeFile(path.join(root,'industry/final-app-definition.json'),'{');
 await assert.rejects(()=>refreshDocumentCapabilities(root),SyntaxError);
 }finally{await rm(root,{recursive:true,force:true});}
});
