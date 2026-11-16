// 「客户登录后所有个人数据为空」—— 一份交付的健身教练控制台,验收评审的 P0,而当时
// 20 道静态门全绿。
//
// 数据库里 `initial-routine-1` 的 owner 明明是 `persona-client`:`personaScopedOwnership`
// 认得出 `read: "record.clientId == user.id"` 是按行限定的授权,于是把一半的行交给了这个
// persona,并在自己的注释里写明这就是它要闭合的那个陷阱。可读的那一侧
// (`allowed()`)先问 `value.includes('owner')` —— 这条表达式里没有 'owner' —— 然后交给
// 表达式求值器,拿关系字段的值(`"李婷"`)撞 `user.id`(`persona-client`)。两者永远不等,
// 于是那次交出的行没有任何人读。一次写入,没有读者。
//
// 这个文件把两侧钉在一起:交行的谓词和读行的谓词必须是同一条,而且要用**应用真的会跑的
// 那一份**去问,不是这里再抄一遍判据 —— 这次的缺陷本身就是两份判据漂移的产物。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, cp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { pathToFileURL } from 'node:url';
import { rowVisibility } from '../scripts/row-visibility.mjs';
import { scratchDir, sharedFile } from './paths.mjs';

const DOMAIN = await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain');
const rules = await import(pathToFileURL(path.join(DOMAIN, 'actor-subject.ts')).href);

const CLIENT_READS_OWN = 'record.clientId == user.id';
const policies = [{
  kind: 'role',
  id: 'client',
  definition: { entities: { Routine: { read: CLIENT_READS_OWN } } },
}];

test('交给 persona 的那一行,同一个 persona 读得到', () => {
  const fixtures = [
    { entity: 'Routine', id: 'initial-routine-1', seededOwnerId: 'system-initial-data' },
    { entity: 'Routine', id: 'initial-routine-2', seededOwnerId: 'system-initial-data' },
  ];
  const { claims } = rules.personaOwnershipPlan(policies, fixtures, true);
  // 交出去的那一半确实发生了 —— 前提成立,否则下面断言的是空集。
  assert.equal(claims.length, 1);
  assert.equal(claims[0].ownerId, 'persona-client');

  const actor = { id: 'persona-client', role: 'client' };
  const grant = rules.scopedPermissionValue({ read: CLIENT_READS_OWN }, 'read');
  const claimed = { id: claims[0].id, clientId: '李婷', _ownerId: 'persona-client' };
  const other = { id: 'initial-routine-2', clientId: '王建国', _ownerId: 'system-initial-data' };

  assert.equal(rules.scopedGrantAllows(grant, claimed, actor), true, '交出去的行仍然读不到');
  // 而且限定还在:别人的行照样不可读,不然这条修复就变成了把授权放宽。
  assert.equal(rules.scopedGrantAllows(grant, other, actor), false, '限定被放宽了');
});

test('只有提到 user.id 的授权才走归属兜底', () => {
  const actor = { id: 'persona-client', role: 'client' };
  const ownRow = { status: '草稿', _ownerId: 'persona-client' };
  // 字面量表达式没有「这一行是谁的」这层意思,归属不能替它开门。
  assert.equal(rules.scopedGrantAllows('record.status == "Published"', ownRow, actor), false);
  // 提到 user.id 的复合表达式里,自有行走兜底;字面量那一支照常按值匹配。
  assert.equal(
    rules.scopedGrantAllows('record.status == "Published" || record.author == user.id', ownRow, actor),
    true,
  );
  assert.equal(
    rules.scopedGrantAllows('record.status == "Published" || record.author == user.id',
      { status: 'Published', _ownerId: 'somebody-else' }, actor),
    true,
  );
  assert.equal(
    rules.scopedGrantAllows('record.status == "Published" || record.author == user.id',
      { status: '草稿', _ownerId: 'somebody-else' }, actor),
    false,
  );
});

