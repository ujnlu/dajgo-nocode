// 服务端同时说「你能改这一行」和「不许你改」。
//
// 上一轮补上的跨作用域写入拒绝(`scopeConflict`)是真修复:不补的时候,一个站在某个 branch 的
// 低权身份能把挂在别人宿主下的子行 update 成 200 并真的落库。那条不许回退。
//
// 但它现在**连自己作用域内的行也拒**。实测(frappe-complex-03,五种负载 × 三个版本号):
//
//   Personel  SaleItem initial-saleitem-1  _canUpdate: true   -> update 403
//   Personel  SaleItem initial-saleitem-5  _canUpdate: true   -> update 403
//   Personel  Sale     initial-sale-1      _canUpdate: true   -> update 403
//
// 两个无辜解释都被排除过:不是版本冲突(真的版本问题服务端报 `409 Record version conflict`,
// 措辞不同),也不是字段投影(五种负载全部 403)。`verify` 的 `mutation-readiness` 门独立地
// 也点名了同一处。而 `transition` 那一族是对的(自己宿主 200 且真改了,别人 403)。
//
// ## 根因:比较的两边不是同一个口径
//
// 作用域值在这套运行时里有**两种写法**,`demoTenantIdentity()` 是它们之间的归一:
//
//   n('T-1042')  === 'T-1042'              // 已经是 id 形状,原样
//   n('经销商1号') === 'demo-tenant-a5iq6w'  // 不是 id 形状,散列成一个稳定 id
//
// 存储侧一律走归一后的那一种:`initialDataAuthority` 最后一句是
// `const tenantId = demoTenantIdentity(own ?? inherited)`,所以 `manus_records.tenant_id`(以及
// `recordFromRow` 补出来的 `_tenantId`)拿到的是 **`demo-tenant-…`**。
// 身份侧也是:`demoPersonaTenants` 由 `personaTenantPlan(… authorityOf(fixture).tenantId)`
// 建出来,同样是归一后的值,`router.ts` 的 `withDemoTenant` 把它盖到 `actor.tenantId` 上。
//
// **而实体自己声明的那一列存的是原值** —— `branch` 列里躺着 `经销商1号`,不是散列。
//
// 于是 `scopeConflict` 里这一段:
//
//   const stamped = record._tenantId;
//   const own = typeof stamped === 'string' && stamped !== ''
//     ? stamped
//     : declared.map(field => record[field]).find(…);   // ← 原值,没归一
//   …
//   return scope !== actorScope;                        // ← 拿原值比散列
//
// 只要走到第二条分支(声明列),比的就是 `'经销商1号' !== 'demo-tenant-a5iq6w'` ——
// **永真**。于是这一行不管是谁的,一律判成「跨作用域」。
//
// 而两条路径为什么答案不同:
//
//   * `allowed(actor, entity, 'update', current)` 拿的是 `read()` 出来的**存储行**,
//     带 `_tenantId`(归一后)⇒ 走第一条分支 ⇒ 比对正确 ⇒ 盖出 `_canUpdate: true`。
//   * `update` 末尾那句 `scopeConflict(actor, entityName, data)` 拿的是
//     `normalizeData(entity, { ...current, ...writableData(entity, accepted) }, true)`,
//     而 `writableData` 第一句 `if (!known.has(name)) return false` 只留实体**声明**的列 ——
//     `_tenantId` 不是声明列,**被过滤掉了** ⇒ 退到第二条分支 ⇒ 拿原值比散列 ⇒ 永真 ⇒ 403。
//
// 同一行、同一个身份,两道门给两个相反的答案,`_canUpdate: true` 紧接着 403 就是这么来的。
// `transition` 没事,因为它从头到尾只碰存储行,从不构造投影后的 `data`。
//
// ## 为什么修法不是「把 `_tenantId` 加进投影」
//
// 那是把内部列泄给客户端,方向正好相反:`publicRecord` **故意**
// `const { _ownerId, _tenantId, ...result } = record` 把两列都摘掉,
// 而 `tests/action-permission-projection.test.mjs` 有一条断言钉着
// `!/_ownerId|_tenantId/u.test(source)` —— 「答案是盖出来的,输入一个都不给」。
// 把盖章列塞回投影会让客户端拿到租户身份并有机会回写,那是新开一个洞去堵一个误伤。
//
// 修法是让服务端在比对前把两边**归到同一个口径**:声明列的原值过一遍 `demoTenantIdentity()`,
// 与存储侧、身份侧用的是同一个函数。投影继续不带内部列,客户端送什么都不影响答案。
//
// ## 这个文件钉四条
//
//  1. 自己作用域内的行,update 必须放行(修复前红)。
//  2. 别人作用域的行,update 仍然拒(修复前后都必须绿)—— 防阀门被改松的守门测试。
//  3. create 两侧同样覆盖。
//  4. `_canUpdate` 与实际写入必须给同一个答案 —— 这条缺陷的可见形态就是两者矛盾。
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

