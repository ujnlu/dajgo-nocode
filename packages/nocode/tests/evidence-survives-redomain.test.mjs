// 「跑过 evidence，再跑一次 redomain，全绿的测试变成了『你没写测试』」。
//
// 实测：一趟交付先跑 `evidence` 拿到 `proved 18 / needsAi 1`，随后为了改一个字段类型跑了
// 一轮 `redomain`，再跑 `judge --business` 报 `needsAi=4`，四条的文案都是「没有 requirement
// 自己的运行证据」。而那些测试**一个字节都没动，也全都还在绿着**——重跑一次 `evidence`
// 立刻回到 `proved 18 / needsAi 1`。中间没有任何一行输出说过收据已经作废。
//
// 机制在 `boundEvidence`：收据文件整体挂在一个 `contractDigest` 上，而那个 digest 是
// **整份契约 + 整份 capabilityPlan** 的哈希。`redomain` 按定义会重写契约（那是它的工作），
// 于是哈希必变，于是 `boundEvidence` 返回 `{}` —— 所有 requirement 的收据一起消失，
// 包括那些跟改动毫无关系的。
//
// 收据销毁本身是对的：契约变了，旧证据可能不再成立。错的是两件事：
//   1. **粒度**：一条需求的证据成立与否，取决于**这条需求相关的那部分契约**有没有动，
//      而不是整份契约的哈希。改一个无关实体的字段类型不该作废另外十七条的证据。
//   2. **静默**：作废之后没有任何提示，使用者看到的是「你没写测试」，于是去写已经存在的测试。
//
// 所以下面两条断言分别钉住这两件事。第一条是**粒度**：无关改动之后，本该仍成立的收据要活着。
// 第二条是**响亮**：真受影响的那几条被作废时，必须有一个可读的说明说清「哪几条、为什么、
// 要重跑什么」，而不是静静地把 runtime 收据变成空对象。
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildSemanticProofLedger, requirementScopeDigest, semanticEvidenceIdentity,
  semanticProofSummary,
} from '../scripts/lib/semantic-proof.mjs';

// 两个实体、两条需求，各自挂在自己的实体上。这是「无关改动」能存在的最小结构：
// 改 B 的字段不该影响挂在 A 上的那条需求。
function definitionWith({ orderFieldType = 'decimal', extraEntity = null } = {}) {
  return {
    app: {
      locale: 'zh-CN',
      entities: [
        {
          name: 'Order',
          fields: [
            { name: 'id', type: 'string' },
            { name: 'amount', type: orderFieldType },
            { name: 'status', type: 'option', options: ['draft', 'paid'] },
          ],
        },
        {
          name: 'Customer',
          fields: [
            { name: 'id', type: 'string' },
            { name: 'name', type: 'string' },
          ],
        },
        ...(extraEntity ? [extraEntity] : []),
      ],
      views: [
        { id: 'OrderList', kind: 'List', entity: 'Order', actions: ['create', 'update', 'delete'] },
        { id: 'CustomerList', kind: 'List', entity: 'Customer', actions: ['create', 'update', 'delete'] },
      ],
      rules: [
        {
          entity: 'Order',
          trigger: 'beforeCreate',
          effect: { refuse: '退款不得超过原始金额' },
        },
        {
          entity: 'Order',
          trigger: 'afterCreate',
          effect: { set: { status: 'draft' } },
        },
      ],
      roles: { admin: { access: '*' } },
    },
  };
}

const requirements = [
  {
    id: 'req-order-refund',
    source: 'user',
    text: '退款金额不得超过原始订单金额，超过时必须拒绝并说明原因',
    contractKeys: ['entity:Order', 'view:OrderList'],
  },
  {
    id: 'req-customer-crud',
    source: 'user',
    text: '客户档案支持增删改查',
    contractKeys: ['entity:Customer', 'view:CustomerList'],
  },
];

