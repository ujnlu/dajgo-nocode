// 同一个词，两个按钮。
//
// 一份交付出去的合同审批看板：每张卡都是「业务方提交 · 编辑」一行，下面再一个「业务方提交」。
// 药丸来自状态机的那条边，命令来自 `CONTRACT.actions` 里绑同一条边的工作流。`withoutDrawnTransitions`
// 没拿掉它，因为那条减法只处理「整个工作流就是这一步」的命令，而这个命令还写了别的字段——
// 语义上确实不是同一个操作，读者那边是两个一模一样的词。
//
// 留命令、去药丸：药丸只改状态，会把工作流剩下那半悄悄跳过。
import assert from 'node:assert/strict';
import test from 'node:test';

import { withoutSupersededTransitions } from '../template-fragment/structures/command-availability.ts';

const machine = { field: 'status', transitions: [], states: [], lifecycle: true };
const label = step => step.label ?? step.to;

test('字面相同又走同一条边的药丸让位给命令', () => {
  const drawn = [{ to: '法务审核', label: '业务方提交', allowed: true }];
  const actions = [{
    id: 'submit', label: '业务方提交',
    stateEffects: [{ field: 'status', to: '法务审核' }],
  }];
  assert.deepEqual(withoutSupersededTransitions(drawn, actions, machine, label), []);
});

test('字面不同、但命令只做这一步（stateOnly）时两个都留着', () => {
  // `types.ts` 里那句话对 `stateOnly` 的命令继续成立：它和药丸做的是同一件事，不同的词是
  // 不同的承诺，读者能分。做得**更多**的命令是下面那组：那时药丸是一条丢东西的近路。
  const drawn = [{ to: '法务审核', label: '提交法务', allowed: true }];
  const actions = [{
    id: 'submit', label: '业务方提交',
    stateEffects: [{ field: 'status', to: '法务审核' }],
    stateOnly: true,
  }];
  assert.equal(withoutSupersededTransitions(drawn, actions, machine, label).length, 1);
});

test('同名但走别的边，或者动别的列，都不算重复', () => {
  const drawn = [{ to: '已归档', label: '业务方提交', allowed: true }];
  const sameName = [{ id: 'a', label: '业务方提交', stateEffects: [{ field: 'status', to: '法务审核' }] }];
  assert.equal(withoutSupersededTransitions(drawn, sameName, machine, label).length, 1);
  const otherColumn = [{ id: 'b', label: '业务方提交', stateEffects: [{ field: 'payment', to: '已归档' }] }];
  assert.equal(withoutSupersededTransitions(drawn, otherColumn, machine, label).length, 1);
});

test('没有状态机、没有命令时原样返回', () => {
  const drawn = [{ to: '法务审核', label: '业务方提交', allowed: true }];
  assert.equal(withoutSupersededTransitions(drawn, [], machine, label).length, 1);
  assert.equal(withoutSupersededTransitions(drawn, [{ id: 'x', label: '业务方提交' }], null, label).length, 1);
});

// 边被「还做别的事」的命令盖住的药丸，不论叫什么都去掉。
//
// 一份企业管理台：报价上「生成采购订单」= `set_state 已生成采购订单` + `create_record 采购订单`；
// 同一条边的药丸留在表格和详情上，按到药丸的那次报价推进了、采购模块里一条订单也没有。
// 招聘包里「确认入职」的药丸旁边是「录用建档」（`set_state` + `create_record Employee`），
// 字面不同，药丸照样把建档跳过。`stateOnly` 的命令仍只按字面减：它和药丸做的是同一件事。
test('非 stateOnly 的命令盖住的边，药丸去掉，字面不同也去', () => {
  const drawn = [
    { to: '已入职', label: '确认入职', allowed: true },
    { to: '已拒绝', label: '淘汰', allowed: true },
  ];
  const actions = [{
    id: 'hire', label: '录用建档',
    stateEffects: [{ field: 'status', to: '已入职' }],
    stateOnly: false,
  }];
  const kept = withoutSupersededTransitions(drawn, actions, machine, label);
  assert.deepEqual(kept.map(step => step.to), ['已拒绝']);
});

test('stateOnly 的命令只按字面减，字面不同的药丸留着', () => {
  const drawn = [{ to: '已归档', label: '归档', allowed: true }];
  const stateOnly = [{ id: 'archive', label: 'Archive', stateEffects: [{ field: 'status', to: '已归档' }], stateOnly: true }];
  assert.equal(withoutSupersededTransitions(drawn, stateOnly, machine, label).length, 1);
  const absent = [{ id: 'archive2', label: 'Archive', stateEffects: [{ field: 'status', to: '已归档' }] }];
  // `stateOnly` 缺席 = 命令还做了别的（`types.ts`），按盖住处理。
  assert.equal(withoutSupersededTransitions(drawn, absent, machine, label).length, 0);
});

test('盖住的是别的列或别的状态时不减', () => {
  const drawn = [{ to: '已入职', label: '确认入职', allowed: true }];
  const otherColumn = [{ id: 'x', label: '录用建档', stateEffects: [{ field: 'payment', to: '已入职' }] }];
  assert.equal(withoutSupersededTransitions(drawn, otherColumn, machine, label).length, 1);
  const otherState = [{ id: 'y', label: '录用建档', stateEffects: [{ field: 'status', to: '已发Offer' }] }];
  assert.equal(withoutSupersededTransitions(drawn, otherState, machine, label).length, 1);
});
