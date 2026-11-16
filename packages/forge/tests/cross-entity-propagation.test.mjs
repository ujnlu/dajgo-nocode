// 跨实体传播:一条 `update_record` 步骤可以改的不只是触发它的那一行。
//
//   D6.2 | complex-saas-01
//     取消审批没有原子地传播到结果生命周期与供应商负债
//
// 以前 `step.entity` 在那个分支里根本没被读过,而同一个循环里 `create_record` 是认它的。形状对称、
// 行为不对称,于是 `update_record { entity: "Result", values: {...} }` 会静默写到触发记录自己身上:
// 声明说「取消之后把结果单也收掉」,库里发生的是取消单自己改了几列、结果单原地不动,调用方拿到 200。
//
// 现在声明 `entity` + `via` 就是传播。`via` 沿用契约里已有的词(`createAggregate.children[].via`),
// 方向由它长在哪一边决定,作者不必再说一次。权限走操作者而不是系统 —— 系统权限等于静默授予角色
// 本来没有的写权,那正是丢 D0 的作用域泄漏。
//
// 这个文件跑真 repo,不是文本断言:传播、方向、边界、以及失败时整条迁移回滚,都要看库里的结果。

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

process.env.VITEST = '1';
register('./adapter-resolver.mjs', import.meta.url);
const dir = '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/';
const { domainPlan: plan } = await import(dir + 'plan.ts');

const text = (name, extra = {}) => ({
  name, label: name, sourceType: 'text', logicalType: 'string', nullable: false, ...extra,
});
const relation = (name, target) => ({
  name, label: name, sourceType: 'relation', logicalType: 'relation', nullable: true, relation: target,
});

plan.entities.push({
  name: 'PropResult',
  label: 'PropResult',
  primaryField: 'label',
  fields: [text('label'), text('state', { nullable: true }), relation('task', 'Task')],
});
plan.entities.push({
  name: 'PropSupplier',
  label: 'PropSupplier',
  primaryField: 'name',
  fields: [
    text('name'),
    { name: 'liability', label: 'liability', sourceType: 'number', logicalType: 'number', nullable: true },
  ],
});
// 子推父那一侧要有一条从触发实体指出去的关联。
plan.entities.find(entity => entity.name === 'Task').fields.push(relation('supplier', 'PropSupplier'));

const { domainRepository: repo } = await import(dir + 'repository.ts');
const actor = { id: 'operator-test', role: 'operator' };

// 每条用例只让自己那条工作流存在。Task 上到 `done` 的边只有一条,几条工作流同时挂着会互相干扰。
function withWorkflow(steps, run, to = 'done') {
  const workflow = {
    id: 'prop-' + Math.random().toString(36).slice(2),
    definition: { enabled: true },
    trigger: { type: 'record_transitioned', entity: 'Task', to },
    steps,
  };
  plan.workflows.push(workflow);
  try {
    return run();
  } finally {
    plan.workflows.splice(plan.workflows.indexOf(workflow), 1);
  }
}

test('父推子:挂在这条记录下面的每一行都跟着改,别人的行不动', () => {
  const task = repo.create('Task', { title: 'p2c', status: 'pending' }, actor);
  const other = repo.create('Task', { title: 'p2c-other', status: 'pending' }, actor);
  const mine = [
    repo.create('PropResult', { label: 'p2c-mine-1', state: 'open', task: task.id }, actor),
    repo.create('PropResult', { label: 'p2c-mine-2', state: 'open', task: task.id }, actor),
  ];
  const theirs = repo.create('PropResult', { label: 'p2c-theirs', state: 'open', task: other.id }, actor);

  withWorkflow(
    [{ type: 'update_record', entity: 'PropResult', via: 'task', values: { state: 'cancelled' } }],
    () => repo.transition('Task', task.id, 'done', task.version, actor),
  );

  for (const row of mine) {
    assert.equal(repo.get('PropResult', row.id, actor).state, 'cancelled',
      '声明了传播,子行必须真的动 —— 不动就是那条 0.8 倍的判词');
  }
  assert.equal(repo.get('PropResult', theirs.id, actor).state, 'open',
    '别人的子行被一起改了,那是比不传播更坏的事故');
});