test('repository 不再自带第二份分支结构', async () => {
  const source = await readFile(path.join(DOMAIN, 'repository.ts'), 'utf8');
  // 两个入口(逐行读过滤的 `allowed`,和迁移守卫走的 `planPermissionAllowed`)都必须
  // 落到同一个求值器上。它们曾经是同一段分支的两份拷贝,一份改了另一份不改是静默的。
  // 计数是「同一个求值器」的代用品,不是精确的常量:逐行读那一处现在按 label / 标识串 / 行 id
  // 三种引用形态各调一次(同一个表达式里),迁移守卫一次。上游加了两种形态后这条钉在 2 上红了
  // 一轮;真正要挡的是下面两条——分支结构又被抄了一份。
  assert.ok((source.match(/scopedGrantAllows\(/gu) ?? []).length >= 2);
  assert.doesNotMatch(source, /value\.includes\('owner'\)/u, 'repository 里又出现了一份归属分支');
  assert.doesNotMatch(source, /value\.includes\('tenant'\)/u, 'repository 里又出现了一份租户分支');
});

// 门本身:拿真播种器 + 真授权求值器,在一份最小应用上量「开局这个角色读得到几行」。
test('row-visibility 门量的是行,不是合同', async () => {
  const root = await scratchDir('nocode-rowvis-');
  await mkdir(path.join(root, 'server/manus-domain'), { recursive: true });
  await mkdir(path.join(root, 'industry'), { recursive: true });
  for (const file of ['account-sign-in.ts', 'actor-subject.ts', 'demo-fixtures.ts', 'types.ts', 'workflow-values.ts']) {
    await cp(path.join(DOMAIN, file), path.join(root, `server/manus-domain/${file}`));
  }
  // 生成的应用都是 ESM;没有这一行,node 的类型擦除会把 `export` 报成语法错误,
  // 而门会老老实实按「量不了」报 —— 那是这个临时目录的问题,不是被测规则的。
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ type: 'module' }));
  const entity = {
    name: 'Routine',
    label: '训练计划',
    primaryField: 'title',
    fields: [
      { name: 'title', label: '计划名称', type: 'text', sourceType: 'text' },
      { name: 'clientId', label: '客户', type: 'text', sourceType: 'text' },
    ],
  };
  const write = async (grant) => {
    await writeFile(path.join(root, 'industry/domain-plan.json'), JSON.stringify({
      audience: 'tob',
      entities: [entity],
      policies: [
        { kind: 'role', id: 'coach', definition: { access: '*' } },
        { kind: 'role', id: 'client', definition: { entities: { Routine: { read: grant } } } },
      ],
    }));
    await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify({
      schemaVersion: 1,
      mode: 'demo',
      entities: [{
        entity: 'Routine',
        mode: 'initial-data',
        records: [
          { title: '李婷·12周训练计划', clientId: '李婷' },
          { title: '王建国·入门计划', clientId: '王建国' },
        ],
      }],
    }));
  };

  await write(CLIENT_READS_OWN);
  const scoped = await rowVisibility(root);
  assert.equal(scoped.status, 'ok');
  assert.deepEqual(scoped.blind, [], '正确拼法的按行授权被误报成全空');
  assert.equal(scoped.measured[0].visible, 1, '限定没生效,或者一行都没交出去');
  assert.equal(scoped.measured[0].total, 2);

  // 运行时求不出值的那一种拼法(`read: 'own'`)—— 页面全空,而每一道读合同的门都是绿的。
  await write('own');
  const blind = await rowVisibility(root);
  assert.equal(blind.blind.length, 1);
  assert.equal(blind.blind[0].entity, 'Routine');
});

