import test from 'node:test';
import assert from 'node:assert/strict';
import { paginateRecords } from '../template-fragment/structures/record-pagination.ts';
test('all authorized filtered records are reachable once across pages',()=>{
 const records=Array.from({length:23},(_,id)=>({id}));
 assert.deepEqual([0,1,2].flatMap(page=>paginateRecords(records,page,10).rows),records);
 assert.equal(paginateRecords(records,2,10).total,23);
});
test('narrowing filters clamps the page without hiding matches and empty results stay stable',()=>{
 assert.deepEqual(paginateRecords([1,2],4,10),{rows:[1,2],page:0,pages:1,total:2});
 assert.deepEqual(paginateRecords([],4,10),{rows:[],page:0,pages:1,total:0});
 assert.deepEqual(paginateRecords([1,2],0).rows,[1,2]);
});