// 取出货源文本去型后在沙箱里跑,跑的是会出货的那一份判据本体 ——
// 与 `cross-scope-write.test.mjs` / `authority-callsites.test.mjs` 同一条路。
function fnSource(name) {
  const body = REPOSITORY.match(
    new RegExp(`\\n(?:export )?function ${name}\\([\\s\\S]*?\\n\\}`, 'u'),
  )?.[0];
  assert.ok(body, `repository.ts 里找不到 \`${name}\``);
  return stripTypeScriptTypes(body.replace(/^\s*export /u, '\n'));
}

const SCOPE_FIELD = 'branch';

// 关键:声明列里躺的是**原值**,而它不是 id 形状,所以归一之后是另一个字符串。
// 这就是本轮回归的全部条件 —— 语料里的作用域值是店名/分公司名,不是 `T-1042` 这样的编号。
const RAW_OWN = '经销商1号';
const RAW_FOREIGN = '经销商2号';
const STAMP_OWN = rules.demoTenantIdentity(RAW_OWN);
const STAMP_FOREIGN = rules.demoTenantIdentity(RAW_FOREIGN);

test('前提:声明列的原值与盖章值确实是两个口径', () => {
  assert.notEqual(STAMP_OWN, RAW_OWN,
    '这个测试文件的全部前提:非 id 形状的作用域值会被 `demoTenantIdentity()` 散列成 `demo-tenant-…`,'
      + '所以「声明列里的原值」与「盖章列/身份里的归一值」不是同一个字符串');
  assert.equal(rules.demoTenantIdentity('T-1042'), 'T-1042',
    '已经是 id 形状的值原样通过 —— 这也是为什么用编号做作用域值的契约看不见这个缺陷');
  assert.notEqual(STAMP_OWN, STAMP_FOREIGN, '两个不同的作用域归一后仍然不同');
});

const plain = name => ({ name, label: name, sourceType: 'text', logicalType: 'text', nullable: false });
const relationField = (name, entity, { nullable = false } = {}) => ({
  name, label: name, sourceType: 'relation', logicalType: 'relation', relation: entity, nullable,
});

// 宿主自己带作用域列;子实体不带,靠一条必填引用挂上去。形状取自 frappe-complex-03,
// 但断言不认识 'branch'/'Sale'/'SaleItem' 这几个词本身。
const ENTITIES = [
  { name: 'Sale', label: 'Sale', primaryField: 'code', fields: [plain('code'), plain(SCOPE_FIELD)] },
  {
    name: 'SaleItem',
    label: 'SaleItem',
    primaryField: 'lineLabel',
    fields: [plain('lineLabel'), plain('dealPrice'), relationField('sale', 'Sale')],
  },
];

const POLICIES = [{
  kind: 'role',
  id: 'Personel',
  definition: {
    subject: { entity: 'Personnel', roleField: 'role', tenantField: SCOPE_FIELD },
    entities: {
      Sale: { read: `record.${SCOPE_FIELD} == user.tenantId`, update: `record.${SCOPE_FIELD} == user.tenantId` },
      SaleItem: { read: true, create: true, update: true, delete: true },
    },
  },
}];

// 库里的行:声明列是原值,`_tenantId` 是 `initialDataAuthority` 归一后写进
// `manus_records.tenant_id` 的那一个。两者并存,这正是生产库里的样子。
const ROWS = {
  Sale: [
    { id: 'initial-sale-1', code: 'SAL-0001', [SCOPE_FIELD]: RAW_OWN, _tenantId: STAMP_OWN },
    { id: 'initial-sale-2', code: 'SAL-0002', [SCOPE_FIELD]: RAW_FOREIGN, _tenantId: STAMP_FOREIGN },
  ],
  SaleItem: [
    { id: 'initial-saleitem-1', lineLabel: 'L-1', dealPrice: 2830, sale: 'SAL-0001', _tenantId: STAMP_OWN },
    { id: 'initial-saleitem-2', lineLabel: 'L-2', dealPrice: 4470, sale: 'SAL-0002', _tenantId: STAMP_FOREIGN },
  ],
};

