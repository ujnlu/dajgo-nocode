// 编译器的「按本人收窄」只走一跳,而挂在两跳外的子表把每个人的数据摊给了所有人。
//
// 外部评审(2026-09-09,私教 SaaS)把这条记成 D0 blocker `core.client-plan-scope-and-isolation`:
// 「eval.client 登录后访问 /routines 与 /nutrition-plans 显示无权访问,但 /routine-items 可见
// 12 条并列出林悦、周凯、陈思雨等多客户计划,/meal-plan-items 同样可见多客户数据」。宿主那层
// 关得死死的,明细那层一扇门都没有 —— 而计划的内容全在明细里。
//
// 成因在 `domain-plan.mjs` 的 `scopeSubjectRoleReads`:它把角色的 `read: true` 改写成
// `record.<关系> == user.subjectId`,而「<关系>」来自 `relationFieldsPointingAt(entity,
// subjectEntity)` —— **直接**指向主体实体的列。`RoutineItem` 指向 `Routine`,`Routine` 才指向
// `Client`,于是 links 为空,`read: true` 原样留下。实测复现三个实体即可:
//
//     Client       {"read":"record.id == user.subjectId"}
//     Routine      {"read":"record.client == user.subjectId"}
//     RoutineItem  {"read":true}          ← 两跳,全表
//
// 运行时三道都接不住这个裸 `true`:
//
//  - `repository.ts` 的 `allowed()` 第一句就是 `value === true || (...)`,短路,后面按行的四次
//    比对一次都不跑。
//  - `scopeConflict` 是专门用来堵裸 `true` 的那道,但它在 `declaredScopeFields` 为空时直接
//    放行 —— 一个按本人(`subjectId`)而不是按租户(`tenantField`)组织的产品没有这个维度,
//    墙不存在。所以下面**声明了 `tenantField` 的角色不报**:那种产品这道墙是在的。
//  - `hostRowsReadable` / `inheritedScopeOf` 方向相反 —— 一个是「能读宿主就能读子行」的放宽,
//    一个是给子行盖上继承来的租户戳,都不收窄裸 `true`。
//
// 判据只报「结构上每一行都归属于某个主体、而这个角色读得到全部」的格子,四条边界与
// `inheritedScopeOf` 逐条对齐:
//
//  - **只走必填关系。** 可空引用载不住归属:留空的那些行没有主体,于是半张表有归属半张没有,
//    比整张表都没有*更难*发现 —— 抽查行数读起来像「已经收窄了」。词汇从
//    `requiredHostReferencesOf` 借,不在这里重打一份。
//  - **多跳,但有终止保证。** 按 `entity` 记 visited 做广度优先,引用成环靠耗尽 visited 终止,
//    而不是假设引用图无环;再压一层跳数上限(16,与 `parentScopeAllowed` 同一个数)。
//  - **一跳能收窄的不报。** 那是 `NOCODE_SUBJECT_READ_NARROWED` 的地盘,而且编译器**会**替
//    作者收窄,不是洞。这条只说编译器沉默的那些格子。
//  - **只认裸 `true`。** 作者自己写了表达式(哪一种都算)就是他已经想过这一格了;
//    `actorFields` 显式点名或显式清空同理 —— 与 `scopeSubjectRoleReads` 读它的方式一致。
//
// 报警不阻断。这个形状有正当的读法:一个公开广场、一份共享台账,每条都挂在某个人身上而所有
// 人都该看到。载荷侧没有一句便宜的「我确认过了」的拼法,硬拦只会逼作者为过门而改坏产品。
//
// 标定(`docs/verification` 的 73 份真实载荷,28 份声明了 `subject` 角色):命中 4 份 9 格。
// 不是一条会刷屏的判据,而命中的那几格恰好都在钱和工时上 ——
//
//   j21-xitt              customer 读 Payment(2 跳)、Invoice(2 跳)
//   complex-saas-21-taos  customer 读 Payment(2 跳)
//   complex-saas-15-jobbrlink  client 读 Timesheet(2)、TimesheetWorker(3)、DayEntry(4)
//   complex-saas-08-sanad farmer/worker 读 GreenhousePlan、Chemical(各 2 跳)
//
// 最后一份大概正是那个正当的读法(农资目录人人可见),它留在这里当这条判据的记录 —— 而前三份
// 是一个客户读得到别的客户的发票、付款与工时明细。
import { requiredHostReferencesOf } from './child-create-grants.mjs';

