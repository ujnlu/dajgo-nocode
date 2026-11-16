// 取消要填的那个原因没有任何一条边要它 —— 判据的边界，以及既有那条门禁为什么看不见它。
//
// 缺陷形状：声明为「取消原因（选）+ 选了其他则需填文本」的，生成的直接跳确认框，那两个输入
// 根本没出现。契约这一侧的事实是：这张表声明了一列专门为取消准备的原因列，而走进取消态的那条
// 边的 `requireFields` 里没有它 —— 于是服务端（`repository.ts` 的 `transition.requireFields`
// 检查）没有任何东西会拦，对话框也没有理由把那一格画出来。
//
// 与既有的 `NOCODE_TRANSITION_REQUIRE_FIELDS_UNSAID` 判的是同一件事的另一半，而那一半漏掉它
// 有两个各自成立的理由，都在语料上量到了：那条判据要求终态**只有一个**，也允许作者在任意
// 一条边上写过一次 `requireFields` 就整个实体放行。下面两条用例分别把这两个洞钉住。
//
// 语料标定（72 份 derive 载荷 + 417 个出厂 pack）—— 三版判据的命中率，前两版都被否掉了：
//   1. 「凡是取消边都得要原因」：808 条边报 792 条（98%），噪音，绝大多数取消本来不需要理由；
//   2. 「表上有『原因』列的取消边」：38 条边报 22 条（58%），`备注`/`说明` 会被当成取消原因；
//   3. 现在这条（原因列的名字点了那个具体动作，且只看**走进**取消态的边）：13 条边命中 1 条，
//      另外 12 条都正确地在 `requireFields` 里写了它；出厂 pack 命中 0 条。

import test from 'node:test';
import assert from 'node:assert/strict';
import { cancellationReasonUncollected } from '../scripts/derive-precheck.mjs';

const app = entities => ({ name: 'T', entities });
const codes = payload => cancellationReasonUncollected(payload).map(f => f.code);
const problems = payload => cancellationReasonUncollected(payload).flatMap(f => f.problems ?? []);

/**
 * 既有那条门禁的两个前置条件，照它的源码复刻。
 *
 * 它没有导出，而这两条用例要断言的正是「它在这两种形状上不会响」—— 所以复刻的是它**放行**的
 * 判断，不是它的报文。两处必须一起改，与 `fixture-quality.mjs` 复刻 `LIST_PAGE_SIZE` 同一个约定。
 */
function unsaidGateWouldSkip(entity) {
  const fields = entity.fields ?? [];
  const stateFields = fields.filter(field => Array.isArray(field?.transitions) && field.transitions.length > 0);
  if (stateFields.length === 0) return true;
  // 作者写过一次 requireFields 就整个实体放行。
  if (stateFields.some(field => field.transitions.some(
    edge => Array.isArray(edge?.requireFields) && edge.requireFields.length > 0))) return true;
  // 终态必须只有一个。
  return stateFields.every(field => {
    const leaving = new Set(field.transitions.map(edge => edge?.from).filter(Boolean));
    const sinks = [...new Set(field.transitions.map(edge => edge?.to).filter(Boolean))]
      .filter(to => !leaving.has(to));
    return sinks.length !== 1;
  });
}

/** 命中的那一份的逐字形状：两个终态、`cancelReason` 声明着、没有一条边要它。 */
const customOrder = () => app([{
  name: 'CustomOrder',
  fields: [
    { name: 'cancelReason', label: 'Cancellation reason', type: 'longText' },
    {
      name: 'state',
      label: 'State',
      type: 'status',
      options: [
        { value: 'Deposit pending' }, { value: 'In production queue' }, { value: 'In production' },
        { value: 'Quality check' }, { value: 'Ready to ship' }, { value: 'Scheduled' },
        { value: 'Delivered' }, { value: 'Cancelled' },
      ],
      transitions: [
        { from: 'Deposit pending', to: 'In production queue', label: 'Record deposit' },
        { from: 'In production queue', to: 'In production', label: 'Start production' },
        { from: 'In production', to: 'Quality check', label: 'Send to QC' },
        { from: 'Quality check', to: 'Ready to ship', label: 'Pass QC' },
        { from: 'Ready to ship', to: 'Scheduled', label: 'Schedule delivery' },
        { from: 'Scheduled', to: 'Delivered', label: 'Confirm delivery' },
        { from: 'Deposit pending', to: 'Cancelled', label: 'Cancel' },
      ],
    },
  ],
}]);

