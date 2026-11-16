// 能建宿主、却建不了挂在它下面的必填子行。
//
// 外部评审(2026-09-09,经销商销售台)记成 blocker:「Personel 保存销售单后点击新增商品、选择
// 商品、填数量与成交价,提交返回 403 Role is not allowed to create SaleItem」。契约给了 Personel
// `Sale.create`,没给 `SaleItem.create` / `Payment.create` —— 而一张只有表头、填不进一行商品的
// 销售单不是业务上的销售单。同一份契约在 payload-lint 上一条警告都没有:每道判据都只看一个
// 实体,没有一道问「这个角色建出来的记录,它的子行谁来建」。
//
// 判据从契约形状读,不写死名字:子实体 = 有一个 **required** relation 指向宿主、且自己不是
// 宿主的实体(宿主指回子实体的可选引用不算)。角色能 `create` 宿主而不能 `create` 子实体,
// 一格一行。`update` 不问 —— 改表头不必然改明细。star 角色跳过。
//
// 只报警不阻断:一个角色确实可能只负责开单、明细由别人补(前台开单、仓库配货)。但那要是
// 作者的决定,不是默认漏掉的一格,所以进 MUST_READ。

const STAR = new Set(['*']);

/** 授权三种拼法都认:`true`、动词数组、`{ verb: true|表达式 }` 对象。 */
export function grantsVerb(grant, verb) {
  if (grant === true) return true;
  if (Array.isArray(grant)) return grant.some(entry => STAR.has(entry) || entry === verb);
  if (grant && typeof grant === 'object') {
    const value = grant[verb];
    return value === true || (typeof value === 'string' && value.trim() !== '');
  }
  return false;
}

/**
 * 一个实体挂在哪些宿主上:它自己的**必填** relation 指向的那些实体,`[{ host, via }]`。
 *
 * 「子行」这个词在载荷侧只由这一个谓词定义。适配器那边的同一条是 `actor-subject.ts` 的
 * `requiredHostReferences`(它读编译后的 `sourceType`/`nullable`,这里读载荷的
 * `type`/`required`) —— 两边形状不同,但边是同一条边,而且各自都只有一份。种子路径与创建
 * 路径当年正是因为两份词汇而对同一行给出两个租户。
 */
export function requiredHostReferencesOf(entities, entityName) {
  const names = new Set(entities.map(entity => entity.name));
  const entity = entities.find(candidate => candidate.name === entityName);
  const out = [];
  for (const field of entity?.fields ?? []) {
    if (!field || field.type !== 'relation' || field.required !== true) continue;
    const host = field.relationEntity ?? field.entity;
    if (!host || host === entityName || !names.has(host)) continue;
    out.push({ host, via: field.name });
  }
  return out;
}

/** 每个宿主实体下,由必填关系挂上来的子实体:`Map<host, [{ child, via }]>`。 */
export function requiredChildrenOf(entities) {
  const children = new Map();
  for (const entity of entities) {
    for (const { host, via } of requiredHostReferencesOf(entities, entity.name)) {
      if (!children.has(host)) children.set(host, []);
      children.get(host).push({ child: entity.name, childLabel: entity.label ?? entity.name, via });
    }
  }
  return children;
}

/**
 * 入参与 `unreadableRelationTargets` 同源(`rolesFromPayload` / `rolesFromContract`),
 * 返回 `{ role, host, hostLabel, child, childLabel, via }`,一格一行。
 */
export function hostChildrenUngranted({ roles, entities }) {
  const children = requiredChildrenOf(entities);
  const labelOf = new Map(entities.map(entity => [entity.name, entity.label ?? entity.name]));
  const rows = [];
  for (const role of roles) {
    if (role.star) continue;
    for (const [host, rowsUnder] of children) {
      if (!grantsVerb(role.grants[host], 'create')) continue;
      for (const { child, childLabel, via } of rowsUnder) {
        if (grantsVerb(role.grants[child], 'create')) continue;
        rows.push({ role: role.id, host, hostLabel: labelOf.get(host) ?? host, child, childLabel, via });
      }
    }
  }
  return rows;
}
