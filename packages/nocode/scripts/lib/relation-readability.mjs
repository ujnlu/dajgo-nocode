// 一个角色能新建这条记录，却读不到它必须填的那一格要选的东西。
//
// 表单上那个关系选择器不是「空」，是**画不出来**。`useRelationOptions`（forge 的
// `client/src/business/records.ts`）在发请求之前先问 `permissions[target].canRead`，读不到的
// 目标**根本不问服务端**，`useRelationStates` 把它记成 `kind: 'denied'`，`EntityForm` 把那一格
// 画成一个禁用输入框。`missingRequiredChoices` 随后**故意**放行——「holding the form shut over
// a control nobody can operate turns an incomplete page into an unusable one」——于是这条记录
// 提交上去，被服务端以缺必填字段拒掉。整条业务在这里断掉，而每一道静态门都是绿的：实体在、
// 字段在、create 授权在、页面在。
//
// 一份智慧医养产物的验收把它记成唯一的 D0 Major：
// 「`clinical_staff` 无权读取 `Staff` 和 `ServicePackage`，导致评估、服务计划、医嘱、查房、
// 病历等 5 个必填关系字段无法选择」——五个模块，一个角色，一条读授权。
//
// **判据只认服务端那一份语义**，不是渲染器那一份：`roleEntityGrant`（`actor-subject.ts`）对
// 非 star 角色、entities 里没有这一条的实体直接 `return false`，而 `potentiallyAllowed` 把
// `true` 和**任何非空字符串**（行级表达式）都算 `canRead`。所以「read 写成
// `record.tenant == user.tenantId`」不是缺陷——那是能读到一部分行，选择器有东西可选。
// 只有 `read: false`、`read` 这一键缺席、或整条实体授权缺席，才是读不到。
//
// **在 417 个预编译包上标定过**（pack 声明侧，`entityPermissions` 形状）：
//
//   把行级表达式一并算作「不可读」            733 格 / 149 个包   ← 几乎全是误报
//   只算 false / 缺席，required 的关系          9 格 /   3 个包
//   只算 false / 缺席，可选的关系               8 格
//
// 733 → 9 这一步就是这个文件唯一需要小心的地方：语料里绝大多数「角色能建、读不到」其实是
// 「读得到自己那一片」。剩下的 9 条逐条看过，每一条都是真的建不出来：`CinemaTicketOrder.seat`
// 指向的 `CinemaSeat` 在三个角色的授权表里一条都没有；`crm-sales-pipeline` 的 `sales_rep`
// 要给 Company/Lead/Activity/Forecast 填 `tenant`，而 `Tenant` 不在它的授权表里；
// `booking-platform-admin-portal` 的 member/visitor 建 BookingOrder 必填 `customer`，而
// `Customer` 是 `read: false`。
//
// 两处排除，两处都对着运行时真实存在的那条路：
//
//   1. **登录身份自己就是那一行**。角色声明 `subject: { entity: T }` 时，
//      `actorBoundRelationFields` 把指向 T 的关系列交给服务端写，`EntityForm` 连控件都不画，
//      `missingRequiredChoices` 的 `bound` 分支明确跳过它。这不是缺陷，是这套东西的正常形状。
//      `bindRelations: false` 关掉绑定，`actorFields` 点名只绑哪几列——两个键都跟着运行时读。
//   2. **规则替人填**。一条 `assignment` 规则把值写进这一列（`applyCreatePolicyValues` 在
//      写入前填），填的人不是操作者。这里不问那个值填得对不对——`assignmentStampsRelation`
//      是专门问那件事的判据，同一份 payload 上一起报。
//
// 分档：required 是 `block`（这个角色**建不出**这条记录），可选是 `warn`（那一格是个禁用框，
// 记录还是建得出来）。update 而非 create 的授权也只报 warn：记录已经存在、那一列已经有值，
// 换不了不等于走不通。
//
// ---------------------------------------------------------------------------------------
// 这里**不**问「读得到，但只读得到自己那一行」。
//
// 2026-09-09 这道判据在这个文件里存在过一版：拿正则认 `record.id == user.id`，把它算作
// 「选择器只有本人一个选项」从而阻断。**它是错的，已撤。** 那一版的依据是 `actor-subject.ts`
// 里 "admits exactly one row" 那句注释，而那句话说的是**表达式自己的语义**（id 唯一，最多
// 匹配一行），不是这个 persona 最终拿到几行。实测：三行员工表上，subject claim 先盖掉
// `initial-employee-1`（本人），`personaScopedOwnership` 的 identityScoped 分支在那之外**又**
// 发一行 `initial-employee-2`（李工），两行都是 `_ownerId: persona-security`；读取侧走
// `_ownerId` 兜底、分不出这两行的来源，于是放行 **2 行** —— 下拉里真有别人，那一格本来就
// 填得出合法值。照那版判据会把这种产品误拦。
//
// 更根本的是：候选集有几行是**量出来的**，不是从授权字符串读出来的。同一个意思写成
// `record.id == user.subjectId` 实测只放行 1 行（不走 `_ownerId` 兜底），和上面那个写法的
// 结论正好相反 —— 只认字面的判据必然把这两种看颠倒。所以这件事归 `assignment-reachability`
// 那道门：它复用 `row-visibility` 的同一次播种测量，问的是「这个角色读得到的目标行里有没有
// 一行不是它自己」。
//
// 别在这里重新加回来。这个文件读的是授权声明，量不到行。

