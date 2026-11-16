// 跨作用域的**写**被接受,而且真的改掉了别人的行。
//
// 上一轮把「子层作用域继承」修好了:一个自己没有作用域列、但持有必填引用指向已盖章宿主的
// 实体,现在盖得上 `_tenantId`(盖章 70/106 → 88/106,`Payment` 0/12 → 12/12、
// `SaleItem` 0/6 → 6/6,18 条子行的继承值逐条等于宿主)。**读侧收窄了,写侧没关。**
//
// 实测(frappe-complex-03,真表单负载、形状完整):
//
//   | 身份       | 目标行                 | 宿主作用域 | 改的字段    | HTTP    | 真被改了吗 |
//   |------------|------------------------|-----------|------------|---------|-----------|
//   | Personel   | initial-saleitem-2     | 经销商2号  | lineLabel  | **200** | **是**    |
//   | Yönetici   | initial-saleitem-1     | 经销商1号  | lineLabel  | **200** | **是**    |
//
// 不是只读泄露,是**跳过授权的写**。宿主实体(`Sale`/`Customer`)的跨作用域 update 正确地返
// 403;挂在它上面的子行返 200 并落库。
//
// 根因不在盖章,在**判据**。`allowed()` 的第一句是:
//
//   const baseAllowed = value === true || (isScopedPermission(value) && ... scopedGrantAllows(...))
//
// 这道题的契约给 `Payment`/`SaleItem` 的 grant 是**字面布尔 `true`**,于是第一个分支直接短路
// 为真 —— 而 `scopedGrantAllows` 是唯一会比较 `record._tenantId === actor.tenantId` 的地方,
// 它**根本没被调用**。另一条本可挡住的 `parentScopeAllowed` 要求 grant 上声明 `parentScope`,
// 本契约没声明,它第三行 `if (via === undefined) return true` 直接放行。
//
// ⇒ 盖章是必要条件,不是充分条件。值补上了,缺的是让服务端去读那个值。
//
// 这个文件钉的是**写入路径**那一半,四条边界:
//
//  1. **拒绝必须是 403(授权),不是 400(形状)。** 上一轮这一项被记成 unverified,正是因为
//     探针传了 `patch` 而生成物要 `data` + 必填 `expectedVersion`,返的 400 zod 形状错被读成
//     「拒绝了」。一个形状错让人以为是请求写坏了,而真正的事实是这一行不该被这个身份改。
//     所以判据取在 `allowed()` 的返回值上 —— 它为真时那条 update 会一路走到写库。
//  2. **不只拦 update。** create 一个挂到别人宿主下的子行、transition 别人的行,同样得拦。
//  3. **不写死字段名或实体名。** 作用域维度继续由契约的 `subject.tenantField` 说
//     (`declaredScopeFields`),宿主链由契约的 `relation` / `nullable` 说
//     (`inheritedScopeOf`)。这里不许长出第三份词表。
//  4. **无作用域声明的产品不许被误伤。** 契约一个 `tenantField` 都没声明时,行为要与从前
//     一字不差 —— 316 份契约里绝大多数是这一档。
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { pathToFileURL } from 'node:url';
import { sharedFile } from './paths.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');
const rules = await import(pathToFileURL(path.join(DOMAIN, 'actor-subject.ts')).href);
const REPOSITORY = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');

// `repository.ts` import 不进 `node --test`(它引邻居不带扩展名),所以取出判据那几个函数的
// **源文本**去型后在沙箱里跑 —— 跑的仍是会出货的那一份,而不是这里重抄一遍授权规则。
// 这是 `authority-callsites.test.mjs` / `state-edit-authority.test.mjs` 用的同一条路。
function fnSource(name) {
  const body = REPOSITORY.match(
    new RegExp(`\\n(?:export )?function ${name}\\([\\s\\S]*?\\n\\}`, 'u'),
  )?.[0];
  assert.ok(body, `repository.ts 里找不到 \`${name}\``);
  return stripTypeScriptTypes(body.replace(/^\s*export /u, '\n'));
}

