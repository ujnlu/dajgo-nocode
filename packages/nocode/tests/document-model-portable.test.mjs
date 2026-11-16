import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {sharedFile} from './paths.mjs';
// Execute the shipped function via the install-aware asset resolver. No runtime packages,
// source-text matching or duplicated model implementation; repo permission tests remain separate.
const {buildRecordDocument}=await import(pathToFileURL(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/document-model.ts')));
const plan={entities:[
 {name:'Invoice',primaryField:'number',fields:[{name:'number'},{name:'customer',relation:'Customer'}]},
 {name:'Customer',primaryField:'name',fields:[{name:'name'},{name:'address'}]},
 {name:'Line',primaryField:'name',fields:[{name:'name'},{name:'customer',relation:'Customer'}]},
]};
function fixture(customer='c1') {
 const calls=[];
 const record={id:'i1',number:'INV-7',customer};
 const reader={get:(entity,ref)=>{
  calls.push([entity,ref]);
  if(entity==='Invoice') return record;
  if(ref==='c1') return {id:'c1',name:'S\u0327irket/Çağrı',address:'Address'};
  return {id:'decoy',name:ref,address:'WRONG ADDRESS'};
 },list:()=>[{name:'WRONG LINE',customer:undefined}]};
 const spec={id:'invoice',entity:'Invoice',kind:'receipt',label:'Invoice',parent:'customer',
  fields:[{label:'Address',field:'address',from:'parent'}],filename:{fields:[{field:'name',from:'parent'},{field:'number'}]}};
 return {calls,record,spec,run:()=>buildRecordDocument(plan,spec,'i1',reader)};
}
test('portable document names use declared fields, Unicode and the unchanged unconfigured fallback',()=>{
 const f=fixture();assert.equal(f.run().filename,'Şirket-Çağrı-INV-7');
 delete f.spec.filename;assert.equal(f.run().filename,'invoice-INV-7');
});
test('portable hidden/null/empty parent stays empty and never looks up missing-value names or lines',()=>{
 for(const value of [undefined,null,'']) {
  const f=fixture();f.record.customer=value;
  f.spec.groups=[{entity:'Line',via:'customer',reference:'parent',label:'Line',fields:[{label:'Name',field:'name'}]}];
  assert.deepEqual(f.run().fields,[['Address','']]);
  assert.equal(f.run().filename,'INV-7');
  assert.ok(f.calls.every(([entity])=>entity==='Invoice'));
  f.spec.filename.fields=[{field:'name',from:'parent'}];assert.equal(f.run().filename,'invoice');
 }
});
test('portable invalid schema and paths still fail when parent is hidden',()=>{
 const f=fixture();delete f.record.customer;
 f.spec.fields=[{label:'Invalid',field:'address.extra',from:'parent'}];assert.throws(f.run,/declared relations/);
 f.spec.fields=[];f.spec.filename.fields=[{field:'missing',from:'parent'}];assert.throws(f.run,/Unknown document field/);
 f.spec.parent='number';assert.throws(f.run,/declared relation/);
});

// 一个 `groups[].fields` 写成裸字符串的版式,以前让整份 PDF 500(`valueOf` 的第一句
// `path.split('.')` 拿到 `undefined`),而 `verify` 全绿 —— 与同一函数里 `summary` 写成
// 字符串、`barcode` 写成字符串两处已修的口子同形,这是第三处。出厂的 417 个行业包一个
// `documents[].groups` 都没有,所以没有任何一份产品替后来的作者踩过它:实测在一份微额
// 信贷交付(LJS Microcrédito,`justice-apps/ljs-r2`)上,`nocode smoke` 的收据检查报
// 「Contrato/contrato-emprestimo:服务端答 INTERNAL_SERVER_ERROR,没有可打印的内容」。
// 裸字符串只可能是字段名,标签取字段自己的 `label`。
test('portable group fields accept a bare field name and keep the declared label',()=>{
 const f=fixture();
 const named={entities:[...plan.entities.map(entity=>entity.name==='Line'
  ?{...entity,fields:[{name:'name',label:'Nome da linha'},{name:'customer',relation:'Customer'}]}
  :entity)]};
 f.spec.fields=[];
 f.spec.groups=[{entity:'Line',via:'customer',reference:'parent',label:'Linha',fields:['name']}];
 const reader={get:(entity,ref)=>entity==='Invoice'?f.record:{id:'c1',name:'c1',address:'A'},
  list:()=>[{name:'PRIMEIRA LINHA',customer:'c1'}]};
 assert.deepEqual(buildRecordDocument(named,f.spec,'i1',reader).fields,
  [['Linha 1','Nome da linha: PRIMEIRA LINHA']]);
 // 没有 label 的字段回落到字段名,而不是印 `undefined:`。
 assert.deepEqual(buildRecordDocument(plan,f.spec,'i1',reader).fields,
  [['Linha 1','name: PRIMEIRA LINHA']]);
 // 混写(一个对象 + 一个字符串)也要能读,而且形状说不出的项跳过而不是崩掉整份文档。
 f.spec.groups[0].fields=[{label:'Nome',field:'name'},'name',{label:'Sem campo'},null];
 assert.deepEqual(buildRecordDocument(plan,f.spec,'i1',reader).fields,
  [['Linha 1','Nome: PRIMEIRA LINHA · name: PRIMEIRA LINHA']]);
});
