import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
process.env.VITEST = '1';
register('../packages/forge/tests/adapter-resolver.mjs', import.meta.url);
const base = '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const { domainPlan: plan } = await import(`${base}plan.ts`);
const field = (name, extra={}) => ({name,sourceType:'text',logicalType:'string',nullable:true,...extra});
plan.entities = ['Receipt','Parcel'].flatMap(name => [
  {name,primaryField:'number',fields:[field('number'),field('customer',{sourceType:'relation',relation:`${name}Customer`}),field('secret',{sensitive:true})]},
  {name:`${name}Customer`,primaryField:'name',fields:[field('name'),field('address'),field('secret',{sensitive:true}),field('phone',{restricted:true}),field('owner')]},
  {name:`${name}Line`,primaryField:'name',fields:[field('name'),field('parent',{sourceType:'relation',relation:name}),field('secret',{sensitive:true})]},
]);
const grants = override => Object.fromEntries(plan.entities.map(e=>[e.name,{read:true,...override(e)}]));
plan.policies=[{kind:'role',id:'admin',definition:{access:'*'}},
 {kind:'role',id:'reader',definition:{entities:grants(()=>({}))}},
 {kind:'role',id:'hidden',definition:{entities:grants(e=>({readFields:e.name.endsWith('Customer')?['owner']:['number']}))}},
 {kind:'role',id:'hiddenName',definition:{entities:grants(e=>e.name.endsWith('Customer')?{readFields:['owner']}:{})}},
 {kind:'role',id:'hiddenParent',definition:{entities:grants(e=>e.name.endsWith('Customer')?{}:{readFields:['number']})}},
 {kind:'role',id:'denied',definition:{entities:grants(e=>({read:!e.name.endsWith('Customer')}))}},
 {kind:'role',id:'scoped',definition:{entities:grants(e=>({read:e.name.endsWith('Customer')?'record.owner == user.id':true}))}}];
