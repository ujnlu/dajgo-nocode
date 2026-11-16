// 运行时那一半:子实体的 `_tenantId` 盖不上 ⇒ 跨作用域可读,而且写入路径也拦不住。
//
// `child-scope-inherit.test.mjs` 钉的是种子计划那一端(`planScopeInheritance`:哪些行该拿到
// 继承来的作用域值)。这一条钉的是**运行时**那一端,它是独立的一道漏:
//
//   `buildPlannedFixtures` 把每条 fixture 记录按 `allowedFields` 过滤 —— 只留**实体自己声明的**
//   那些列。子实体没有声明作用域列,所以种子计划里那个继承来的值在进 `initialDataAuthority`
//   之前就被**丢掉**了。计划端修对了,库里那一列照样是 null。
//
// 所以传递闭包必须在盖章端也成立一次:`initialDataAuthority` 拿得到宿主行的时候,要能沿着
// 必填引用把宿主的作用域值收下来。四条边界与计划端同一套,并且都不许写定字段名或实体名。
//
// 另钉写入路径:上一轮这一项是 unverified,因为外部行 update 返的是 400 zod 形状错而不是
// 403 —— 一个形状错让人以为是请求写坏了,而真正的事实是「这一行不该被这个身份改」。
// 跨作用域的写必须以**授权**被拒,判据要能独立答出这件事,不依赖某个 HTTP 状态码。
import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { sharedFile } from './paths.mjs';