/** 服务端 `potentiallyAllowed` 的那一句，逐字：`true`，或任何非空的行级表达式。 */
const readable = grant => grant === true || (typeof grant === 'string' && grant.trim() !== '');

/** 服务端 `roleEntityGrant` 的那一句：非 star 角色，实体没有条目就是没有授权。 */
const grantFor = (role, entity) => (role.star ? true : role.grants[entity]);

const writeVerb = (role, entity) => {
  if (role.star) return 'create';
  const grant = role.grants[entity];
  if (!grant || typeof grant !== 'object') return null;
  if (readable(grant.create)) return 'create';
  if (readable(grant.update)) return 'update';
  return null;
};

/**
 * 规范化后的角色/实体视图上找出「能写、却读不到必填关系目标」的格子。
 *
 * 入参由 `rolesFromPayload` / `rolesFromContract` 造，两条路进来的形状一样，判据只有这一份。
 */
export function unreadableRelationTargets({ roles, entities, assigned }) {
  const byName = new Map(entities.map(entity => [entity.name, entity]));
  const found = [];
  for (const role of roles) {
    // star 角色对每个实体都读得到，一格都不会命中——早退只是省一圈。
    if (role.star) continue;
    for (const entity of entities) {
      const verb = writeVerb(role, entity.name);
      if (!verb) continue;
      for (const field of entity.fields ?? []) {
        if (String(field?.type ?? '').toLowerCase() !== 'relation') continue;
        const target = field.relationEntity;
        // 目标不在这份声明里时不报：那是另一条判据（悬空关系）的事，在这里报只会把一个
        // 拼写错误说成一个授权错误。
        if (!target || !byName.has(target) || target === entity.name) continue;
        const grant = grantFor(role, target);
        if (readable(grant?.read ?? grant)) continue;
        if (role.boundTo(entity.name, target, field.name)) continue;
        if (assigned.has(`${entity.name}.${field.name}`)) continue;
        found.push({
          role: role.id,
          entity: entity.name,
          entityLabel: entity.label ?? entity.name,
          field: field.name,
          fieldLabel: field.label ?? field.name,
          target,
          targetLabel: byName.get(target)?.label ?? target,
          required: field.required === true,
          verb,
          grant: role.grants[target] === undefined ? 'absent'
            : JSON.stringify(role.grants[target]).slice(0, 80),
        });
      }
    }
  }
  // 阻断的排前面：一页 finding 里先读到的应该是建不出来的那些。
  return found.sort((left, right) => Number(right.required) - Number(left.required));
}

