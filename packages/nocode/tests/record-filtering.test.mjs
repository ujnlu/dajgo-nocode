import test from 'node:test';
import assert from 'node:assert/strict';
import {filterRecordSet} from '../template-fragment/structures/record-filtering.ts';
const records=[{id:'1',state:'new',severity:'high',location:'A',at:Date.parse('2026-09-03T23:59:59Z')},{id:'2',state:'new',severity:'low',location:'A',at:'2026-09-03'},{id:'3',state:'closed',severity:'high',location:'B',at:'2026-09-04'}];
test('status, severity, location and inclusive date ranges compose',()=>{assert.deepEqual(filterRecordSet(records,{state:{value:'new'},severity:{value:'high'},location:{value:'A'},at:{from:'2026-09-03',to:'2026-09-03'}}).map(r=>r.id),['1']);});
test('missing dates fail active ranges and clearing restores the authorized set',()=>{assert.equal(filterRecordSet([{at:null},{at:'invalid'}],{at:{from:'2026-09-01'}}).length,0);assert.deepEqual(filterRecordSet(records,{}),records);});
test('relation identities and persisted ids can be normalized to one choice',()=>{assert.equal(filterRecordSet([{location:'LOC-001'}],{location:{value:'id-1'}},(_field,value)=>value==='LOC-001'?'id-1':String(value)).length,1);});