const loadActorSubject = async () => import(pathToFileURL(await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/actor-subject.ts')).href);

// 一份契约的最小形状:一个角色按 `tenantField` 命名的那一列收窄行。
const contractDeclaring = (tenantField, { entity = 'Personnel', role = 'Manager' } = {}) => [
  { kind: 'role', id: role, definition: { subject: { entity, roleField: 'role', tenantField } } },
];

const relationField = (name, entity, { nullable = false } = {}) => ({
  name, label: name, sourceType: 'relation', logicalType: 'relation', relation: entity, nullable,
});
const plain = name => ({ name, label: name, sourceType: 'text', logicalType: 'text', nullable: false });

test('宿主行的作用域值,子实体沿必填引用继承 —— 它自己一列都没声明', async () => {
  const { inheritedScopeOf } = await loadActorSubject();

  const entities = [
    { name: 'Sale', primaryField: 'code', fields: [plain('code'), plain('branch')] },
    {
      name: 'Payment',
      primaryField: 'reference',
      fields: [plain('reference'), plain('amount'), relationField('sale', 'Sale')],
    },
  ];
  // 库里的宿主行:`_tenantId` 已经盖上了(`initialDataAuthority` 在宿主上是成立的)。
  const rows = new Map([
    ['Sale', [{ id: 'initial-sale-1', code: 'SAL-0001', branch: 'T-1042', _tenantId: 'T-1042' }]],
  ]);
  const read = (entity, reference) => (rows.get(entity) ?? []).find(
    row => row.id === reference || Object.values(row).includes(reference),
  );

  const scope = inheritedScopeOf({
    entities,
    entityName: 'Payment',
    data: { reference: 'PAY-1', amount: 23230, sale: 'SAL-0001' },
    policies: contractDeclaring('branch'),
    read,
  });
  assert.equal(scope, 'T-1042',
    'Payment 必填引用着 Sale,Sale 那一行的作用域是 T-1042 —— 付款行要落在同一个作用域里');
});

test('可空引用不继承 —— 一条没填引用的行会变成无作用域的孤儿', async () => {
  const { inheritedScopeOf } = await loadActorSubject();

  const entities = [
    { name: 'Quote', primaryField: 'code', fields: [plain('code'), plain('outlet')] },
    {
      name: 'QuoteArchive',
      primaryField: 'label',
      fields: [plain('label'), relationField('quote', 'Quote', { nullable: true })],
    },
  ];
  const read = (entity, reference) => (entity === 'Quote' && reference === 'Q-1'
    ? { id: 'initial-quote-1', code: 'Q-1', outlet: 'T-1042', _tenantId: 'T-1042' }
    : undefined);

  assert.equal(
    inheritedScopeOf({
      entities,
      entityName: 'QuoteArchive',
      data: { label: 'A-1', quote: 'Q-1' },
      policies: contractDeclaring('outlet'),
      read,
    }),
    null,
    '引用可空 ⇒ 不继承。一半的行有作用域一半没有,比整个实体没有作用域更难发现',
  );
});

test('多跳链走通,且循环引用必须终止', async () => {
  const { inheritedScopeOf } = await loadActorSubject();

  const entities = [
    { name: 'Dealer', primaryField: 'name', fields: [plain('name'), plain('region')] },
    { name: 'Sale', primaryField: 'code', fields: [plain('code'), relationField('dealer', 'Dealer')] },
    { name: 'SaleItem', primaryField: 'sku', fields: [plain('sku'), relationField('sale', 'Sale')] },
    // 环:A 必填引用 B,B 必填引用 A,两个都没有作用域列。
    { name: 'A', primaryField: 'code', fields: [plain('code'), relationField('b', 'B')] },
    { name: 'B', primaryField: 'code', fields: [plain('code'), relationField('a', 'A')] },
  ];
  const rows = {
    Dealer: [{ id: 'initial-dealer-1', name: 'D-1', region: 'T-2075', _tenantId: 'T-2075' }],
    Sale: [{ id: 'initial-sale-1', code: 'SAL-1', dealer: 'D-1' }],
    A: [{ id: 'a-1', code: 'A-1', b: 'B-1' }],
    B: [{ id: 'b-1', code: 'B-1', a: 'A-1' }],
  };
  const read = (entity, reference) => (rows[entity] ?? []).find(
    row => row.id === reference || Object.values(row).includes(reference),
  );

  assert.equal(
    inheritedScopeOf({
      entities, entityName: 'SaleItem', data: { sku: 'SKU-1', sale: 'SAL-1' },
      policies: contractDeclaring('region'), read,
    }),
    'T-2075',
    '两跳:SaleItem -> Sale -> Dealer.region。链条中间那一层自己也没有作用域列',
  );

  // 挂死就是这条断言的失败方式。
  assert.equal(
    inheritedScopeOf({
      entities, entityName: 'A', data: { code: 'A-1', b: 'B-1' },
      policies: contractDeclaring('region'), read,
    }),
    null,
    '环上没有作用域源 —— 要返回 null 并且要返回得来',
  );
});

test('多个必填引用指向不同作用域的宿主时,不许挑一个', async () => {
  const { inheritedScopeOf } = await loadActorSubject();

  const entities = [
    { name: 'Store', primaryField: 'name', fields: [plain('name'), plain('branch')] },
    {
      name: 'Transfer',
      primaryField: 'code',
      fields: [plain('code'), relationField('fromStore', 'Store'), relationField('toStore', 'Store')],
    },
  ];
  const rows = {
    Store: [
      { id: 'initial-store-1', name: 'S-1', branch: 'T-1042', _tenantId: 'T-1042' },
      { id: 'initial-store-2', name: 'S-2', branch: 'T-2075', _tenantId: 'T-2075' },
    ],
  };
  const read = (entity, reference) => (rows[entity] ?? []).find(
    row => row.id === reference || Object.values(row).includes(reference),
  );
  const ask = data => inheritedScopeOf({
    entities, entityName: 'Transfer', data, policies: contractDeclaring('branch'), read,
  });

  assert.equal(ask({ code: 'TR-1', fromStore: 'S-1', toStore: 'S-2' }), null,
    '两个必填引用指向不同作用域 —— 挑一个会把这一行判给一半的真相,比不盖章更坏');
  assert.equal(ask({ code: 'TR-2', fromStore: 'S-1', toStore: 'S-1' }), 'T-1042',
    '同指一个作用域没有歧义,可以继承');
});

test('自己声明了作用域列的实体不走继承', async () => {
  const { inheritedScopeOf } = await loadActorSubject();

  const entities = [
    { name: 'Sale', primaryField: 'code', fields: [plain('code'), plain('branch')] },
    // Payment 自己也声明了 `branch`,而且写了跟宿主不同的值。
    {
      name: 'Payment',
      primaryField: 'reference',
      fields: [plain('reference'), plain('branch'), relationField('sale', 'Sale')],
    },
  ];
  const read = () => ({ id: 'initial-sale-1', code: 'SAL-1', branch: 'T-1042', _tenantId: 'T-1042' });

  assert.equal(
    inheritedScopeOf({
      entities, entityName: 'Payment',
      data: { reference: 'PAY-1', branch: 'T-2075', sale: 'SAL-1' },
      policies: contractDeclaring('branch'), read,
    }),
    null,
    '实体自己声明了这一维就由它自己答 —— 继承不许覆写产品写下的作用域值',
  );
});

test('`initialDataAuthority` 接得上继承 —— 盖章端是同一个入口,不是第三份真相', async () => {
  const { initialDataAuthority } = await loadActorSubject();

  const entities = [
    { name: 'Sale', primaryField: 'code', fields: [plain('code'), plain('branch')] },
    {
      name: 'Payment',
      primaryField: 'reference',
      fields: [plain('reference'), relationField('sale', 'Sale')],
    },
  ];
  const read = (entity, reference) => (entity === 'Sale' && reference === 'SAL-0001'
    ? { id: 'initial-sale-1', code: 'SAL-0001', branch: 'T-1042', _tenantId: 'T-1042' }
    : undefined);

  // 不带继承上下文时,行为与从前一字不差 —— 现有调用点一个都不许变。
  assert.equal(
    initialDataAuthority({ reference: 'PAY-1', sale: 'SAL-0001' }, contractDeclaring('branch')).tenantId,
    null,
    '没有宿主上下文可问时照旧是 null,不许凭空造一个作用域值',
  );
  // 带上下文时,子行落在宿主的作用域里。
  assert.equal(
    initialDataAuthority(
      { reference: 'PAY-1', sale: 'SAL-0001' },
      contractDeclaring('branch'),
      { entities, entityName: 'Payment', read },
    ).tenantId,
    'T-1042',
    '同一个入口读同一份声明 —— 盖章端不许再长出第二套字段名词表',
  );
});

test('跨作用域的写以授权被拒,而不是以形状错被拒', async () => {
  const { scopedGrantAllows } = await loadActorSubject();

  // 一条落在 T-2075 的行,身份站在 T-1042。授权表达式是契约里那一条。
  const foreignRow = { id: 'initial-payment-2', reference: 'PAY-2', _tenantId: 'T-2075' };
  const ownRow = { id: 'initial-payment-1', reference: 'PAY-1', _tenantId: 'T-1042' };
  const actor = { id: 'persona-manager', role: 'Manager', tenantId: 'T-1042' };

  for (const grant of ['tenant', 'record.branch == user.tenantId']) {
    assert.equal(
      scopedGrantAllows(grant, foreignRow, actor),
      false,
      `跨作用域的行在 update/delete 的能力判定上必须为假(授权 ${JSON.stringify(grant)});`
        + '为真时那条 update 会走到 zod 校验,回一个 400 形状错 —— 读起来像请求写坏了,'
        + '而真正的事实是这一行不该被这个身份改',
    );
    assert.equal(
      scopedGrantAllows(grant, ownRow, actor),
      true,
      `同作用域的行照样可写(授权 ${JSON.stringify(grant)}) —— 收窄不是把所有人都关在外面`,
    );
  }
});

test('继承来的作用域让跨作用域读在子实体上也为假', async () => {
  const { inheritedScopeOf, scopedGrantAllows } = await loadActorSubject();

  const entities = [
    { name: 'Sale', primaryField: 'code', fields: [plain('code'), plain('branch')] },
    {
      name: 'Payment',
      primaryField: 'reference',
      fields: [plain('reference'), plain('amount'), relationField('sale', 'Sale')],
    },
  ];
  const sales = [
    { id: 'initial-sale-1', code: 'SAL-1', branch: 'T-1042', _tenantId: 'T-1042' },
    { id: 'initial-sale-2', code: 'SAL-2', branch: 'T-2075', _tenantId: 'T-2075' },
  ];
  const read = (entity, reference) => (entity === 'Sale'
    ? sales.find(row => row.id === reference || Object.values(row).includes(reference))
    : undefined);

  const payments = [
    { id: 'initial-payment-1', reference: 'PAY-1', amount: 23230, sale: 'SAL-1' },
    { id: 'initial-payment-2', reference: 'PAY-2', amount: 81160, sale: 'SAL-2' },
  ];
  const actor = { id: 'persona-manager', role: 'Manager', tenantId: 'T-1042' };
  const stamped = payments.map(payment => ({
    ...payment,
    _tenantId: inheritedScopeOf({
      entities, entityName: 'Payment', data: payment, policies: contractDeclaring('branch'), read,
    }),
  }));

  const visible = stamped.filter(row => scopedGrantAllows('tenant', row, actor));
  assert.deepEqual(visible.map(row => row.reference), ['PAY-1'],
    '盖上继承来的作用域之后,只剩本作用域那一条付款可读');
  assert.equal(visible.reduce((total, row) => total + row.amount, 0), 23230,
    '合法拥有的量是 23,230。修复前读到 104,390,超读 81,160(77.7%)—— 那是宿主拦住了、'
      + '挂在它上面的金额没拦住');
});
