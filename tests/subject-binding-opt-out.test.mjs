import test from 'node:test';
import assert from 'node:assert/strict';
import {compileDomainPlan} from '../packages/shared/scripts/domain-plan.mjs';
test('account identity does not narrow an explicitly unbound administrator',()=>{
 const plan=compileDomainPlan({app:{name:'Assignments',entities:[{name:'Person',fields:[{name:'name',type:'text'}]},{name:'Task',fields:[{name:'person',type:'relation',relationEntity:'Person'}]}],roles:{roles:{admin:{subject:{entity:'Person',bindRelations:false},entities:{Task:{read:true,update:true}}}}}}});
 const grant=plan.policies.find(p=>p.kind==='role'&&p.id==='admin').definition.entities.Task;assert.equal(grant.read,true);assert.equal(grant.update,true);
});
