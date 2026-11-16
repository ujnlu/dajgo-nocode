import { forgeFile, sharedFile } from './paths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const file=await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/record-lookup.ts');
const source=fs.existsSync(file)?fs.readFileSync(file,'utf8'):'';
const load=()=>{assert.ok(source.includes('lookupRecords'),'generic lookup policy is implemented');return import(file)};
const policy={identityField:'serial',suffixLength:4,fields:['serial','building','room','note'],priority:{field:'kind',multiField:'kinds',values:['exempt','staff','resident']},sort:[{field:'vip',dir:'desc'},{field:'active',dir:'desc'}]};
test('lookup uses exact identity before substring and preserves duplicate registrations',async()=>{const {lookupRecords}=await load();const rows=[{id:'1',serial:'AA1234'},{id:'2',serial:'AA1234'},{id:'3',serial:'AA12345'}];assert.deepEqual(lookupRecords(rows,'AA1234',policy).map(x=>x.id),['1','2']);});
test('suffix returns all candidates ordered by category then flag then activity',async()=>{const {lookupRecords}=await load();const rows=[{id:'1',serial:'AA1234',kind:'resident',vip:true},{id:'2',serial:'BB1234',kind:'staff',vip:false},{id:'3',serial:'CC1234',kind:'exempt',vip:false},{id:'4',serial:'DD1234',kind:'resident',vip:true,active:'2026-09-03'}];assert.deepEqual(lookupRecords(rows,'1234',policy).map(x=>x.id),['3','2','4','1']);});
test('compound search matches across declared columns',async()=>{const {lookupRecords}=await load();assert.equal(lookupRecords([{building:'101',room:'1203'}],'101 1203',policy).length,1)});
test('multi category normalizes to declared priority on writes',async()=>{const {normalizeLookupData}=await load();assert.equal(normalizeLookupData({kind:'resident',kinds:['staff','exempt']},policy).kind,'exempt')});
test('unconfigured entities preserve records and writes',async()=>{const {normalizeLookupData,lookupRecords}=await load();const rows=[{id:2},{id:1}];assert.deepEqual(lookupRecords(rows,'',undefined),rows);assert.deepEqual(normalizeLookupData({name:'a'},undefined),{name:'a'})});
test('entity lookup policy survives public projection without exposing evaluation credentials', async()=>{const {projectContract}=await import(await forgeFile('scripts/open-shell.mjs'));const contract=projectContract({app:{name:'Library',locale:'en-US',entities:[{name:'Book',primaryField:'id',fields:[{name:'id',type:'text'}],lookup:policy}],views:[],evalAccess:{passcode:'hidden'},roleLandingViews:{staff:'catalog'}}});assert.equal(contract.entities[0].lookup.identityField,'serial');assert.deepEqual(contract.roleLandingViews,{staff:'catalog'});assert.equal(contract.evalAccess,undefined)});
test('four digit room search is not erased by an absent identity suffix',async()=>{const {lookupRecords}=await load();const rows=[{serial:'AA1234',building:'101',room:'1002'}];assert.equal(lookupRecords(rows,'1002',policy).length,1)});
test('the multi-select set decides the priority column when it is present, so an edit that drops a class can demote the record',async()=>{const {normalizeLookupData}=await load();
  // 上一次归一把单值列写成了 staff;编辑时多选里只剩 resident,记录要退回 resident 而不是永远停在 staff。
  assert.equal(normalizeLookupData({kind:'staff',kinds:['resident']},policy).kind,'resident');
  // 多选为空时单值列就是答案 —— 没有集合可投影。
  assert.equal(normalizeLookupData({kind:'staff',kinds:[]},policy).kind,'staff');
  assert.equal(normalizeLookupData({kind:'exempt'},policy).kind,'exempt');
  // 一个不在优先级表里的值不改写。
  assert.deepEqual(normalizeLookupData({kind:'visitor',kinds:['visitor']},policy),{kind:'visitor',kinds:['visitor']});
});