// 身份站的作用域是**归一后**的那一个:`demoPersonaTenants` 由
// `personaTenantPlan(… authorityOf(fixture).tenantId)` 建出来,已经过 `demoTenantIdentity()`。
const ACTOR = { id: 'persona-personel', role: 'Personel', tenantId: STAMP_OWN };

/** 装载出货的判据。`read` / `readByIdentity` 是真库的诚实替身:只按 id / primaryField 取行。 */
function shipped({ entities = ENTITIES, policies = POLICIES, rows = ROWS } = {}) {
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
    // 真判据,全部来自 `actor-subject.ts` 本体
    demoTenantIdentity: rules.demoTenantIdentity,
    scopedGrantAllows: rules.scopedGrantAllows,
    scopedPermissionValue: rules.scopedPermissionValue,
    roleEntityGrant: rules.roleEntityGrant,
    declaredScopeFields: rules.declaredScopeFields,
    relationTargetOf: rules.relationTargetOf,
    inheritedScopeOf: rules.inheritedScopeOf,
    // 与本判据无关的边:诚实替身,一律「不拦」,所以放行只能来自授权本身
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
    // 关系形状的作用域列要先解析成目标行的身份 —— 表单写 id、种子写名字，
    // 不解析就是同一行经销商以两个不同的作用域到达。装载这一支才跑得起来。
    fnSource('scopeReferenceIdentity'),
    REPOSITORY.includes('function scopeIdentityRecord(') ? fnSource('scopeIdentityRecord') : '',
    REPOSITORY.includes('function scopeIdentityActor(') ? fnSource('scopeIdentityActor') : '',
    REPOSITORY.includes('function scopeReferenceRowId(') ? fnSource('scopeReferenceRowId') : '',
    REPOSITORY.includes('function scopeRowIdRecord(') ? fnSource('scopeRowIdRecord') : '',
    REPOSITORY.includes('function scopeRowIdActor(') ? fnSource('scopeRowIdActor') : '',
    fnSource('scopeConflict'),
    '({ allowed, scopeConflict })',
  ].join('\n');
  return runInNewContext(source, sandbox, { filename: path.join(DOMAIN, 'repository.ts') });
}

/**
 * 出货 `update` 路径真正交给 `scopeConflict` 的那个 `data`。
 *
 * 复刻 `writableData` 的过滤(只留实体声明的列)—— 这就是盖章列在 update 路径上消失、
 * 判据退回去读原值声明列的地方。
 */
function projectedUpdateData(entityName, storedRow, submitted = {}) {
  const entity = ENTITIES.find(item => item.name === entityName);
  const known = new Set(entity.fields.map(field => field.name));
  return Object.fromEntries(
    Object.entries({ ...storedRow, ...submitted }).filter(([name]) => known.has(name)),
  );
}

// ---------------------------------------------------------------------------------------
// 1. 红:自己作用域内的行改不了(本轮回归)

test('改自己作用域内的行必须放行 —— 宿主实体(声明列是原值)', () => {
  const { scopeConflict, allowed } = shipped();
  const own = ROWS.Sale[0];

  // 第一道门看存储行,盖出 `_canUpdate: true`。
  assert.equal(allowed(ACTOR, 'Sale', 'update', own), true,
    '前提:读侧那道门认为这一行可写(这就是 `_canUpdate: true` 的来源)');

  // 第二道门看投影后的 `data`:盖章列被 `writableData` 过滤掉,只剩原值声明列。
  assert.equal(
    scopeConflict(ACTOR, 'Sale', projectedUpdateData('Sale', own, { code: 'SAL-0001改' })),
    false,
    `这一行的作用域是 ${RAW_OWN}(归一后 ${STAMP_OWN}),身份正站在它里面 —— 不该被拒。`
      + '修复前这里拿原值比散列,`经销商1号 !== demo-tenant-…` 永真,于是自己的行也 403。'
      + '实测 `Sale initial-sale-1 _canUpdate: true -> update 403` 就是这一条',
  );
});

test('改自己作用域内的行必须放行 —— 子实体(作用域从宿主继承)', () => {
  const { scopeConflict, allowed } = shipped();
  const own = ROWS.SaleItem[0];

  assert.equal(allowed(ACTOR, 'SaleItem', 'update', own), true,
    '前提:读侧那道门认为这一行可写');
  assert.equal(
    scopeConflict(ACTOR, 'SaleItem', projectedUpdateData('SaleItem', own, { lineLabel: 'L-1改' })),
    false,
    '宿主 SAL-0001 就在自己的作用域里 —— 改自己的子行不该被拒。'
      + '实测 `SaleItem initial-saleitem-1 _canUpdate: true -> update 403`',
  );
});

