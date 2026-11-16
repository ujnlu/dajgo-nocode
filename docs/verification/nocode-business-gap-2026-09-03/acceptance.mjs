// Run only against the isolated evaluation app. Supply demo logins via environment.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const app = process.env.LAB_TEST_APP;
const base = process.env.LAB_TEST_URL;
assert.ok(app && base && process.env.LAB_TEST_PASS && process.env.LAB_TEST_PIN);
async function rpc(name,input,session,mutation=false) {
 const url=new URL('/api/trpc/manusDomain.'+name,base);
 if(!mutation) url.searchParams.set('input',JSON.stringify({json:input??null}));
 const response=await fetch(url,{method:mutation?'POST':'GET',headers:{'content-type':'application/json',...(session?{'x-manus-test-persona':session}:{})},...(mutation?{body:JSON.stringify({json:input})}:{})});
 const body=await response.json(); return {status:response.status,data:body.result?.data?.json,error:body.error?.json?.message};
}
function ok(result) {assert.equal(result.status,200,result.error);return result.data;}
async function login(role){return ok(await rpc('evalSignIn',{identifier:process.env[`LAB_${role.toUpperCase()}_LOGIN`],passcode:process.env.LAB_TEST_PASS,pin:process.env.LAB_TEST_PIN},null,true)).session;}
test('Word template is applied, edited, persisted and audited; read-only roles and deleted templates are refused',async()=>{
 const admin=await login('admin'),tech=await login('technician'),doctor=await login('doctor');
 const query=async(name,input,session=admin)=>ok(await rpc(name,input,session));
 const patients=await query('list',{entity:'Patient'}),visits=await query('list',{entity:'Visit'}),orders=await query('list',{entity:'OrderedTest'});
 const order=orders.find(o=>o.status!=='Cancelled'); const visit=visits.find(v=>[v.id,v.visitNo].includes(order.visit));const patient=patients.find(p=>[p.id,p.pmpId].includes(visit.patient));
 const bytes=await readFile(path.join(app,'tests/fixtures/demo-template.docx'));
 const file=`data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;name=template.docx;sha256=${createHash('sha256').update(bytes).digest('hex')};base64,${bytes.toString('base64')}`;
 const template=ok(await rpc('create',{entity:'ResultTemplate',data:{name:'Template application acceptance',file}},admin,true));
 let result;
 try {
  const selected=await query('templateText',{entity:'Result',field:'values',templateId:template.id},tech);
  assert.ok(selected.text.trim().length>5); assert.equal(selected.templateId,template.id);
  assert.equal((await rpc('templateText',{entity:'Result',field:'values',templateId:template.id},doctor)).status,403);
  assert.notEqual((await rpc('templateText',{entity:'Result',field:'reviewingDoctor',templateId:template.id},tech)).status,200);
  const values=selected.text+'\nMeasured value: 42';
  result=ok(await rpc('create',{entity:'Result',data:{patient:patient.id,visit:visit.id,orderedTest:order.id,template:template.id,values}},tech,true));
  const saved=await query('get',{entity:'Result',id:result.id},tech);assert.equal(saved.values,values);assert.equal(saved.template,template.id);
  result=ok(await rpc('update',{entity:'Result',id:result.id,expectedVersion:saved.version,data:{values:values+'\nReviewed value: 43'}},tech,true));
  assert.match((await query('get',{entity:'Result',id:result.id},tech)).values,/Reviewed value: 43/);
  const activity=await query('history',{entity:'Result',id:result.id});assert.ok(JSON.stringify(activity).includes('update'));
  await rpc('remove',{entity:'ResultTemplate',id:template.id,expectedVersion:template.version},admin,true);
  assert.notEqual((await rpc('templateText',{entity:'Result',field:'values',templateId:template.id},tech)).status,200);
  assert.match((await query('get',{entity:'Result',id:result.id},tech)).values,/Reviewed value: 43/,'deleting source template must not erase entered results');
 } finally {
  if(result){const current=await rpc('get',{entity:'Result',id:result.id},admin);if(current.status===200) await rpc('remove',{entity:'Result',id:result.id,expectedVersion:current.data.version},admin,true);}
  const current=await rpc('get',{entity:'ResultTemplate',id:template.id},admin);if(current.status===200) await rpc('remove',{entity:'ResultTemplate',id:template.id,expectedVersion:current.data.version},admin,true);
 }
});
test('annual and all monthly reports reconcile independently to payments, refunds, credits, costs, expenses and balances',async()=>{
 const admin=await login('admin'),query=async(name,input)=>ok(await rpc(name,input,admin));
 const names=['Payment','Refund','Expense','OrderedTest','Visit','Supplier'];const data={};for(const entity of names)data[entity]=await query('list',{entity});
 const cents=value=>{assert.equal(typeof value,'number');assert.ok(Number.isFinite(value));return Math.round(value*100);};
 const visitOf=reference=>data.Visit.find(v=>[v.id,v.visitNo].includes(reference));
 const expected=Array.from({length:12},()=>({income:0,refunds:0,credits:0,supplierCost:0,expenses:0}));
 function add(date,key,amount){if(!String(date).startsWith('2026-'))return;const month=Number(date.slice(5,7));assert.ok(month>=1&&month<=12);expected[month-1][key]+=cents(amount);}
 for(const p of data.Payment)add(p.payDate,'income',p.amount);
 for(const r of data.Refund){add(r.date,'refunds',r.amount);add(r.date,'credits',r.creditAmount);}
 for(const e of data.Expense)add(e.date,'expenses',e.amount);
 for(const o of data.OrderedTest)if(o.status!=='Cancelled')add(visitOf(o.visit).visitDate,'supplierCost',o.supplierCost);
 for(const row of expected)row.profit=row.income-row.refunds-row.credits-row.supplierCost-row.expenses;
 const year=await query('report',{reportId:'financial-summary',year:2026});assert.equal(year.rows.length,12);
 for(let i=0;i<12;i++){
  const month=await query('report',{reportId:'financial-summary',year:2026,month:i+1});assert.equal(month.rows.length,1);
  for(const [key,value] of Object.entries(expected[i])){assert.equal(cents(year.rows[i].values[key]),value,`annual row ${i+1} ${key}`);assert.equal(cents(month.totals[key]),value,`month ${i+1} ${key}`);}
 }
 for(const key of Object.keys(expected[0]))assert.equal(cents(year.totals[key]),expected.reduce((sum,row)=>sum+row[key],0),key);
 for(const [key,entity] of [['patientDebt','Visit'],['supplierDebt','Supplier']])assert.equal(cents(year.snapshots.find(s=>s.key===key).value),data[entity].reduce((sum,row)=>sum+cents(row.balance),0),key);
 for(const role of ['technician','doctor'])assert.equal((await rpc('report',{reportId:'financial-summary',year:2026},await login(role))).status,403);
});
test('all three real label PDFs have distinct declared sizes, one page and identity fields; auto-name works without external credentials',async()=>{
 const admin=await login('admin');const labels=ok(await rpc('list',{entity:'Label'},admin));
 const require=createRequire(path.join(app,'package.json'));const pdfLib=require('pdf-lib'),fontkit=require('@pdf-lib/fontkit');
 const {recordPdf}=await import(pathToFileURL(path.join(app,'client/src/components/structures/record-pdf.ts')));
 const fontBytes=await readFile(process.env.LAB_TEST_FONT);await mkdir(path.join(app,'.manus/gap-documents'),{recursive:true});
 for(const [layoutId,size] of [['label-tube',[65,35]],['label-container',[80,50]],['label-slide',[70,50]]]){
  const document=ok(await rpc('document',{entity:'Label',id:labels[0].id,layoutId},admin));assert.equal(document.fields.length,5);assert.match(document.barcode,/^PMP\d+$/);
  const bytes=await recordPdf({...document,fontBytes},{pdfLib,fontkit});const parsed=await pdfLib.PDFDocument.load(bytes);assert.equal(parsed.getPageCount(),1);
  assert.ok(Math.abs(parsed.getPage(0).getWidth()*25.4/72-size[0])<.01);assert.ok(Math.abs(parsed.getPage(0).getHeight()*25.4/72-size[1])<.01);
  await writeFile(path.join(app,'.manus/gap-documents',layoutId+'.pdf'),bytes);
 }
 const suggestion=ok(await rpc('translateField',{entity:'Patient',field:'nameEn',text:'أحمد علي'},admin,true));assert.equal(suggestion.text,'Ahmad Ali');
});