test('专为取消声明的原因列,取消边不要它:响', () => {
  assert.deepEqual(codes(customOrder()), ['NOCODE_CANCELLATION_REASON_UNCOLLECTED']);
  const [finding] = cancellationReasonUncollected(customOrder());
  assert.equal(finding.severity, 'warn');
  assert.match(finding.problems[0], /CustomOrder\.state → Cancelled（Cancel）/u);
  assert.match(finding.problems[0], /cancelReason/u);
  assert.match(finding.problems[0], /requireFields 是 空的/u);
  // 报文要写清「去哪答这道题」：写进 requireFields，或者把那一列删掉。
  assert.match(finding.fix, /requireFields/u);
  assert.match(finding.fix, /删掉/u);
  // 「选一个 + 选了其他再填文本」是原缺陷的原话，fix 要正面回答契约表达不了它。
  assert.match(finding.fix, /其他/u);
});

test('既有那条门禁看不见它 —— 两个终态,所以整个实体被跳过', () => {
  // `NOCODE_TRANSITION_REQUIRE_FIELDS_UNSAID` 要求 `sinks.length === 1`，
  // 而这张表的终态是 `Delivered` 与 `Cancelled` 两个。这两条门禁互不重叠。
  assert.ok(unsaidGateWouldSkip(customOrder().entities[0]),
    '两个终态 Delivered / Cancelled，既有判据的 sinks.length === 1 不成立');
});

test('作者已经在别的边上写过一次 requireFields,也照旧问这一条', () => {
  // 既有那条判据的另一个洞：`everRequires` 一真就整个实体放行。
  const payload = app([{
    name: 'Refund',
    fields: [
      { name: 'rejectReason', label: '驳回原因', type: 'longText' },
      {
        name: 'status',
        type: 'status',
        transitions: [
          { from: '待审', to: '已批', label: '批准', requireFields: ['approver'] },
          { from: '待审', to: '已驳回', label: '驳回' },
        ],
      },
    ],
  }]);
  assert.ok(unsaidGateWouldSkip(payload.entities[0]), '既有判据被 everRequires 放行');
  assert.deepEqual(codes(payload), ['NOCODE_CANCELLATION_REASON_UNCOLLECTED']);
});

test('边上写了那一列就闭嘴', () => {
  const payload = app([{
    name: 'Refund',
    fields: [
      { name: 'rejectReason', label: '驳回原因', type: 'longText' },
      {
        name: 'status',
        type: 'status',
        transitions: [{ from: '待审', to: '已驳回', label: '驳回', requireFields: ['rejectReason'] }],
      },
    ],
  }]);
  assert.deepEqual(codes(payload), []);
});

test('离开取消态的边不再问一次 —— 两端都是取消态时才走到那个排除项', () => {
  // j29-accounting 的逐字形状：`已驳回 → 草稿`「退回修改」是一条恢复边。它的 `to` 是 Draft，
  // 本来就不匹配取消词，所以它是被主判据放过的 —— 钉不住那个排除项。
  assert.deepEqual(codes(app([{
    name: 'JournalEntry',
    fields: [
      { name: 'rejectReason', label: '驳回原因', type: 'longText' },
      {
        name: 'approvalStatus',
        type: 'status',
        transitions: [
          { from: 'Draft', to: 'Submitted', label: '提交审批' },
          { from: 'Submitted', to: 'Rejected', label: '驳回', requireFields: ['rejectReason'] },
          { from: 'Rejected', to: 'Draft', label: '退回修改' },
        ],
      },
    ],
  }])), []);

  // 排除项真正管的是这一种：**两端都是取消态**。`已驳回 → 已作废` 是把一条已经驳回的记录
  // 归档，驳回原因在走上一条边时就已经收过了，这一条边不该再问一次。
  // 这个用例是唯一能钉住那个 `from` 判断的形状 —— 去掉它这里就会多报一条。
  const bothEnds = app([{
    name: 'Refund',
    fields: [
      { name: 'rejectReason', label: '驳回原因', type: 'longText' },
      {
        name: 'status',
        type: 'status',
        transitions: [
          { from: '待审', to: '已驳回', label: '驳回', requireFields: ['rejectReason'] },
          { from: '已驳回', to: '已作废', label: '归档作废' },
        ],
      },
    ],
  }]);
  assert.deepEqual(codes(bothEnds), []);

  // from 写成数组时同样排除 —— 只要来处里有一个是取消态。
  const asList = structuredClone(bothEnds);
  asList.entities[0].fields[1].transitions[1].from = ['已驳回', '已拒绝'];
  assert.deepEqual(codes(asList), []);
});

