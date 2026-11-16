// 关系列存目标记录的标识;同一行的文本键写着同一个标识是外键被写明了,不是「一值两列」。
import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureQualityProblems} from '../scripts/fixture-quality.mjs';

const fields=new Map([['ReconciliationResult',[
 {name:'resultNo',type:'text',label:'结果编号'},
 {name:'policeNo',type:'text',label:'保单号'},
 {name:'police',type:'relation',relationEntity:'Police',label:'内部保单'},
 {name:'memo',type:'text',label:'备注'},
]]]);
const rows=[
 {resultNo:'MUT-0001',policeNo:'AXA-2026-100231',police:'AXA-2026-100231',memo:'按保单号匹配一致'},
 {resultNo:'MUT-0002',policeNo:'AXA-2026-100248',police:'AXA-2026-100248',memo:'保费不一致待复核'},
 {resultNo:'MUT-0003',policeNo:'AXA-2026-100265',police:'AXA-2026-100265',memo:'佣金不一致待复核'},
];
const plan=records=>[{entity:'ReconciliationResult',identityField:'resultNo',mode:'initial-data',records}];

test('关系列与文本键同串不报;两列文本同串照报',async()=>{
 const keyed=await fixtureQualityProblems(plan(rows),fields,{locale:'zh-CN'});
 if(keyed.ran===false) return; // forge 判据不可导入时这里不判
 assert.doesNotMatch(JSON.stringify(keyed.problems),/one value copied into two fields/u);
 const copied=await fixtureQualityProblems(plan(rows.map(r=>({...r,memo:r.policeNo}))),fields,{locale:'zh-CN'});
 assert.match(JSON.stringify(copied.problems),/one value copied into two fields/u);
});