/**
 * 把出货的 `allowed()` 及它依赖的那几个判据装进沙箱。
 *
 * 注进去的都是真东西:`scopedGrantAllows` / `scopedPermissionValue` / `roleEntityGrant` /
 * `declaredScopeFields` / `relationTargetOf` / `inheritedScopeOf` 全部来自 `actor-subject.ts` 本体。
 * 数据库、状态机、业务规则这些与本判据无关的边,给最小的诚实替身(全部「不拦」),
 * 这样任何一次为真都只能来自授权判据本身。
 */
function shippedAllowed({ entities, policies, rows }) {
  const domainPlan = { policies, entities, stateMachines: [], actions: [] };
  const readRow = (entity, id) => (rows[entity] ?? []).find(row => row.id === id);
  const readByIdentity = (entity, value) => {
    const name = typeof entity === 'string' ? entity : entity?.name;
    const primary = typeof entity === 'string'
      ? entities.find(item => item.name === entity)?.primaryField
      : entity?.primaryField;
    const matched = (rows[name] ?? []).filter(row => String(row[primary] ?? '') === value);
    return matched.length === 1 ? matched[0] : undefined;
  };
  const sandbox = {
    // 真判据
    scopedGrantAllows: rules.scopedGrantAllows,
    scopedPermissionValue: rules.scopedPermissionValue,
    roleEntityGrant: rules.roleEntityGrant,
    declaredScopeFields: rules.declaredScopeFields,
    // 作用域值的归一,与存储侧(`initialDataAuthority` 写 `manus_records.tenant_id`)和
    // 身份侧(`personaTenantPlan`)用的是同一个函数 —— 判据要拿它把「声明列里的原值」和
    // 「盖章列/身份里的归一值」放到同一个口径上再比,否则非 id 形状的作用域值永不相等。
    demoTenantIdentity: rules.demoTenantIdentity,
    relationTargetOf: rules.relationTargetOf,
    inheritedScopeOf: rules.inheritedScopeOf,
    // 这条判据用不到的边:诚实的替身,一律「不拦」,所以放行只能来自授权本身
    domainPlan,
    ROLE_DEFINITIONS: new Map(),
    ENTITY_MACHINES: new Map(),
    businessRules: {},
    mutationAuthorized: base => base,
    accountManagementProblem: () => null,
    closedBy: () => null,
    machinesFor: () => [],
    entityPlan: name => entities.find(entity => entity.name === name) ?? { name, fields: [] },
    read: readRow,
    readByIdentity,
  };
  const source = [
    fnSource('roleDefinition'),
    fnSource('permissionFor'),
    fnSource('isScopedPermission'),
    fnSource('parentScopeAllowed'),
    fnSource('allowed'),
    // 修好之后会多出来的那个判据 —— 还没有时不要让沙箱塌掉,只让断言红。
    // 关系形状的作用域列要先解析成目标行的身份 —— 表单写 id、种子写名字，
    // 不装载这一支，`scopeConflict` 一进来就是 ReferenceError。
    REPOSITORY.includes('function scopeReferenceIdentity(') ? fnSource('scopeReferenceIdentity') : '',
    // `scopeConflict` / `allowed` 的身份化重试:关系值两种拼法(id / primaryField)时把两边都换成目标
    // 行的身份再比一次。它们是出货代码的一部分,不装载就是 ReferenceError。
    REPOSITORY.includes('function scopeIdentityRecord(') ? fnSource('scopeIdentityRecord') : '',
    REPOSITORY.includes('function scopeIdentityActor(') ? fnSource('scopeIdentityActor') : '',
    REPOSITORY.includes('function scopeReferenceRowId(') ? fnSource('scopeReferenceRowId') : '',
    REPOSITORY.includes('function scopeRowIdRecord(') ? fnSource('scopeRowIdRecord') : '',
    REPOSITORY.includes('function scopeRowIdActor(') ? fnSource('scopeRowIdActor') : '',
    REPOSITORY.includes('function scopeConflict(') ? fnSource('scopeConflict') : 'var scopeConflict = () => false;',
    // 两个都交出来:`allowed()` 是读/update/delete/transition 走的那条,
    // `scopeConflict` 是 create 路径直接问的那条(它没有已存在的行可以交给 `allowed()`)。
    '({ allowed, scopeConflict })',
  ].join('\n');
  return runInNewContext(source, sandbox, { filename: path.join(DOMAIN, 'repository.ts') });
}

