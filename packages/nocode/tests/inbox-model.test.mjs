import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inboxCopy, inboxTarget, inboxRows } from '../template-fragment/structures/inbox-model.ts';
const row={id:'notice-1',titleAr:'بلاغ جديد',titleEn:'New incident',bodyAr:'مراجعة البلاغ',bodyEn:'Review incident',incident:'INC/42',isRead:false,at:2};
test('inbox uses the selected language and only fields visible to the current role',()=>{
 const fields={ar:'bodyAr',en:'bodyEn'};
 assert.equal(inboxCopy(row,fields,'en-US',['bodyAr','bodyEn']),'Review incident');
 assert.equal(inboxCopy(row,fields,'ar-SA',['bodyAr','bodyEn']),'مراجعة البلاغ');
 assert.equal(inboxCopy(row,fields,'en-US',['bodyAr']),'مراجعة البلاغ');
 assert.equal(inboxCopy(row,fields,'en-US',[]),'');
});
test('notification targets are same-app detail routes with encoded record identity',()=>{
 assert.equal(inboxTarget(row,'incident',{path:'/incidents/detail',archetype:'EntityDetail'}),'/incidents/detail/INC%2F42');
 assert.equal(inboxTarget(row,'incident',{path:'https://outside.test',archetype:'EntityDetail'}),null);
 assert.equal(inboxTarget(row,'incident',{path:'/incidents',archetype:'EntityList'}),null);
 assert.equal(inboxTarget({},'incident',{path:'/detail',archetype:'EntityDetail'}),null);
});
test('unread filtering and latest-first ordering use persisted values without modifying rows',()=>{
 const rows=[row,{...row,id:'notice-2',at:3,isRead:true},{...row,id:'notice-3',at:'2026-08-31T00:00:00Z',isRead:false}];
 assert.deepEqual(inboxRows(rows,'isRead','at',true).map(row=>row.id),['notice-3','notice-1']);
 assert.equal(inboxRows(rows,'isRead','at',false).length,3);assert.equal(rows[0].id,'notice-1');
});

// 通知要走得到它绑的那张业务单。以前这条路要求作者声明的 `targetView` 正好列出关联实体 ——
// 写偏一点或没声明,`path` 就是 null,「打开」按钮压根不渲染,界面上只剩「标记已读」。
//
//   D4.2 | nightpos-pressure-plus
//     打开通知 仅将未读改为已读并停留在通知列表,没有进入绑定业务单
//
// 一次通知的价值全在它指向的那张单上;指不过去,这个视图就只是一份会变灰的清单。
test('声明的 targetView 覆盖不到绑定实体时,从契约里另找一个能到的视图', async () => {
  const source = await readFile(
    new URL('../template-fragment/structures/inbox-view.tsx', import.meta.url), 'utf8');
  const at = source.indexOf('const bound = relation?.relationEntity;');
  assert.ok(at > 0, '绑定实体要先单独取出来,后面两处都用它');
  const branch = source.slice(at, source.indexOf('const writable', at));
  assert.match(branch, /target\?\.entities\.includes\(bound\)\s*\?\s*target/u,
    '作者声明对得上时优先用声明的那个 —— 兜底不该抢掉作者的选择');
  assert.match(branch, /CONTRACT\.views\.find\(/u, '对不上时要去契约里找');
  assert.match(branch, /candidate\.id !== view\.id/u,
    '不能找回收件箱自己,那会跳回原地');
  assert.match(branch, /candidate\.inbox === undefined/u,
    '别的收件箱也不行 —— 通知跳到另一份通知清单仍然到不了业务单');
  assert.match(branch, /\(candidate\.entities \?\? \[\]\)\.includes\(bound\)/u,
    '找的判据是「这个视图真的列出那个实体」');
});

test('落到哪个视图,`data-view-target` 就写哪个 —— 浏览器 QA 靠它认路由', async () => {
  const source = await readFile(
    new URL('../template-fragment/structures/inbox-view.tsx', import.meta.url), 'utf8');
  assert.match(source, /data-view-target=\{reachable\?\.id\}/u);
  assert.doesNotMatch(source, /data-view-target=\{target\?\.id\}/u,
    '兜底生效时属性还写着声明的那个,QA 会按一个没去过的路由对账');
});
