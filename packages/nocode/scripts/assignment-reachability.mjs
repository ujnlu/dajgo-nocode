/**
 * 派工可达性 —— 「这个角色打开指派下拉时,里面有没有别人」。
 *
 * `relation-access` 已经在问「这个角色读不读得到关系字段指向的实体」,答案是布尔的:
 * 授权是 `false`/缺席就报,是**任何**按行的表达式就放过。放过的那一半是这道门的由来。
 *
 * 评测里 `frappe-light-b-only-01` 丢的是一个 blocker
 * (`core.workflow.security-assignment-unavailable`):保安可以复核一份新报告,但
 * **assignee 关系只列出他自己**,动作随后以 `403 missing assignedTo` 失败,新报告
 * 交不到指定员工手上 —— 黄金流程在这一步断掉。
 *
 * 二十几道门当时全绿,因为每一道问的都是对的:
 *   - `navigation-access`:保安进得去那个视图 —— 是的。
 *   - `relation-access`:保安读不读得到员工实体 —— 读得到,授权是 `scope: "own"` 那类
 *     按行表达式,不是 `false`。
 *   - `row-visibility`:保安在员工实体上读得到几行 —— 1 行,不是 0,`blind` 不收它。
 *   - `smoke`:那条 transition 按得动吗 —— 按的是能读到全表的管理员,过了。
 *
 * 缺的是把这几个答案乘起来的那一问:**下拉里那 1 行是不是就是他自己**。指派字段的语义
 * 天生是「交给另一个人」,候选集里只有本人时它不是「少了点选项」,而是这一步不可完成 ——
 * 服务端在 transition 的 `requireFields` 里要这个字段,UI 又填不出合法值,于是 403。
 *
 * 判据不猜字段名。`assignee` / `处理人` / `负责人` 这类词表跨语种立刻失效(评测那道题的
 * 界面是阿拉伯语),而且同一个词在不同产品里含义相反(「申请人」就该是自己)。这里用的是
 * 结构:
 *
 *   1. 目标实体是**某个角色所是的实体** —— `personaOwnershipPlan` 给出的 subject 实体,
 *      也就是登录身份落在哪张表上。指向它的关系字段才可能是「指给某个人」。
 *   2. 字段**没有**被服务端代填(`actorFields` 绑定)也没有被规则赋值 —— 那两种情况下
 *      下拉根本不由用户填,与候选集无关。
 *   3. 这个角色读得到的目标行里,**没有一行不是它自己** —— 拿 `row-visibility` 同一次
 *      测量的 `scopedGrantAllows` 与同一批种子行算,不是重新装一个评估器。
 *
 * 第 1 条是这道门唯一的收窄,也是它不误报的全部原因,量出来的:417 个出厂包里 **245 个**
 * 写过 own/identity 作用域的读授权,其中 **77 个**同时满足「可写实体上有一个关系字段指向那个
 * 被收窄的实体」—— 如果不看目标是不是人,这 77 个会全部被这道门点名,而它们几乎全是对的:
 * `claims-casework` 的 `Evidence.claim -> Claim`、`content-operations` 的
 * `Comment.contentItem -> Content`、`it-operations` 的 `Ticket.server -> Server`。这些目标是
 * **父记录**而不是人,「只能选自己那件案子」正是想要的语义,把证据挂到别人的案子上才是缺陷。
 *
 * 加上第 1 条之后,这道门在 417 个出厂包上一次都不响 —— 出厂包**从不声明**角色 subject 实体,
 * 那是授权那一轮把登录身份钉到某一行上时才写下的东西。也就是说:这道门只对「有人真的以某个
 * 员工的身份登录」的产品说话,而那正是评测那十道题的形状。
 *
 * ---------------------------------------------------------------------------------------
 * 为什么第 3 条必须是**量**的,不能读授权字符串。
 *
 * 2026-09-09 `relation-access` 里短暂存在过一版静态判据:拿正则认 `record.id == user.id`,
 * 把这个拼写算作「候选集只有本人」从而阻断。**它是错的,已撤**,连测试一起。这里记下它错在
 * 哪,因为这是同一个 blocker 上的第二份判据,而两份判据给出了相反的答案。
 *
 * 那一版的依据是 `actor-subject.ts` 的一句注释 "admits exactly one row"。那句话说的是
 * **表达式自己的语义** —— id 唯一,所以这个拼写最多匹配一行。它不是这个 persona 最终拿到
 * 几行。实测(三行员工表,保安读 `record.id == user.id`):
 *
 *   - subject claim 先盖掉 `initial-employee-1` —— 保安自己那一行。
 *   - `personaScopedOwnership` 的 identityScoped 分支在那之外**又**发一行
 *     `initial-employee-2`(李工):`spent` 只保证不把同一行发两次,不保证总数是 1。
 *   - 两行都落成 `_ownerId: persona-security`,而读取侧解析这条授权走的是 `_ownerId`
 *     兜底 —— 它分不出这两行的来源,两行都放行。
 *
 * 所以那个拼写实测放行 **2 行**,下拉里真有别人,那一格本来就填得出合法值 —— 静态判据会
 * 误拦一个正确的产品。反过来,写法相近的 `record.id == user.subjectId` 实测只放行 **1 行**
 * (它不落到 `_ownerId` 兜底,只精确比 subject 那一行),真的只有本人。两个拼写的结论正好
 * 颠倒,只认字面的判据必然把它们看反。
 *
 * 结论:候选集有几行是播种 + 求值的**结果**,不是授权文本的属性。这道门因此复用
 * `row-visibility` 的同一次测量(`world.rowsByEntity` / `world.actorFor`),而不是自己
 * 再装一个求值器 —— 装第二个就会有第二个答案。
 *
 * 严重度分两档,分界是「这一步是不是必须迈过去」:
 *   - 字段被某条 transition 的 `requireFields` 点名,且这个角色在该 transition 的
 *     `allowedRoles` 里 ⇒ **fail**。这正是评测那一幕:服务端要它、UI 填不出、流程断。
 *   - 只是实体上的必填字段 ⇒ **warn**。创建时填不出别人固然别扭,但产品可能本来就
 *     只让人给自己建记录,报死会误伤。
 *
 * 候选集为空(0 行可读)不在这道门里报 —— `row-visibility` 的 `blind` 已经收了它,
 * 两道门报同一件事就等于同一件事有两个会漂移的说法。
 */

