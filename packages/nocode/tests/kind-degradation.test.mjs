// 作者写下的形态被静默换掉这件事,在这之前没有任何产物记下过。
import test from 'node:test';
import assert from 'node:assert/strict';
import {kindDegradation, kindDegradations, canonicalKindFor} from '../scripts/archetype-map.mjs';

test('渲染器不认识的形态名会被静默变成表格 —— 现在它留下痕迹',()=>{
 const checkout={id:'checkout',type:'CheckoutView',columns:['item','price'],entities:['Order']};
 // 降级本身照旧发生:这个函数不改变任何渲染行为。
 assert.equal(canonicalKindFor(checkout),'List');
 const d=kindDegradation(checkout);
 assert.equal(d.declared,'CheckoutView');
 assert.equal(d.actual,'List');
 assert.equal(d.intended,null,'不认识的名字没有可读的意图,不是「意图被否决」');
 assert.equal(d.view,'checkout');
});

test('意图读出来了但前置条件不满足 —— 另一类降级',()=>{
 // Board 要 `stateField`。没有它,意图是 Board,画出来的是别的。
 const board={id:'b',type:'KanbanBoard',columns:['title'],entities:['Task']};
 const d=kindDegradation(board);
 if(d){assert.equal(d.intended,'Board');assert.notEqual(d.actual,'Board');}
 // 有 stateField 时不该报。
 assert.equal(kindDegradation({id:'b2',type:'KanbanBoard',columns:['title'],entities:['Task'],stateField:'status'}),null);
});

test('画对了的不报,没写形态的也不报',()=>{
 assert.equal(kindDegradation({id:'l',type:'EntityList',columns:['a'],entities:['X']}),null);
 // 没写 archetype/type 的视图没有意图可言 —— 那不是降级。
 assert.equal(kindDegradation({id:'x',columns:['a'],entities:['X']}),null);
 assert.equal(kindDegradation({}),null);
});

test('批量:只挑出被换掉的那些',()=>{
 const views=[
  {id:'ok',type:'EntityList',columns:['a'],entities:['X']},
  {id:'checkout',type:'CheckoutView',columns:['a'],entities:['X']},
  {id:'wizard',type:'BookingWizardView',columns:['a'],entities:['X']},
 ];
 const out=kindDegradations(views);
 assert.deepEqual(out.map(entry=>entry.view),['checkout','wizard']);
 assert.equal(kindDegradations(null).length,0);
});
