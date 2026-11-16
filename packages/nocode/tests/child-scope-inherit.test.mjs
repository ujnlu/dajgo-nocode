// 子实体没有自己的作用域列时,盖章为零 —— 于是宿主行拦住了,挂在它上面的子行人人可读。
//
// 实测(一份经销商销售管理产物):盖章行 71/107,六个实体 100% 盖章,而
//
//   Payment      : 0/12 盖章
//   SaleItem     : 0/6  盖章
//   QuoteArchive : 0/12 盖章
//
// 这三个实体**自己没有**作用域维度列。它们通过一个必填引用挂在已盖章的宿主记录上
// (`Payment.sale -> Sale`,`SaleItem.sale -> Sale`,`QuoteArchive.quote -> Quote`),
// 所以 `scopeDimensionField(fields)` 在它们身上返回 undefined,`tenantStampFor` 直接跳过,
// 每一行的 `_tenantId` 盖成 null,而 `scopedGrantAllows` 的租户分支要求
// `record._tenantId === actor.tenantId` —— null 谁都不等于,于是这三个实体退回到
// 「没有行限定」:某角色合法只拥有 23,230 的量,却读到 104,390,超读 81,160(77.7%)。
// 讽刺的是宿主记录本身确实拦住了(跨作用域读宿主行 403),但它的付款金额和行项单价仍可读。
//
// `judge --business` 独立地报了同一件事:major `rowScopeUnproven`,
// 「3/9 row-scoped read grants return rows the record attributes to another owner」——
// 与未盖章的实体数完全对得上。
//
// 修法方向是盖章端的一层**传递闭包**:自身没有作用域列、但持有一个**必填**引用指向已盖章
// 宿主的实体,继承宿主那一行的作用域值。四个约束在下面逐条钉死:
//
//   1. 引用必须**必填**。可空引用继承不了 —— 一条没填引用的行会拿不到作用域值,
//      而一个「有时有作用域有时没有」的实体比一个干脆没有的更难发现。
//   2. 多跳链(子 -> 宿主 -> 祖宿主)要支持,且**必须有终止保证**:循环引用不许挂死。
//   3. 多个必填引用指向**不同**作用域的宿主时,不许随便挑一个 —— 那会把一半的行判给
//      错误的作用域,比不盖章更坏(不盖章是漏,挑错是错判)。这种情况下不继承。
//   4. 不写定任何字段名或实体名:维度继续由 `scopeDimensionField(fields)` 说,
//      引用关系继续由契约声明的 `relation` / `nullable` 说。
import assert from 'node:assert/strict';
import test from 'node:test';

// 一份契约的最小形状。字段名换过好几轮(见每个用例),断言的是「继承发生了」,
// 不是「叫 sale 的字段继承了」。
const relationField = (name, entity, { nullable = false } = {}) => ({
  name, label: name, type: 'relation', relation: entity, nullable,
});

test('自身没有作用域列、通过必填引用挂在已盖章宿主上的子实体,要继承宿主的作用域值', async () => {
  const { planScopeInheritance } = await import('../scripts/fixtures.mjs');

  // 宿主自己有作用域维度列(`branch`),子实体一列都没有 —— 只有一个必填引用指向宿主。
  const fieldsByEntity = new Map([
    ['Sale', [
      { name: 'code', label: '销售单号', type: 'text' },
      { name: 'branch', label: '所属门店', type: 'text', derived: true },
    ]],
    ['Payment', [
      { name: 'reference', label: '付款流水号', type: 'text' },
      { name: 'amount', label: '付款金额', type: 'currency' },
      relationField('sale', 'Sale'),
    ]],
  ]);
  const entries = [
    {
      entity: 'Sale',
      mode: 'initial-data',
      records: [
        { code: 'SAL-0001', branch: 'T-1042' },
        { code: 'SAL-0002', branch: 'T-2075' },
      ],
    },
    {
      entity: 'Payment',
      mode: 'initial-data',
      records: [
        { reference: 'PAY-1', amount: 23230, sale: 'SAL-0001' },
        { reference: 'PAY-2', amount: 81160, sale: 'SAL-0002' },
      ],
    },
  ];

  const plan = planScopeInheritance(entries, fieldsByEntity);
  const payment = plan.find(item => item.entity === 'Payment');
  assert.ok(payment, 'Payment 自己没有作用域列,但它必填引用着已盖章的 Sale —— 要有一条继承计划');
  assert.equal(payment.field, 'branch', '继承来的列名是宿主那一维的名字,由契约说');
  assert.deepEqual(
    payment.records.map(record => record.branch),
    ['T-1042', 'T-2075'],
    '每一行跟着它挂的那条宿主行走 —— 不是全填同一个值(那等于没有作用域)',
  );
  // 别的列一个都不许动。
  assert.deepEqual(payment.records.map(record => record.amount), [23230, 81160]);
});