test('身份口径的授权只交出一行 -- 客户看不到别的客户档案', () => {
  // `record.id == user.id` 说的是「就是我那一行」,一个 id 只对应一行。交出一半
  // (6 条客户档案里的 3 条)会让演示在屏幕上断言合同的反面:客户能翻别人的档案。
  const identity = [{
    kind: 'role',
    id: 'client',
    definition: { entities: { Client: { read: 'record.id == user.id' } } },
  }];
  const six = Array.from({ length: 6 }, (_, index) => ({
    entity: 'Client', id: `initial-client-${index + 1}`, seededOwnerId: 'system-initial-data',
  }));
  const identityClaims = rules.personaOwnershipPlan(identity, six, true).claims;
  assert.equal(identityClaims.length, 1);

  // 关系口径仍然是一半:「这些是我的,那些是别人的」,不然过滤看不出来在工作。
  const relation = [{
    kind: 'role',
    id: 'client',
    definition: { entities: { Client: { read: 'record.coach == user.id' } } },
  }];
  assert.equal(rules.personaOwnershipPlan(relation, six, true).claims.length, 3);
});

// 租户口径:同一类缺陷的第二个成因,由上面这道门在语料上找出来的。
// 12 条 `record.<字段> == user.tenantId` 授权,其中一份交付的控制台 operator 角色对 4 个
// 实体全空 —— 行上一直盖着 `_tenantId`,缺的是**演示身份站在哪个租户里**:
// `persona-<role>:<role>` 不带第三段,`resolveTestPersona` 读不到租户,于是每一行都为假。
test('演示身份站在行最多的那个租户里', () => {
  const policies = [
    { kind: 'role', id: 'admin', definition: { access: '*' } },
    { kind: 'role', id: 'operator', definition: { entities: { Project: { read: 'record.tenant == user.tenantId' } } } },
  ];
  const rows = [
    { entity: 'Project', tenantId: 'T-1042' },
    { entity: 'Project', tenantId: 'T-1042' },
    { entity: 'Project', tenantId: 'T-2075' },
  ];
  const plan = rules.personaTenantPlan(policies, rows);
  assert.equal(plan.get('operator'), 'T-1042');
  // 无限制角色不按租户过滤,不需要站位;没有租户值的产品(绝大多数)拿到空 map。
  assert.equal(plan.has('admin'), false);
  assert.equal(rules.personaTenantPlan(policies, [{ entity: 'Project', tenantId: null }]).size, 0);
});

test('user.tenantId 是表达式的一等公民,而不是落到子串分支上', () => {
  const actor = { id: 'persona-operator', role: 'operator', tenantId: 'T-1042' };
  const grant = 'record.tenant == user.tenantId';
  // 字段值命中
  assert.equal(rules.scopedGrantAllows(grant, { tenant: 'T-1042' }, actor), true);
  // 盖章的 `_tenantId` 命中(字段名与盖章字段不同名时唯一的依据)
  assert.equal(rules.scopedGrantAllows('record.organisation == user.tenantId',
    { organisation: 'x', _tenantId: 'T-1042' }, actor), true);
  // 别的租户的行照样不可读
  assert.equal(rules.scopedGrantAllows(grant, { tenant: 'T-2075' }, actor), false);
  // 身份不带租户时,不因为「有 tenant 这个词」就放行
  assert.equal(rules.scopedGrantAllows(grant, { tenant: 'T-1042' },
    { id: 'persona-operator', role: 'operator' }), false);
});

