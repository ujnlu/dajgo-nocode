import { sharedFile } from './paths.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
const { relatedInvariantProblem } = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/related-invariants.ts'));

const relation=(name,entity)=>({name,relation:{entity}});
const entities=[{name:'Customer',primaryField:'code',fields:[{name:'code'}]},
 {name:'Order',primaryField:'code',fields:[{name:'code'},{name:'state'},relation('customer','Customer')]},
 {name:'Adjustment',fields:[relation('order','Order'),relation('customer','Customer')]}];
const data={Customer:[{id:'c1',code:'C-1'},{id:'c2',code:'C-2'}],Order:[{id:'o1',code:'O-1',state:'open',customer:'C-1'},{id:'o2',code:'O-2',state:'canceled',customer:'c1'}]};
const lookup=(name,ref)=>data[name]?.find(row=>row.id===ref || row.code===ref)??null;
const plan=related=>({entities,policies:[{id:'consistent',kind:'rule',definition:{type:'validation',entity:'Adjustment',effect:{related,message:'relation refused'}}}]});

test('related state restrictions reject active and missing records but admit canceled records',()=>{
 const p=plan({via:'order',field:'state',equals:'canceled'});
 assert.equal(relatedInvariantProblem(p,entities[2],{order:'O-1'},lookup),'relation refused');
 assert.equal(relatedInvariantProblem(p,entities[2],{order:'o2'},lookup),null);
 assert.equal(relatedInvariantProblem(p,entities[2],{order:'missing'},lookup),'relation refused');
});
test('related ownership compares canonical identity and does not equate different owners',()=>{
 const p=plan({via:'order',field:'customer',matchesRecord:'customer'});
 assert.equal(relatedInvariantProblem(p,entities[2],{order:'O-1',customer:'c1'},lookup),null);
 assert.equal(relatedInvariantProblem(p,entities[2],{order:'o2',customer:'C-2'},lookup),'relation refused');
 assert.equal(relatedInvariantProblem(p,entities[2],{order:'o2',customer:'missing'},lookup),'relation refused');
});
test('invalid declarations fail closed and rules do not affect unrelated entities',()=>{
 assert.match(relatedInvariantProblem(plan({via:'typo',field:'state',equals:'canceled'}),entities[2],{order:'o2'},lookup),/Invalid related/);
 assert.equal(relatedInvariantProblem(plan({via:'order',field:'state',equals:'canceled'}),entities[0],{order:'o1'},lookup),null);
});
