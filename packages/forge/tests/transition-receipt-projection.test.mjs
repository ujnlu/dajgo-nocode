import test from 'node:test';
import assert from 'node:assert/strict';
import {projectContract} from '../scripts/open-shell.mjs';
for (const name of ['Timesheet','Shipment']) test(`${name} retains explicit transition receipt`,()=>{
 const receipt={title:'Review result',description:'Preview only',fields:['recipients'],closeLabel:'Close'};
 const contract=projectContract({app:{entities:[{name,fields:[{name:'status',type:'status',options:['draft','done'],transitions:[{from:'draft',to:'done',receipt}]}]}],views:[],roles:{roles:{admin:{access:'*'}}}}});
 assert.deepEqual(contract.stateMachines[0].transitions[0].receipt,receipt);
});
test('no receipt for ordinary transition',()=>{
 const contract=projectContract({app:{entities:[{name:'Issue',fields:[{name:'status',type:'status',options:['open','closed'],transitions:[{from:'open',to:'closed'}]}]}],views:[],roles:{roles:{admin:{access:'*'}}}}});
 assert.equal(contract.stateMachines[0].transitions[0].receipt,undefined);
});
