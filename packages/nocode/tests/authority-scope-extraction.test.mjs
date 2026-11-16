// 盖章盖上了,抽取端却读不出来 —— 作用域维度字段名由契约声明,不由运行时猜。
//
// 上一条修复(`authority-scope-dimension`)修的是盖章端:`tenantStampFor` 现在复用
// `scopeDimensionField`,所以一份把这一维写成 `branch` 的契约,种子行上确实有了 `branch` 值。
// 但抽取端还在猜字段名:
//
//   initialDataAuthority({ code: 'SAL-0001', branch: 'T-1042' })  ->  { tenantId: null }
//
// 因为 `actor-subject.ts` 只读 `data.tenantId ?? data.tenant`。于是链条在下一环断掉:
// 行上有 `branch`,`_tenantId` 却盖成 null,`personaTenantPlan` 返回空表,
// `actor.tenantId` 恒为 null,契约里每一条 `record.branch == user.tenantId` 对每一行都是假。
// 症状与修复前一模一样,只是原因从「盖不上」变成了「读不出」。
//
// 关键的架构约束:生成的应用是 TS,它 import 不到 skill 的 .mjs 判据。所以正确的修法不是在
// TS 里再抄一份词表(那就是第三份真相,正是这个 bug 的病根),而是让**契约把它声明的那个
// 字段名传进来** —— 契约自己早就有这个键:`policies[].definition.subject.tenantField`
// (`account-sign-in.ts` 的 `accountTenantOf` 读的就是它)。运行时从契约读,不猜。
//
// 所以下面每个用例都换一个词:断言的是「契约说哪个字段,就从哪个字段取」,
// 而不是「叫 branch 的字段被取到」——后者只是又一份白名单。
import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { sharedFile } from './paths.mjs';

