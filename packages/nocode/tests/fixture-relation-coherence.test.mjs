import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileFixtureRelations } from '../scripts/fixture-relation-coherence.mjs';

const field=(name,relationEntity)=>({name,relationEntity});
const entry=(entity,records)=>({entity,identityField:'name',records});
test('different pool lengths keep a refund, payment and order on the same account',()=>{
 const fields=new Map([['Account',[]],['Order',[field('account','Account')]],['Payment',[field('account','Account')]],['Refund',[field('account','Account'),field('order','Order'),field('payment','Payment')]]]);
 const entries=[entry('Account',[{name:'A'},{name:'B'},{name:'C'}]),entry('Order',[{name:'O1',account:'A'},{name:'O2',account:'B'}]),entry('Payment',[{name:'P1',account:'A'},{name:'P2',account:'B'},{name:'P3',account:'C'}]),entry('Refund',[{name:'R',account:'C',order:'O1',payment:'P3'}])];
 const result=reconcileFixtureRelations(entries,fields);
 const refund=entries.at(-1).records[0];
 const order=entries[1].records.find(x=>x.name===refund.order);
 const payment=entries[2].records.find(x=>x.name===refund.payment);
 assert.equal(refund.account,order.account);
 assert.equal(refund.account,payment.account);
 assert.ok(result.changed>0);assert.deepEqual(result.unresolved,[]);
});
test('two explicit roles pointing at the same entity remain distinct',()=>{
 const entries=[entry('Person',[{name:'A'},{name:'B'}]),entry('Team',[{name:'T',lead:'A',reviewer:'B'}])];
 const fields=new Map([['Person',[]],['Team',[field('lead','Person'),field('reviewer','Person')]]]);
 reconcileFixtureRelations(entries,fields);
 assert.deepEqual(entries[1].records[0],{name:'T',lead:'A',reviewer:'B'});
});
test('a related record with two Person roles does not equate either role to an outer Person',()=>{
 const entries=[entry('Person',[{name:'A'},{name:'B'}]),entry('Team',[{name:'T',lead:'A',reviewer:'B'}]),entry('Assignment',[{name:'Task',person:'A',team:'T'}])];
 const fields=new Map([['Person',[]],['Team',[field('lead','Person'),field('reviewer','Person')]],['Assignment',[field('person','Person'),field('team','Team')]]]);
 const before=structuredClone(entries);
 assert.deepEqual(reconcileFixtureRelations(entries,fields),{changed:0,unresolved:[]});
 assert.deepEqual(entries,before);
 const explicit=[{entity:'Assignment',effect:{related:{via:'team',field:'reviewer',matchesRecord:'person'}}}];
 assert.deepEqual(reconcileFixtureRelations(entries,fields,explicit),{changed:1,unresolved:[]});
 assert.equal(entries.at(-1).records[0].person,'B');
 assert.deepEqual(entries[1],before[1]);
});
test('an impossible cross-link is reported without fabricating a target',()=>{
 const entries=[entry('Account',[{name:'A'},{name:'B'}]),entry('Order',[{name:'O',account:'A'}]),entry('Payment',[{name:'P',account:'B'}]),entry('Refund',[{name:'R',account:'A',order:'O',payment:'P'}])];
 const fields=new Map([['Account',[]],['Order',[field('account','Account')]],['Payment',[field('account','Account')]],['Refund',[field('account','Account'),field('order','Order'),field('payment','Payment')]]]);
 const before=structuredClone(entries.at(-1));
 const result=reconcileFixtureRelations(entries,fields);
 assert.equal(result.unresolved.length,1);assert.deepEqual(entries.at(-1),before);
});
test('an explicit related-state rule chooses eligible records instead of inventing states',()=>{
 const entries=[entry('Order',[{name:'O1',state:'open'},{name:'O2',state:'canceled'}]),entry('Refund',[{name:'R',order:'O1'}])];
 const fields=new Map([['Order',[]],['Refund',[field('order','Order')]]]);
 const rules=[{entity:'Refund',effect:{related:{via:'order',field:'state',equals:'canceled'}}}];
 const result=reconcileFixtureRelations(entries,fields,rules);
 assert.equal(entries[1].records[0].order,'O2');
 assert.equal(entries[0].records[0].state,'open');
 assert.deepEqual(result.unresolved,[]);
});
test('object-form relation declarations participate in owner coherence',()=>{
 const entries=[entry('Account',[{name:'A'},{name:'B'}]),entry('Order',[{name:'O',account:'A'}]),entry('Task',[{name:'T',owner:'B',order:'O'}])];
 const fields=new Map([['Account',[]],['Order',[{name:'account',relation:{entity:'Account'}}]],['Task',[{name:'owner',relation:{entity:'Account'}},{name:'order',relation:{entity:'Order'}}]]]);
 const result=reconcileFixtureRelations(entries,fields);
 assert.equal(entries[2].records[0].owner,'A');
 assert.equal(result.changed,1);
});

