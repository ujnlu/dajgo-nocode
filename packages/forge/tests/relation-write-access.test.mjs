import test from 'node:test';
import assert from 'node:assert/strict';
import { relationWriteProblem } from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/relation-write.ts';
const fields=[{name:'customer',relation:'Customer'},{name:'product',relation:{entity:'Product'}}];
const records={Customer:{id:'customer-a',name:'Allowed customer',branch:'a'},Product:{id:'product-a',name:'Allowed product'}};
const resolve=(entity,id)=>Object.values(records).find(row=>records[entity]===row && [row.id,row.name].includes(id));
const readable=(entity,row)=>entity==='Product'||row.branch==='a';
test('known accessible references resolve by id or authored identity',()=>{
 assert.equal(relationWriteProblem(fields,{customer:'customer-a',product:'Allowed product'},undefined,resolve,readable),null);
});
test('missing and unauthorized references both fail without disclosing data',()=>{
 assert.match(relationWriteProblem(fields,{product:'missing'},undefined,resolve,readable),/product: reference is unavailable/);
 assert.match(relationWriteProblem(fields,{customer:'customer-a'},undefined,resolve,()=>false),/customer: reference is unavailable/);
});
test('unchanged historical links do not block notes after account deletion',()=>{
 assert.equal(relationWriteProblem(fields,{customer:'removed-customer',notes:'Updated'},{customer:'removed-customer'},()=>undefined,()=>false),null);
 assert.match(relationWriteProblem(fields,{customer:'another-missing'},{customer:'removed-customer'},()=>undefined,()=>false),/reference is unavailable/);
});
