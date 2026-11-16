import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticProofLedger, explicitFieldPhrases, semanticEvidenceIdentity } from '../scripts/lib/semantic-proof.mjs';

const definition = {
  app: {
    entities: [{
      name: 'Product', label: '产品',
      fields: [
        { name: 'stockCode', label: '库存代码', type: 'text' },
        { name: 'saleStatus', label: '销售状态', type: 'status', options: ['onSale', 'offSale'] },
      ],
    }],
    views: [{ id: 'product-catalog', type: 'GalleryView', entity: 'Product', columns: ['stockCode'] }],
    actions: [{ id: 'close-sale', label: '关闭销售', entity: 'Product', type: 'run_workflow', workflowId: 'close-sale' }],
    workflows: [{ id: 'close-sale', label: '关闭销售', enabled: true, steps: [{ id: 's', type: 'set_state', field: 'saleStatus', to: 'offSale' }] }],
  },
};

// `selection-draft` 铸出 `workflow:<id>` 键，`requirement-coverage` 把它钉住，而 `exists()`
// 从来没有 workflow 这一支 —— 于是一条用 workflow 回答状态流转的载荷（也就是文档写明的那种
// 回答方式），它的每一条需求都永远停在 needs-ai，`judge --business` 据此判 disqualified。
test('a declared workflow satisfies the workflow contract key it is minted from', () => {
  const ledger = buildSemanticProofLedger([{
    id: 'r-wf', source: 'user', text: '销售关闭的产品卡片边框为红色',
    contractKeys: ['entity:Product', 'view:product-catalog', 'workflow:close-sale'],
  }], definition, {});
  assert.ok(
    !/contract keys are missing/u.test(ledger.requirements[0].reason ?? ''),
    ledger.requirements[0].reason,
  );

  const undeclared = buildSemanticProofLedger([{
    id: 'r-wf2', source: 'user', text: '销售关闭的产品卡片边框为红色',
    contractKeys: ['entity:Product', 'workflow:not-declared'],
  }], definition, {});
  assert.match(undeclared.requirements[0].reason ?? '', /workflow:not-declared/u);
});

// 「过滤」这一族此前读的是 `view.filters`。而每个记录面都无条件画列内搜索
// （`entity-list-view.tsx` 的 `const searchable = true`），`derive` 载荷里也根本没有这个键 ——
// 于是任何一份作者写的领域，只要请求里有「搜索/筛选」，就永远证不出来。
test('a records surface is the compiled filter behaviour it draws', () => {
  const ledger = buildSemanticProofLedger([{
    id: 'r-filter', source: 'user', text: '输入条形码，列表过滤出对应产品',
    contractKeys: ['entity:Product', 'view:product-catalog'],
  }], definition, {});
  assert.ok(
    !/no compiled filter behavior/u.test(ledger.requirements[0].reason ?? ''),
    ledger.requirements[0].reason,
  );
});

// 而一个只有表单、没有任何记录面的产品仍然答不出「过滤」—— 判据没有被放宽成恒真。
test('a product with no records surface still cannot claim filtering', () => {
  const formOnly = {
    app: {
      ...definition.app,
      views: [{ id: 'product-form', type: 'EntityForm', entity: 'Product', actions: ['create'] }],
    },
  };
  const ledger = buildSemanticProofLedger([{
    id: 'r-filter', source: 'user', text: '输入条形码，列表过滤出对应产品',
    contractKeys: ['entity:Product', 'view:product-form'],
  }], formOnly, {});
  assert.match(ledger.requirements[0].reason ?? '', /no compiled filter behavior/u);
});

