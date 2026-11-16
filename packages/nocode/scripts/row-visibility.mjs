// 一个角色被授权读的行里,它开局真的读得到几行。
//
// 「客户登录后所有个人数据为空」/「Client 主旅程可能完全断裂」-- 一份交付的健身教练控制台
// 的验收评审把这条判成 P0,而它当时的 20 道静态门全绿:每一道门读的都是合同,而合同说
// 那条读授权是按行限定的(`"read": "record.clientId == user.id"`),它确实是。
//
// 缺的不是一条更严的合同检查,是**没有人把授权和将要落库的行放在一起算一遍**。这道门算:
// 拿应用自己的播种器算出开局会有哪些行,用应用自己的 `personaOwnershipPlan` 算出这些行开局
// 归谁,再用应用自己的 `scopedGrantAllows` 逐行问一遍「这个角色读得到吗」。三段都不是本文件
// 写的判据 -- 抄一份判据到这里,得到的就是「今天一致、上游一改就漂移」,而这道门要抓的
// 恰好是两份判据漂移的产物。
//
// 报 warn 不报 fail:0/N 也可能是产品自己的意思(一个只读自己后来提交的记录的角色,
// 开局本来就该是空的)。但它必须**被说出来**,因为除此之外唯一会说话的是浏览器,而浏览器
// 只会说「这一页没有行」,说不出是哪一条授权造成的。
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadSeeder } from './lib/seed-agreement.mjs';

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; }
}

// 应用自带的那一份 -- 与 `seed-agreement.mjs` 装载播种器同一个理由:会跑的是应用里的这一份。
// `repository.ts` 装载不了(它引邻居不带扩展名),所以求值器住在 `actor-subject.ts` 里,
// 由 `repository.ts` 再导出;这道门装载的就是服务端真正会调的那个函数。
async function loadGrantRules(appRoot) {
  const file = path.join(appRoot, 'server/manus-domain/actor-subject.ts');
  // `pathToFileURL`,不是拼 `file://` + 路径:相对路径拼出来的 `file://temp/...`
  // 会把第一段当主机名,在 linux 上直接抛 'File URL host must be localhost' --
  // 报出来的是「量不了」,而它其实只是路径没转成 URL。
  const module = await import(pathToFileURL(file).href);
  for (const name of ['scopedGrantAllows', 'scopedPermissionValue', 'roleEntityGrant',
    'personaOwnershipPlan', 'personaTenantPlan', 'initialDataAuthority',
    // 服务端 `allowed()` 在 `scopedGrantAllows` 之外还有两条准入 —— 见 `admitsRow`。
    'declaredScopeFields', 'relationTargetOf', 'demoTenantIdentity', 'requiredHostReferences']) {
    if (typeof module[name] !== 'function') throw new Error(`${file} 没有导出 ${name}`);
  }
  return module;
}

/**
 * 每个「按行限定的读授权」在开局那一刻能看到几行。
 *
 * 返回 `{ status, measured, blind }`:`measured` 是逐条 `{ role, entity, visible, total }`,
 * `blind` 是其中 `total > 0 && visible === 0` 的那些 -- 也就是开局全空的页面。
 */
