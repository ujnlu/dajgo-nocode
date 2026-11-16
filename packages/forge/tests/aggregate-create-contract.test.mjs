import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const AGGREGATE_CREATE = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/aggregate-create.ts');
const { aggregateChildren, assertAggregateTotals } = await import(pathToFileURL(AGGREGATE_CREATE));
const spec={children:[{entity:'Line',via:'order',min:1},{entity:'Tender',via:'order',min:1}],equalTotals:[{left:'amount',right:'paid'}]};
test('aggregate requires declared child groups and cannot accept undeclared entities',()=>{
 assert.throws(()=>aggregateChildren(spec,{}),/Line/);
 assert.throws(()=>aggregateChildren(spec,{Line:[{}],Tender:[{}],User:[{}]}),/User/);
 assert.deepEqual(aggregateChildren(spec,{Line:[{quantity:2}],Tender:[{amount:5}]}).map(x=>x.entity),['Line','Tender']);
});
test('financial equality rejects under/over-payment, NaN, and absent totals',()=>{
 for(const paid of [9.99,10.01,NaN,undefined]) assert.throws(()=>assertAggregateTotals(spec,{amount:10,paid}),/amount.*paid/);
 assert.doesNotThrow(()=>assertAggregateTotals(spec,{amount:0.3,paid:0.1+0.2}));
});

test('aggregate edit rejects stale, missing and injected child versions',async()=>{
 const { assertAggregateVersions }=await import(pathToFileURL(AGGREGATE_CREATE));
 const current={Line:[{id:'line-1',version:2}],Tender:[{id:'pay-1',version:1}]};
 assert.doesNotThrow(()=>assertAggregateVersions(spec,{Line:{'line-1':2},Tender:{'pay-1':1}},current));
 for(const versions of [{}, {Line:{'line-1':1},Tender:{'pay-1':1}}, {Line:{'line-1':2,other:1},Tender:{'pay-1':1}}])assert.throws(()=>assertAggregateVersions(spec,versions,current),/changed|version/);
});

// Exercise the transaction boundary as well as the pure version contract.
const {register}=await import('node:module');
process.env.VITEST='1';register('./adapter-resolver.mjs',import.meta.url);
const dir='../../shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const {domainPlan:plan}=await import(dir+'plan.ts');
const field=(name,type='text',extra={})=>({name,label:name,sourceType:type,logicalType:type==='number'?'number':'string',nullable:false,...extra});
plan.entities.push({name:'AggregateOrder',primaryField:'name',fields:[field('name'),field('limit','number'),
 field('amount','number',{nullable:true,rollup:{entity:'AggregateLine',via:'order',aggregate:'sum',field:'amount'}}),
 field('paid','number',{nullable:true,rollup:{entity:'AggregateTender',via:'order',aggregate:'sum',field:'amount'}})],
 createAggregate:{children:[{entity:'AggregateLine',via:'order',min:1},{entity:'AggregateTender',via:'order',min:1}],equalTotals:[{left:'amount',right:'paid'}]}});
for(const name of ['AggregateLine','AggregateTender'])plan.entities.push({name,primaryField:'label',fields:[field('label'),field('order','relation',{relation:'AggregateOrder'}),field('amount','number',{min:0})]});
plan.policies.push({kind:'rule',id:'aggregate-payment-limit',definition:{type:'validation',entity:'AggregateTender',effect:{total:{via:'order',field:'amount',aggregate:'sum'},refuse:'> parent.limit',message:'payment exceeds order limit'}}});
const {domainRepository:repo}=await import(dir+'repository.ts');
const {domainDatabase:db}=await import(dir+'database.ts');
const operator={id:'aggregate-test',role:'operator'};
function order(){return repo.create('AggregateOrder',{name:'Order',limit:100,_children:{AggregateLine:[{label:'Goods',amount:100}],AggregateTender:[{label:'Cash',amount:40},{label:'Card',amount:60}]}},operator);}
function editSnapshot(parent){
 const groups=Object.fromEntries(['AggregateLine','AggregateTender'].map(name=>[name,repo.rows(name).filter(row=>row.order===parent.id)]));
 return {_children:structuredClone(groups),_childVersions:Object.fromEntries(Object.entries(groups).map(([name,rows])=>[name,Object.fromEntries(rows.map(row=>[row.id,row.version]))]))};
}
const storage=()=>({rows:db.prepare('SELECT * FROM manus_records ORDER BY entity,id').all(),audit:db.prepare('SELECT * FROM manus_audit ORDER BY id').all(),trash:db.prepare('SELECT * FROM manus_trash ORDER BY entity,id').all()});
test('an aggregate redistributes lines atomically even when its intermediate payment exceeds the limit',()=>{
 const parent=order(),input=editSnapshot(parent);
 input._children.AggregateTender[0].amount=60;input._children.AggregateTender[1].amount=40;
 const saved=repo.update('AggregateOrder',parent.id,{...input,name:'Redistributed'},parent.version,operator);
 assert.equal(saved.name,'Redistributed');assert.equal(saved.amount,100);assert.equal(saved.paid,100);
 assert.deepEqual(repo.rows('AggregateTender').filter(row=>row.order===parent.id).map(row=>row.amount).sort(),[40,60]);
 assert.equal(saved.version,parent.version+1);
});
test('aggregate stale child snapshots and foreign child identities do not write anything',()=>{
 const parent=order(),foreign=order(),stale=editSnapshot(parent);
 const line=stale._children.AggregateLine[0];repo.update('AggregateLine',line.id,{label:'Edited elsewhere'},line.version,operator);
 const before=storage();
 assert.throws(()=>repo.update('AggregateOrder',parent.id,{...stale,name:'Must not persist'},parent.version,operator),error=>error.code==='CONFLICT');
 assert.deepEqual(storage(),before);
 const input=editSnapshot(parent);input._children.AggregateLine[0].id=editSnapshot(foreign)._children.AggregateLine[0].id;
 assert.throws(()=>repo.update('AggregateOrder',parent.id,input,parent.version,operator),error=>error.code==='BAD_REQUEST');
 assert.deepEqual(storage(),before);
});
test('an invalid final aggregate rolls back header, inserts, deletes, versions and audit together',()=>{
 const parent=order(),input=editSnapshot(parent),before=storage();
 input._children.AggregateTender=[{label:'Replacement',amount:90}];
 assert.throws(()=>repo.update('AggregateOrder',parent.id,{...input,name:'Must roll back'},parent.version,operator),error=>error.code==='BAD_REQUEST');
 assert.deepEqual(storage(),before);
 // This time the equal totals hold but the aggregate exceeds its declared upper bound.
 const over=editSnapshot(parent);over._children.AggregateLine[0].amount=110;over._children.AggregateTender[0].amount=50;
 assert.throws(()=>repo.update('AggregateOrder',parent.id,over,parent.version,operator),/payment exceeds order limit/);
 assert.deepEqual(storage(),before);
});
test('standalone child deletes still enforce aggregate minimums and a stale parent cannot edit its children',()=>{
 const parent=order(),input=editSnapshot(parent),before=storage();
 const line=input._children.AggregateLine[0];
 assert.throws(()=>repo.remove('AggregateLine',line.id,line.version,operator),error=>error.code==='BAD_REQUEST');
 assert.deepEqual(storage(),before);
 input._children.AggregateLine[0].label='Must not persist';
 assert.throws(()=>repo.update('AggregateOrder',parent.id,input,parent.version+1,operator),error=>error.code==='CONFLICT');
 assert.deepEqual(storage(),before);
});