test('宿主引用可空时不继承 —— 可空引用会产生没有作用域的孤儿行', async () => {
  const { planScopeInheritance } = await import('../scripts/fixtures.mjs');

  const fieldsByEntity = new Map([
    ['Quote', [
      { name: 'code', label: '报价单号', type: 'text' },
      { name: 'outlet', label: '所属网点', type: 'text' },
    ]],
    // 同一个引用,唯一的差别是 nullable。
    ['QuoteArchive', [
      { name: 'label', label: '归档标签', type: 'text' },
      relationField('quote', 'Quote', { nullable: true }),
    ]],
  ]);
  const entries = [
    { entity: 'Quote', mode: 'initial-data', records: [{ code: 'Q-1', outlet: 'T-1042' }] },
    {
      entity: 'QuoteArchive',
      mode: 'initial-data',
      // 第二行没填引用 —— 正是可空引用允许的那种行。继承它会造出一条无作用域的孤儿行。
      records: [{ label: 'A-1', quote: 'Q-1' }, { label: 'A-2' }],
    },
  ];

  const plan = planScopeInheritance(entries, fieldsByEntity);
  assert.equal(
    plan.find(item => item.entity === 'QuoteArchive'),
    undefined,
    '引用可空 ⇒ 不继承。一半的行有作用域一半没有,比整个实体没有作用域更难发现',
  );
});

test('多跳链要走通:子 -> 宿主 -> 祖宿主', async () => {
  const { planScopeInheritance } = await import('../scripts/fixtures.mjs');

  // 作用域维度只声明在链条最上面那一层。
  const fieldsByEntity = new Map([
    ['Dealer', [
      { name: 'name', label: '经销商', type: 'text' },
      { name: '所属区域', label: '所属区域', type: 'text' },
    ]],
    ['Sale', [{ name: 'code', label: '销售单号', type: 'text' }, relationField('dealer', 'Dealer')]],
    ['SaleItem', [
      { name: 'sku', label: '商品编码', type: 'text' },
      { name: 'unitPrice', label: '单价', type: 'currency' },
      relationField('sale', 'Sale'),
    ]],
  ]);
  const entries = [
    {
      entity: 'Dealer',
      mode: 'initial-data',
      records: [{ name: 'D-1', 所属区域: 'T-1042' }, { name: 'D-2', 所属区域: 'T-2075' }],
    },
    {
      entity: 'Sale',
      mode: 'initial-data',
      records: [{ code: 'SAL-1', dealer: 'D-1' }, { code: 'SAL-2', dealer: 'D-2' }],
    },
    {
      entity: 'SaleItem',
      mode: 'initial-data',
      records: [
        { sku: 'SKU-1', unitPrice: 10, sale: 'SAL-1' },
        { sku: 'SKU-2', unitPrice: 20, sale: 'SAL-2' },
      ],
    },
  ];

  const plan = planScopeInheritance(entries, fieldsByEntity);
  const sale = plan.find(item => item.entity === 'Sale');
  const item = plan.find(item => item.entity === 'SaleItem');
  assert.ok(sale, '一跳:Sale 从 Dealer 继承');
  assert.ok(item, '两跳:SaleItem 经 Sale 从 Dealer 继承 —— 链条中间那一层自己也是继承来的');
  assert.equal(item.field, '所属区域');
  assert.deepEqual(
    item.records.map(record => record['所属区域']),
    ['T-1042', 'T-2075'],
    '行项跟着它所属销售单的经销商区域走',
  );
});

test('循环引用必须终止,并且不盖出任何作用域值', async () => {
  const { planScopeInheritance } = await import('../scripts/fixtures.mjs');

  // A 必填引用 B,B 必填引用 A。两个都没有自己的作用域列 —— 没有任何一层能提供值。
  const fieldsByEntity = new Map([
    ['Region', [{ name: 'name', label: '区域', type: 'text' }, { name: 'site', label: 'site', type: 'text' }]],
    ['A', [{ name: 'code', label: 'code', type: 'text' }, relationField('b', 'B')]],
    ['B', [{ name: 'code', label: 'code', type: 'text' }, relationField('a', 'A')]],
  ]);
  const entries = [
    { entity: 'Region', mode: 'initial-data', records: [{ name: 'R-1', site: 'T-1042' }] },
    { entity: 'A', mode: 'initial-data', records: [{ code: 'A-1', b: 'B-1' }] },
    { entity: 'B', mode: 'initial-data', records: [{ code: 'B-1', a: 'A-1' }] },
  ];

  // 挂死就是这条测试的失败方式 —— 有终止保证才回得来。
  const plan = planScopeInheritance(entries, fieldsByEntity);
  assert.equal(plan.find(item => item.entity === 'A'), undefined, '环上没有作用域源,A 不继承');
  assert.equal(plan.find(item => item.entity === 'B'), undefined, '环上没有作用域源,B 不继承');
});

