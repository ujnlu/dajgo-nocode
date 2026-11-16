import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 三个文件按名字引用过 `availableCommands`,而它从来没有被写出来。
//
// `state-move-authority.ts` 说自己的走法「simulated the way `availableCommands` on the
// client simulates it」;`contract-commands.mjs` 和 `action-write-effects.test.mjs` 都解释
// 了它对空效果表怎么放行。为它编译的四件事 —— action 上的 `stateEffects`/`writeEffects`/
// `showWhen`,以及服务端逐行盖的 `_actions` —— 全部投影进了契约,读者是零。于是每一个生成
// 产品的命令按钮都画在每一行上,不管那一行处在哪个状态。
//
// 一份行政合同产品的验收把它记成两条 blocker 里的第二条:「在'业务确认'状态直接点击'财务
// 操作完成';结果:POST 返回 200 且节点推进到'财务操作',绕过业务确认」。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const { availableCommands, commandRefusal } = await import(
  path.join(HERE, '../templates/web-db-user/client/src/business/available-commands.ts'));

// 一条三节点的审批链,和产品里那条同形:提交 -> 业务确认 -> 财务操作 -> 已归档。
const CHAIN = {
  entity: 'Contract', field: 'node', fieldLabel: '节点', lifecycle: true,
  states: ['已提交', '业务确认', '财务操作', '已归档'],
  transitions: [
    { from: ['已提交'], to: '业务确认', label: '业务确认完成' },
    { from: ['业务确认'], to: '财务操作', label: '财务操作完成' },
    { from: ['财务操作'], to: '已归档', label: '归档' },
  ],
};
const command = (id, to) => ({
  id, label: id, entity: 'Contract', type: 'run_workflow',
  stateEffects: [{ field: 'node', to }],
});
const record = (node, extra = {}) => ({ id: 'r1', version: 1, createdAt: 0, updatedAt: 0, node, ...extra });

test('停在「业务确认」的记录,只拿得到下一步的命令', () => {
  const commands = availableCommands(
    [command('finish-business', '业务确认'), command('finish-finance', '财务操作'), command('archive', '已归档')],
    record('业务确认'), [CHAIN], true,
  );
  assert.deepEqual(commands.map(item => item.id), ['finish-finance'],
    '归档要跨过财务操作;而业务确认是它已经在的状态');
});

test('机器没有的边判不出来,按钮照画', () => {
  // `unreachableCommandTargets` 会把它作为契约缺陷报出来,而藏掉按钮会把一个看得见的缺陷
  // 换成一个静悄悄不存在的控件。
  const noMachine = { ...command('sign', '已签署'), stateEffects: [{ field: 'signState', to: '已签署' }] };
  assert.equal(commandRefusal(noMachine, record('业务确认'), [CHAIN]), null);
  const taxonomy = { ...CHAIN, field: 'category', lifecycle: false, transitions: [] };
  assert.equal(commandRefusal({ ...command('x', 'B'), stateEffects: [{ field: 'category', to: 'B' }] },
    record('业务确认', { category: 'A' }), [taxonomy]), null);
});

test('通配 from 是「从任何地方」,不是一个状态名', () => {
  const anywhere = {
    ...CHAIN, transitions: [...CHAIN.transitions, { from: ['*'], to: '已作废', label: '作废' }],
  };
  assert.equal(commandRefusal(command('void', '已作废'), record('已提交'), [anywhere]), null);
  // 但通配也不让一条命令把记录搬到它已经在的地方 —— `applyStateMove` 先拒的就是这个。
  assert.equal(commandRefusal(command('void', '已作废'), record('已作废'), [anywhere]), 'state');
});

test('两步命令按顺序走,第二步不可达整条就不可达', () => {
  const twoStep = {
    id: 'rush', label: '直通归档', entity: 'Contract', type: 'run_workflow',
    stateEffects: [{ field: 'node', to: '财务操作' }, { field: 'node', to: '已归档' }],
  };
  assert.equal(commandRefusal(twoStep, record('业务确认'), [CHAIN]), null, '业务确认->财务操作->已归档 两步都在');
  const broken = { ...twoStep, stateEffects: [{ field: 'node', to: '财务操作' }, { field: 'node', to: '业务确认' }] };
  assert.equal(commandRefusal(broken, record('业务确认'), [CHAIN]), 'state', '财务操作回不到业务确认');
});

test('showWhen 是命令自己的可用规则', () => {
  const convert = {
    id: 'to-order', label: '转销售订单', entity: 'Contract', type: 'create_related',
    showWhen: { field: 'quoteState', values: ['已接受'] },
  };
  assert.equal(commandRefusal(convert, record('业务确认', { quoteState: '已发送' }), [CHAIN]), 'state');
  assert.equal(commandRefusal(convert, record('业务确认', { quoteState: '已接受' }), [CHAIN]), null);
});

test('字面值已经等于记录现值的命令,是一次什么都不改的点击', () => {
  const mark = {
    id: 'mark-paid', label: '标记已付', entity: 'Contract', type: 'run_workflow',
    writeEffects: [{ field: 'isPaid', to: true }],
  };
  assert.equal(commandRefusal(mark, record('业务确认', { isPaid: true }), [CHAIN]), 'no-op');
  assert.equal(commandRefusal(mark, record('业务确认', { isPaid: false }), [CHAIN]), null);
  // 两列里只有一列已经对了,另一列还会被改 —— 这条命令不是空转。
  const two = { ...mark, writeEffects: [{ field: 'isPaid', to: true }, { field: 'channel', to: 'bank' }] };
  assert.equal(commandRefusal(two, record('业务确认', { isPaid: true, channel: 'cash' }), [CHAIN]), null);
});

test('角色拿不到的命令仍然画出来,只是禁用', () => {
  // 「你没有权限」说的是读者,藏起来会读成产品更短;「这条记录不在那一步」说的是记录,
  // 画出来就是在说反话。两种拒绝是两种画法。
  const commands = availableCommands(
    [command('finish-finance', '财务操作')], record('业务确认'), [CHAIN], [],
  );
  assert.deepEqual(commands.map(item => [item.id, item.allowed]), [['finish-finance', false]]);
});

test('服务端逐行盖的 _actions 压过按实体的那份答案', () => {
  // 行级授权(`record.owner == user.id` 这类)按实体收敛成一个布尔就丢了,`_actions` 是
  // 服务端用真正执行那次写的同一个函数算出来的。
  const rows = availableCommands([command('finish-finance', '财务操作')],
    record('业务确认', { _actions: [] }), [CHAIN], true);
  assert.deepEqual(rows.map(item => item.allowed), [false]);
  const mine = availableCommands([command('finish-finance', '财务操作')],
    record('业务确认', { _actions: ['finish-finance'] }), [CHAIN], []);
  assert.deepEqual(mine.map(item => item.allowed), [true]);
});

test('没有记录的场合(列表命令栏、新建流程)按原样发出', () => {
  const commands = availableCommands([command('finish-finance', '财务操作')], null, [CHAIN], true);
  assert.deepEqual(commands.map(item => [item.id, item.allowed]), [['finish-finance', true]]);
});