// 装好的技能里语料在 `vendor/` 下 —— 走技能自己的解析器,不拼开发检出的相对路径。
const loadActorSubject = async () => import(pathToFileURL(await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/actor-subject.ts')).href);

// 一份契约的最小形状:一个角色,它「是」某个实体,而那个实体用 `tenantField` 命名的那一列
// 承担作用域维度。这是 frappe-complex-03 那份产物里真实的声明(`tenantField: "branch"`)。
const contractDeclaring = (tenantField, { entity = 'Personnel', role = 'Manager' } = {}) => [
  { kind: 'role', id: role, definition: { subject: { entity, roleField: 'role', tenantField } } },
];

test('契约把作用域维度声明成 `branch` 时,抽取端要从 `branch` 取值', async () => {
  const { initialDataAuthority } = await loadActorSubject();

  const authority = initialDataAuthority(
    { code: 'SAL-0001', branch: 'T-1042' },
    contractDeclaring('branch'),
  );
  assert.equal(
    authority.tenantId,
    'T-1042',
    `契约声明 tenantField: "branch",行上就写着 branch: 'T-1042',抽取端要读到它;`
      + `拿到的是 ${JSON.stringify(authority)}`,
  );
});

test('维度换任何别的词,只要契约声明了就要读得出 —— 不是一份白名单', async () => {
  const { initialDataAuthority } = await loadActorSubject();

  // 这些名字里没有一个含 `tenant`,也没有一个在 `SCOPE_DIMENSION` 里被列举成常见词
  // (`orgUnit` / `costCentre` / `franchisee` 都不在)。契约说了就要生效。
  for (const field of ['branch', 'outlet', 'orgUnit', 'costCentre', 'franchisee', '所属网点']) {
    const authority = initialDataAuthority(
      { code: 'A-1', [field]: 'SCOPE-7' },
      contractDeclaring(field),
    );
    assert.equal(
      authority.tenantId,
      'SCOPE-7',
      `契约声明 tenantField: ${JSON.stringify(field)},抽取端要从这一列取值;`
        + `拿到的是 ${JSON.stringify(authority)}`,
    );
  }
});

test('契约没声明维度时,旧的 `tenant`/`tenantId` 口径不变', async () => {
  const { initialDataAuthority } = await loadActorSubject();

  // 没有第二个参数(所有既有调用点)和空契约,行为都必须与修复前逐字一致 ——
  // 315 份契约本来就把这一维写作 `tenant`/`tenantId`,它们一个都不许改口径。
  for (const contract of [undefined, [], contractDeclaring('branch')]) {
    assert.equal(initialDataAuthority({ tenantId: 'T-9' }, contract).tenantId, 'T-9');
    assert.equal(initialDataAuthority({ tenant: 'T-8' }, contract).tenantId, 'T-8');
  }
  // 契约声明的那一列优先于同一行上的 `tenant` —— 契约说的话比启发式大。
  assert.equal(
    initialDataAuthority({ branch: 'T-1', tenant: 'T-2' }, contractDeclaring('branch')).tenantId,
    'T-1',
  );
  // ownerId 那一半完全不受影响。
  assert.equal(
    initialDataAuthority({ ownerId: 'u-1', branch: 'T-1' }, contractDeclaring('branch')).ownerId,
    'u-1',
  );
});

test('取到的值走同一次归一化 —— 非 ascii 的门店名也要落成合法租户串', async () => {
  const { initialDataAuthority, demoTenantIdentity } = await loadActorSubject();

  // `demoTenantIdentity` 是既有的归一化(非 ascii 哈希成 `demo-tenant-xxx`)。
  // 从 `branch` 取的值必须过同一道,否则 `_tenantId` 与 `actor.tenantId` 在中文门店名上
  // 一边归一化一边没有,又对不上。
  const authority = initialDataAuthority({ branch: '大学城店' }, contractDeclaring('branch'));
  assert.equal(authority.tenantId, demoTenantIdentity('大学城店'));
  assert.ok(/^[A-Za-z0-9._-]+$/u.test(authority.tenantId ?? ''), authority.tenantId ?? 'null');
});

// ---------------------------------------------------------------------------------------
// 端到端:同一条链的下一环。行读得出租户,`personaTenantPlan` 才站得住,
// `record.branch == user.tenantId` 才在「本作用域内可读、跳作用域不可读」两边都成立。
test('读得出租户后,本作用域可读而跳作用域不可读', async () => {
  const {
    initialDataAuthority, personaTenantPlan, scopedGrantAllows,
  } = await loadActorSubject();

  const policies = [
    {
      kind: 'role',
      id: 'Manager',
      definition: {
        subject: { entity: 'Personnel', roleField: 'role', tenantField: 'branch' },
        entities: { Sale: { read: 'record.branch == user.tenantId' } },
      },
    },
  ];
  // 两个作用域,行数不同 —— 计划挑最忙的那个,所以哪个会被挑中是确定的。
  const rows = [
    { entity: 'Sale', id: 's1', data: { code: 'SAL-1', branch: 'T-1042' } },
    { entity: 'Sale', id: 's2', data: { code: 'SAL-2', branch: 'T-1042' } },
    { entity: 'Sale', id: 's3', data: { code: 'SAL-3', branch: 'T-2001' } },
  ];
  const authorityOf = new Map(
    rows.map(row => [row.id, initialDataAuthority(row.data, policies)]),
  );
  assert.deepEqual(
    rows.map(row => authorityOf.get(row.id).tenantId),
    ['T-1042', 'T-1042', 'T-2001'],
    '前提:三行都要读得出自己的作用域,否则下面量的不是授权而是盖章',
  );

  const plan = personaTenantPlan(
    policies,
    rows.map(row => ({ entity: row.entity, id: row.id, tenantId: authorityOf.get(row.id).tenantId })),
  );
  assert.equal(plan.get('Manager'), 'T-1042', '演示身份要站在最忙的那个作用域里');

  const actor = { id: 'persona-Manager', role: 'Manager', tenantId: plan.get('Manager') };
  const visible = rows.filter(row => scopedGrantAllows(
    'record.branch == user.tenantId',
    { ...row.data, id: row.id, _tenantId: authorityOf.get(row.id).tenantId },
    actor,
  ));
  // (1) 本作用域内可读
  assert.deepEqual(visible.map(row => row.id), ['s1', 's2'],
    '本作用域的两行要可读 —— 全空就是修复前的症状');
  // (2) 跳作用域不可读
  assert.ok(!visible.some(row => row.id === 's3'),
    '另一个作用域的行不许可读 —— 读得到就是越权');
});