// 单关系实体的回落不再把每一行都指到目标的第一条:五条订单行全指 A 是「一个客户的台账」,
// 而 (客户,商品) 上的 unique 规则会在第一次普通编辑时答 409。按行号轮转。
test('an unresolved single relation is spread across the pool, not pinned to its first record',()=>{
 const entries=[entry('Account',[{name:'A'},{name:'B'},{name:'C'}]),entry('Order',[{name:'O1',account:'Z1'},{name:'O2',account:'Z2'},{name:'O3',account:'Z3'},{name:'O4',account:'Z4'}])];
 const fields=new Map([['Account',[]],['Order',[field('account','Account')]]]);
 const result=reconcileFixtureRelations(entries,fields);
 assert.equal(result.changed,4);
 assert.deepEqual(entries[1].records.map(x=>x.account),['A','B','C','A']);
});

// 普拉提那一版的形状:Enrollment 的可选关系 `exception` 没被生成器填(Exception 排在它后面),
// 配对过程把它绑到第一条例外,再把 `student` 拖成同一个人。可选且没写的关系不参与配对。
test('a relation the generator left empty is relinked against the authored columns, never the other way round',()=>{
 const students=['A','B','C','D','E','F'];
 const rel=(name,target,required)=>({name,relationEntity:target,...(required?{required:true}:{})});
 const fields=new Map([['Student',[]],['ClassSession',[]],
  ['Enrollment',[rel('student','Student',true),rel('class','ClassSession',true),rel('exception','Exception',false)]],
  ['Exception',[rel('student','Student',true),rel('enrollment','Enrollment',false)]]]);
 const entries=[
  {entity:'Student',identityField:'name',records:students.map(name=>({name}))},
  {entity:'ClassSession',identityField:'title',records:['c1','c2','c3','c4','c5','c6'].map(title=>({title}))},
  {entity:'Enrollment',identityField:'enrolledAt',records:Array.from({length:10},(_,i)=>({enrolledAt:`d${i}`,student:students[i%6],class:`c${i%6+1}`}))},
  {entity:'Exception',identityField:'code',records:Array.from({length:12},(_,i)=>({code:`EX-${i}`,student:students[i%6],enrollment:`d${i%10}`}))},
 ];
 reconcileFixtureRelations(entries,fields,[]);
 const enrollment=entries.find(e=>e.entity==='Enrollment');
 assert.deepEqual(enrollment.records.map(r=>r.student),['A','B','C','D','E','F','A','B','C','D']);
 // 没写的关系仍然被补上(relink 的既有约定),但补的是**和本行学生一致**的那条例外,不是第一条。
 const exceptions=entries.find(e=>e.entity==='Exception').records;
 for(const row of enrollment.records){
  const linked=exceptions.find(x=>x.code===row.exception);
  assert.ok(linked,'the empty optional relation is still relinked');
  assert.equal(linked.student,row.student,'relinked against the authored student, not the other way round');
 }
});

// 声明了 unique 的关系元组,种子里不能重复:轮转第二列直到唯一,否则这一行第一次编辑就被 409。
test('a declared unique tuple over relations is kept unique across the seed',()=>{
 const rel=(name,target)=>({name,relationEntity:target,required:true});
 const fields=new Map([['Student',[]],['ClassSession',[]],['Enrollment',[rel('student','Student'),rel('class','ClassSession')]]]);
 const entries=[
  {entity:'Student',identityField:'name',records:['A','B','C'].map(name=>({name}))},
  {entity:'ClassSession',identityField:'title',records:['c1','c2','c3'].map(title=>({title}))},
  {entity:'Enrollment',identityField:'id',records:Array.from({length:6},(_,i)=>({id:`e${i}`,student:['A','B','C'][i%3],class:['c1','c2','c3'][i%3]}))},
 ];
 const rules=[{type:'validation',entity:'Enrollment',effect:{unique:['student','class'],message:'dup'}}];
 const result=reconcileFixtureRelations(entries,fields,rules);
 const pairs=entries[2].records.map(r=>`${r.student}|${r.class}`);
 assert.equal(new Set(pairs).size,pairs.length,pairs.join(','));
 assert.deepEqual(result.unresolved,[]);
});

// unique 只在元组里有关系列时才归这一步管:文本 / 格式列的重复留给生成器和审校,
// 这里既不改也不报 —— 报成 unresolved 会把 `--apply` 挡在审校之前。
test('a unique tuple over a text column is left to the review, not reported here',()=>{
 const fields=new Map([['Month',[{name:'month',type:'text'},{name:'headcount',type:'number'}]]]);
 const entries=[{entity:'Month',identityField:'month',records:[{month:'2026-01',headcount:3},{month:'2026-01',headcount:4}]}];
 const rules=[{type:'validation',entity:'Month',effect:{unique:['month'],message:'dup'}}];
 const result=reconcileFixtureRelations(entries,fields,rules);
 assert.deepEqual(result,{changed:0,unresolved:[]});
});