import { rowVisibility } from './row-visibility.mjs';
import { assignedRelationFields } from './lib/relation-readability.mjs';

/**
 * 服务端会替这个角色代填的字段名集合。
 *
 * 读的是 `definition.entities[entity].actorFields` —— `actor-subject.ts` 里
 * `Array.isArray(actorFields)` 取的就是它,所以这里也只认数组。被它盖住的字段在表单上
 * 不由用户填,下拉里有谁与它无关。
 */
function actorBoundFields(definition, entity) {
  const actorFields = definition?.entities?.[entity]?.actorFields;
  return new Set(Array.isArray(actorFields) ? actorFields : []);
}

/**
 * 每个字段被哪些 (transition, allowedRoles) 点名为必填。
 *
 * 这是严重度的唯一来源:服务端 `applyTransition` 就是照 `requireFields` 抛
 * 「缺少必填」的,评测里那个 403 逐字对应这一条。
 */
function requiredByTransition(domainPlan) {
  const byEntityField = new Map();
  for (const machine of domainPlan?.stateMachines ?? []) {
    const entity = machine?.entity;
    if (!entity) continue;
    for (const transition of machine?.transitions ?? []) {
      for (const field of transition?.requireFields ?? []) {
        const key = `${entity} ${field}`;
        const list = byEntityField.get(key) ?? [];
        list.push({
          from: transition.from,
          to: transition.to,
          roles: Array.isArray(transition.allowedRoles) ? transition.allowedRoles : null,
        });
        byEntityField.set(key, list);
      }
    }
  }
  return byEntityField;
}

/**
 * 指派下拉里只剩本人的 (角色, 实体, 字段) 三元组。
 *
 * 传进来的 `world` 就是 `rowVisibility` 那一次测量的产物。
 */
