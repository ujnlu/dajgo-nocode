import test from 'node:test';import assert from 'node:assert/strict';import {projectContract} from '../scripts/open-shell.mjs';
for(const [entity,rowEntity,contextEntity] of [['Hours','Worker','Week'],['Reading','Meter','Inspection']])test(`${entity} retains an explicitly configured period grid`,()=>{
 const config={rowEntity,contextEntity,rowField:'row',rowContextField:'period',contextStartField:'start',contextEndField:'end',dateField:'date',valueFields:['value'],identityField:'reference'};
 const contract=projectContract({app:{entities:[{name:entity,fields:[]}],views:[{id:'entry',type:'EntityList',entity,periodicGrid:config}],roles:{roles:{admin:{access:'*'}}}}});
 assert.deepEqual(contract.views[0].periodicGrid,config);
});
test('ordinary list remains ordinary without a period declaration',()=>{
 const contract=projectContract({app:{entities:[{name:'Article',fields:[]}],views:[{id:'articles',type:'EntityList',entity:'Article'}],roles:{roles:{admin:{access:'*'}}}}});
 assert.equal(contract.views[0].periodicGrid,undefined);
});
