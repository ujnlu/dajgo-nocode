// 行级收窄声明了,而没有任何身份能满足它 —— 那一页开局全空,不是拒绝。
import test from 'node:test';
import assert from 'node:assert/strict';
import {rolesNarrowedBySubject,accountsBoundToSubject,subjectBindingFinding,SUBJECT_BINDING_CODE}
 from '../scripts/lib/subject-binding.mjs';

const narrowed=read=>({app:{roles:{roles:{assignee:{entities:{Incident:{read}}}}}}});

test('按主体收窄却无人可绑 → 阻断',()=>{
 const f=subjectBindingFinding(narrowed('record.assignee == user.subjectId'));
 assert.equal(f.severity,'block');
 assert.equal(f.code,SUBJECT_BINDING_CODE);
 assert.equal(f.roles[0].role,'assignee');
 // 不许靠删收窄来让页面有内容 —— 那是把「只看自己的」换成「看所有人的」。
 assert.match(f.fix,/不要靠删掉收窄/);
 assert.match(f.why,/0 条记录|每一行.*都为假/);
});

test('两条出路各自放行',()=>{
 const byRole={app:{roles:{roles:{assignee:{subject:{entity:'Staff',roleField:'role'},
   entities:{Incident:{read:'record.assignee == user.subjectId'}}}}}}};
 assert.equal(subjectBindingFinding(byRole),null,'角色声明 subject');
 const byAccount={app:{roles:{roles:{assignee:{entities:{Incident:{read:'record.assignee == user.subjectId'}}}}},
   evalAccess:{accounts:[{identifier:'a@x.test',role:'assignee',subject:{entity:'Staff',id:'initial-staff-1'}}]}}};
 assert.equal(subjectBindingFinding(byAccount),null,'账号钉到一条记录');
 // 只写 role 不写 subject 的账号不算绑定。
 const half={app:{roles:{roles:{assignee:{entities:{Incident:{read:'record.assignee == user.subjectId'}}}}},
   evalAccess:{accounts:[{identifier:'a@x.test',role:'assignee'}]}}};
 assert.ok(subjectBindingFinding(half));
});

test('不碰别的收窄方式 —— `scope:"own"` 走 _ownerId,有它自己的失效方式',()=>{
 assert.deepEqual(rolesNarrowedBySubject({app:{roles:{roles:{r:{entities:{X:{read:true,scope:'own'}}}}}}}),[]);
 assert.deepEqual(rolesNarrowedBySubject({app:{roles:{roles:{r:{entities:{X:{read:'record.x == user.tenantId'}}}}}}}),[]);
 assert.equal(subjectBindingFinding({app:{roles:{roles:{admin:{entities:{X:{read:true}}}}}}}),null);
 assert.deepEqual(rolesNarrowedBySubject(null),[]);
});

test('账号绑定的读取认 entity+id 两个键齐全才算数',()=>{
 assert.equal(accountsBoundToSubject({app:{evalAccess:{accounts:[{role:'a',subject:{entity:'S'}}]}}}).size,0);
 assert.equal(accountsBoundToSubject({app:{evalAccess:{accounts:[{role:'a',subject:{entity:'S',id:'1'}}]}}}).size,1);
 assert.equal(accountsBoundToSubject({}).size,0);
});

test('省略可以是一个决定',()=>{
 assert.equal(subjectBindingFinding(narrowed('record.assignee == user.subjectId'),{allowUnboundSubject:true}),null);
});