test('子推父:沿触发记录自己的关联走到那一行', () => {
  const supplier = repo.create('PropSupplier', { name: 'c2p-supplier', liability: 500 }, actor);
  const task = repo.create('Task', { title: 'c2p', status: 'pending', supplier: supplier.id }, actor);

  withWorkflow(
    [{ type: 'update_record', entity: 'PropSupplier', via: 'supplier', values: { liability: 0 } }],
    () => repo.transition('Task', task.id, 'done', task.version, actor),
  );

  assert.equal(Number(repo.get('PropSupplier', supplier.id, actor).liability), 0,
    '「审批驳回后把供应商负债冲回」就是这个方向');
});

test('关联值存的是身份串而不是 id,照样匹配得上', () => {
  // 表单存 id,`fixtures --apply` 存目标的 `primaryField` —— 两种都合法,匹配写法照
  // `rememberAggregateParents`。只认 id 的话,种子数据上的传播会静默漏掉。
  const task = repo.create('Task', { title: 'by-identity', status: 'pending' }, actor);
  const child = repo.create('PropResult', { label: 'ident-child', state: 'open', task: 'by-identity' }, actor);

  withWorkflow(
    [{ type: 'update_record', entity: 'PropResult', via: 'task', values: { state: 'cancelled' } }],
    () => repo.transition('Task', task.id, 'done', task.version, actor),
  );

  assert.equal(repo.get('PropResult', child.id, actor).state, 'cancelled');
});

test('传播中途失败,整条迁移回滚 —— 要么完整传播,要么什么都没发生', () => {
  const task = repo.create('Task', { title: 'atomic', status: 'pending' }, actor);
  const child = repo.create('PropResult', { label: 'atomic-child', state: 'open', task: task.id }, actor);

  // 第一步会写成功,第二步的 `via` 关联不上两个实体 —— 于是第一步写进去的那一笔必须跟着回滚。
  assert.throws(() => withWorkflow(
    [
      { type: 'update_record', entity: 'PropResult', via: 'task', values: { state: 'cancelled' } },
      { type: 'update_record', entity: 'PropSupplier', via: 'task', values: { liability: 0 } },
    ],
    () => repo.transition('Task', task.id, 'done', task.version, actor),
  ), /does not relate/u);

  const reread = repo.get('Task', task.id, actor);
  assert.equal(reread.status, 'pending', '迁移本身要回滚');
  assert.equal(reread.version, task.version, '版本也要回滚,否则调用方下一条命令会撞版本冲突');
  assert.equal(repo.get('PropResult', child.id, actor).state, 'open',
    '第一步已经写成功了 —— 它必须跟着回滚,半个传播比不传播更难查');
});

test('声明了别的实体却不说沿哪条关联走,拒绝而不是猜', () => {
  const task = repo.create('Task', { title: 'no-via', status: 'pending' }, actor);
  assert.throws(() => withWorkflow(
    [{ type: 'update_record', entity: 'PropResult', values: { state: 'cancelled' } }],
    () => repo.transition('Task', task.id, 'done', task.version, actor),
  ), /without via/u);
  assert.equal(repo.get('Task', task.id, actor).status, 'pending');
});

test('`via` 关联不上这两个实体,拒绝', () => {
  const task = repo.create('Task', { title: 'bad-via', status: 'pending' }, actor);
  assert.throws(() => withWorkflow(
    [{ type: 'update_record', entity: 'PropResult', via: 'label', values: { state: 'cancelled' } }],
    () => repo.transition('Task', task.id, 'done', task.version, actor),
  ), /does not relate/u);
});

test('不声明 entity 的步骤照旧改触发记录自己 —— 417 包里 655 个步骤走的是这条', () => {
  const task = repo.create('Task', { title: 'self', status: 'pending' }, actor);
  withWorkflow(
    [{ type: 'update_record', values: { title: 'self-renamed' } }],
    () => repo.transition('Task', task.id, 'done', task.version, actor),
  );
  assert.equal(repo.get('Task', task.id, actor).title, 'self-renamed');
  assert.equal(repo.get('Task', task.id, actor).status, 'done');
});

test('只给 via 不给别的实体,拒绝 —— 改自己那一行不需要走关联', () => {
  const task = repo.create('Task', { title: 'via-only', status: 'pending' }, actor);
  assert.throws(() => withWorkflow(
    [{ type: 'update_record', via: 'supplier', values: { title: 'nope' } }],
    () => repo.transition('Task', task.id, 'done', task.version, actor),
  ), /needs no relation to walk/u);
});