test('create 挂到自己的宿主下必须放行', () => {
  const { scopeConflict } = shipped();
  assert.equal(
    scopeConflict(ACTOR, 'SaleItem', { lineLabel: 'X-1', dealPrice: 1, sale: 'SAL-0001' }),
    false,
    '新行挂在自己作用域的宿主下 —— 建得出来才对。'
      + '实测 create 对自己的宿主也 403,和 update 同一个根因',
  );
});

// ---------------------------------------------------------------------------------------
// 2. 守门:阀门不许被改松(修复前后都必须绿)

test('守门:别人作用域的行,update 仍然拒', () => {
  const { scopeConflict, allowed } = shipped();

  assert.equal(
    scopeConflict(ACTOR, 'SaleItem', projectedUpdateData('SaleItem', ROWS.SaleItem[1], { lineLabel: '被改了' })),
    true,
    '这一行的宿主在别人的作用域里 —— 上一轮实测「不修就能真的改掉别人 branch 的行」,'
      + '这条拒绝是真正的安全修复,不许为了消除误伤把它一起放掉',
  );
  assert.equal(
    scopeConflict(ACTOR, 'Sale', projectedUpdateData('Sale', ROWS.Sale[1], { code: '被改了' })),
    true,
    '别人的宿主行同样拒',
  );
  assert.equal(allowed(ACTOR, 'SaleItem', 'update', ROWS.SaleItem[1]), false,
    '读侧那道门对别人的行也照旧拒 —— 两条路径必须同一个答案');
});

test('守门:把自己的行重新指向别人的宿主,仍然拒', () => {
  const { scopeConflict } = shipped();
  // 行本来是自己的,这次写把它**搬进**别人的作用域。要比的是这次写完之后它落在哪儿。
  const moved = projectedUpdateData('SaleItem', ROWS.SaleItem[0], { sale: 'SAL-0002' });
  assert.equal(scopeConflict(ACTOR, 'SaleItem', moved), true,
    '写出去就再也不在自己手里的那一行,必须拒');
  // 宿主行的镜像:把声明列本身改成别人的作用域。
  const rescoped = projectedUpdateData('Sale', ROWS.Sale[0], { [SCOPE_FIELD]: RAW_FOREIGN });
  assert.equal(scopeConflict(ACTOR, 'Sale', rescoped), true,
    '把自己的宿主行改挂到别人的作用域下,同样拒');
});

test('守门:create 挂到别人的宿主下,仍然拒', () => {
  const { scopeConflict } = shipped();
  assert.equal(
    scopeConflict(ACTOR, 'SaleItem', { lineLabel: 'X-2', dealPrice: 1, sale: 'SAL-0002' }),
    true,
    '往别人作用域里塞一行,和改别人的行是同一件事',
  );
  assert.equal(
    scopeConflict(ACTOR, 'Sale', { code: 'NEW-1', [SCOPE_FIELD]: RAW_FOREIGN }),
    true,
    '直接建一行落在别人作用域里的宿主,同样拒',
  );
});

// ---------------------------------------------------------------------------------------
// 3. 一致性:`_canUpdate` 与实际写入必须同一个答案

test('`_canUpdate` 与 update 的实际结果不许互相矛盾', () => {
  const { allowed, scopeConflict } = shipped();
  for (const [entityName, rows] of [['Sale', ROWS.Sale], ['SaleItem', ROWS.SaleItem]]) {
    for (const row of rows) {
      // `publicRecord` 盖 `_canUpdate` 用的是存储行。
      const canUpdate = allowed(ACTOR, entityName, 'update', row);
      // 真正写的时候问的是投影后的 `data`。
      const refused = scopeConflict(ACTOR, entityName, projectedUpdateData(entityName, row));
      assert.equal(canUpdate, !refused,
        `${entityName} ${row.id}:列表盖 _canUpdate=${canUpdate},实际写入${refused ? '被拒' : '放行'} —— `
          + '「A promise the product cannot keep is worse than a narrower product」,'
          + '客户端据 `_canUpdate` 画出编辑按钮,点下去必然失败');
    }
  }
});

// ---------------------------------------------------------------------------------------
// 4. 修法本身的边界

