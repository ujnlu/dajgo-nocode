import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { scratchDir } from './paths.mjs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { draftDeliveryDecision, validateDeliveryDecision as validate, deliveryCommand, readDelivery } from '../scripts/delivery-decision.mjs';
import { frontendCommand, frontendRoute } from '../scripts/frontend-pipeline.mjs';
const decision=(text,mode='server')=>{const d=draftDeliveryDecision(text);d.mode=mode;d.evidence[0].mode=mode;d.evidence[0].purpose='business-authority';return d;};
const root=async request=>{const r=await scratchDir('delivery-decision-');await mkdir(path.join(r,'forge'));await writeFile(path.join(r,'forge/user-prompt.md'),request);return r;};

test('both modes require a frozen declaration, storage names do not route',()=>{
 for(const text of ['Save prescriptions in IndexedDB.','Remember archive filters in localStorage.','Create a server payroll system.','仅构建前端。']){
  assert.equal(validate(text).code,'DELIVERY_DECISION_REQUIRED');assert.equal(frontendRoute(text),false);
 }
 for(const [text,mode] of [['Local laboratory notebook saved in IndexedDB.','frontend-only'],['Warehouse data persists in the service.','server']]){
  assert.equal(validate(text,decision(text,mode)).delivery,mode);
  assert.equal(frontendRoute(text,decision(text,mode)),mode==='frontend-only');
 }
});

test('source hash, text, offsets, order and coverage all bind evidence',()=>{
 const text='🧪 Lab measurements persist in the service.\r\n\r\nPreferences live in localStorage.';
 const d=decision(text);assert.equal(validate(text,d).status,'ok');
 const edits=[x=>x.requestHash='0'.repeat(64),x=>x.evidence[0].text+='!',x=>x.evidence[0].start++,x=>x.evidence.reverse(),x=>x.evidence.pop(),x=>x.evidence[1].start=x.evidence[0].end-1];
 for(const edit of edits){const altered=structuredClone(d);edit(altered);assert.equal(validate(text,altered).status,'blocked');}
 assert.equal(validate(text.replaceAll('\r\n','\n'),d).code,'DELIVERY_REQUEST_CHANGED');
 assert.equal(validate(text+'\n',d).code,'DELIVERY_REQUEST_CHANGED');
});

test('future, caches and preferences cannot justify current delivery; mixed claims conflict',()=>{
 const text='Current patient records stay in the browser.\nFuture records may be stored remotely.';
 const d=decision(text,'frontend-only');d.evidence[1].scope='future';d.evidence[1].purpose='business-authority';d.evidence[1].mode='server';
 assert.equal(validate(text,d).delivery,'frontend-only');
 const futureOnly=structuredClone(d);futureOnly.mode='server';futureOnly.evidence[0].mode=null;assert.equal(validate(text,futureOnly).code,'DELIVERY_CURRENT_EVIDENCE_REQUIRED');
 const conflict=structuredClone(d);conflict.evidence[1].scope='current';assert.equal(validate(text,conflict).code,'DELIVERY_CONFLICT');
 for(const purpose of ['cache','preferences','other']){const v=decision(text);v.evidence[0].purpose=purpose;assert.equal(validate(text,v).code,'DELIVERY_EVIDENCE_INVALID');}
});

test('explicit exclusions cannot be suppressed by author scope labels or mode declarations',()=>{
 for(const text of ['仅构建前端；未来提供服务端审批。','No backend. Persist claims in a server.','Client-side only legal drafting tool.']){
  for(const scope of ['future','context','current']){const d=decision(text);d.evidence[0].scope=scope;assert.equal(validate(text,d).code,'DELIVERY_SERVER_EXCLUDED');}
 }
});

test('commands fail before compiler, manifest, fixtures and legacy bypass flags',async()=>{
 const text='仅构建前端；使用 IndexedDB。';const r=await root(text);
 for(const command of ['derive','scaffold','fixtures','verify','preview','smoke','judge'])assert.equal((await frontendCommand(command,r,{apply:true})).code,'DELIVERY_DECISION_REQUIRED');
 const cli=fileURLToPath(new URL('../nocode.mjs',import.meta.url));
 const invoked=spawnSync(process.execPath,[cli,'scaffold',r,'--allow-server-stack'],{encoding:'utf8'});
 assert.equal(invoked.status,1);assert.match(invoked.stdout,/DELIVERY_DECISION_REQUIRED/);
 const apply=spawnSync(process.execPath,[cli,'data',r,'--apply','--allow-server-stack'],{encoding:'utf8'});
 assert.equal(apply.status,1);assert.match(apply.stdout,/DELIVERY_DECISION_REQUIRED/);
 const d=decision(text,'server');await writeFile(path.join(r,'bad.json'),JSON.stringify(d));
 assert.equal((await deliveryCommand(r,path.join(r,'bad.json'))).code,'DELIVERY_SERVER_EXCLUDED');
 assert.equal((await readDelivery(r)).code,'DELIVERY_DECISION_REQUIRED');
});

test('decision authoring persists only valid declarations and edited request invalidates them',async()=>{
 const text='Dispatch records are authoritative in the service.';const r=await root(text);
 const draft=await deliveryCommand(r);assert.equal(draft.status,'needs-decision');assert.equal(draft.draft.mode,null);
 const d=decision(text);const input=path.join(r,'decision.json');await writeFile(input,JSON.stringify(d));
 assert.equal((await deliveryCommand(r,input)).status,'ok');assert.equal((await readDelivery(r)).delivery,'server');
 assert.equal(await frontendCommand('scaffold',r),null);
 await writeFile(path.join(r,'forge/user-prompt.md'),text+' Changed scope.');
 assert.equal((await frontendCommand('scaffold',r)).code,'DELIVERY_REQUEST_CHANGED');
 assert.deepEqual(JSON.parse(await readFile(path.join(r,'forge/delivery-decision.json'),'utf8')),d);
});

test('frontend manifest cannot override a server decision',async()=>{
 const text='Hospital admissions persist in the service.';const r=await root(text);await writeFile(path.join(r,'forge/delivery-decision.json'),JSON.stringify(decision(text)));
 assert.equal((await frontendCommand('derive',r,{manifest:'does-not-exist.json'})).code,'DELIVERY_MODE_MISMATCH');
});

test('valid frontend declarations still cannot enter server-only mutation commands',async()=>{
 const text='Client-side only ledger.';const r=await root(text);await writeFile(path.join(r,'forge/delivery-decision.json'),JSON.stringify(decision(text,'frontend-only')));
 const cli=fileURLToPath(new URL('../nocode.mjs',import.meta.url));
 for(const command of ['redomain','render','extend','repair','data','restore','compose']){
  const invoked=spawnSync(process.execPath,[cli,command,r,...(command==='data'?['--apply']:[]),'--allow-server-stack'],{encoding:'utf8'});
  assert.equal(invoked.status,1,command);assert.match(invoked.stdout,/FRONTEND_COMMAND_UNSUPPORTED/,command);
 }
 const invoked=spawnSync(process.execPath,[cli,'scaffold',r,'--allow-server-stack'],{encoding:'utf8'});
 assert.equal(invoked.status,1);assert.match(invoked.stdout,/FRONTEND_MANIFEST_REQUIRED/);
});