// ---------------------------------------------------------------------------------------
// 一份最小契约,形状取自 frappe-complex-03,但下面每条断言都不认识 'branch'/'Sale'/'SaleItem'
// 这几个词本身 —— 它们只是契约声明的名字,换成任何别的词结论必须一样。

const SCOPE_FIELD = 'branch';

const plain = name => ({ name, label: name, sourceType: 'text', logicalType: 'text', nullable: false });
const relationField = (name, entity, { nullable = false } = {}) => ({
  name, label: name, sourceType: 'relation', logicalType: 'relation', relation: entity, nullable,
});

// 宿主自己带作用域列;两个子实体都不带,各自靠一条必填引用挂上去。
const ENTITIES = [
  { name: 'Sale', label: 'Sale', primaryField: 'code', fields: [plain('code'), plain(SCOPE_FIELD)] },
  {
    name: 'SaleItem',
    label: 'SaleItem',
    primaryField: 'lineLabel',
    fields: [plain('lineLabel'), plain('dealPrice'), relationField('sale', 'Sale')],
  },
  {
    name: 'Payment',
    label: 'Payment',
    primaryField: 'reference',
    fields: [plain('reference'), plain('amount'), relationField('sale', 'Sale')],
  },
];

// 这道题真实的 grant 形状:宿主是作用域表达式,子实体是**裸布尔 `true`**。
const POLICIES = [{
  kind: 'role',
  id: 'Personel',
  definition: {
    subject: { entity: 'Personnel', roleField: 'role', tenantField: SCOPE_FIELD },
    entities: {
      Sale: { read: `record.${SCOPE_FIELD} == user.tenantId`, update: `record.${SCOPE_FIELD} == user.tenantId` },
      SaleItem: { read: true, create: true, update: true, delete: true },
      Payment: { read: true, create: true, update: true, delete: true },
    },
  },
}];

const ROWS = {
  Sale: [
    { id: 'initial-sale-1', code: 'SAL-0001', [SCOPE_FIELD]: 'T-1042', _tenantId: 'T-1042' },
    { id: 'initial-sale-2', code: 'SAL-0002', [SCOPE_FIELD]: 'T-2075', _tenantId: 'T-2075' },
  ],
  SaleItem: [
    // 修复 3 之后这两行的 `_tenantId` 是盖上的,而且逐条等于宿主。
    { id: 'initial-saleitem-1', lineLabel: 'L-1', dealPrice: 2830, sale: 'SAL-0001', _tenantId: 'T-1042' },
    { id: 'initial-saleitem-2', lineLabel: 'L-2', dealPrice: 4470, sale: 'SAL-0002', _tenantId: 'T-2075' },
  ],
  Payment: [
    { id: 'initial-payment-1', reference: 'PAY-1', amount: 23230, sale: 'SAL-0001', _tenantId: 'T-1042' },
    { id: 'initial-payment-2', reference: 'PAY-2', amount: 81160, sale: 'SAL-0002', _tenantId: 'T-2075' },
  ],
};

// 站在 T-1042 里的低权身份。
const ACTOR = { id: 'persona-personel', role: 'Personel', tenantId: 'T-1042' };

