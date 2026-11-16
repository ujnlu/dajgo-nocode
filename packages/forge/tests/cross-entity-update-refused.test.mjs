// 跨实体传播的**边界**。传播本身在 `cross-entity-propagation.test.mjs` 里跑真库验证,这个文件钉的是
// 源码和文档层面容易一起漂掉的四件事。
//
//   D6.2 | complex-saas-01
//     取消审批没有原子地传播到结果生命周期与供应商负债
//
// 原来 `step.entity` 在 `update_record` 分支里从没被读过,而同一个循环里 `create_record` 认它 ——
// 形状对称、行为不对称,一条 `update_record { entity: "Result", ... }` 会静默写到触发记录自己身上。
// 417 包实测当时是 1050 条工作流、655 个 `update_record` 步骤、0 个声明跨实体目标,所以没有交付被
// 写错;但第一个真需要传播的作者撞上的形式会是「看起来成功了」。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..');
const REPO = path.join(ROOT, 'packages', 'shared', 'ProviderAdapters', 'local-sqlite',
  'server', 'manus-domain', 'repository.ts');
const HELP = path.join(ROOT, 'packages/forge', 'scripts', 'payload-help.mjs');

test('权限走操作者,不走系统 —— 系统权限就是静默授予角色没有的写权', async () => {
  const source = await readFile(REPO, 'utf8');
  const at = source.indexOf("step.type === 'update_record' && step.values");
  assert.ok(at > 0, '那个分支不在了');
  const branch = source.slice(at, source.indexOf('\n      }', at));
  assert.match(branch, /persistActionUpdate\(/u,
    '写要走这个函数:业务规则、状态守卫、不变量、权限、审计都在里面');
  assert.match(branch, /Number\(target\.row\.version\)/u,
    '版本要用目标行自己的,拿触发记录的版本会误判成冲突');
  assert.doesNotMatch(branch, /systemActor|SYSTEM_ACTOR|'system'/u,
    '不能换成系统身份 —— 4 题丢 D0 就是作用域泄漏');
  assert.match(branch, /updateStepTargets\(step, entityName, after, workflow\.id\)/u,
    '目标由这个函数解析,分支里不该再自己找行');
});

test('方向由 via 长在哪一边决定,两个方向都在', async () => {
  const source = await readFile(REPO, 'utf8');
  const at = source.indexOf('function updateStepTargets(');
  assert.ok(at > 0, '解析函数不在了');
  const body = source.slice(at, source.indexOf('\nfunction applyStateMove', at));
  assert.match(body, /inbound\?\.relation && String\(inbound\.relation\) === entityName/u,
    '父推子:via 长在目标实体上、指回触发实体');
  assert.match(body, /outbound\?\.relation && String\(outbound\.relation\) === declared/u,
    '子推父:via 长在触发实体上、指向目标');
  // 关联值两种存法都要认,只认 id 会让种子数据上的传播静默漏掉。
  assert.match(body, /String\(row\.id\) === String\(reference\)/u);
  assert.match(body, /String\(row\[primaryField\]\) === String\(reference\)/u);
});

test('猜不出来的一律拒绝,不落到「改自己那一行」上', async () => {
  const source = await readFile(REPO, 'utf8');
  const at = source.indexOf('function updateStepTargets(');
  const body = source.slice(at, source.indexOf('\nfunction applyStateMove', at));
  for (const [pattern, why] of [
    [/without via/u, 'entity 没有 via:不说沿哪条关联走就不能猜'],
    [/is not an entity/u, 'entity 拼错了要说出来'],
    [/does not relate/u, 'via 关联不上这两个实体'],
    [/needs no relation to walk/u, '只给 via 不给 entity 是写错了,不是要传播'],
    [/capped at 100/u, '扇出要有上限,一次迁移不该改写整张表'],
  ]) {
    assert.match(body, pattern, why);
  }
  const throws = body.match(/throw new DomainRepositoryError\(/gu) ?? [];
  assert.equal(throws.length, 5,
    `拒绝分支应为 5 条,现在 ${throws.length} 条 —— 少一条就是多一条静默路径`);
});

test('同一个循环里 create_record 仍然认 step.entity —— 别顺手改掉既有能力', async () => {
  const source = await readFile(REPO, 'utf8');
  assert.match(source, /step\.type === 'create_record' && typeof step\.entity === 'string'/u);
});

test('作者文档写清了形状、方向、权限和上限', async () => {
  const help = await readFile(HELP, 'utf8');
  const at = help.indexOf('an `update_record` step writes the row that triggered');
  assert.ok(at > 0, '文档没写,作者不会知道这条能力存在 —— 那就等于没做');
  const note = help.slice(at, at + 1500);
  assert.match(note, /`createAggregate\.children\[\]\.via` already uses/u,
    '要指明 via 是既有的词,否则作者以为是第二套概念');
  assert.match(note, /parent→children/u, '两个方向都要说');
  assert.match(note, /child→parent/u);
  assert.match(note, /acting role\\?'s own write/u, '权限归属必须写明');
  assert.match(note, /rolls back/u, '失败的后果必须写明');
  assert.match(note, /capped at 100/u);
  assert.match(note, /non-recursive/u, '写进去的行不再触发自己的工作流,这点作者会赌错');
});