test('补齐演示身份的那两段接线是活的', async () => {
  const seed = await readFile(path.join(DOMAIN, 'demo-seed.ts'), 'utf8');
  // 演示租户由**这次真的落库的那批行**算出来,和归属 claim 同一个位置。
  assert.match(seed, /export const demoPersonaTenants = new Map<string, string>\(\);/u);
  assert.match(seed, /personaTenantPlan\(\s*\n?\s*domainPlan\.policies/u);
  // 「这个角色是哪条记录」是同一件事的第二个口径,由同一批行同一次算出。
  // 类型签名不钉 —— 它承载的东西从一个 id 长成了 id 加标识串,而那次变化产品是对的。
  assert.match(seed, /export const demoPersonaSubjects = new Map</u);
  assert.match(seed, /demoPersonaSubjects\.set\(/u);

  const router = await readFile(path.join(DOMAIN, 'router.ts'), 'utf8');

  const bodyOf = name => router.match(
    new RegExp(`function ${name}\\([^)]*\\)[^{]*\\{[\\s\\S]*?\\n\\}`, 'u'))?.[0] ?? '';

  // 出口调的函数必须到达租户映射与持久主体解析。主体不能再依赖 seed 进程 map。
  //
  // 判据必须是可达性而不是某个函数名:这两段补齐后来被一个 `withDemoIdentity(...)` 包起来
  // 一起调用,钉名字的版本当场变红,而产品一个字都没错。反过来同样要成立 —— 新加一条身份
  // 路径却不补租户/主体,症状是「每张列表都是空的,每一道静态门都是绿的」,那正是这条测试
  // 存在的理由,所以跟随调用链而不是读某一行。
  const reaches = (name, needle, seen = new Set()) => {
    if (seen.has(name)) return false;
    seen.add(name);
    const body = bodyOf(name);
    if (!body) return false;
    if (body.includes(needle)) return true;
    return [...body.matchAll(/\b([a-z][A-Za-z0-9_]*)\s*\(/gu)]
      .some(([, called]) => reaches(called, needle, seen));
  };

  // 头里写了就用头里的(QA 用第二个租户看过滤生效),没写才用算出来的那个;主体同理,
  // 从产品自己的账号登录进来的身份自己带着 `subjectId`,演示映射不该盖掉它。
  const tenantFallback = bodyOf('withDemoTenant');
  assert.match(tenantFallback, /if \(actor\.tenantId\) return actor;/u);
  assert.match(tenantFallback, /demoPersonaTenants\.get\(actor\.role\)/u);
  const subjectFallback = bodyOf('withDemoSubject');
  // 已绑定账号会刷新名称，但绝不能改用同角色的演示账号。
  const lookups = [];
  let liveSubject = { id: 'real-1', label: '改名后的客户' };
  let subjectRows = [];
  const resolveSubject = runInNewContext(
    `${stripTypeScriptTypes(subjectFallback)}\nwithDemoSubject`, {
      domainRepository: {
        subject: actor => { lookups.push(actor); return liveSubject; },
        rows: () => subjectRows,
      },
    }, { filename: path.join(DOMAIN, 'router.ts') },
  );
  const bound = { id: 'account:Client:real-1', role: 'client', tenantId: 'T-real',
    subjectEntity: 'Client', subjectId: 'real-1', subjectIdentity: '旧名称' };
  assert.deepEqual(structuredClone(resolveSubject(bound)), { ...bound, subjectIdentity: '改名后的客户' });
  assert.equal(bound.subjectIdentity, '旧名称', '刷新不能修改来访身份对象');
  assert.deepEqual(lookups, [bound], '必须查询当前绑定账号，不能查询同角色的演示账号');
  // 账号不见了或返回另一条记录时，去掉旧别名；身份 id 和租户仍不能被替换。
  for (const missing of [undefined, { id: 'someone-else', label: '别人的名字' }]) {
    liveSubject = missing;
    assert.deepEqual(structuredClone(resolveSubject(bound)), { ...bound, subjectIdentity: undefined });
  }
  const demo = { id: 'persona-client', role: 'client', tenantId: 'T-demo' };
  liveSubject = { entity: 'Client', id: 'demo-1', label: '演示客户' };
  subjectRows = [{ id: 'demo-1', _ownerId: demo.id }];
  assert.deepEqual(structuredClone(resolveSubject(demo)), {
    ...demo, subjectId: 'demo-1', subjectIdentity: '演示客户',
  });
  for (const rows of [[], [{ id: 'demo-1', _ownerId: 'other' }],
    [...subjectRows, { id: 'demo-2', _ownerId: demo.id }]]) {
    subjectRows = rows;
    assert.equal(resolveSubject(demo), demo, '没有唯一的本人持久主体时不能按角色补身份');
  }
  liveSubject = undefined;
  const unknown = { id: 'persona-unknown', role: 'unknown' };
  assert.equal(resolveSubject(unknown), unknown, '没有持久主体时不编造身份');
  assert.doesNotMatch(subjectFallback, /demoPersonaSubjects\.get/u);
  assert.match(subjectFallback, /domainRepository\.subject\(actor\)/u);

  // 而且**每一条**演示身份的返回都得过它们两个。
  //
  // 区间由两个稳定的事实划出来:读那个头的地方,到转向真实登录的地方。中间就是「从头解析出
  // 来的身份」的全部出口。不按块结构切 —— 那个 `if (MANUS_TEST_PERSONAS)` 后来被拆成了一个
  // 裸块(票据不再受开关限制),钉块结构的版本当场变红而产品一个字都没错。
  const headerAt = router.indexOf("x-manus-test-persona");
  const oauthAt = router.indexOf('if (ctx.user)', headerAt);
  assert.ok(headerAt > 0 && oauthAt > headerAt,
    'the persona-header stretch has to be findable to be checked');
  const persona = router.slice(headerAt, oauthAt);
  // PIN 模式拒绝无票据访问时返回 anonymous；它没有演示身份，不能补成同角色账号。
  // 只豁免这一种明确的匿名拒绝，其它裸身份返回仍然报错。
  //
  // 判据从 `pinRequired` 改成 `doorRefusesUnticketed()`：那一行的条件换了写法（同一个值 ——
  // `doorScope() === 'elevated' && pinRequired`，而 `'all'` 那一档在它上一行已经返回），因为
  // new-sKills 的 `door-not-gated-on-test-switch` 钉着「门的强制读的是门自己而不是某个开关」，
  // 而一行裸的 `if (pinRequired)` 从这一行本身看不出它读过门。豁免的是哪一条没变。
  const refusal = /if\s*\(doorRefusesUnticketed\(\)\)\s*return\s*\{\s*id:\s*'anonymous',\s*role:\s*ANONYMOUS_ROLE\s*\};/u;
  assert.match(persona, refusal, 'PIN 模式的匿名拒绝不能被补成演示身份');
  const exits = persona.replace(refusal, '').match(/return [^;]+;/gu) ?? [];
  assert.ok(exits.length >= 2, `expected at least two identity paths, found ${exits.length}`);
  for (const exit of exits) {
    const called = exit.match(/return\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/u)?.[1];
    assert.ok(called, `an identity path that returns a bare actor补不了这两件事: ${exit}`);
    assert.ok(reaches(called, 'demoPersonaTenants.get'),
      `an identity path that skips the tenant fallback renders every scoped list empty: ${exit}`);
    assert.ok(reaches(called, 'domainRepository.subject'),
      `an identity path that skips the subject binding renders every subject-scoped list empty: ${exit}`);
  }

  // 真实登录那一支不受影响:它从来不走 persona。
  assert.match(router, /return \{ id: ctx\.user\.openId, role \};/u);
});

test('一个叫 tenant 的字段有两个租户可播,隔离才看得见', async () => {
  const { vocabularyValue, vocabularyPattern } = await import('../scripts/value-vocabulary.mjs');
  // 语料里这个字段一律叫 `tenant`,标签写什么的都有(组织/机构/馆区/院线/港区…),
  // 所以键按名字匹配;两个值意味着一张按租户限定的列表大约显示一半的行。
  for (const label of ['组织', '所属机构', '馆区', '港区']) {
    const field = { label, name: 'tenant' };
    assert.equal(vocabularyPattern(field, 'zh').size, 2, `${label} 没有落到租户池`);
    assert.notEqual(vocabularyValue(field, 0, 'zh'), vocabularyValue(field, 1, 'zh'));
  }
  // 泛化的标签不能因为写了「组织」两个字就被算成租户字段。
  assert.equal(vocabularyPattern({ label: '组织变更审批规则', name: 'approvalRule' }, 'zh'), undefined);
});

// 派生列也要被盖上租户,否则整条行限定授权读不到任何行。
//
// 实测来源:38 实体的酒店后台,37 个实体把 `tenant` 声明成 `derived: true`(产品自己在 create
// 时盖章,表单不问它),于是种子生成器有意不写它 —— 对的,后果是这些行到
// `initialDataAuthority` 时没有租户可盖。`personaTenantPlan` 只剩一个实体可站,
// `row-visibility` 报 119 条按行限定的读授权里 117 条一行都读不到:八个角色每一页都是空的,
// 而其它每一道静态门都是绿的。
//
// 补章问的是**授权**不是内容:产品在 create 时写不写这一列,和一条**种子**行能不能被读到,
// 是两件事 —— 所以这个判据不再看这个实体是不是本次自己播的。
test('自己播种的实体,派生的 tenant 列也要被盖上', async () => {
  const { tenantStampFor } = await import('../scripts/fixtures.mjs');
  const fields = new Map([['Order', [
    { name: 'title', label: '标题', type: 'text' },
    // 产品自己盖的那一列 —— 表单不问,值循环也不写。
    { name: 'tenant', label: '租户', type: 'text', derived: true },
  ]]]);
  const entry = {
    entity: 'Order',
    mode: 'initial-data',
    records: [{ title: '预订单1号' }, { title: '预订单2号' }, { title: '预订单3号' }],
  };
  const stamp = tenantStampFor(entry, fields);
  assert.ok(stamp, '本次自己播的实体也要被盖章');
  assert.equal(stamp.blanks, 3);
  const tenants = stamp.records.map(record => record.tenant);
  assert.ok(tenants.every(value => typeof value === 'string' && value.trim() !== ''),
    `每一行都要有租户,拿到的是 ${JSON.stringify(tenants)}`);
  assert.ok(new Set(tenants).size >= 2, '两个租户才看得见隔离');

  // 必填但词表答不上时生成器会写显式占位。占位是「不知道」，不是一个真的租户；若把它
  // 当成租户，persona 会站到其它实体的真实租户里，而这一实体的页面仍然全空。
  const unresolved = tenantStampFor({
    ...entry,
    records: [{ title: '预订单1号', tenant: '待补充' }, { title: '预订单2号', tenant: 'To be provided' }],
  }, fields);
  assert.ok(unresolved, '租户占位也要被权威种子值替换');
  assert.deepEqual(unresolved.records.map(record => record.tenant), ['T-1042', 'T-2075']);

  // 已经有值的不动 —— 补的是空缺,不是覆盖。
  assert.equal(tenantStampFor({ ...entry, records: [{ title: 'x', tenant: 'T-9' }] }, fields), undefined);
  // 空态实体没有行可盖。
  assert.equal(tenantStampFor({ entity: 'Order', mode: 'empty-state', records: [] }, fields), undefined);
  // 没声明租户列的实体不该被凭空加一列。
  assert.equal(tenantStampFor(entry, new Map([['Order', [{ name: 'title', type: 'text' }]]])), undefined);
});

test('a read grant that compares to a literal no row carries is «withheld», not blind', async () => {
  const { constantReadPredicate } = await import('../scripts/row-visibility.mjs');
  assert.ok(constantReadPredicate("record.id == '__public-none__'"));
  assert.ok(constantReadPredicate('record.status == "已发布"'));
  assert.ok(!constantReadPredicate('record.clientId == user.id'));
  assert.ok(!constantReadPredicate('record.owner == user.subjectId || record.manager == user.subjectId'));
  assert.ok(!constantReadPredicate('own'));
});
