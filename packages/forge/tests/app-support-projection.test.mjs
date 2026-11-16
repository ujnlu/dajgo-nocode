import test from 'node:test';import assert from 'node:assert/strict';import {projectContract} from '../scripts/open-shell.mjs';
for(const entity of ['Job','Booking'])test(`${entity} preserves declared support guidance`,()=>{
 const support={notice:'Preview data may be cleared',feedback:{label:'Feedback',view:'feedback'},guide:{label:'Setup guide',roles:['admin'],items:[{id:'first',label:'Add first record',entity,view:'records',requiredFields:['name']}]}};
 const contract=projectContract({app:{name:'Workspace',entities:[],views:[],roles:{roles:{admin:{access:'*'}}},support}});assert.deepEqual(contract.support,support);
});
test('ordinary apps do not acquire beta support',()=>{assert.equal(projectContract({app:{entities:[],views:[],roles:{roles:{admin:{access:'*'}}}}}).support,undefined);});