test('内部盖章列不许为了这条修复被投影给客户端', () => {
  // 反方向的修法(把 `_tenantId` 加进投影)会把租户身份泄给客户端并给它回写的机会。
  const body = REPOSITORY.match(/\nfunction publicRecord\([\s\S]*?\n\}/u)?.[0] ?? '';
  assert.ok(body, 'repository.ts 里找不到 `publicRecord`');
  assert.match(body, /_ownerId:[^,]*,\s*_tenantId:/u,
    '`publicRecord` 必须继续把 `_ownerId` / `_tenantId` 从响应里摘掉 —— '
      + '归一是在服务端做的,不是把内部列发出去再收回来');
});

test('归一走的是存储侧那一个函数,不是这里另写一份', () => {
  const body = REPOSITORY.match(/\nfunction scopeConflict\([\s\S]*?\n\}/u)?.[0] ?? '';
  assert.ok(body, '还没有 `scopeConflict`');
  assert.match(body, /\bdemoTenantIdentity\(/u,
    '声明列的原值要过 `demoTenantIdentity()` —— `initialDataAuthority` 写盖章列、`personaTenantPlan` 定身份'
      + '用的都是它。这里另写一份归一就是这一族缺陷的下一次漂移');
  // 实体名、字段名一个都不许出现在**可执行代码**里。注释要能引用实测到的值和散列前缀去解释
  // 根因,那是说明而不是判据,所以先把注释去掉再查。
  const code = body.replace(/\/\/[^\n]*/gu, '').replace(/\/\*[\s\S]*?\*\//gu, '');
  for (const word of ['branch', 'Sale', 'SaleItem', 'demo-tenant', '经销商']) {
    assert.ok(
      !new RegExp(`['"\`]${word}`, 'u').test(code),
      `判据里写下了 \`${word}\` —— 维度要由契约的 \`subject.tenantField\` 说`,
    );
  }
});

test('契约没声明作用域维度时,投影行同样不许被误伤', () => {
  const { scopeConflict } = shipped({
    policies: [{
      kind: 'role',
      id: 'Personel',
      definition: {
        subject: { entity: 'Personnel', roleField: 'role' },
        entities: { SaleItem: { read: true, create: true, update: true, delete: true } },
      },
    }],
  });
  for (const row of ROWS.SaleItem) {
    assert.equal(scopeConflict(ACTOR, 'SaleItem', projectedUpdateData('SaleItem', row)), false,
      '没有 `tenantField` 的契约行为要一字不差 —— 语料里绝大多数是这一档');
  }
});

test('作用域值本来就是 id 形状时,行为一字不差', () => {
  // 归一对已经是 id 形状的值是恒等,所以这一档的契约修复前后都对 —— 钉住没被改坏。
  const rows = {
    Sale: [
      { id: 's1', code: 'SAL-1', [SCOPE_FIELD]: 'T-1042', _tenantId: 'T-1042' },
      { id: 's2', code: 'SAL-2', [SCOPE_FIELD]: 'T-2075', _tenantId: 'T-2075' },
    ],
    SaleItem: [
      { id: 'i1', lineLabel: 'L-1', dealPrice: 1, sale: 'SAL-1', _tenantId: 'T-1042' },
      { id: 'i2', lineLabel: 'L-2', dealPrice: 1, sale: 'SAL-2', _tenantId: 'T-2075' },
    ],
  };
  const { scopeConflict } = shipped({ rows });
  const actor = { id: 'persona-personel', role: 'Personel', tenantId: 'T-1042' };
  const project = (entityName, row) => {
    const known = new Set(ENTITIES.find(item => item.name === entityName).fields.map(field => field.name));
    return Object.fromEntries(Object.entries(row).filter(([name]) => known.has(name)));
  };
  assert.equal(scopeConflict(actor, 'Sale', project('Sale', rows.Sale[0])), false, '自己的行放行');
  assert.equal(scopeConflict(actor, 'Sale', project('Sale', rows.Sale[1])), true, '别人的行仍拒');
  assert.equal(scopeConflict(actor, 'SaleItem', project('SaleItem', rows.SaleItem[0])), false, '自己的子行放行');
  assert.equal(scopeConflict(actor, 'SaleItem', project('SaleItem', rows.SaleItem[1])), true, '别人的子行仍拒');
});

test('身份自己没有作用域时不许凭空收窄', () => {
  const { scopeConflict } = shipped();
  const nobody = { id: 'persona-dev', role: 'Personel', tenantId: null };
  for (const row of ROWS.SaleItem) {
    assert.equal(scopeConflict(nobody, 'SaleItem', projectedUpdateData('SaleItem', row)), false,
      '收窄要有比较的两边');
  }
});

test('问不出作用域时不许猜 —— 沉默不是拒绝', () => {
  const { scopeConflict } = shipped();
  assert.equal(
    scopeConflict(ACTOR, 'SaleItem', { lineLabel: 'L-x', dealPrice: 1 }),
    false,
    '既没有声明列、必填引用也没送来 ⇒ 问不出作用域。'
      + '问不出来时保持可写 —— 反过来会把契约没收窄的实体变成谁都写不了的空产品',
  );
});

// ## 第二种口径差:同一行的两个引用
//
// 上面那一段修的是「原值 vs 散列」。作用域列本身是**关系**时还有第二种差，而且它咬得更狠：
// 一个关系持有两种引用，产品两种都在用 —— 种子写目标行的**身份**（`BTA 伊斯坦布尔·卡德柯伊店`），
// 而页面上每一张表单写它的 **id**（`initial-dealer-1`）。`demoTenantIdentity` 归一的是拼写
// 不是引用，所以同一行经销商以两个不同的作用域到达。
//
// 实测（frappe-complex-03，同一身份、同一份数据、只换关系列的写法）：
//
//   dealer: 'BTA 伊斯坦布尔·卡德柯伊店'  -> 200  BTA-2026-0018
//   dealer: 'initial-dealer-1'          -> 403  FORBIDDEN
//
// 而浏览器只会写 id，所以**按租户收窄的产品上每一个整页新建表单都是 403**，而每一条 API 与
// 播种路径都正常 —— 静态门一道都看不见，因为没有一道会提交表单。
const REL_ENTITIES = [
  { name: 'Dealer', label: 'Dealer', primaryField: 'name', fields: [plain('name')] },
  {
    name: 'Sale', label: 'Sale', primaryField: 'code',
    fields: [plain('code'), relationField(SCOPE_FIELD, 'Dealer')],
  },
];
const REL_POLICIES = [{
  kind: 'role',
  id: 'Personel',
  definition: {
    subject: { entity: 'Personnel', roleField: 'role', tenantField: SCOPE_FIELD },
    entities: { Sale: { read: true, create: true, update: true }, Dealer: { read: true } },
  },
}];
const REL_ROWS = {
  Dealer: [
    { id: 'initial-dealer-1', name: RAW_OWN },
    { id: 'initial-dealer-2', name: RAW_FOREIGN },
  ],
  Sale: [],
};
const relShipped = () => shipped({
  entities: REL_ENTITIES, policies: REL_POLICIES, rows: REL_ROWS,
});

test('作用域列是关系时,写 id 与写身份必须得到同一个答案', () => {
  const { scopeConflict } = relShipped();
  const byIdentity = { code: 'SAL-9001', [SCOPE_FIELD]: RAW_OWN };
  const byId = { code: 'SAL-9002', [SCOPE_FIELD]: 'initial-dealer-1' };
  assert.equal(scopeConflict(ACTOR, 'Sale', byIdentity), false, '写身份的那一版本来就通');
  assert.equal(scopeConflict(ACTOR, 'Sale', byId), false,
    '写 id 的同一行被判成跨作用域 —— 而表单只会写 id,于是整页新建表单全成 403');
});

test('守门:关系写成别人那一行的 id,仍然要拒', () => {
  const { scopeConflict } = relShipped();
  assert.equal(
    scopeConflict(ACTOR, 'Sale', { code: 'SAL-9003', [SCOPE_FIELD]: 'initial-dealer-2' }),
    true,
    '解析引用不等于放行:别人作用域的那一行,写 id 还是写名字都该拒',
  );
  assert.equal(
    scopeConflict(ACTOR, 'Sale', { code: 'SAL-9004', [SCOPE_FIELD]: RAW_FOREIGN }),
    true,
  );
});

test('解析不出来的引用保持可写 —— 沉默仍然不是拒绝', () => {
  const { scopeConflict } = relShipped();
  assert.equal(
    scopeConflict(ACTOR, 'Sale', { code: 'SAL-9005', [SCOPE_FIELD]: 'initial-dealer-404' }),
    // 引用指向一行不存在的记录:助手把原值原样还回去,后面那条「解析不出来保持可写」的边界接住它。
    false,
    '一个查不到的引用不该把这一行变成谁都写不了的',
  );
});
