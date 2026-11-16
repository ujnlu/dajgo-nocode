// 租户盖章只为按租户读的授权存在:没有这种授权的契约,维度列(部门/区域/collection)是普通文本列。
import test from 'node:test';
import assert from 'node:assert/strict';
import {tenantScopedGrantsDeclared} from '../scripts/row-visibility.mjs';

test('三种拼法都认:subject.tenantField、scope tenant(含折进动词的字符串)、user.tenantId 表达式',()=>{
 assert.equal(tenantScopedGrantsDeclared({roles:{roles:{m:{subject:{entity:'User',roleField:'role',tenantField:'branch'},entities:{}}}}}),true);
 assert.equal(tenantScopedGrantsDeclared({roles:{roles:{m:{entities:{Sale:{read:true,scope:'tenant'}}}}}}),true);
 assert.equal(tenantScopedGrantsDeclared({roles:{roles:{m:{entities:{Sale:{read:'tenant',update:'tenant'}}}}}}),true);
 assert.equal(tenantScopedGrantsDeclared({roles:[{id:'m',entities:{Sale:{read:'record.branch == user.tenantId'}}}]}),true);
});

test('只有 own 范围、通配、或普通授权的契约不算 —— 部门列不该被盖成 T-1042',()=>{
 assert.equal(tenantScopedGrantsDeclared({roles:{defaultRole:'clerk',roles:{admin:{access:'*'},clerk:{entities:{Employee:{read:true,create:true},Record:{read:true,scope:'own'}}}}}}),false);
 assert.equal(tenantScopedGrantsDeclared({roles:[{id:'a',entities:{X:{read:'record.ownerId == user.id'}}}]}),false);
 assert.equal(tenantScopedGrantsDeclared({}),false);
});

// 判据对了不等于喂对了文档。`client/src/contract.ts` 的 RoleContract 是四布尔白名单
// (read/create/update/delete),`scope` 不在名单上 —— 拿投影后的契约问这道门,
// 每一份产品的答案都是「没有租户授权」。38 实体的酒店台就是这么整台空掉的。
test('投影后的客户端契约不能当判据的输入 —— scope 已被白名单剪掉',()=>{
 const withScope={roles:{roles:{'hotel-admin':{entities:{Tenant:{read:true,create:true,update:true,delete:true,scope:'tenant'}}}}}};
 const projected={roles:[{id:'hotel-admin',label:'酒店管理员',entityPermissions:{Tenant:{read:true,create:true,update:true,delete:true}}}]};
 assert.equal(tenantScopedGrantsDeclared(withScope),true);
 assert.equal(tenantScopedGrantsDeclared(projected),false,'投影里没有 scope,所以它永远答 false —— 这正是不能喂它的原因');
});

// 两端读同一条规则,就得读同一类文档。`scope` 在编译链上的落点随版本移动过,所以盖章端
// 对手上每一份文档都问一遍、任意一份说「有」就算有 —— 退回只问 `contract` 会让上面那条
// false 静默关掉整段盖章,而静态门一条都不会红。
test('盖章判据问遍所有文档,不是只问投影后的 contract',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {fileURLToPath}=await import('node:url');
 const src=await readFile(fileURLToPath(new URL('../scripts/fixtures.mjs',import.meta.url)),'utf8');
 const call=src.match(/const tenantScoped = ([\s\S]*?);\n/u);
 assert.ok(call,'找不到盖章的判据调用点');
 const fed=call[1];
 assert.match(fed,/definition/u,'必须问未投影的定义 —— 只有它可能带 scope');
 assert.ok(!/^\s*tenantScopedGrantsDeclared\(contract\)\s*$/u.test(fed),
  '只喂投影后的契约会让这道门对每份产品都答 false');
});