const askShipped = () => shippedAllowed({ entities: ENTITIES, policies: POLICIES, rows: ROWS });

// ---------------------------------------------------------------------------------------
// 1. update —— 这一轮实测「返 200 且真的改掉了」的那一条

test('子实体的跨作用域 update 以授权被拒 —— grant 是裸布尔也要比作用域', () => {
  const { allowed } = askShipped();

  for (const [entity, own, foreign] of [
    ['SaleItem', ROWS.SaleItem[0], ROWS.SaleItem[1]],
    ['Payment', ROWS.Payment[0], ROWS.Payment[1]],
  ]) {
    assert.equal(
      allowed(ACTOR, entity, 'update', foreign),
      false,
      `${entity} 落在别人的作用域里,这次 update 必须被**授权**拒掉(403)。`
        + '为真时它会一路走到写库 —— 实测就是 200 且 lineLabel 真被改成了探针写的值。'
        + '注意:被 zod 拦成 400 形状错不算拒绝,那只是请求写坏了',
    );
    assert.equal(
      allowed(ACTOR, entity, 'update', own),
      true,
      `${entity} 在自己作用域里的那一行照旧可写 —— 收窄不是把所有人都关在外面`,
    );
  }
});

test('delete 与 update 同一条判据 —— 删掉别人的子行同样是跨作用域写', () => {
  const { allowed } = askShipped();
  assert.equal(allowed(ACTOR, 'SaleItem', 'delete', ROWS.SaleItem[1]), false,
    '删别人作用域里的行和改它是同一件事');
  assert.equal(allowed(ACTOR, 'SaleItem', 'delete', ROWS.SaleItem[0]), true,
    '自己作用域里的行照旧可删');
});

// ---------------------------------------------------------------------------------------
// 2. 读侧同一条判据 —— 这是超读 81,160(77.7%)那一半

test('读侧也要比作用域 —— 合法拥有 23,230,修复前读到 104,390', () => {
  const { allowed } = askShipped();
  const visible = ROWS.Payment.filter(row => allowed(ACTOR, 'Payment', 'read', row));
  assert.deepEqual(visible.map(row => row.reference), ['PAY-1'],
    '只剩本作用域那一条付款可读');
  assert.equal(visible.reduce((total, row) => total + row.amount, 0), 23230,
    '合法拥有的量是 23,230;修复前读到 104,390,超读 81,160(77.7%)');
});

// ---------------------------------------------------------------------------------------
// 3. create —— 挂到别人宿主下的新子行

test('把新子行挂到别人的宿主下,create 也要被拒', () => {
  // create 是唯一没有已存在行可问的写:没有 id、没有 `_tenantId`,作用域只能顺着必填引用
  // 从宿主那里问出来。所以它问的是 `scopeConflict` 本身(出货代码里就是这么接的),
  // 而不是 `allowed(actor, entity, 'create')` —— 后者从来不带 record。
  const { scopeConflict } = askShipped();
  assert.equal(
    scopeConflict(ACTOR, 'SaleItem', { lineLabel: 'X-1', dealPrice: 1, sale: 'SAL-0002' }),
    true,
    '新行引用的宿主落在 T-2075,而这个身份站在 T-1042 —— 这是往别人作用域里塞一行,'
      + '必须以授权(403)被拒,不是被 zod 拦成 400',
  );
  assert.equal(
    scopeConflict(ACTOR, 'SaleItem', { lineLabel: 'X-2', dealPrice: 1, sale: 'SAL-0001' }),
    false,
    '挂到自己作用域的宿主下照旧可建',
  );
});