/** required 且是 create —— 这个角色**建不出**这条记录。 */
export const blockingRows = rows => rows.filter(row => row.required && row.verb === 'create');

// `subject` 绑定的判定，跟着 `actorBoundRelationFields` 走：subject 实体就是关系目标时，
// 那一列由服务端从登录身份写；`bindRelations: false` 关掉；`actorFields` 是一份白名单，
// 声明了就只绑名单里的列。
function binder(definition) {
  const subject = definition?.subject && typeof definition.subject === 'object' ? definition.subject : null;
  return (entityName, target, fieldName) => {
    if (!subject || subject.entity !== target || subject.bindRelations === false) return false;
    const grant = definition?.entities?.[entityName] ?? definition?.entityPermissions?.[entityName];
    const actorFields = grant?.actorFields;
    return Array.isArray(actorFields) ? actorFields.includes(fieldName) : true;
  };
}

/**
 * derive 侧的 payload：`roles` 是按 id 的映射，或包装成 `{ defaultRole, roles }`，
 * 每个角色的授权在 `entities`。
 */
export function rolesFromPayload(payload) {
  const source = payload?.roles?.roles && typeof payload.roles.roles === 'object'
    ? payload.roles.roles : payload?.roles;
  const roles = [];
  for (const [id, definition] of Object.entries(source && typeof source === 'object' && !Array.isArray(source) ? source : {})) {
    if (id === 'defaultRole' || !definition || typeof definition !== 'object') continue;
    roles.push({
      id,
      star: definition.access === '*',
      grants: definition.entities && typeof definition.entities === 'object' ? definition.entities : {},
      boundTo: binder(definition),
    });
  }
  return {
    roles,
    entities: (payload?.entities ?? []).filter(entity => entity?.name),
    assigned: assignedRelationFields(payload),
  };
}

/**
 * 编译后的契约（`contract.ts` 的 `CONTRACT`）与 pack 的 `app-definition.json`：
 * `roles` 是数组，授权键叫 `entityPermissions`。
 */
export function rolesFromContract(contract) {
  const roles = (Array.isArray(contract?.roles) ? contract.roles : [])
    .filter(role => role?.id)
    .map(role => ({
      id: role.id,
      star: role.access === '*',
      grants: role.entityPermissions && typeof role.entityPermissions === 'object' ? role.entityPermissions : {},
      boundTo: binder(role),
    }));
  return {
    roles,
    entities: (contract?.entities ?? []).filter(entity => entity?.name),
    assigned: assignedRelationFields(contract),
  };
}

// `rules` 有两种形状：derive payload 写成按类型分组的映射（`rules.assignment[id]`），
// pack 与契约写成一个数组。两种都认，认错的那一种会让这个排除静默失效。
//
// 导出是给 `assignment-reachability` 用的：那道门也要排除「规则会替用户填的关系字段」。
// 抄第二份兼容逻辑就会有第二个答案 —— 少认一种形状，排除静默失效，报出来的会是一条
// 用户根本不必填的字段。
export function assignedRelationFields(source) {
  const rules = source?.rules;
  const list = Array.isArray(rules) ? rules
    : rules && typeof rules === 'object' ? Object.values(rules).flatMap(group =>
      (group && typeof group === 'object' && !Array.isArray(group) ? Object.values(group) : group) ?? [])
      : [];
  const assigned = new Set();
  for (const rule of Array.isArray(list) ? list : []) {
    if (!rule || typeof rule !== 'object' || rule.type !== 'assignment') continue;
    const set = rule.effect?.set;
    if (!set || typeof set !== 'object' || Array.isArray(set)) continue;
    for (const field of Object.keys(set)) assigned.add(`${rule.entity}.${field}`);
  }
  return assigned;
}
