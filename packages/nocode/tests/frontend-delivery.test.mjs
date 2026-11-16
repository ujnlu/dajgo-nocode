import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { scratchDir } from './paths.mjs';
import path from 'node:path';
import { frontendRoute, validateManifest, scaffoldFrontend, frontendCommand, deriveFrontend } from '../scripts/frontend-pipeline.mjs';
import { draftDeliveryDecision } from '../scripts/delivery-decision.mjs';
const request='Create a client-side only local JSON inventory tool. No backend.';
const manifest={schemaVersion:1,id:'stock-demo',name:'Stock demo',locale:'en',roles:['owner','admin','member'],groupLabel:'Workspace',recordLabel:'Movement',views:[{path:'/dashboard',title:'Overview',kind:'dashboard'},{path:'/expenses',title:'Movements',kind:'records'}],seed:{groups:[{id:'g1',name:'Workshop'}],users:[{id:'u1',name:'Reviewer',email:'demo@example.test',password:'Demo!2026',role:'owner',groupId:'g1'}],records:[],categories:[],vendors:[],budgets:[]}};
const decision=draftDeliveryDecision(request);decision.mode='frontend-only';decision.evidence[0].mode='frontend-only';decision.evidence[0].purpose='delivery';
async function authorize(root){await writeFile(path.join(root,'forge/user-prompt.md'),request);await writeFile(path.join(root,'forge/delivery-decision.json'),JSON.stringify(decision));const input=path.join(root,'manifest-input.json');await writeFile(input,JSON.stringify(manifest));assert.equal((await deriveFrontend(root,input)).status,'ok');}
test('explicit local delivery routes before the server compiler',()=>{assert.equal(frontendRoute(request,decision),true);assert.equal(frontendRoute('Build a server authenticated inventory tool'),false)});
test('manifest refuses unknown renderers and invalid record amounts',()=>{assert.throws(()=>validateManifest({...manifest,views:[{path:'/x',kind:'invented'}]}),/view/);assert.throws(()=>validateManifest({...manifest,seed:{...manifest.seed,records:[{id:'r',amount:-1}]}}),/amount/)});
test('same frontend compiler emits a different domain without server artifacts',async()=>{const root=await scratchDir('nocode-client-');await mkdir(path.join(root,'forge'));await writeFile(path.join(root,'forge/user-prompt.md'),request);await writeFile(path.join(root,'forge/frontend-manifest.json'),JSON.stringify(manifest));await authorize(root);const result=await scaffoldFrontend(root);assert.equal(result.status,'ok');const app=path.join(root,'generated-app');assert.ok((await readFile(path.join(app,'index.html'),'utf8')).includes('Stock demo'));assert.ok(!(await readdir(app)).includes('server'));assert.equal(JSON.parse(await readFile(path.join(app,'manifest.json'))).name,'Stock demo');assert.deepEqual(JSON.parse(await readFile(path.join(app,'data/seed.json'))).records,[])});
test('declared paths and labels remain data, duplicate page kinds are refused',()=>{const alternate={...manifest,groupLabel:'Studio',recordLabel:'Movement',views:[{path:'/overview',title:'Studio overview',kind:'dashboard'},{path:'/movements',title:'Movements',kind:'records'}]};assert.equal(validateManifest(alternate).views[1].path,'/movements');assert.throws(()=>validateManifest({...alternate,views:[...alternate.views,{path:'/other',kind:'records'}]}),/duplicate/);assert.throws(()=>validateManifest({...alternate,groupLabel:'<script>'}),/label/)});

test('fixture planning leaves existing local input untouched until apply', async()=>{
 const root=await scratchDir('nocode-client-plan-');
 await mkdir(path.join(root,'forge'));
 await writeFile(path.join(root,'forge/frontend-manifest.json'),JSON.stringify(manifest));
 await authorize(root);
 await scaffoldFrontend(root);
 const seedFile=path.join(root,'generated-app/data/seed.json');
 await writeFile(seedFile,'{"reviewed":true}');
 const report=await frontendCommand('fixtures',root,{apply:false});
 assert.equal(report.applied,false);
 assert.equal(await readFile(seedFile,'utf8'),'{"reviewed":true}');
 await frontendCommand('fixtures',root,{apply:true});
 assert.deepEqual(JSON.parse(await readFile(seedFile,'utf8')),manifest.seed);
});

test('frontend preview rejects invalid ports before starting a process',async()=>{
 const {previewFrontend}=await import('../scripts/frontend-preview.mjs');
 for(const port of [0,-1,65536,NaN,4.5])await assert.rejects(()=>previewFrontend('/unused',{port}),/integer/);
});

test('request, decision and manifest changes each reject stale frontend generations',async()=>{
 const root=await scratchDir('nocode-client-binding-');await mkdir(path.join(root,'forge'));await authorize(root);await scaffoldFrontend(root);
 const decisionPath=path.join(root,'forge/delivery-decision.json');
 const edited=structuredClone(decision);edited.evidence[0].purpose='business-authority';
 await writeFile(decisionPath,JSON.stringify(edited));
 assert.equal((await frontendCommand('fixtures',root,{apply:true})).code,'FRONTEND_MANIFEST_STALE');
 const input=path.join(root,'manifest-input.json');await deriveFrontend(root,input);
 assert.equal((await frontendCommand('verify',root)).code,'FRONTEND_GENERATION_STALE');
 await scaffoldFrontend(root);assert.equal((await frontendCommand('fixtures',root)).status,'ok');
 const changed={...manifest,name:'Changed'};await writeFile(path.join(root,'forge/frontend-manifest.json'),JSON.stringify(changed));
 assert.equal((await frontendCommand('scaffold',root)).code,'FRONTEND_MANIFEST_STALE');
 await writeFile(path.join(root,'forge/user-prompt.md'),request+' New requirement.');
 assert.equal((await frontendCommand('preview',root)).code,'DELIVERY_REQUEST_CHANGED');
});

test('frontend generation refuses to mix existing server artifacts',async()=>{
 const root=await scratchDir('nocode-client-server-conflict-');await mkdir(path.join(root,'forge'));await authorize(root);await mkdir(path.join(root,'generated-app/server'),{recursive:true});
 assert.equal((await scaffoldFrontend(root)).code,'FRONTEND_OUTPUT_CONFLICT');
});