test('把旧子行重新指向别人的宿主,update 也要被拒', () => {
  // 这一条是 create 的镜像:行本来是自己的,这次写把它**搬进**别人的作用域。
  // `allowed()` 看的是行原来的样子,拦不到这一种,所以 update 要在合并后的最终值上再问一次。
  const { scopeConflict } = askShipped();
  const moved = { ...ROWS.SaleItem[0], sale: 'SAL-0002', _tenantId: undefined };
  assert.equal(scopeConflict(ACTOR, 'SaleItem', moved), true,
    '把自己作用域里的一行重新挂到别人的宿主下,写出去就再也不在自己手里了');
  const stayed = { ...ROWS.SaleItem[0], _tenantId: undefined };
  assert.equal(scopeConflict(ACTOR, 'SaleItem', stayed), false,
    '引用没动的那次 update 照旧可写');
});

// ---------------------------------------------------------------------------------------
// 4. 向后兼容 —— 这几条比上面任何一条都硬

test('契约没声明作用域维度时,行为与从前一字不差', () => {
  // 同样的实体和行,但没有任何 `tenantField`。`declaredScopeFields` 返空 ⇒ 不许有任何收窄。
  const { allowed } = shippedAllowed({
    entities: ENTITIES,
    policies: [{
      kind: 'role',
      id: 'Personel',
      definition: {
        subject: { entity: 'Personnel', roleField: 'role' },
        entities: { SaleItem: { read: true, create: true, update: true, delete: true } },
      },
    }],
    rows: ROWS,
  });
  for (const row of ROWS.SaleItem) {
    for (const verb of ['read', 'update', 'delete']) {
      assert.equal(allowed(ACTOR, 'SaleItem', verb, row), true,
        `没有作用域声明的产品不许被误伤(${verb}) —— 316 份契约里绝大多数是这一档`);
    }
  }
});

test('身份自己没有作用域时不许凭空收窄', () => {
  const { allowed } = askShipped();
  const nobody = { id: 'persona-dev', role: 'Personel', tenantId: null };
  for (const row of ROWS.SaleItem) {
    assert.equal(allowed(nobody, 'SaleItem', 'update', row), true,
      '身份不站在任何作用域里时,这条判据无话可说 —— 收窄要有比较的两边');
  }
});

test('`access: "*"` 的角色不受这条影响', () => {
  const { allowed } = shippedAllowed({
    entities: ENTITIES,
    policies: [
      POLICIES[0],
      { kind: 'role', id: 'Developer', definition: { access: '*', subject: { entity: 'Personnel', tenantField: SCOPE_FIELD } } },
    ],
    rows: ROWS,
  });
  const developer = { id: 'persona-developer', role: 'Developer', tenantId: 'T-1042' };
  for (const row of ROWS.SaleItem) {
    assert.equal(allowed(developer, 'SaleItem', 'update', row), true,
      '`access: "*"` 是契约说的「全都可以」,不是这条判据要纠正的东西');
  }
});

test('自己声明了作用域列的实体由它自己答,继承不许插手', () => {
  // 子实体自己也带作用域列,而且写的是与宿主不同的值 —— 产品写下的作用域值优先。
  const entities = [
    ENTITIES[0],
    {
      name: 'SaleItem',
      label: 'SaleItem',
      primaryField: 'lineLabel',
      fields: [plain('lineLabel'), plain(SCOPE_FIELD), relationField('sale', 'Sale')],
    },
  ];
  const rows = {
    Sale: ROWS.Sale,
    // 行自己说它在 T-1042(而且 `_tenantId` 也是),但它引用的宿主在 T-2075。
    SaleItem: [{
      id: 'own-scope-1', lineLabel: 'L-9', [SCOPE_FIELD]: 'T-1042', sale: 'SAL-0002', _tenantId: 'T-1042',
    }],
  };
  const { allowed } = shippedAllowed({ entities, policies: POLICIES, rows });
  assert.equal(allowed(ACTOR, 'SaleItem', 'update', rows.SaleItem[0]), true,
    '实体自己声明了这一维就由它自己答 —— 继承不许覆写产品写下的作用域值');
});

