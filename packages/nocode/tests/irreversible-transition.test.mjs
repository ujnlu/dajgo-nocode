// 哪些状态推进是单向门——契约自己就能回答，不用猜。
//
// 「"批准请假、办理转院、办理退住、编辑、删除"五个操作并排出现，视觉权重接近。误触可能改变
// 真实业务状态。」——养老控制台验收评审。删除有 `window.confirm`，把一位老人推进「已退住」
// 没有：一次点击、200、状态变了。
import assert from 'node:assert/strict';
import test from 'node:test';

import { transitionIsIrreversible } from '../template-fragment/structures/command-availability.ts';

const machine = transitions => ({ field: 'status', transitions });

test('没有出边的目标状态是单向门', () => {
  const m = machine([
    { from: ['已入住'], to: '请假中' },
    { from: ['请假中'], to: '已入住' },
    { from: ['已入住'], to: '已退住' },
  ]);
  assert.equal(transitionIsIrreversible(m, '已退住'), true, '已退住 回不去');
  assert.equal(transitionIsIrreversible(m, '请假中'), false, '请假中 可以确认返院');
});

test('自环不是回来的路', () => {
  // `transitionIsLegal` 本来就拒绝 current === to，所以一条 `已退住 -> 已退住` 不是出路。
  const m = machine([
    { from: ['已入住'], to: '已退住' },
    { from: ['已退住'], to: '已退住' },
  ]);
  assert.equal(transitionIsIrreversible(m, '已退住'), true);
});

test('带通配的机器里没有单向门', () => {
  // `from: ["*"]` 的一条边让每个状态都有出路，包括刚推进去的那个。
  const m = machine([
    { from: ['已入住'], to: '已退住' },
    { from: ['*'], to: '已入住' },
  ]);
  assert.equal(transitionIsIrreversible(m, '已退住'), false);
});