test('通用的 备注 / 说明 不算取消原因 —— 第二版判据 58% 命中就是这么来的', () => {
  for (const [name, label] of [['notes', '备注'], ['remark', '说明'], ['reviewNote', '复核意见'],
    ['reason', '原因'], ['motivo', 'Motivo']]) {
    assert.deepEqual(codes(app([{
      name: 'Booking',
      fields: [
        { name, label, type: 'longText' },
        { name: 'status', type: 'status', transitions: [{ from: '已确认', to: '已取消', label: '取消' }] },
      ],
    }])), [], `${label} 没点名那个动作，不该被当成取消原因`);
  }
});

test('原因列的名字要同时说「原因」和那个动作,缺一不响', () => {
  const withColumn = (name, label) => app([{
    name: 'Order',
    fields: [
      { name, label, type: 'longText' },
      { name: 'status', type: 'status', transitions: [{ from: '进行中', to: '已取消', label: '取消' }] },
    ],
  }]);
  // 只说了动作、没说原因：`cancelNote` 是一条备注，不是理由。
  assert.deepEqual(codes(withColumn('cancelNote', '取消备注')), []);
  // 两样都说了：响。中英葡土四种写法都认。
  for (const [name, label] of [
    ['cancelReason', '取消原因'], ['rejectReason', '驳回原因'], ['voidReason', '作废理由'],
    ['suspensionReason', 'Motivo da suspensão'], ['cancelReason', 'Cancellation reason'],
    ['iptalGerekce', 'İptal gerekçesi'],
  ]) {
    assert.deepEqual(codes(withColumn(name, label)), ['NOCODE_CANCELLATION_REASON_UNCOLLECTED'],
      `${label} 该被认成取消专用的原因列`);
  }
});

test('走进取消态的边不存在时不响', () => {
  // 声明了 `cancelReason` 却没有任何一条边走进取消态：那是别的缺陷（一列没人写），
  // 这道门只判「边在、要求不在」。
  assert.deepEqual(codes(app([{
    name: 'Order',
    fields: [
      { name: 'cancelReason', label: '取消原因', type: 'longText' },
      { name: 'status', type: 'status', transitions: [{ from: '草稿', to: '已提交', label: '提交' }] },
    ],
  }])), []);
});

test('没有原因列的取消边不响 —— 第一版判据 98% 命中就是这么来的', () => {
  assert.deepEqual(codes(app([{
    name: 'Order',
    fields: [{ name: 'status', type: 'status', transitions: [{ from: '进行中', to: '已取消', label: '取消' }] }],
  }])), []);
});

test('多条时逐条点名,超过八条只报前八加计数', () => {
  const entities = Array.from({ length: 11 }, (_, i) => ({
    name: `E${i}`,
    fields: [
      { name: 'cancelReason', label: '取消原因', type: 'longText' },
      { name: 'status', type: 'status', transitions: [{ from: '进行中', to: '已取消', label: '取消' }] },
    ],
  }));
  const [finding] = cancellationReasonUncollected(app(entities));
  assert.equal(finding.problems.length, 8);
  assert.equal(finding.andMore, 3);
  assert.match(finding.detail, /11 条/u);
});

test('空载荷与畸形载荷不炸', () => {
  for (const payload of [{}, { entities: [] }, { entities: [{}] }, { entities: [{ fields: null }] },
    { entities: [{ name: 'P', fields: [{ name: 'cancelReason', label: '取消原因', transitions: null }] }] },
    null, undefined]) {
    assert.deepEqual(codes(payload), []);
  }
  assert.deepEqual(problems({ app: { entities: [{ name: 'P', fields: [{}] }] } }), []);
});