// 需求按名词映射到的实体常常不是搬动状态的那个:「取消：学生取消课程的操作，受24小时期限约束」
// 落到只读的取消记录账 `Cancellation`,状态机在 `Enrollment.status` 上,取消记录是迁移的副作用。
// 带着 `success-persisted` 回执照样 needs-ai —— 所以映射实体没有状态机时,再问它一跳相邻的实体;
// 没有回执时仍旧不放行,「有没有真的发生」那半句一个字没松。
const ledgerDefinition = {
  app: {
    entities: [
      { name: 'Enrollment', label: '报名', fields: [
        { name: 'student', label: '学生', type: 'text' },
        { name: 'status', label: '状态', type: 'status', options: ['已报名', '已取消'],
          transitions: [{ from: '已报名', to: '已取消', label: '取消课程' }] },
      ] },
      { name: 'Cancellation', label: '取消记录', fields: [
        { name: 'code', label: '编号', type: 'text' },
        { name: 'enrollment', label: '对应报名', type: 'relation', relationEntity: 'Enrollment' },
      ] },
      { name: 'Note', label: '备注', fields: [{ name: 'body', label: '内容', type: 'text' }] },
    ],
    views: [
      { id: 'enrollments', type: 'EntityList', entity: 'Enrollment', columns: ['student', 'status'] },
      { id: 'cancellations', type: 'EntityList', entity: 'Cancellation', columns: ['code'] },
      { id: 'notes', type: 'EntityList', entity: 'Note', columns: ['body'] },
    ],
  },
};
const cancellationRequirement = {
  id: 'r-cancel', source: 'user', text: '取消：学生取消课程的操作，受24小时期限约束',
  contractKeys: ['entity:Cancellation', 'view:cancellations'],
};

test('a workflow requirement mapped to a side-effect ledger is proved by the adjacent state machine plus its receipt', () => {
  const ledger = buildSemanticProofLedger([cancellationRequirement], ledgerDefinition, {
    schemaVersion: 2,
    ...semanticEvidenceIdentity([cancellationRequirement], ledgerDefinition),
    runtime: { 'r-cancel': ['success-persisted', 'counterexample-refused'] },
  });
  assert.equal(ledger.requirements[0].state, 'proved', ledger.requirements[0].reason);
});

test('the same requirement without a receipt still needs evidence — adjacency widens what can be expressed, not what happened', () => {
  const ledger = buildSemanticProofLedger([cancellationRequirement], ledgerDefinition, {});
  assert.equal(ledger.requirements[0].state, 'needs-ai');
  assert.match(ledger.requirements[0].reason ?? '', /not backed by an executable action outcome/u);
});

test('an entity with no state machine anywhere within one hop stays unproved even with a receipt', () => {
  const noteRequirement = {
    id: 'r-note', source: 'user', text: '归档：管理员归档备注后通知学生',
    contractKeys: ['entity:Note', 'view:notes'],
  };
  const ledger = buildSemanticProofLedger([noteRequirement], ledgerDefinition, {
    schemaVersion: 2,
    ...semanticEvidenceIdentity([noteRequirement], ledgerDefinition),
    runtime: { 'r-note': ['success-persisted'] },
  });
  assert.equal(ledger.requirements[0].family, 'workflow');
  assert.equal(ledger.requirements[0].state, 'needs-ai');
});

// 「列表显示与账户明细一致」:捕获到的「账户明细一致」是一句关于两处读数相等的话,不是字段名。
// 98 份请求原文标定:183 个字段短语里以比较谓词收尾的 4 个全是这一类。
test('a phrase ending in a comparison predicate is not an explicit field phrase', () => {
  assert.deepEqual(explicitFieldPhrases('客户余额：实时计算，列表显示与账户明细一致'), []);
  assert.deepEqual(explicitFieldPhrases('列表显示客户名称和当前余额'), ['客户名称', '当前余额']);
});

test('「其他允许条件」这类泛指短语不是字段名,而并列里真正的字段仍然抽得出来', () => {
  const phrases = explicitFieldPhrases('员工先按姓名、电话或其他允许条件检索顾客');
  assert.ok(phrases.includes('姓名'), '并列里真正的字段照抽');
  assert.ok(phrases.includes('电话'), '并列里真正的字段照抽');
  assert.ok(!phrases.some(phrase => /其他/u.test(phrase)), '「其他允许条件」指的是一族没有列举的判据,不是某一列的名字');
  assert.deepEqual(explicitFieldPhrases('按其他方式筛选'), [], '同族的「其他方式」同样不是字段');
  assert.ok(explicitFieldPhrases('按其他费用筛选').includes('其他费用'), '「其他费用」是真字段名,不受这条影响');
});