test('多个必填引用指向不同作用域的宿主时,不许挑一个', async () => {
  const { planScopeInheritance } = await import('../scripts/fixtures.mjs');

  // 一条转拨记录必填引用两个门店。挑任何一个都会把这一行判给一半的真相。
  const fieldsByEntity = new Map([
    ['Store', [{ name: 'name', label: '门店', type: 'text' }, { name: 'branch', label: '分店', type: 'text' }]],
    ['Transfer', [
      { name: 'code', label: '调拨单号', type: 'text' },
      relationField('fromStore', 'Store'),
      relationField('toStore', 'Store'),
    ]],
  ]);
  const entries = [
    {
      entity: 'Store',
      mode: 'initial-data',
      records: [{ name: 'S-1', branch: 'T-1042' }, { name: 'S-2', branch: 'T-2075' }],
    },
    {
      entity: 'Transfer',
      mode: 'initial-data',
      records: [
        // 两个引用指向不同作用域 —— 有歧义。
        { code: 'TR-1', fromStore: 'S-1', toStore: 'S-2' },
        // 两个引用指向同一个作用域 —— 没有歧义。
        { code: 'TR-2', fromStore: 'S-1', toStore: 'S-1' },
      ],
    },
  ];

  const plan = planScopeInheritance(entries, fieldsByEntity);
  const transfer = plan.find(item => item.entity === 'Transfer');
  if (transfer) {
    const values = transfer.records.map(record => record.branch);
    assert.equal(values[0], undefined,
      '两个必填引用指向不同作用域的行,不许挑一个 —— 挑错比不盖更坏');
    assert.equal(values[1], 'T-1042', '两个引用同指一个作用域的行没有歧义,可以继承');
  }
});

test('维度换任何名字都要成立 —— 不是一份实体名/字段名白名单', async () => {
  const { planScopeInheritance } = await import('../scripts/fixtures.mjs');

  for (const [dimension, host, child, via] of [
    ['branch', 'Ticket', 'TicketNote', 'ticket'],
    ['所属网点', 'Contract', 'ContractLine', 'contract'],
    ['department', 'Case', 'CaseEvent', 'case'],
    ['region', 'Shipment', 'ShipmentLeg', 'shipment'],
  ]) {
    const fieldsByEntity = new Map([
      [host, [{ name: 'code', label: 'code', type: 'text' }, { name: dimension, label: dimension, type: 'text' }]],
      [child, [{ name: 'note', label: 'note', type: 'text' }, relationField(via, host)]],
    ]);
    const entries = [
      { entity: host, mode: 'initial-data', records: [{ code: 'H-1', [dimension]: 'T-1042' }] },
      { entity: child, mode: 'initial-data', records: [{ note: 'N-1', [via]: 'H-1' }] },
    ];
    const plan = planScopeInheritance(entries, fieldsByEntity);
    const inherited = plan.find(item => item.entity === child);
    assert.ok(inherited, `${child} 要从 ${host}.${dimension} 继承作用域,一个名字都不许写定`);
    assert.equal(inherited.records[0][dimension], 'T-1042');
  }
});

test('宿主行本身没有作用域值时,子行不许盖出一个凭空的值', async () => {
  const { planScopeInheritance } = await import('../scripts/fixtures.mjs');

  const fieldsByEntity = new Map([
    ['Sale', [{ name: 'code', label: 'code', type: 'text' }, { name: 'branch', label: 'branch', type: 'text' }]],
    ['Payment', [{ name: 'reference', label: 'ref', type: 'text' }, relationField('sale', 'Sale')]],
  ]);
  const entries = [
    // 宿主行的作用域列是空的 —— `tenantStampFor` 会去补它,但那是另一条路径的事。
    // 这条路径只负责传递:源头没有值,就没有值可传。
    { entity: 'Sale', mode: 'initial-data', records: [{ code: 'SAL-1' }] },
    { entity: 'Payment', mode: 'initial-data', records: [{ reference: 'PAY-1', sale: 'SAL-1' }] },
  ];

  const plan = planScopeInheritance(entries, fieldsByEntity);
  const payment = plan.find(item => item.entity === 'Payment');
  assert.equal(payment?.records?.[0]?.branch, undefined,
    '宿主无值 ⇒ 子行无值。凭空造一个作用域值会把行判给一个谁都不站的作用域');
});

test('自己有作用域列的实体不走继承 —— 那是 `tenantStampFor` 的地盘', async () => {
  const { planScopeInheritance } = await import('../scripts/fixtures.mjs');

  const fieldsByEntity = new Map([
    ['Sale', [{ name: 'code', label: 'code', type: 'text' }, { name: 'branch', label: 'branch', type: 'text' }]],
    // 子实体自己也声明了一列作用域维度,而且写了跟宿主不同的值。
    ['Payment', [
      { name: 'reference', label: 'ref', type: 'text' },
      { name: 'branch', label: 'branch', type: 'text' },
      relationField('sale', 'Sale'),
    ]],
  ]);
  const entries = [
    { entity: 'Sale', mode: 'initial-data', records: [{ code: 'SAL-1', branch: 'T-1042' }] },
    {
      entity: 'Payment',
      mode: 'initial-data',
      records: [{ reference: 'PAY-1', branch: 'T-2075', sale: 'SAL-1' }],
    },
  ];

  const plan = planScopeInheritance(entries, fieldsByEntity);
  assert.equal(
    plan.find(item => item.entity === 'Payment'),
    undefined,
    '实体自己声明了这一维就由它自己答,继承不许覆写产品写下的作用域值',
  );
});
