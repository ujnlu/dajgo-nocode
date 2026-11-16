// `{"Quote": true}` 是 payload help 自己写下的授权拼法之一（"A grant may be `true`/`false`"），
// 而它此前被当成单元素列表 `[true]` 走进那个只认字符串动词的循环，一个都没命中，返回
// `NO_GRANT` —— `true` 和 `false` 编译成同一样东西：**什么都不能做**。
//
// 静态门一个都拦不住：契约通过、scaffold 成功、每道门全绿，而那个角色自己的页面答
// 「Erişim yok · Rolünüz bu sayfayı açamıyor」。实测一份土耳其 CRM：业主角色十三个页面里
// 能开两个，而 smoke 全绿 —— 它抽到的两个角色恰好是写成对象的那两个。
import test from 'node:test';
import assert from 'node:assert/strict';
import { verbFlags } from '../scripts/derive-domain.mjs';

test('true 授予全部六个动词', () => {
  const grant = verbFlags(true);
  for (const verb of ['read', 'create', 'update', 'delete', 'actions', 'transitions']) {
    assert.equal(grant[verb], true, `true 没有授予 ${verb}`);
  }
});

test('actions 与 transitions 也要在里面 —— 它们不由四个 CRUD 动词蕴含', () => {
  // 同一次运行里 `actions-granted-to-nobody` 正是对 `{"Task": true}` 报的：
  // 少给这两个，就是把同一个陷阱挪下一层。
  assert.equal(verbFlags(true).actions, true);
  assert.equal(verbFlags(true).transitions, true);
});

test('false 仍然什么都不授予 —— 两者不再是同一个答案', () => {
  const grant = verbFlags(false);
  for (const verb of ['read', 'create', 'update', 'delete']) {
    assert.notEqual(grant[verb], true, `false 授予了 ${verb}`);
  }
  assert.notDeepEqual(verbFlags(true), verbFlags(false));
});

test('对象与动词数组两种写法不受影响', () => {
  assert.deepEqual(verbFlags({ read: true, update: true }), { read: true, update: true });
  const list = verbFlags(['read', 'create']);
  assert.equal(list.read, true);
  assert.equal(list.create, true);
  assert.equal(list.delete, false);
});

test('`*` 与 `write` 这两个记号照旧', () => {
  assert.equal(verbFlags(['*']).transitions, true);
  const write = verbFlags(['write']);
  assert.equal(write.create, true);
  assert.equal(write.update, true);
  assert.equal(write.read, false);
});