/** 与 `parentScopeAllowed` / `inheritedScopeOf` 同一个数。 */
const HOP_CEILING = 16;

/**
 * 从 `entityName` 出发,沿必填关系走到 `subjectEntity` 的最短一条路径,`[{ host, via }]`;
 * 走不到就是 `null`。广度优先,所以拿到的是最短的那条 —— 报文里要给作者看的是最近的那道边。
 */
export function hostChainToSubject(entities, entityName, subjectEntity) {
  const seen = new Set([entityName]);
  let frontier = [{ name: entityName, path: [] }];
  for (let hop = 0; hop < HOP_CEILING && frontier.length > 0; hop += 1) {
    const next = [];
    for (const { name, path } of frontier) {
      for (const { host, via } of requiredHostReferencesOf(entities, name)) {
        const walked = [...path, { host, via }];
        if (host === subjectEntity) return walked;
        if (seen.has(host)) continue;
        seen.add(host);
        next.push({ name: host, path: walked });
      }
    }
    frontier = next;
  }
  return null;
}

/** 载荷的两种角色拼法(`roles.roles` 与裸 `roles`)都认,与这个文件的邻居们一致。 */
function rolesOf(payload) {
  const roles = payload?.roles?.roles && typeof payload.roles.roles === 'object'
    ? payload.roles.roles : payload?.roles;
  return roles && typeof roles === 'object' && !Array.isArray(roles) ? roles : null;
}

/**
 * `{ role, entity, verbs, path, hops, exposes }` 一格一行。
 * `path` 是那条必填关系链,`exposes` 是这张表会摊出去的列(取前 8 个,报文里够认出是哪张表)。
 */
export function subjectReadsUnnarrowedViaHost(payload) {
  const roles = rolesOf(payload);
  if (!roles) return [];
  const entities = Array.isArray(payload?.entities) ? payload.entities : [];
  if (entities.length === 0) return [];
  const out = [];
  for (const [roleId, role] of Object.entries(roles)) {
    if (roleId === 'defaultRole' || !role || typeof role !== 'object') continue;
    if (role.access === '*') continue;
    const subject = role.subject && typeof role.subject === 'object' ? role.subject : null;
    const subjectEntity = typeof subject?.entity === 'string' && subject.entity !== '' ? subject.entity : null;
    // `bindRelations: false` 是「这个角色不按本人收窄」的总开关;`tenantField` 让
    // `scopeConflict` 那道墙立起来,裸 `true` 在运行时是被堵的。两者都是作者已经说过的话。
    if (!subjectEntity || subject.bindRelations === false) continue;
    if (typeof subject.tenantField === 'string' && subject.tenantField !== '') continue;
    const grants = role.entities && typeof role.entities === 'object' ? role.entities : {};
    for (const [entityName, grant] of Object.entries(grants)) {
      if (entityName === subjectEntity || !grant || typeof grant !== 'object'
        || Array.isArray(grant) || grant.parentScope) continue;
      const verbs = ['read', 'update', 'delete'].filter(verb => grant[verb] === true);
      if (!verbs.includes('read')) continue;
      const entity = entities.find(item => item?.name === entityName);
      if (!entity) continue;
      // 编译器收窄得了的格子不归这条判据管 —— 读它读 `actorFields` 的那条规则,不是
      // 「有没有指向主体的列」这条更宽的。
      const pointing = (entity.fields ?? [])
        .filter(field => field?.type === 'relation'
          && (field.relationEntity ?? field.entity) === subjectEntity)
        .map(field => field.name);
      const links = Array.isArray(grant.actorFields)
        ? pointing.filter(field => grant.actorFields.includes(field)) : pointing;
      if (links.length > 0) continue;
      // `actorFields` 写成 `[]` 是「这张表上没有一列是本人」,作者关掉了收窄,不再问他第二遍。
      if (Array.isArray(grant.actorFields) && grant.actorFields.length === 0) continue;
      const path = hostChainToSubject(entities, entityName, subjectEntity);
      if (!path) continue;
      const primary = typeof entity.primaryField === 'string' ? entity.primaryField : null;
      const exposes = (Array.isArray(entity.fields) ? entity.fields : [])
        .filter(field => field?.name && field.name !== primary && field.type !== 'relation')
        .map(field => field.label || field.name)
        .slice(0, 8);
      out.push({ role: roleId, entity: entityName, verbs, path, hops: path.length, exposes });
    }
  }
  return out;
}
