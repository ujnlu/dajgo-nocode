import assert from 'node:assert/strict';
import test from 'node:test';

// 一条命令写进记录的字面值,从它自己绑的工作流里读出来。
//
// `actionStateEffects` 只走 `set_state`,于是一个用 `update_record` 翻布尔位的命令在编译出的
// 契约里不带任何可判定的东西。客户端的 `availableCommands` 对空效果一律放行,结果是交付的
// 账单产品每一行同时画着「标记已付」和「取消已付」两个互斥命令 —— 验收在三条判据下都记了它。
//
// 这里钉的是「证不出来就不发」:凡是拿不准这条命令会不会改东西的情形,一律返回空表,
// 让客户端照常把按钮画出来。少画一个真的会改东西的按钮,比多画一个无操作的按钮糟得多。
const { actionWriteEffects } = await import('../scripts/lib/contract-commands.mjs');

// `boundWorkflows` 认两种绑定,这里用 `workflowId` 那一种。写成别的键会让每条断言都对着
// 一张空表通过 —— 三条断言最初正是这样「通过」的。
const action = id => ({ id, entity: 'Bill', type: 'run_workflow', workflowId: `wf-${id}` });
const wf = (id, steps) => ({ id: `wf-${id}`, trigger: { type: 'manual' }, steps });

test('全是字面值的 update_record,逐个读出来', () => {
  const effects = actionWriteEffects(action('mark-paid'), [
    wf('mark-paid', [{ type: 'update_record', values: { isPaid: true, channel: 'bank' } }]),
  ]);
  assert.deepEqual(effects, [{ field: 'isPaid', to: true }, { field: 'channel', to: 'bank' }]);
});

test('值里有 $now 或模板洞的,整条命令都判不了', () => {
  for (const values of [{ isPaid: true, paidAt: '$now' }, { code: '{{ $record.id }}' }]) {
    assert.deepEqual(actionWriteEffects(action('x'), [wf('x', [{ type: 'update_record', values }])]), [],
      `${JSON.stringify(values)} 每次运行都算出新值,这条命令一定改了东西`);
  }
});

test('掺了别的步骤类型就不判——那条命令做的事不止写字段', () => {
  for (const other of [{ type: 'set_state', to: 'Done' }, { type: 'create_record', entity: 'Log' },
    { type: 'navigate_view', view: 'v1' }]) {
    assert.deepEqual(
      actionWriteEffects(action('x'), [wf('x', [{ type: 'update_record', values: { isPaid: true } }, other])]),
      [], `${other.type} 让这条命令有了写字段之外的后果`);
  }
});

test('没有工作流、或工作流没有步骤,都是空表', () => {
  assert.deepEqual(actionWriteEffects(action('x'), []), []);
  assert.deepEqual(actionWriteEffects(action('x'), [wf('x', [])]), []);
});

test('null 是字面量,数组和对象不是', () => {
  assert.deepEqual(actionWriteEffects(action('x'), [wf('x', [{ type: 'update_record', values: { note: null } }])]),
    [{ field: 'note', to: null }]);
  assert.deepEqual(actionWriteEffects(action('x'), [wf('x', [{ type: 'update_record', values: { tags: ['a'] } }])]),
    [], '比较数组要先定义深相等,这里不需要那个能力');
});