// 一份「测试跑过了」的收据：两条需求各自有自己的运行证据。
// `scopes` 是写入端（`recordSemanticEvidence`）记在每条收据旁边的那个契约投影摘要 ——
// 收据活得下来靠的就是它，所以这里用同一个函数造，和真实写入端保持一致。
function evidenceFor(definition) {
  return {
    schemaVersion: 2,
    ...semanticEvidenceIdentity(requirements, definition),
    runtime: {
      'req-order-refund': ['counterexample-refused', 'success-persisted'],
      'req-customer-crud': ['success-persisted'],
    },
    scopes: Object.fromEntries(requirements.map(requirement =>
      [requirement.id, requirementScopeDigest(requirement, definition)])),
  };
}

test('evidence 之后跑 redomain：与改动无关的收据不许变成 needsAi', () => {
  const before = definitionWith();
  const evidence = evidenceFor(before);

  // 对照：收据刚写出来时，那条 invariant 是 proved。
  const baseline = buildSemanticProofLedger(requirements, before, evidence);
  const baselineRow = baseline.requirements.find(row => row.id === 'req-order-refund');
  assert.equal(baselineRow.state, 'proved',
    '前提不成立：收据刚写出来的时候这条就该是 proved');

  // `redomain`：契约变了——这里改的是一个**跟这条需求无关**的地方（新增一个实体）。
  // 收据文件还是原来那份，因为没人重跑 evidence。
  const after = definitionWith({
    extraEntity: { name: 'Invoice', fields: [{ name: 'id', type: 'string' }] },
  });
  const ledger = buildSemanticProofLedger(requirements, after, evidence);
  const row = ledger.requirements.find(row => row.id === 'req-order-refund');

  // 旧代码在这里给 needs-ai：`contractDigest` 是整份契约的哈希，新增一个无关实体就让它变了，
  // 于是**两条**收据一起被丢掉，文案是「executable invariant is missing refusal or success
  // evidence」——而那两条证据都还在文件里躺着。
  assert.equal(row.state, 'proved',
    `新增一个无关实体不该作废这条需求的收据，拿到 ${row.state}：${row.reason}`);
  assert.deepEqual(
    [...row.evidence.runtime].sort(),
    ['counterexample-refused', 'success-persisted'],
    '收据本身要还在，不是只把状态糊过去',
  );

  const summary = semanticProofSummary(ledger);
  assert.equal(summary.needsAi, 0,
    `无关的契约改动之后不该凭空长出 needsAi：${JSON.stringify(summary)}`);
});

test('真受影响的那条被作废时必须说话，不许静默', () => {
  const before = definitionWith();
  const evidence = evidenceFor(before);

  // 这一次改的是这条需求**自己**依赖的东西：`Order.amount` 从 decimal 变成 string。
  // 「退款不超过原始金额」的旧证据在这上面确实可能不再成立，所以作废是对的。
  const after = definitionWith({ orderFieldType: 'string' });
  const ledger = buildSemanticProofLedger(requirements, after, evidence);
  const row = ledger.requirements.find(row => row.id === 'req-order-refund');

  assert.notEqual(row.state, 'proved',
    '这条需求依赖的字段类型变了，旧收据不该继续算 proved');

  // 而作废必须是**响亮**的：说清这是「收据过期了，重跑 evidence」，
  // 而不是与「你没写测试」共用同一句文案——那句话把使用者送去写已经存在的测试。
  assert.match(row.reason, /stale|过期|重跑|re-?run|invalidat/iu,
    `作废要说明是收据过期需要重跑，拿到的文案是「${row.reason}」`);

  // 同一份账本里，没受影响的那条要还活着——这才叫按需求级别作废。
  const other = ledger.requirements.find(row => row.id === 'req-customer-crud');
  assert.deepEqual(other.evidence.runtime, ['success-persisted'],
    '只有受影响的那条该被作废，另一条的收据要留着');
});
