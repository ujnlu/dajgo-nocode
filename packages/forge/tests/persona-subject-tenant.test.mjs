import test from 'node:test';
import assert from 'node:assert/strict';
import { personaTenantPlan } from '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/actor-subject.ts';
test('the assigned account tenant wins over the largest scoped fixture group',()=>{
 const policies=[{kind:'role',id:'staff',definition:{subject:{entity:'Account'},entities:{Customer:{read:true,scope:'tenant'}}}}];
 const rows=[{entity:'Account',id:'staff-1',tenantId:'west'},{entity:'Customer',id:'c1',tenantId:'east'},{entity:'Customer',id:'c2',tenantId:'east'}];
 assert.equal(personaTenantPlan(policies,rows,[{role:'staff',entity:'Account',id:'staff-1'}]).get('staff'),'west');
 assert.equal(personaTenantPlan(policies,rows).get('staff'),'east');
});
