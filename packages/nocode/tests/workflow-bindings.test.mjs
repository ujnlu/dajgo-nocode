import { sharedFile } from './paths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { bindWorkflowRecord, workflowRequirementRefusal } = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/workflow-bindings.ts'));
const plan={entities:[{name:'Shipment',fields:[{name:'account',relation:'Account'}]},{name:'Account',fields:[{name:'balance'},{name:'email'}]}]};
test('declared bindings read live related values and do not trust client copies',()=>{
 const row={account:'a',balance:0,state:'delivered'};
 const bound=bindWorkflowRecord(plan,'Shipment',row,{balance:{via:'account',field:'balance'}},()=>({balance:20}));
 assert.equal(bound.balance,20);assert.equal(row.balance,0);
 assert.ok(workflowRequirementRefusal([{field:'balance',operator:'==',value:0}],bound));
 assert.equal(workflowRequirementRefusal([{field:'balance',operator:'==',value:0}],{balance:0}),undefined);
 assert.ok(workflowRequirementRefusal([{field:'balance',operator:'==',value:0}],{}));
});
test('bindings propagate read refusal and reject undeclared paths',()=>{
 assert.throws(()=>bindWorkflowRecord(plan,'Shipment',{account:'a'},{secret:{via:'account',field:'email'}},()=>{throw new Error('denied');}),/denied/);
 assert.throws(()=>bindWorkflowRecord(plan,'Shipment',{account:'a'},{secret:{via:'account',field:'password'}},()=>({})),/declared/);
});