export function unassignable(world) {
  const { rules, domainPlan, rowsByEntity, subjectByRole, actorFor } = world;
  // 登录身份落在哪些表上。指向这些表的关系字段才可能是「指给某个人」。
  const subjectEntities = new Set(
    [...subjectByRole.values()].map(subject => subject?.entity).filter(Boolean),
  );
  if (subjectEntities.size === 0) return [];

  const transitionNeeds = requiredByTransition(domainPlan);
  // `domainPlan.entities` 是数组(`foreignRows` 里按 `candidate.name` 找的就是它)。
  const fieldsOf = new Map(
    (Array.isArray(domainPlan?.entities) ? domainPlan.entities : [])
      .filter(entity => entity?.name)
      .map(entity => [entity.name, Array.isArray(entity.fields) ? entity.fields : []]),
  );
  // 规则赋值的键是 `实体.字段`,判据借的是 `relation-readability` 那一份。
  const assigned = assignedRelationFields(domainPlan);
  const findings = [];

  for (const policy of domainPlan?.policies ?? []) {
    if (policy?.kind !== 'role') continue;
    const definition = policy.definition ?? {};
    const entities = definition.entities;
    if (!entities || typeof entities !== 'object') continue;

    const subject = subjectByRole.get(policy.id);
    // 这个角色自己不是任何一行时,「下拉里只剩本人」无从谈起 —— 答不上来就不报。
    if (!subject?.entity || !subject?.id) continue;
    const actor = actorFor(policy.id);

    // 这个角色在每个 subject 实体上读得到的「别人」有几个。按目标实体算一次就够,
    // 同一个实体被三个字段指向时不必算三遍。
    const othersByTarget = new Map();
    for (const target of subjectEntities) {
      const grant = rules.roleEntityGrant(definition, target, 'read');
      if (grant === false || grant === undefined || grant === null || grant === '') continue;
      const rows = rowsByEntity.get(target) ?? [];
      const readable = typeof grant === 'string'
        ? rows.filter(row => rules.scopedGrantAllows(grant, row, actor))
        : rows;
      // 候选集为空是 `row-visibility` 的 `blind` 在管,这里只看「读得到但全是自己」。
      if (readable.length === 0) continue;
      const others = readable.filter(
        row => !(target === subject.entity && String(row.id) === String(subject.id)),
      );
      othersByTarget.set(target, { others: others.length, readable: readable.length, total: rows.length });
    }

    for (const [entity, entityPolicy] of Object.entries(entities)) {
      if (!entityPolicy || typeof entityPolicy !== 'object') continue;
      // 只有能写这个实体的角色才会打开它的表单。读者看不到下拉。
      const canCreate = rules.roleEntityGrant(definition, entity, 'create');
      const canUpdate = rules.roleEntityGrant(definition, entity, 'update');
      if (!canCreate && !canUpdate) continue;

      const bound = actorBoundFields(definition, entity);
      const fields = fieldsOf.get(entity) ?? [];

      for (const field of fields) {
        if (field?.logicalType !== 'relation') continue;
        const target = field.relation;
        if (!target || !subjectEntities.has(target)) continue;
        if (bound.has(field.name) || assigned.has(`${entity}.${field.name}`)) continue;
        const counted = othersByTarget.get(target);
        if (!counted || counted.others > 0) continue;

        const needs = (transitionNeeds.get(`${entity} ${field.name}`) ?? []).filter(
          need => need.roles === null || need.roles.includes(policy.id),
        );
        findings.push({
          role: policy.id,
          entity,
          field: field.name,
          target,
          readable: counted.readable,
          total: counted.total,
          // 服务端点名要它、这个角色又填不出别人 ⇒ 这一步不可完成。
          blocking: needs.length > 0,
          ...(needs.length > 0
            ? { transitions: needs.map(need => `${need.from ?? '*'}->${need.to ?? '*'}`) }
            : {}),
          ...(field.required === true ? { requiredField: true } : {}),
        });
      }
    }
  }
  return findings;
}

/**
 * 门本体。
 *
 * `rowVisibility` 报不出测量时(没有计划、播种器抛错、种子为空、求值器没导出)这道门同样
 * 报不出 —— 降成 warn 并说清为什么,不自己编一个「通过」。这跟 `row-visibility` 自己对
 * `unmeasurable` 的处理是同一条:量不了要说量不了。
 */
export async function assignmentReachabilityGate(appRoot) {
  const measurement = await rowVisibility(appRoot);
  if (measurement.status !== 'ok' || !measurement.world) {
    return {
      gate: 'assignment-reachability',
      status: 'warn',
      detail: `无法核对指派下拉里有没有别人:${measurement.why ?? 'row-visibility 没有透出测量世界'}`,
    };
  }

  const findings = unassignable(measurement.world);
  const blocking = findings.filter(item => item.blocking);
  if (blocking.length > 0) {
    return {
      gate: 'assignment-reachability',
      status: 'fail',
      detail: `${blocking.length} 个角色在必须交接的关系字段上只能指到自己 —— `
        + '服务端把这个字段列为流转必填,UI 的候选集里没有别人,这一步填不出合法值',
      problems: blocking.map(item =>
        `${item.role} 写 ${item.entity}.${item.field}:目标 ${item.target} 读得到 `
        + `${item.readable}/${item.total} 行,无一是别人;`
        + `${item.transitions.join('、')} 把它列为必填`),
    };
  }

  const soft = findings.filter(item => !item.blocking);
  if (soft.length > 0) {
    return {
      gate: 'assignment-reachability',
      status: 'warn',
      detail: `${soft.length} 个角色在指向人的关系字段上只能指到自己 —— `
        + '没有流转把它列为必填,所以只报不拦;产品若本来就只让人给自己建记录,这是对的',
      problems: soft.map(item =>
        `${item.role} 写 ${item.entity}.${item.field}:目标 ${item.target} 读得到 `
        + `${item.readable}/${item.total} 行,无一是别人`),
    };
  }

  // `pass`,不是 `ok`。合法状态词由 forge 的 `machine-evidence.mjs` 的 `completeRows` 定死:
  // `pass|fail|blocked|warn|skip|report`。这道门原来在成功分支返回 `'ok'`,于是
  // `validObservation` 对**每一个**产物都判假,`judge --business` 一律答 `unscored` ——
  // 而 `verify` 自己是绿的,三条失败分支用的也都是合法词,所以没有任何一处会说话。
  return {
    gate: 'assignment-reachability',
    status: 'pass',
    detail: '指向人的关系字段,每个能写它的角色都够得到别人',
  };
}