plan.stateMachines=[];plan.workflows=[];plan.actions=[];
const {domainRepository:repo}=await import(`${base}repository.ts`);
const {domainDatabase:db}=await import(`${base}database.ts`);
const {buildRecordDocument}=await import(`${base}document-model.ts`);
test.after(()=>db.close());
const admin={id:'admin',role:'admin'};
function fixture(entity,name='Çağrı ŞİĞÖÜ ıüş') {
 const customer=repo.create(`${entity}Customer`,{name,secret:'NEVER-EXPORT',phone:'+905551234567',owner:'alice'},{...admin,id:'alice'});
 const record=repo.create(entity,{number:'DOC-2026-7',customer:customer.id,secret:'PRIVATE'},admin);
 return {record,customer,spec:{id:'download',entity,kind:'receipt',label:'Document',fields:[],filename:{fields:[{field:'customer.name'},{field:'number'}]}}};
}
function render(f,role='reader',id='alice') {
 const actor={role,id};
 return buildRecordDocument(plan,f.spec,f.record.id,{
  get:(entity,ref)=>repo.get(entity,ref,actor),
  list:entity=>{assert.ok(repo.permissions(entity,actor).canRead);return repo.list(entity,actor);},
 });
}
for(const entity of ['Receipt','Parcel']) {
 test(`${entity}: hidden, null and empty parent never resolve another customer's missing-value name`,()=>{
  for(const name of ['undefined','null']) repo.create(`${entity}Customer`,{name,address:'WRONG CUSTOMER ADDRESS'},admin);
  const f=fixture(entity);
  f.spec.parent='customer';
  f.spec.fields=[{label:'Address',field:'address',from:'parent'}];
  f.spec.filename.fields=[{field:'name',from:'parent'},{field:'number'}];
  assert.equal(render(f,'hiddenParent').filename,'DOC-2026-7');
  assert.deepEqual(render(f,'hiddenParent').fields,[['Address','']]);
  for(const missing of [undefined,null,'']) {
   const record=repo.create(entity,{number:'EMPTY-PARENT',...(missing===undefined?{}:{customer:missing})},admin);
   const result=render({...f,record});
   assert.equal(result.filename,'EMPTY-PARENT');assert.deepEqual(result.fields,[['Address','']]);
  }
  assert.equal(render(f).filename,'Çağrı ŞİĞÖÜ ıüş-DOC-2026-7');
  assert.throws(()=>render(f,'denied'),{code:'FORBIDDEN'});
  f.spec.fields=[{label:'Invalid',field:'missing',from:'parent'}];
  assert.throws(()=>render(f,'hiddenParent'),/Unknown document field/);
  f.spec.parent='number';assert.throws(()=>render(f),/declared relation/);
 });
 test(`${entity}: declared filename resolves Unicode display names through the real repository`,()=>{
  const f=fixture(entity);assert.equal(render(f).filename,'Çağrı ŞİĞÖÜ ıüş-DOC-2026-7');
  delete f.spec.filename;assert.equal(render(f).filename,'download-DOC-2026-7');
 });
 test(`${entity}: hidden relations and sensitive fields never become identifiers or raw secrets`,()=>{
  const f=fixture(entity);assert.equal(render(f,'hidden').filename,'DOC-2026-7');
  assert.equal(render(f,'hiddenName').filename,'DOC-2026-7');
  f.spec.filename.fields=[{field:'customer.secret'},{field:'secret'}];
  assert.equal(render(f).filename,'download');
  f.spec.filename.fields=[{field:'customer.phone'}];
  const masked=repo.get(`${entity}Customer`,f.customer.id,{role:'reader',id:'alice'}).phone;
  assert.notEqual(masked,'+905551234567');
  assert.equal(render(f).filename,masked.replace(/[<>:"/\\|?*]/g,'-'));
 });
 // c8acd560: the document belongs to the record's reader. A relation this role cannot read
 // (denied outright, or a row scoped to another owner) prints nothing -- not the name, not
 // a 403 on the whole receipt. The repository still refuses the row itself, and a `parent`
 // the role cannot read still refuses the whole document: only the path walk is forgiving.
 test(`${entity}: denied relation and foreign-owner read print nothing and leak nothing`,()=>{
  const f=fixture(entity);
  f.spec.fields=[{label:'Customer',field:'customer.name'},{label:'Secret',field:'customer.secret'}];
  for(const [role,id] of [['denied','alice'],['scoped','bob']]) {
   const result=render(f,role,id);
   assert.equal(result.filename,'DOC-2026-7',`${role}/${id}`);
   assert.deepEqual(result.fields,[['Customer',''],['Secret','']],`${role}/${id}`);
   assert.doesNotMatch(JSON.stringify(result),/Çağrı|NEVER-EXPORT/);
   assert.throws(()=>repo.get(`${entity}Customer`,f.customer.id,{role,id}),{code:'FORBIDDEN'});
  }
  assert.equal(render(f,'scoped','alice').filename,'Çağrı ŞİĞÖÜ ıüş-DOC-2026-7');
  f.spec.parent='customer';
  assert.throws(()=>render(f,'denied'),{code:'FORBIDDEN'});
  assert.throws(()=>render(f,'scoped','bob'),{code:'FORBIDDEN'});
 });
 test(`${entity}: illegal and unconfigured paths fail closed`,()=>{
  const f=fixture(entity);
  for(const path of ['customer.__proto__','customer.name.secret','customer.missing','customer.name.x.y','customer']) {
   f.spec.filename.fields=[{field:path}];assert.throws(()=>render(f),/document/i,path);
  }
 });
 test(`${entity}: names remove traversal, controls and bidi, normalize Unicode and bound UTF8 length`,()=>{
  const f=fixture(entity,'../Çağrı/Şirket\\\u0000\n\u202e');
  assert.equal(render(f).filename,'Çağrı-Şirket-DOC-2026-7');
  const long=fixture(entity,'İ'.repeat(200));
  assert.ok(Buffer.byteLength(render(long).filename,'utf8')<=180);
  assert.ok(render(long).filename.endsWith('-DOC-2026-7'));
  assert.equal(render(fixture(entity,'S\u0327irket')).filename,'Şirket-DOC-2026-7');
 });
 test(`${entity}: every authorized line precedes summary, with no raw sensitive fields`,()=>{
  const f=fixture(entity);
  for(let i=0;i<45;i++) repo.create(`${entity}Line`,{name:`Satır ${i}`,parent:f.record.id,secret:'NEVER-LINE'},admin);
  const other=fixture(entity);
  repo.create(`${entity}Line`,{name:'OTHER-DOCUMENT',parent:other.record.id},admin);
  f.spec.groups=[{entity:`${entity}Line`,via:'parent',label:'Kalem',fields:[{label:'Ad',field:'name'},{label:'Not',field:'secret'}]}];
  f.spec.summary=[{label:'Summary',field:'number'}];
  const result=render(f);
  assert.equal(result.fields.length,46);assert.deepEqual(result.fields.at(-1),['Summary','DOC-2026-7']);
  for(let i=0;i<45;i++) assert.ok(result.fields.some(([,value])=>value===`Ad: Satır ${i} · Not: `));
  assert.doesNotMatch(JSON.stringify(result),/NEVER-LINE|OTHER-DOCUMENT/);
  f.spec.parent='customer';f.spec.filename.fields=[{from:'parent',field:'name'},{field:'number'}];
  assert.equal(render(f).filename,'Çağrı ŞİĞÖÜ ıüş-DOC-2026-7');
 });
}
