import test from 'node:test';
import assert from 'node:assert/strict';
import {domainBehaviourModule} from '../../shared/scripts/compile-database-provider.mjs';
const plan=(name,sourceType)=>({entities:[{name,primaryField:'number',fields:[{name:'number',sourceType,logicalType:'text',nullable:false},{name:'description',sourceType:'text',logicalType:'text'}]}],policies:[{kind:'role',id:'manager',definition:{access:'*'}}],stateMachines:[]});
for(const name of ['ParkingReceipt','LabSample'])test(`${name} auto identity is server-owned in generated CRUD probes`,()=>{
 const source=domainBehaviourModule(plan(name,'autonumber'));
 assert.doesNotMatch(source,/"number": 'domain-behaviour-probe/);
 assert.match(source,/"description": 'domain-behaviour-probe-2'/);
});
test('ordinary editable reference remains covered',()=>{assert.match(domainBehaviourModule(plan('Catalog','text')),/"number": 'domain-behaviour-probe-2'/)});