// 整条谓词是 `record.<列> == '<字面量>'`:右边不是 `user.*`,也不是另一列。这样的授权要么是
// 一条普通的按值过滤(字面量撞上某行),要么是「谁都不该读」的拼法;两者由「有没有一行等于它」
// 区分,在 `rowVisibility` 里判。
const CONSTANT_PREDICATE = /^\s*record\.[A-Za-z_][\w.]*\s*(?:==|===)\s*(['"])[^'"]*\1\s*$/u;
export function constantReadPredicate(grant) {
  return typeof grant === 'string' && CONSTANT_PREDICATE.test(grant);
}

export async function rowVisibility(appRoot) {
  const domainPlan = await readJson(path.join(appRoot, 'industry/domain-plan.json'));
  const fixturePlan = await readJson(path.join(appRoot, 'industry/fixture-plan.json'));
  if (!domainPlan) return { status: 'blocked', why: '没有 industry/domain-plan.json' };
  if (!fixturePlan) return { status: 'blocked', why: '没有 industry/fixture-plan.json' };
  if ((fixturePlan.entities ?? []).some(entry => entry?.mode === 'pending')) {
    return { status: 'blocked', why: '计划里仍有 pending 条目 -- 先跑 `nocode fixtures --apply`' };
  }

  let rules;
  try { rules = await loadGrantRules(appRoot); }
  catch (error) {
    // 这个应用是这条修复之前 scaffold 的(那时求值器还整个住在 `repository.ts` 里,
    // 谁也导入不了)。按「没测过」报,不按「通过」报。
    return { status: 'unmeasurable', why: String(error?.message ?? error).slice(0, 240) };
  }

  let buildDemoFixtures;
  try { buildDemoFixtures = await loadSeeder(appRoot); }
  catch (error) { return { status: 'blocked', why: `装载不了应用自己的播种器: ${String(error?.message ?? error).slice(0, 200)}` }; }

  let fixtures;
  try { fixtures = buildDemoFixtures(domainPlan, undefined, fixturePlan) ?? []; }
  catch (error) { return { status: 'blocked', why: `播种器抛错: ${String(error?.message ?? error).slice(0, 200)}` }; }
  if (fixtures.length === 0) return { status: 'ok', measured: [], blind: [] };

  // 开局的归属。`personasOn: true` 是被测的那个模式:`pnpm dev` 的启动脚本带
  // `MANUS_TEST_PERSONAS=1`,评测打开的就是它。
  //
  // 未被 claim 的行,归属取记录自己写的 owner(`initialDataAuthority` 的口径),没有就当没有 --
  // 这里刻意不复制 `demo-seed.ts` 里那个 'system-initial-data' 常量:一个 persona 永远不等于
  // 它,所以答案不依赖那个字符串长什么样。
  // 归属和租户都用应用自己的 `initialDataAuthority` 算 —— 服务端盖 `_ownerId`/`_tenantId`
  // 用的就是它,租户串还会过一次归一化(非 ascii 会被哈希成 `demo-tenant-xxx`),
  // 在这里手写一份等价物就等于又造一份会漂移的判据。
  //
  // 契约一并传进去:作用域维度的列名由 `policies[].definition.subject.tenantField` 声明,
  // 不传就退回猜 `tenantId`/`tenant`,于是一份把这一维写成别的词的契约在这道门里
  // 每一行的 `_tenantId` 都是 null,门报 0 行 —— 而产品里是对的行。
  const authorityOf = new Map();
  for (const fixture of fixtures) {
    authorityOf.set(
      `${fixture.entity} ${fixture.id}`,
      rules.initialDataAuthority(fixture.data ?? {}, domainPlan.policies ?? []),
    );
  }
  const ownerOfRow = new Map();
  for (const fixture of fixtures) {
    const key = `${fixture.entity} ${fixture.id}`;
    const declared = authorityOf.get(key)?.ownerId;
    // `initialDataAuthority` 的兜底常量对这道门没有意义:persona 永远不等于它。
    ownerOfRow.set(key, declared === 'system-initial-data' ? null : declared ?? null);
  }
  const ownership = rules.personaOwnershipPlan(
    domainPlan.policies ?? [],
    fixtures.map(fixture => ({
      entity: fixture.entity,
      id: fixture.id,
      seededOwnerId: ownerOfRow.get(`${fixture.entity} ${fixture.id}`) ?? '',
      // 与 `demo-seed.ts` 传同样的三样东西 —— 否则这道门算的归属和运行时的不是一回事,
      // 而它要抓的恰好是两份判据漂移的产物。
      data: fixture.data ?? {},
    })),
    true,
    domainPlan.entities ?? [],
  );
  // 演示身份站在哪个租户里 —— 与 `demo-seed.ts` 启动时算的是同一个函数、同一批行。
  const tenantByRole = rules.personaTenantPlan(
    domainPlan.policies ?? [],
    fixtures.map(fixture => ({
      entity: fixture.entity,
      tenantId: authorityOf.get(`${fixture.entity} ${fixture.id}`)?.tenantId ?? null,
    })),
  );
  for (const claim of ownership.claims ?? []) {
    ownerOfRow.set(`${claim.entity} ${claim.id}`, claim.ownerId);
  }

  const rowsByEntity = new Map();
  for (const fixture of fixtures) {
    const rows = rowsByEntity.get(fixture.entity) ?? [];
    rows.push({
      ...fixture.data,
      id: fixture.id,
      _ownerId: ownerOfRow.get(`${fixture.entity} ${fixture.id}`) ?? undefined,
      _tenantId: authorityOf.get(`${fixture.entity} ${fixture.id}`)?.tenantId ?? undefined,
    });
    rowsByEntity.set(fixture.entity, rows);
  }

  // 每个 subject 角色**是**哪条记录 —— 服务端的 `withDemoSubject` 绑给演示身份的那个值,
  // 这里读的是同一次 `personaOwnershipPlan` 算出来的同一批分配。
  //
  // 少了它,这道门构造的身份和运行时真正跑的身份差一个键,而按 `user.subjectId` 收窄的读
  // 授权对每一行都为假:门量出 0 行,产品里是对的行。这个文件开头写着它要抓的就是两份判据
  // 漂移的产物,所以它自己更不能是其中一份。
  const subjectByRole = new Map(
    (ownership.subjects ?? []).map(subject => [subject.role, subject]),
  );

  // 演示身份本体,按角色取。此前这八行是那两层循环里的一个局部变量,搬出来是因为
  // 「这个角色站在哪一行上」是**这一次测量的产物**:租户由 `personaTenantPlan` 算、subject
  // 由 `personaOwnershipPlan` 算,两个都在上面跑过了。`assignment-reachability` 要问的
  // 「这个角色打开派工下拉时里面有几个人」完全取决于服务端拿哪个 actor 去过
  // `scopedGrantAllows`,在那道门里重新拼一个 actor 就是又造一份会漂移的判据 ——
  // 这个文件开头写着它要抓的就是两份判据漂移的产物。
  const actorFor = role => ({
    id: `persona-${role}`,
    role,
    ...(tenantByRole.get(role) ? { tenantId: tenantByRole.get(role) } : {}),
    ...(subjectByRole.get(role) ? {
      subjectId: subjectByRole.get(role).id,
      ...(subjectByRole.get(role).identity
        ? { subjectIdentity: subjectByRole.get(role).identity }
        : {}),
    } : {}),
  });

  const measured = [];
  // 「谁都不该读」的拼法。一个公开的候选人门户角色要能**新建**投递却不能读任何一条,作者写成
  // `read: "record.id == '__public-none__'"` —— 右边是一个没有哪一行会等于的字面量,不是
  // `user.*`。它开局读到 0 行是**它的定义**,不是「一行都读不到」那种缺陷:后者说的是拼法运行时
  // 求不出值、或没有行归它。实测一份 HR 交付,这条被 `judge --business` 记成一个 major
  // (`rowScopeUnproven`,D0 ×0.8),而产品恰恰是对的。
  //
  // 判据窄:整条谓词是 `record.<列> == '<字面量>'`,且真的没有一行等于它。字面量恰好撞上某行
  // 的值时它就是一条普通的按行授权,照旧量。
  const withheld = [];
  for (const policy of domainPlan.policies ?? []) {
    if (policy?.kind !== 'role') continue;
    const definition = policy.definition ?? {};
    // `access: "*"` 不再整条跳过。跳过的理由本来是「无限制角色不按行过滤」,而那只对
    // **实体级**成立:一个 `access: "*"` 角色在某个实体上自己写了 `scope: "own"`,那一条
    // 就是它自己声明的行级收窄,门必须量它。实测那一幕正是这么漏掉的 —— 两个 `access: "*"`
    // 角色读到同一 12 行报价存档(`identicalSets: true`),而两个角色身上本该有的
    // 「每人只看自己的」这条声明,服务端和这道门都没编译。
    //
    // 判据仍旧是同一个 `roleEntityGrant`:没声明 `scope` 的实体上它返回 `true`,下面那句
    // `typeof grant !== 'string'` 照旧把它滤掉,所以没有声明的角色行为逐字符不变。
    const entities = definition.entities;
    if (!entities || typeof entities !== 'object') continue;
    const actor = actorFor(policy.id);
    for (const [entity, entityPolicy] of Object.entries(entities)) {
      if (!entityPolicy || typeof entityPolicy !== 'object') continue;
      // 服务端 `permissionFor` 调的就是这一个 —— `access: "*"` 的折入也在它里面,
      // 门自己再判一次 star 就等于又造一份会漂移的判据。
      const grant = rules.roleEntityGrant(definition, entity, 'read');
      // `true` 是无限定读(`row-scope.mjs` 在 derive 阶段就报过它),`false`/缺席是没有读。
      // 只有字符串是「按行限定」,也只有它需要拿真行去算。
      if (typeof grant !== 'string' || grant === '') continue;
      const rows = rowsByEntity.get(entity) ?? [];
      const readable = rows.filter(row => admitsRow({
        rules, domainPlan, rowsByEntity, definition, grant, entity, row, actor,
      }));
      // 读得到几行是一半;**读得到的是不是自己的**是另一半,而后者才是验收要求的原话
      // (「面试官仅见自己的面试」「员工仅见本人请假」)。这一半此前没人算过:授权是按行的、
      // 服务端确实按 `_ownerId` 过滤、这道门也确实量到了行数 —— 于是二十几道门全绿,
      // 而页面上那 12 条面试的「面试官」列写着十二个别人的名字。
      //
      // 判据不猜:只有当这个实体自己声明了一个指向「该角色所是的实体」的关系字段时才算,
      // 比对的是种子里已经写好的两个值(关系值存的是目标的标识串)。行上不记归属的实体
      // (一份上传、一张订单)得不到答案,也就不报。
      if (constantReadPredicate(grant) && readable.length === 0 && rows.length > 0) {
        withheld.push({ role: policy.id, entity, grant, total: rows.length });
        continue;
      }
      const foreign = foreignRows(readable, { entity, role: policy.id, domainPlan, rowsByEntity, ownership });
      measured.push({
        role: policy.id, entity, grant, visible: readable.length, total: rows.length,
        ...(foreign === null ? {} : { foreign }),
      });
    }
  }
  return {
    status: 'ok',
    measured,
    blind: measured.filter(row => row.total > 0 && row.visible === 0),
    leaking: measured.filter(row => (row.foreign ?? 0) > 0),
    // 有意读不到任何行的授权(常量谓词),报而不算 blind。
    withheld,
    // 这一次测量到的世界。`assignment-reachability` 复用它而不是自己再装一遍:那道门问的
    // 「派工下拉里有几个人」跟这里问的「这个角色读得到几行」是同一个 `scopedGrantAllows`
    // 加同一批种子行加同一个 actor,只是聚合方式不同。装第二遍就会有第二个答案。
    world: { rules, domainPlan, rowsByEntity, subjectByRole, actorFor },
  };
}

/**
 * 服务端 `allowed()` 对一行读授权的完整答案,不是它的第一句。
 *
 * `scopedGrantAllows` 只是那条链的第一段;`repository.ts` 在它之后还有两条准入,而这道门
 * 少了它们就会把**产品里读得到的行**报成「一行都读不到」——一句假警告比不报更坏,它让作者
 * 去改一条本来就对的授权(这个文件自己抓的正是两份判据漂移的产物)。
 *
 *  - **子行跟着宿主走**:一条由必填关系挂在宿主上、自己没有作用域列的子行,能读宿主就能读它
 *    (`hostRowsReadable`)。管理员替业务员补录的商品行归属是管理员、租户戳可能空着,而业务员
 *    打开自己那张单必须看得到它们。
 *  - **租户实体自己那一行**:`Dealer` 是作用域本身,它的行没有 `dealer` 列可盖章,裸 `tenant`
 *    授权对它永远为假 —— 门店经理看不到自己的门店(`ownScopeRow`)。
 *
 * 词汇全部来自应用自己的 `actor-subject.ts`(`declaredScopeFields` / `relationTargetOf` /
 * `requiredHostReferences`),这里不长出第三份。
 */
function scopeTargetEntities(rules, domainPlan) {
  const declared = rules.declaredScopeFields(domainPlan.policies ?? []);
  const targets = new Set();
  if (declared.length === 0) return targets;
  for (const entity of domainPlan.entities ?? []) {
    for (const field of entity.fields ?? []) {
      if (!declared.includes(field.name)) continue;
      const target = rules.relationTargetOf(field);
      if (target) targets.add(target);
    }
  }
  return targets;
}

function admitsRow({ rules, domainPlan, rowsByEntity, definition, grant, entity, row, actor, seen = new Set() }) {
  if (rules.scopedGrantAllows(grant, row, actor)) return true;
  const primaryFieldOf = name => (domainPlan.entities ?? []).find(item => item.name === name)?.primaryField;
  // 租户实体自己那一行。
  if (grant.includes('tenant') && typeof actor.tenantId === 'string' && actor.tenantId !== ''
    && scopeTargetEntities(rules, domainPlan).has(entity)) {
    const identity = row[primaryFieldOf(entity)];
    const spellings = [row.id, identity]
      .filter(value => typeof value === 'string' && value !== '')
      .map(value => rules.demoTenantIdentity(value));
    if (spellings.includes(rules.demoTenantIdentity(actor.tenantId))) return true;
  }
  // 子行跟着宿主走。租户口径下行自己盖了租户戳就是它自己的答案,不借。
  if (grant.includes('tenant') && typeof row._tenantId === 'string' && row._tenantId !== '') return false;
  const declared = rules.declaredScopeFields(domainPlan.policies ?? []);
  const declaring = (domainPlan.entities ?? []).find(item => item.name === entity);
  if ((declaring?.fields ?? []).some(field => declared.includes(field.name))) return false;
  const hosts = rules.requiredHostReferences(domainPlan.entities ?? [], entity);
  if (hosts.length === 0 || seen.size >= 16) return false;
  const key = `${entity}\u0000${String(row.id ?? '')}`;
  if (seen.has(key)) return false;
  const next = new Set(seen).add(key);
  let walked = 0;
  for (const field of hosts) {
    const host = rules.relationTargetOf(field);
    const reference = row[String(field.name)];
    if (!host || typeof reference !== 'string' || reference.trim() === '') continue;
    const hostRows = rowsByEntity.get(host) ?? [];
    const hostRow = hostRows.find(candidate => candidate.id === reference)
      ?? hostRows.find(candidate => String(candidate[primaryFieldOf(host)] ?? '') === reference);
    if (!hostRow) return false;
    const hostGrant = rules.roleEntityGrant(definition, host, 'read');
    if (hostGrant === true) { walked += 1; continue; }
    if (typeof hostGrant !== 'string' || hostGrant === '') return false;
    if (!admitsRow({
      rules, domainPlan, rowsByEntity, definition, grant: hostGrant, entity: host, row: hostRow, actor, seen: next,
    })) return false;
    walked += 1;
  }
  return walked > 0;
}

/**
 * 这个角色读得到、但记录自己写着归别人的行数。
 *
 * 返回 `null` = 答不上来(角色不是任何记录、或这个实体没有指向它的关系字段),不是 0。
 * 两者不能混:0 是「查过了,都是自己的」,`null` 是「这条要求在这个实体上无从谈起」。
 */
function foreignRows(readable, { entity, role, domainPlan, rowsByEntity, ownership }) {
  const claim = (ownership.claims ?? []).find(entry => entry.ownerId === `persona-${role}`
    && entry.entity !== entity);
  if (!claim) return null;
  const entities = domainPlan.entities ?? [];
  const subjectEntity = entities.find(candidate => candidate.name === claim.entity);
  if (!subjectEntity) return null;
  const subjectRow = (rowsByEntity.get(claim.entity) ?? []).find(row => row.id === claim.id);
  const identity = subjectRow?.[subjectEntity.primaryField];
  if (typeof identity !== 'string' || identity.trim() === '') return null;
  const declaring = entities.find(candidate => candidate.name === entity);
  const links = (declaring?.fields ?? []).filter(field => field.logicalType === 'relation'
    && field.relation === claim.entity);
  if (links.length === 0) return null;
  return readable.filter(row => !links.some(field => row[field.name] === identity)).length;
}

function blindProblem(row) {
  const head = `${row.role} 读 ${row.entity}:授权按行限定(\`${row.grant}\`),`
    + `开局 ${row.total} 行里这个角色一行都读不到 -- 这个实体的每个页面对它都是空的。`;
  // 按成因分开说,因为修法不通用。租户口径这一支是语料实测出来的:12 条
  // `record.<字段> == user.tenantId` 授权,其中一份交付的应用里 operator 角色对 4 个实体
  // 全空 -- `allowed()` 见到 tenant 就走租户分支,拿 `record._tenantId` 撞 `actor.tenantId`,
  // 而演示身份根本不带租户(`persona-<role>:<role>`,`resolveTestPersona` 的第三段是空的),
  // 于是每一行都落空。这一支的答案与行上的 `_tenantId` 是什么无关,所以这道门没有去复现它。
  if (row.grant.includes('tenant')) {
    return head
      + '成因是租户:演示身份的租户(`router.ts` 按种子行算出来绑上去的那个)与这些行的 '
      + '`_tenantId` 对不上 —— 常见情形是这个实体的记录根本没有 `tenant`/`tenantId` 值可盖章,'
      + '或者授权指的字段名与盖章用的字段不是同一个。给这些记录一个租户值,'
      + '或者改成按行归属限定(`scope: "own"` / `record.<关系> == user.id`)。'
      + '真实登录另说:OAuth 身份不带租户,这条授权在生产里同样读不到行。';
  }
  return head
    + '两条成因:授权的拼法运行时求不出值(`read: "own"` 这类,`nocode derive` 的 '
    + 'NOCODE_GRANT_NOT_EVALUABLE 报的就是它),或者没有任何一行归它 -- '
    + '`personaScopedOwnership` 只把行交给它认得出是按行限定的角色,两边用的是同一条谓词。';
}

// 一条按行授权都没有,而这个产品看起来正需要一条。
//
// 这道门此前在这种情形下说「无行可算」—— 恰好在最该说话的时候沉默。一份 nocode 产物被判
// 的 blocker 正是这个:`authz.sale-branch-scope-bypass`,「Personel 列表含 SAL-0003 Ankara
// 与 SAL-0006 İzmir;Yönetici 列表显示四个城市门店的 13 笔销售及编辑」。服务端有强制
// (`scopedGrantAllows`),`payload-help` 也把写法教得很细(`record.<字段> == user.<某某>`、
// `scope: "own"`),契约里就是没人写。缺的既不是实现也不是语法,是没人说「你这儿少了一条」。
//
// 三个条件必须同时成立,少一个都会变成噪音:
//
//   一条按行授权都没有   有的话这道门本来就在量它们,不必再猜。
//   两个以上角色读同一个实体  只有一个角色读得到的实体,没有「别人的行」这回事。
//   那个实体带范围维度      门店/部门/区域/租户这类字段。没有维度就无从收窄。
//
// 语料标定(417 个包):命中 3 个,0.7%。315 个本来就声明了按行授权 —— 所以这是一次漏写,
// 不是一项缺失的能力。命中的三个都真的可疑:多门店餐饮的 RestaurantStore/DiningTable、
// 养老平台的 Resident/Bed、房产的 PropertyInquiry。
//
// 只报不拦。产品可以有意让所有人读全部行(一个小团队的共享台账就是这样),而没有任何属性
// 能把它和越权分开 —— 这和 `REQUEST_GAP` 学到的是同一课:一道在 8/10 普通请求上都亮的门
// 等于没有门。这里 0.7% 已经够低,但「低」不等于「确定」。
const SCOPE_DIMENSION = /(branch|store|shop|outlet|department|dept|region|tenant|site|location|门店|分店|部门|区域|网点|所属)/iu;

/**
 * 这些声明字段里,承担作用域维度的那一个 —— 没有就 `undefined`。
 *
 * 导出的是**这一份**词表,不是一份拷贝。种子端的盖章曾经自己带一个
 * `/^(tenant|tenantId)$/` 的字段名白名单,于是两处对「作用域维度字段」的词汇不一致:
 * 一份契约把这一维写成一个叫 `branch` 的关系、行限定表达式写
 * `record.branch == user.tenantId`,这道门认得 `branch`,盖章端不认 —— `branch` 一行都没被
 * 盖上,`personaTenantPlan` 返回空表,`actor.tenantId` 恒为 null,
 * 每一条 `record.branch == user.tenantId` 对每一行都是假。双向都坏:该读到自己作用域的
 * 角色读到 0 行,而跳作用域的子实体行反而人人可读。
 *
 * 所以维度由词表说一次,两端读同一次。再加一个字段名白名单只会在下一个把这一维叫
 * `outlet` 或者「网点」的契约上重新坏一遍。
 */
// 一份契约同时声明了作用域列**和**几个恰好用了这些词的业务列时,先取前者。
//
// 词表是子串匹配,而 `find` 取的是声明顺序里的第一个 —— 实测于 38 实体的酒店台:8 个实体
// 上「桌台区域名称」「区域」「门店签约人」「菜品区域背景设置」排在 `tenant` 前面,于是盖章
// 盖的是它们。两种下场各占一半:那一列原本有值就盖不上(`tenant` 永远空着,那 8 张表对每个
// 角色都是 0 行),原本是空的就把 `T-1042` 印成了「门店签约人」。
// 精确名单只认「这一列就是作用域本身」的拼法;认不出来时逐字符退回原来的首个命中。
const SCOPE_IDENTITY = /^(tenant|tenantid|org|orgid|organization|租户|机构)$/iu;

export function scopeDimensionField(fields) {
  const declared = Array.isArray(fields) ? fields : [];
  const exact = declared.find(
    field => field && typeof field === 'object'
      && (SCOPE_IDENTITY.test(`${field.name ?? ''}`) || SCOPE_IDENTITY.test(`${field.label ?? ''}`)),
  );
  return exact ?? declared.find(
    field => field && typeof field === 'object'
      && SCOPE_DIMENSION.test(`${field.name ?? ''}${field.label ?? ''}`),
  );
}

/** 角色有两种形状:map 形(`{roles:{id:{...}}}`)和数组形。两种都得认。 */
export function rolesOf(app) {
  const declared = app?.roles;
  if (declared && !Array.isArray(declared) && typeof declared === 'object') {
    const inner = declared.roles && typeof declared.roles === 'object' ? declared.roles : declared;
    return Object.entries(inner)
      .filter(([key, value]) => key !== 'defaultRole' && value && typeof value === 'object')
      .map(([id, value]) => ({ id, ...value }));
  }
  return (declared ?? []).filter(role => role && typeof role === 'object');
}

const grantsOf = role => {
  const grants = role?.entityPermissions ?? role?.entities ?? {};
  return grants && typeof grants === 'object' ? grants : {};
};

/**
 * 契约里有没有任何一条按租户读的授权 —— 种子端的租户盖章只为它们存在。
 *
 * 盖章把 `T-1042` / `T-2075` 写进作用域维度列的空格,是为了让 `scope: "tenant"` /
 * `record.<列> == user.tenantId` 的授权在演示数据上读得到行。一份**没有**这种授权的契约里,
 * 同一个维度列(部门、区域、collection…)只是一个普通文本列,盖上去的是两枚租户码而不是值。
 * 在 417 个包上标定:118 个包声明了维度列,其中 43 个没有任何租户范围授权 —— 那 43 个里
 * `region` / `serviceArea` / `preferredDistrict` / `collection` 全会被写成 `T-1042`。
 * 三种拼法都认:`subject.tenantField`、`scope: "tenant"`(编译后折进动词成字符串 `"tenant"`)、
 * 表达式里的 `user.tenantId`。
 */
export function tenantScopedGrantsDeclared(app) {
  const mentionsTenant = value => typeof value === 'string'
    && (value === 'tenant' || /user\.tenantId/u.test(value));
  for (const role of rolesOf(app)) {
    if (role?.subject?.tenantField) return true;
    if (mentionsTenant(role?.scope)) return true;
    for (const grant of Object.values(grantsOf(role))) {
      if (mentionsTenant(grant)) return true;
      if (!grant || typeof grant !== 'object') continue;
      if (Object.values(grant).some(mentionsTenant)) return true;
    }
  }
  return false;
}

/**
 * 应该按行收窄却一条都没写的实体,或空表。
 *
 * 纯函数,吃一个 app 定义。`tests/` 拿合成契约直接跑这三个条件,不必 scaffold 一个产品。
 */
export function unscopedSharedEntities(app) {
  const roles = rolesOf(app);
  const entities = (app?.entities ?? []).filter(entity => entity && typeof entity === 'object');
  if (roles.length === 0 || entities.length === 0) return [];
  const anyScoped = roles.some(role => Object.values(grantsOf(role)).some(
    grant => grant && typeof grant === 'object'
      && Object.values(grant).some(value => typeof value === 'string' && value.trim() !== ''),
  ));
  if (anyScoped) return [];
  const readers = new Map();
  for (const role of roles) {
    for (const [entity, grant] of Object.entries(grantsOf(role))) {
      const reads = grant === true || (grant && typeof grant === 'object' && grant.read);
      if (reads) readers.set(entity, (readers.get(entity) ?? 0) + 1);
    }
  }
  const dimensioned = name => scopeDimensionField((entities.find(
    entity => (entity.name ?? entity.id) === name,
  )?.fields ?? [])) !== undefined;
  return [...readers].filter(([entity, count]) => count >= 2 && dimensioned(entity))
    .map(([entity]) => entity);
}

export async function rowVisibilityGate(appRoot) {
  const report = await rowVisibility(appRoot);
  if (report.status === 'blocked') {
    return { gate: 'row-visibility', status: 'warn', detail: `无法核对:${report.why}` };
  }
  if (report.status === 'unmeasurable') {
    return {
      gate: 'row-visibility',
      status: 'warn',
      detail: '这个应用的 actor-subject.ts 不导出授权求值器,量不了 -- 它是这条检查之前 '
        + `scaffold 的;重新 scaffold 即可测。(${report.why})`,
    };
  }
  const scoped = report.measured.length;
  // 越权先于空页报:一页是空的是产品可能有意为之,一页里是别人的记录不是。
  if ((report.leaking ?? []).length > 0) {
    return {
      gate: 'row-visibility',
      status: 'warn',
      detail: `${report.leaking.length}/${scoped} 条按行限定的读授权,读到的行里有记录自己写着归别人`,
      problems: report.leaking.map(row => `${row.role} 读 ${row.entity}:读得到 ${row.visible} 行,`
        + `其中 ${row.foreign} 行的关系字段写的是别人 —— 「只见自己的」这条要求在这个实体上没有成立。`
        + '成因不是授权拼错(它是按行的,服务端也确实按 `_ownerId` 过滤了),而是**开局把哪些行判给这个 '
        + 'persona 与记录自身写的归属无关**。修法:让这个角色成为某条记录(`subject`),'
        + `种子归属就会按 ${row.entity} 指向它的那个关系字段对齐;`
        + '角色若本就不该只见自己的,那这条按行授权本身写错了。'),
      ...(report.blind.length > 0 ? { alsoBlind: report.blind.map(item => blindProblem(item)) } : {}),
    };
  }
  if (report.blind.length === 0) {
    // 一条都没有时,先问一句这个产品是不是正需要一条 —— 见 `unscopedSharedEntities`。
    // 只报不拦:`status` 仍是 pass,多出来的是 `notes`。
    const unscoped = scoped === 0
      // `?.app`:这个文件是一个**包**,业务定义在 `app` 键下面(顶层是 name/category/keywords
      // 这些选包用的元数据)。直接把整个 JSON 递进去,`entities` 和 `roles` 都是 undefined,
      // 判据返回空表 —— 一次都不会报,而且没有任何东西会说话。真跑一次 verify 才看得见。
      ? unscopedSharedEntities(
        (await readJson(path.join(appRoot, 'industry/app-definition.json')))?.app ?? {})
      : [];
    const withheldNote = (report.withheld ?? []).length > 0
      ? `;另有 ${report.withheld.length} 条常量谓词有意不读任何行（${report.withheld
        .map(row => `${row.role} 读 ${row.entity}`).join('、')}）`
      : '';
    return {
      gate: 'row-visibility',
      status: 'pass',
      detail: (scoped === 0
        ? '没有按行限定的读授权,无行可算'
        : `${scoped} 条按行限定的读授权,开局每一条都至少能读到 1 行`) + withheldNote,
      // 前几条,外加还有多少。一次真实语料标定里 `smart-eldercare-platform` 报出 77 个实体
      // (其中 70 个是同一模板生成的 `CapabilityNNN`),77 行提示等于没有提示 —— 判据是对的,
      // 逐条列出来不是。看三条就够认出这是不是自己想要的形状。
      ...(unscoped.length > 0 ? {
        notes: [
          ...(unscoped.length > 3
            ? [`另有 ${unscoped.length - 3} 个实体是同一形状,同一条修法。`] : []),
        ].concat(unscoped.slice(0, 3).map(entity => `${entity}:两个以上角色都读得到它的每一行,而它带着门店/`
          + '部门这类范围字段。这可能是对的(共享台账),也可能是越权 —— 一份交付被判的 blocker '
          + '`authz.sale-branch-scope-bypass` 就是这个形状:员工在自己门店的列表里读到了别的城市的单。'
          + `若该收窄,在角色的 ${entity} 授权上把 read 写成表达式:`
          + '`"record.<范围字段> == user.<对应属性>"`,或 `scope: "own"`。服务端本来就会强制它。')),
      } : {}),
    };
  }
  return {
    gate: 'row-visibility',
    status: 'warn',
    detail: `${report.blind.length}/${scoped} 条按行限定的读授权开局一行都读不到`,
    problems: report.blind.map(row => blindProblem(row)),
  };
}
