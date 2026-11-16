// 一条边的名字宣称了一个结果，而它只挪了状态列。
//
// 移动状态列不是结果。「结账」不是把订单改成「已结账」，是那笔款、那笔佣金、那几个金额一起落定。
// 运行时一直有两种声明可以让它真的发生 —— 同一行用边上的 `ln`，别的行用 `record_transitioned`
// 工作流的 `create_record` / `update_record`（和状态变更同一个事务，某一步失败整条边回滚）。
//
// 量出来的是：417 份出厂包的 3978 条状态边，声明了任意一种的是 **0 条**；49 份真实 payload 的
// 548 条边里带 `record_transitioned` 的只有 4 份，`create_record` / `update_record` 步骤全语料
// 合计 1 个。forge 那一侧的全部文档一次都没提过 `record_transitioned`。
//
// 代价是两份交付的整个分数（D0 是乘在总分上的档位，那两份 final 是 0 和 0.03）：
//   D0.2 结账只改订单状态，Payment 仍「确认中」、Commission 仍「未确认」，金额全空
//   D0.3 调拨完成后 InventoryMovement 12 条不变、InventoryBalance 不变
//   D0.4 「结算完成并归档」缺价格来源与佣金快照
//
// 这一族测试钉的是**边界**。判据认的是名字，而认名字的判据最容易变成误报机器 —— 出厂包里最高频
// 的边名是「开始处理」228 次、「取消」221 次，那些边什么都不声明才是对的。多判一条就是拦下一份
// 本来没问题的交付。

import test from 'node:test';
import assert from 'node:assert/strict';
import { transitionClaimsResultWithoutEffect } from '../scripts/derive-precheck.mjs';

const edge = (label, extra = {}) => ({ from: 'a', to: 'b', label, ...extra });

function payloadWith(transitions, extra = {}) {
  return {
    name: 'App',
    entities: [{
      name: 'Order',
      primaryField: 'orderNo',
      fields: [
        { name: 'orderNo', type: 'text' },
        { name: 'orderState', type: 'status', transitions },
      ],
    }],
    ...extra,
  };
}

const labelsThatFire = ['结账', '验收入库', '结算完成并归档', '释放桌台', '退款', '开票', '发放物资', '核销'];
const labelsThatStayQuiet = [
  // 出厂包里最高频的那几个:纯粹的重新分类。
  '开始处理', '取消', '提交复核', '退回规划', '确认完成', '标记无效', '标记完成',
  '暂停', '恢复', '启用', '停用', '批准', '拒绝', '搁置', '升级处理', '受理', '认领',
];

test('名字许了一个状态列以外的诺,而边上什么都没挂 —— 响', () => {
  for (const label of labelsThatFire) {
    const found = transitionClaimsResultWithoutEffect(payloadWith([edge(label)]));
    assert.equal(found.length, 1, `「${label}」该响`);
    assert.equal(found[0].code, 'NOCODE_TRANSITION_CLAIMS_RESULT_WITHOUT_EFFECT');
    assert.equal(found[0].severity, 'warn');
  }
});

test('只做重新分类的边一条都不碰', () => {
  for (const label of labelsThatStayQuiet) {
    const found = transitionClaimsResultWithoutEffect(payloadWith([edge(label)]));
    assert.deepEqual(found, [], `「${label}」不该响 —— 它什么都不声明才是对的`);
  }
});

test('「标记…」记的是外部已经发生的事,不是它产生了那个结果', () => {
  // 实测语料里这三条都出现过:标记已开票、标记已支付、标记已生成。开票动作发生在别处,这条边
  // 只是把那件事记下来。
  for (const label of ['标记已开票', '标记已支付', '标记已生成', '记录收款', '登记发货']) {
    assert.deepEqual(transitionClaimsResultWithoutEffect(payloadWith([edge(label)])), [], label);
  }
});

test('拒绝边落到终态本来就没有结果', () => {
  for (const label of ['结算阻断', '支付失败', '开票驳回', '收款拒绝', '结账作废']) {
    assert.deepEqual(transitionClaimsResultWithoutEffect(payloadWith([edge(label)])), [], label);
  }
});

test('边上挂了 ln 就不响 —— 同一行的列由它盖', () => {
  const found = transitionClaimsResultWithoutEffect(
    payloadWith([edge('结账', { ln: { closedAt: '{{ $now }}' } })]),
  );
  assert.deepEqual(found, []);
  // `sideEffects` 是同一件事的另一个写法。
  assert.deepEqual(
    transitionClaimsResultWithoutEffect(payloadWith([edge('结账', { sideEffects: { closedAt: '{{ $now }}' } })])),
    [],
  );
});

test('挂了 record_transitioned 工作流就不响 —— 别的行由它写', () => {
  const found = transitionClaimsResultWithoutEffect(payloadWith([edge('结账')], {
    workflows: [{
      id: 'settle',
      trigger: { type: 'record_transitioned', entity: 'Order', to: 'b' },
      steps: [{ type: 'update_record', entity: 'Payment', via: 'order', values: { status: '已确认' } }],
    }],
  }));
  assert.deepEqual(found, []);
});

test('挂在别的实体上的工作流不算这条边的交代', () => {
  const found = transitionClaimsResultWithoutEffect(payloadWith([edge('结账')], {
    workflows: [{
      id: 'elsewhere',
      trigger: { type: 'record_transitioned', entity: 'Shipment', to: 'b' },
      steps: [{ type: 'create_record', entity: 'Log', values: {} }],
    }],
  }));
  assert.equal(found.length, 1, '别人家的边上挂了工作流,不代表这条边有交代');
});

test('record_created 的工作流不算 —— 那是建档时跑的,不是这条边', () => {
  const found = transitionClaimsResultWithoutEffect(payloadWith([edge('结账')], {
    workflows: [{ id: 'onCreate', trigger: { type: 'record_created', entity: 'Order' }, steps: [] }],
  }));
  assert.equal(found.length, 1);
});

test('没有 label 的边不猜', () => {
  assert.deepEqual(transitionClaimsResultWithoutEffect(payloadWith([{ from: 'a', to: 'b' }])), []);
});

test('畸形载荷不抛 —— 缺 entities、transitions 不是数组、字段是 null', () => {
  for (const payload of [
    {}, { entities: null }, { entities: [{}] },
    { entities: [{ name: 'X', fields: null }] },
    { entities: [{ name: 'X', fields: [null] }] },
    { entities: [{ name: 'X', fields: [{ name: 's', transitions: null }] }] },
    { app: { entities: [{ name: 'X', fields: [{ name: 's', transitions: [edge('结账')] }] }] } },
  ]) {
    assert.doesNotThrow(() => transitionClaimsResultWithoutEffect(payload));
  }
  // 最后那一份是 `app` 包了一层的写法,判据要认得。
  const wrapped = transitionClaimsResultWithoutEffect({
    app: { entities: [{ name: 'X', fields: [{ name: 's', transitions: [edge('结账')] }] }] },
  });
  assert.equal(wrapped.length, 1, '`app` 包一层也要认');
});

test('fix 指向文档里真实存在的那一节', () => {
  const [found] = transitionClaimsResultWithoutEffect(payloadWith([edge('结账')]));
  assert.match(found.fix, /见 `references\/derive-payload\.md` 的「Durable state-change records」。$/u);
});
