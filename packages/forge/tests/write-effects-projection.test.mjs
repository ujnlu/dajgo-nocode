import assert from 'node:assert/strict';
import test from 'node:test';

// 契约投影确实把 `writeEffects` 发出去了。
//
// 单独测 `actionWriteEffects` 只证明那个函数对;接线是另一回事,而这类「写入器报告了它没写的
// 键」的错在这个仓库里出过。所以这里驱动的是真实入口 `projectContract`,断言的是它写出的
// 契约对象,不是源码文本。
const { projectContract } = await import('../scripts/open-shell.mjs');

const app = {
  name: 'Bills', locale: 'zh-CN',
  entities: [{ name: 'Bill', label: '账单', fields: [
    { name: 'name', label: '名称', type: 'text' },
    { name: 'isPaid', label: '已支付', type: 'boolean' },
  ] }],
  views: [], navigation: [], roles: [],
  workflows: [
    { id: 'wf-mark-paid', trigger: { type: 'manual' },
      steps: [{ type: 'update_record', entity: 'Bill', values: { isPaid: true } }] },
    { id: 'wf-unmark-paid', trigger: { type: 'manual' },
      steps: [{ type: 'update_record', entity: 'Bill', values: { isPaid: false } }] },
    { id: 'wf-remind', trigger: { type: 'manual' },
      steps: [{ type: 'update_record', entity: 'Bill', values: { remindedAt: '$now' } }] },
  ],
  actions: [
    { id: 'mark-paid', label: '标记已付', entity: 'Bill', type: 'run_workflow', workflowId: 'wf-mark-paid' },
    { id: 'unmark-paid', label: '取消已付', entity: 'Bill', type: 'run_workflow', workflowId: 'wf-unmark-paid' },
    { id: 'remind', label: '发送提醒', entity: 'Bill', type: 'run_workflow', workflowId: 'wf-remind' },
    { id: 'export', label: '导出', entity: 'Bill', type: 'custom' },
  ],
};

test('一对互斥的写字段命令,各自带出自己的字面值', () => {
  const projected = projectContract({ app });
  const byId = new Map(projected.actions.map(action => [action.id, action]));
  assert.deepEqual(byId.get('mark-paid').writeEffects, [{ field: 'isPaid', to: true }]);
  assert.deepEqual(byId.get('unmark-paid').writeEffects, [{ field: 'isPaid', to: false }]);
});

test('$now 与不写字段的命令都不带这个键——客户端于是照常把它们画出来', () => {
  const byId = new Map(projectContract({ app }).actions.map(action => [action.id, action]));
  assert.equal('writeEffects' in byId.get('remind'), false, '$now 每次运行都写入新值');
  assert.equal('writeEffects' in byId.get('export'), false, '不写字段的命令没有可判定的东西');
});