test('宿主链上问不出作用域时不许猜', () => {
  // 引用可空 ⇒ 不继承(一半的行有作用域一半没有,比整个实体没有作用域更难发现)。
  const entities = [
    ENTITIES[0],
    {
      name: 'QuoteArchive',
      label: 'QuoteArchive',
      primaryField: 'label',
      fields: [plain('label'), relationField('sale', 'Sale', { nullable: true })],
    },
  ];
  const policies = [{
    kind: 'role',
    id: 'Personel',
    definition: {
      subject: { entity: 'Personnel', roleField: 'role', tenantField: SCOPE_FIELD },
      entities: { QuoteArchive: { read: true, update: true } },
    },
  }];
  const rows = { Sale: ROWS.Sale, QuoteArchive: [{ id: 'qa-1', label: 'A-1', sale: 'SAL-0002' }] };
  const { allowed } = shippedAllowed({ entities, policies, rows });
  assert.equal(allowed(ACTOR, 'QuoteArchive', 'update', rows.QuoteArchive[0]), true,
    '引用可空 ⇒ 作用域问不出来。问不出来时不许当成「不属于你」——'
      + '那会把一个契约没收窄的实体变成谁都写不了',
  );
});

// ---------------------------------------------------------------------------------------
// 5. 接线 —— 判据存在但没接上是这一族缺陷反复出现的样子

test('写入路径每个动作都过了这条判据,而不是只有 update', async () => {
  // `transition` / `runAction` / 批量写各自从 `allowed(..., 'read', ...)` 起步,
  // 而这条判据落在 `allowed()` 里 —— 一个入口,不是四份抄写。所以钉的是「没有第二份」。
  const scopeChecks = [...REPOSITORY.matchAll(/\nfunction scopeConflict\(/gu)];
  assert.equal(scopeChecks.length, 1,
    '`scopeConflict` 只许有一份 —— 第二份就是下一次漂移的起点');
  assert.match(
    REPOSITORY,
    /\nfunction allowed\([\s\S]*?scopeConflict\(/u,
    '这条判据要落在 `allowed()` 里:读、update、delete、transition 前置读、'
      + '批量写全都从它经过,补在别处就会漏掉其中几条',
  );
  // 而且 create 与 update 要在**最终要落库的值**上再问一次。`allowed()` 拦的是「已经落在别人
  // 作用域里的那一行」;这两处拦的是「这次写会把一行搬进别人的作用域」——
  // create 根本没有已存在的行可问,update 可以改掉那条必填引用。
  for (const verb of ['create', 'update']) {
    assert.match(
      REPOSITORY,
      new RegExp(`if \\(scopeConflict\\(actor, entityName, data\\)\\) deny\\(entityName, '${verb}'\\)`, 'u'),
      `${verb} 要把最终要落库的 \`data\` 交给这条判据 —— `
        + '否则挂到别人宿主下的新行、或被重新指向别人宿主的旧行,没人问',
    );
  }
});

test('维度与宿主链都从契约读,没有第三份词表', () => {
  // 实体名、字段名一个都不许出现在判据里。
  const body = REPOSITORY.match(/\nfunction scopeConflict\([\s\S]*?\n\}/u)?.[0] ?? '';
  assert.ok(body, '还没有 `scopeConflict`');
  for (const word of ['branch', 'tenantId', 'tenant', 'Sale', 'Payment', 'SaleItem', 'outlet', 'store']) {
    assert.ok(
      !new RegExp(`['"\`]${word}['"\`]`, 'u').test(body),
      `判据里写下了 \`${word}\` —— 维度要由契约的 \`subject.tenantField\` 说`
        + '(`declaredScopeFields`),宿主链由 `relation` / `nullable` 说(`inheritedScopeOf`)',
    );
  }
  assert.match(body, /inheritedScopeOf\(/u, '宿主链要走 `inheritedScopeOf`,不许再写一份遍历');
  assert.match(body, /declaredScopeFields\(/u, '维度要走 `declaredScopeFields`,不许再抄一份词表');
});
