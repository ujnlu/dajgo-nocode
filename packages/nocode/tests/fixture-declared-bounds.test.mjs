import test from 'node:test';
import assert from 'node:assert/strict';
import { valueForField } from '../scripts/fixtures.mjs';
const values = field => Array.from({length:27},(_,index)=>valueForField(field,index,false,new Map(),'Record',index%4));
for (const [model,name,min,max] of [['Crew','weekStartDay',0,6],['Crew','workedHours',0,24],['Laboratory','temperature',-4.75,-0.25],['Laboratory','concentration',0.15,0.65],['Inventory','adjustment',-8,3],['Inventory','zero',0,0],['Laboratory','fixed',2.125,2.125]]) {
 test(`${model}.${name}: every generated value satisfies declared [${min}, ${max}]`,()=>{
  const rows=values({name,label:name,type:'number',validation:{min,max}});
  assert.ok(rows.every(v=>typeof v==='number'&&v>=min&&v<=max),JSON.stringify(rows));
 });
}
test('single bounds and direct field bounds remain enforced',()=>{
 assert.ok(values({name:'reading',type:'decimal',validation:{min:105.5}}).every(v=>v>=105.5));
 assert.ok(values({name:'reading',type:'number',max:-2.5}).every(v=>v<=-2.5));
 assert.ok(values({name:'reading',type:'decimal',min:.2,max:.8}).every(v=>v>=.2&&v<=.8));
});
// 从前钉的是 `[10,20,30]` —— 也就是 `10 * (index + 1)`,一条等差数列。判据换成了性质:
// 没有声明区间的数量列仍旧是一个小整数,而**取值集合排序之后步长不再恒定**。这条正是
// `fixture-integrity.mjs` 那条 note(a numeric column was counted, not chosen)在看的东西。
test('unbounded quantities are small whole numbers and not an arithmetic run',()=>{
 const rows=Array.from({length:8},(_,i)=>valueForField({name:'reading',type:'number'},i,false,new Map(),'Record'));
 assert.ok(rows.every(v=>Number.isInteger(v)&&v>=1&&v<=100),JSON.stringify(rows));
 assert.equal(new Set(rows).size,rows.length,JSON.stringify(rows));
 const sorted=[...rows].sort((a,b)=>a-b);
 const step=sorted[1]-sorted[0];
 assert.ok(sorted.some((v,i)=>i>0&&v-sorted[i-1]!==step),`步长恒为 ${step}:${sorted.join(',')}`);
 // 同一份声明跑两次必须逐字节相同 —— 打散用的是确定性置换,不是 `Math.random()`。
 assert.deepEqual(rows,Array.from({length:8},(_,i)=>valueForField({name:'reading',type:'number'},i,false,new Map(),'Record')));
 assert.equal(valueForField({name:'title',type:'text',validation:{min:0,max:1}},0,false,new Map(),'Record'),valueForField({name:'title',type:'text'},0,false,new Map(),'Record'));
});
import { forgeFile } from './paths.mjs';
import { pathToFileURL } from 'node:url';
const { projectContract } = await import(pathToFileURL(await forgeFile('scripts', 'open-shell.mjs')));
test('projection retains nested bounds for generator and number inputs',()=>{
 const contract=projectContract({app:{entities:[{name:'Meter',fields:[{name:'value',type:'number',validation:{min:-1.4,max:0}}]}],roles:{roles:{admin:{access:'*'}}},views:[]}});
 const field=contract.entities[0].fields[0];
 assert.equal(field.min,-1.4);assert.equal(field.max,0);
 assert.ok(values(field).every(v=>v>=-1.4&&v<=0));
});
for(const length of [7,14,21])test(`fallback spans all ${length} values without a fixed common divisor`,()=>{
 for(const bounds of [{min:-length,max:-1},{validation:{min:-length,max:-1}}]){
  const generated=Array.from({length},(_,index)=>valueForField({name:'reading',type:'number',...bounds},index,false,new Map(),'row'));
  assert.equal(new Set(generated).size,length,JSON.stringify(generated));
 }
});
// 从前钉的是 10 / 20 / 10 —— 那三个数是旧 ladder 的头三格恰好落在界内。判据是「界内的候选
// 值原样留着,界外的才回落」,而不是那三个数本身。
test('a candidate already inside the declared bounds is kept as it is',()=>{
 const field={name:'reading',type:'number',validation:{min:0,max:20}};
 const rows=Array.from({length:9},(_,i)=>valueForField(field,i,false,new Map(),'row'));
 assert.ok(rows.every(v=>Number.isInteger(v)&&v>=0&&v<=20),JSON.stringify(rows));
 assert.ok(new Set(rows).size>1,JSON.stringify(rows));
 // 回落那一路自己也不能是等差:两头都归这一条判据管。
 const sorted=[...new Set(rows)].sort((a,b)=>a-b);
 if(sorted.length>2){
  const step=sorted[1]-sorted[0];
  assert.ok(sorted.some((v,i)=>i>0&&v-sorted[i-1]!==step),`步长恒为 ${step}:${sorted.join(',')}`);
 }
});
test('forced bounded fractional fallback covers each of eleven positions',()=>{
 const min=0.125,max=0.875;
 for(const bounds of [{min,max},{validation:{min,max}}]){
  const generated=Array.from({length:11},(_,index)=>valueForField({name:'reading',type:'number',...bounds},index,false,new Map(),'row')).sort((a,b)=>a-b);
  assert.equal(new Set(generated).size,11);
  for(let i=0;i<11;i++)assert.ok(Math.abs(generated[i]-(min+(max-min)*i/10))<1e-12,JSON.stringify(generated));
 }
});
