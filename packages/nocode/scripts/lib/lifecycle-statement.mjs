// 请求里两种「说的是契约本身」的句子,和契约怎么回答它们。
//
// 一份 HR 交付的判据账上剩了 12 条 needs-ai,`judge --business` 因此 disqualified,而逐条读下来
// 没有一条是页面上看得见的缺陷:
//
//   「3｜招聘｜职位管理（草稿→审批→招聘中→暂停→关闭）｜职位与 HC 管理」
//   「**JobOffer**：Draft → Pending Approval → Approved → Released → Accepted / Declined」
//   「HR User（HR 专员）｜职位/候选人/投递/面试/Offer 创建编辑；不可审批 Offer」
//   「HR Manager｜全部 HR 数据读写；Offer / 职位 / 请假审批」
//
// 前两句是**状态机**,契约里 `JobOpening.status` / `JobOffer.status` 逐字声明着这些状态和它们
// 之间的边;后两句是**角色表的一行**,契约里 `roles.hr-user` 逐字声明着它能做什么。它们全被
// `familyOf` 的 `审批` 一词路由进 `invariant` 族,那一族要的是一个 `business-rules.ts` 钩子外加
// 两张运行时回执 —— 对一条契约自己就能回答的句子,那是永远给不出的证据。
//
// 这里只做解析,不下判决:`semantic-proof.mjs` 用它证明,`derive-precheck.mjs` 用它在 payload
// 还能改的时候拦下「请求说不可审批、payload 却授了审批」这一类矛盾。两端读同一份解析,
// 所以不会一边说矛盾、一边说已证明。
//
// 标定(temp/justice 的 101 份请求,12,566 句):状态链 118 句,角色行 341 句;见
// `tests/lifecycle-statement.test.mjs` 里那几条从语料里抄出来的边界句。

const ARROW = /\s*(?:→|->|=>|⇒|➜|⟶)\s*/u;
const BOLD = /\*\*|__/gu;
// 一段链的头尾常常挂着上下文:「职位管理（草稿→…」的第一段是「职位管理（草稿」,
// 「…→关闭）｜职位与 HC 管理」的末段是「关闭）｜职位与 HC 管理」。头段取最后一个分隔符之后,
// 末段取第一个分隔符之前。
const HEAD_DELIMITER = /[（(【\[：:、，,｜|;；。\s]/u;
const TAIL_DELIMITER = /[（(）)【】\[\]，,｜|;；。！!？?\n]/u;
const NODE_MAX = 16;
const MIN_NODES = 3;
// 「Accepted / Declined」「已批准 / 已拒绝」:链尾的分叉是两个终态,不是一个带斜杠的名字。
const ALTERNATIVE = /\s*(?:\/|／|或|\|)\s*/u;
// 路径、模型回退链、部署拓扑也用箭头。状态名不含点号、斜杠开头或大段英文短语。
const NOT_A_STATE = /[.\\/<>=]|^\d+$|\bhttps?:|\bnode\b|\bnpm\b/iu;

function cleanNode(part) {
  return String(part ?? '').replace(BOLD, '').replace(/[`'"“”‘’]/gu, '').trim();
}

/**
 * 请求里的一条状态链:`A → B → C` 里的节点,按出现顺序,末段的 `X / Y` 分叉拆成两个节点。
 * 找不到三段以上的链答 `null`。
 *
 * @param {string} text
 * @returns {{ nodes: string[], raw: string } | null}
 */
export function stateChain(text) {
  const value = String(text ?? '').replace(BOLD, '');
  let best = null;
  for (const line of value.split('\n')) {
    const parts = line.split(ARROW);
    if (parts.length < MIN_NODES) continue;
    const nodes = [];
    parts.forEach((part, position) => {
      let node = cleanNode(part);
      if (position === 0) {
        const pieces = node.split(HEAD_DELIMITER);
        node = pieces[pieces.length - 1];
      }
      if (position === parts.length - 1) {
        node = node.split(TAIL_DELIMITER)[0];
      }
      const alternatives = position === parts.length - 1 ? node.split(ALTERNATIVE) : [node];
      for (const alternative of alternatives) {
        const trimmed = cleanNode(alternative);
        if (!trimmed || trimmed.length > NODE_MAX || NOT_A_STATE.test(trimmed)) continue;
        nodes.push(trimmed);
      }
    });
    // 分叉只在末段拆,所以节点数 ≥ 段数 才说明每一段都是一个像状态的东西。
    if (nodes.length < MIN_NODES || nodes.length < parts.length) continue;
    if (!best || nodes.length > best.nodes.length) best = { nodes, raw: line.trim() };
  }
  return best;
}

function optionValue(option) {
  return String(option && typeof option === 'object' ? option.value ?? option.label ?? '' : option ?? '').trim();
}

function optionLabel(option) {
  return String(option && typeof option === 'object' ? option.label ?? option.value ?? '' : option ?? '').trim();
}

const HAN = /\p{Script=Han}/u;

// 「审批」对「审批中」、「关闭」对「已关闭」、「Pending Approval」对「pending_approval」:
// 状态名在请求和契约里常差一个时态词或一个拼写形式。互相包含(≥2 字)就算同一个状态;
// 拉丁文按去掉空格、下划线、连字符后的小写比。
export function stateNamesMatch(node, option) {
  const a = String(node ?? '').trim();
  const b = String(option ?? '').trim();
  if (!a || !b) return false;
  if (a === b) return true;
  const fold = value => value.toLowerCase().replace(/[\s_\-]/gu, '');
  if (fold(a) === fold(b)) return true;
  if (HAN.test(a) && HAN.test(b)) {
    const short = a.length <= b.length ? a : b;
    const long = a.length <= b.length ? b : a;
    return short.length >= 2 && long.includes(short);
  }
  return false;
}

function statusFields(entity) {
  return (entity?.fields ?? []).filter(field => Array.isArray(field?.options) && field.options.length > 0
    && (Array.isArray(field?.transitions) || /^(?:status|select|enum)$/iu.test(String(field?.type ?? ''))));
}

/**
 * 一条状态链是不是这个实体声明的生命周期。
 *
 * 两种认法,都要求实体真有一个带 `options` 的状态列:
 * - 节点与选项**逐个对得上**(至少一半,且选项数不少于节点数减一 —— 请求常把「审批」写成一个
 *   节点而契约拆成「审批中/已批准」两个);
 * - 节点全是拉丁文而契约用中文写选项时,对不上字面,按**规模**认:选项数不少于节点数,且
 *   声明了不少于节点数减二条边。一条六态链对着一个六态、五边的状态机,说的是同一件事。
 *
 * @returns {{ field: string, matched: number, options: string[], transitions: number } | null}
 */
export function lifecycleMatch(nodes, entity, { named = false } = {}) {
  if (!Array.isArray(nodes) || nodes.length < MIN_NODES) return null;
  let best = null;
  for (const field of statusFields(entity)) {
    const options = field.options.map(optionValue).filter(Boolean);
    const labels = field.options.map(optionLabel).filter(Boolean);
    const transitions = Array.isArray(field.transitions) ? field.transitions.length : 0;
    const matched = nodes.filter(node => options.some(option => stateNamesMatch(node, option))
      || labels.some(label => stateNamesMatch(node, label))).length;
    const literal = matched >= Math.ceil(nodes.length / 2) && options.length >= nodes.length - 1;
    const latin = nodes.every(node => !HAN.test(node));
    // 按规模认只对**句子点了名**的实体开放:一条拉丁文动作链对着随便哪个六态状态机都"像"。
    const bySize = named && latin && options.length >= nodes.length && transitions >= Math.max(1, nodes.length - 2);
    if (!literal && !bySize) continue;
    const candidate = { field: field.name, matched, options, transitions, by: literal ? 'names' : 'size' };
    if (!best || candidate.matched > best.matched) best = candidate;
  }
  return best;
}

/**
 * 契约实体名(`JobOffer`、`LeaveRequest`)在句子里逐字出现的那些 —— PascalCase 的整词。
 * 一个叫 `Order` 的实体不会被 `Reorder` 或 `Ordering` 点名。
 */
export function entitiesNamedLiterally(text, entityNames) {
  const value = String(text ?? '');
  const named = [];
  for (const name of entityNames ?? []) {
    const literal = String(name ?? '');
    if (!/^[A-Z][A-Za-z0-9]{2,}$/u.test(literal)) continue;
    const pattern = new RegExp(`(?<![A-Za-z0-9])${literal}(?![A-Za-z0-9])`, 'u');
    if (pattern.test(value)) named.push(literal);
  }
  return named;
}

function foldName(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9\p{Script=Han}]/gu, '');
}

// 角色表的一行:「HR User（HR 专员）｜职位/候选人/…；不可审批 Offer」「Interviewer | 仅可读被分配的面试」。
// 头段在第一个竖线、冒号或表格分隔符之前;它得叫出契约里的一个角色 —— id、label,或括号里的
// 别名。`HR Manager` 折成 `hrmanager` 对 `hr-manager`;`HR 专员` 对 label `HR专员`。
const ROLE_ROW_SPLIT = /\s*(?:｜|\||：|:|——|—|-{2,})\s*/u;

/**
 * @param {string} text
 * @param {Map<string, object> | Record<string, object>} roles id → 定义(含 `label`)
 * @returns {{ roleId: string, head: string, rest: string } | null}
 */
export function roleStatement(text, roles) {
  const value = String(text ?? '').replace(BOLD, '').replace(/^\s*[|｜]\s*/u, '').trim();
  const entries = roles instanceof Map ? [...roles.entries()] : Object.entries(roles ?? {});
  if (entries.length === 0 || !value) return null;
  const [head, ...restParts] = value.split(ROLE_ROW_SPLIT);
  const rest = restParts.join('；').trim();
  // 一行只有头没有身,不是一条陈述。
  if (!rest || head.length > 40) return null;
  const aliases = [head, ...(head.match(/[（(]([^）)]+)[）)]/u) ? [head.match(/[（(]([^）)]+)[）)]/u)[1]] : []),
    head.replace(/[（(][^）)]*[）)]/u, '')].map(foldName).filter(Boolean);
  for (const [id, definition] of entries) {
    if (['accessPolicy', 'defaultRole', 'roles'].includes(id)) continue;
    const names = [id, definition?.label, definition?.name, definition?.id].map(foldName).filter(name => name.length >= 2);
    if (aliases.some(alias => names.some(name => alias === name || (alias.length >= 3 && alias.includes(name) && name.length >= 3)))) {
      return { roleId: String(id), head: head.trim(), rest };
    }
  }
  return null;
}

const DENIAL = /(?:不可|不能|不得|无法|禁止|无权|不允许|仅可读|仅能查看|仅能读|只读|仅(?:限)?本人|仅(?:能|可)?(?:查看|看|读)(?:自己|本人)|本人的|自己的|cannot|may not|must not|not allowed to|read[- ]only|own)/iu;
const DENIAL_CLAUSE = /(?:不可|不能|不得|无法|禁止|无权|不允许)([^，,；;。\n]+)|(?:cannot|may not|must not|not allowed to)\s+([^,;.\n]+)/giu;
// 「仅可读被分配的面试」「只读」:这个角色在宾语上只有 read,没有写动词。
const READ_ONLY_CLAUSE = /(?:仅可读|仅能查看|仅能读|只读|只可查看|仅可查看)([^，,；;。\n]*)|read[- ]only\s+(?:access\s+to\s+)?([^,;.\n]+)/giu;
// 「仅本人请假单的创建与查看」「只能看到自己的请假单」:宾语上的 read 按行收窄到本人。
const OWN_ONLY_CLAUSE = /(?:仅(?:限)?本人|仅(?:能|可)?(?:查看|看|读)(?:自己|本人)(?:的)?|只(?:能|可)?(?:查看|看到|看|读)(?:自己|本人)(?:的)?|本人的|自己的)([^，,；;。\n]*)|(?:only|just)\s+(?:their|his|her|its|my)\s+own\s+([^,;.\n]+)/giu;
const VERB_OF = [
  ['approve', /审批|批准|核准|通过|approv/iu],
  ['delete', /删除|移除|delete|remove/iu],
  ['update', /编辑|修改|更新|变更|edit|update|modify/iu],
  ['create', /创建|新建|新增|添加|create|add/iu],
  ['read', /查看|读取|浏览|访问|view|read|see/iu],
];
// 宾语里常带着「的创建与查看」「与关联投递」这类尾巴;对实体时只要名词。
const OBJECT_NOISE = /(?:的)?(?:创建|新建|查看|读取|编辑|修改|删除|提交|与|和|及|或|、|等|所有|全部|相关|记录|信息|数据)+$/u;

function objectNoun(text) {
  return String(text ?? '').replace(/[的与和及或、]/gu, ' ').replace(OBJECT_NOISE, '').trim().split(/\s+/u)[0] ?? '';
}

/**
 * 角色行里限制这个角色的子句,拆成动词与宾语:
 * - 「不可审批 Offer」→ `{verb:'approve', object:'Offer'}`
 * - 「仅可读被分配的面试」→ `{verb:'read-only', object:'面试'}`(没有写动词)
 * - 「仅本人请假单的创建与查看」→ `{verb:'own-only', object:'请假单'}`(read 按行收窄)
 * 宾语留原文,由 `resolveEntity` 对到契约实体。
 */
export function denialClauses(rest) {
  const clauses = [];
  const value = String(rest ?? '');
  if (!DENIAL.test(value)) return clauses;
  for (const match of value.matchAll(DENIAL_CLAUSE)) {
    const clause = (match[1] ?? match[2] ?? '').trim();
    if (!clause) continue;
    const verb = VERB_OF.find(([, pattern]) => pattern.test(clause))?.[0] ?? null;
    if (!verb) continue;
    const object = objectNoun(clause.replace(VERB_OF.find(([name]) => name === verb)[1], ' '));
    clauses.push({ verb, object, clause });
  }
  for (const match of value.matchAll(READ_ONLY_CLAUSE)) {
    const object = objectNoun((match[1] ?? match[2] ?? '').replace(/^被分配的|^assigned\s+/u, ''));
    if (object) clauses.push({ verb: 'read-only', object, clause: match[0].trim() });
  }
  for (const match of value.matchAll(OWN_ONLY_CLAUSE)) {
    const object = objectNoun(match[1] ?? match[2] ?? '');
    if (object) clauses.push({ verb: 'own-only', object, clause: match[0].trim() });
  }
  return clauses;
}

/**
 * 「Offer」「请假单」「职位」对到契约里的哪个实体:名字或标签相等,或互相包含(≥2 字)。
 * 答不出就 `null` —— 判据宁可不判,不猜。
 */
export function resolveEntity(noun, entities) {
  const value = String(noun ?? '').trim();
  if (!value) return null;
  const list = entities instanceof Map ? [...entities.values()] : Array.isArray(entities) ? entities : [];
  const candidates = list.filter(entity => entity?.name);
  const folded = foldName(value);
  const exact = candidates.find(entity => [entity.name, entity.label].map(foldName).includes(folded));
  if (exact) return exact;
  const sharesHead = (a, b) => a.length >= 2 && b.length >= 2 && HAN.test(a[0]) && a.slice(0, 2) === b.slice(0, 2);
  let contained = candidates.filter(entity => [entity.name, entity.label].map(foldName)
    .some(name => name.length >= 2 && folded.length >= 2 && (folded.includes(name) || name.includes(folded))));
  // 「请假单」既不含「请假申请」也不被它含,但两个词说的是同一件事:中文名词的头两个字是它的
  // 类。整词对不上时按词头对,再由下面的打平规则挑出那张单。
  if (contained.length === 0) {
    contained = candidates.filter(entity => [entity.name, entity.label].map(foldName)
      .some(name => sharesHead(folded, name)));
  }
  // 一个宾语只能指一个实体;两个都像的话(「请假」对 LeaveType 和 LeaveRequest)取名字更长的
  // 重叠 —— 「请假单」对「请假申请」比对「请假类型」近。
  if (contained.length === 1) return contained[0];
  if (contained.length > 1) {
    const scored = contained.map(entity => {
      const label = foldName(entity.label ?? entity.name);
      let overlap = 0;
      for (const ch of folded) if (label.includes(ch)) overlap += 1;
      return { entity, overlap };
    }).sort((a, b) => b.overlap - a.overlap);
    if (scored[0].overlap > scored[1].overlap) return scored[0].entity;
    // 「请假单」对「请假申请」和「请假类型」打平:一张**单**不是一本字典。
    const documents = scored.filter(row => !/(?:类型|类别|分类|种类|字典|type|category)$/iu
      .test(String(row.entity.label ?? row.entity.name)));
    return documents.length === 1 ? documents[0].entity : null;
  }
  return null;
}

const APPROVED_STATE = /批准|审批通过|已审|通过|核准|approved|accept/iu;
const APPROVE_EDGE = /批准|审批|核准|approv/iu;
// 「提交审批」把记录送**进**审批,不是审批它:通向待审态的边不算审批边。
const PENDING_STATE = /审批中|待审|待批|pending|submitted|提交|送审|申请中/iu;
function isApprovalEdge(edge) {
  const to = optionValue(edge?.to);
  const label = String(edge?.label ?? '');
  if (PENDING_STATE.test(to)) return false;
  return APPROVED_STATE.test(to) || APPROVE_EDGE.test(label);
}

/**
 * 角色声明了 `subject`,且这个实体有关系列指向主体实体时,编译器会把该实体上的 `read: true`
 * 收窄到本人;答那条关系列的名字,不收窄答 `null`。
 */
export function subjectNarrows(entity, definition) {
  const subjectEntity = definition?.subject?.entity;
  if (!subjectEntity || definition?.subject?.bindRelations === false) return null;
  const via = (entity?.fields ?? []).find(field => /^relation$/iu.test(String(field?.type ?? field?.logicalType ?? ''))
    && String(field?.relationEntity ?? field?.relation ?? '') === String(subjectEntity));
  return via?.name ?? null;
}

function roleGrant(definition, entityName) {
  const grants = definition?.entities ?? definition?.permissions ?? definition?.grants ?? {};
  if (Array.isArray(grants)) return grants.find(entry => (entry?.entity ?? entry?.name) === entityName) ?? null;
  return grants?.[entityName] ?? null;
}

function unrestricted(definition) {
  return definition?.access === '*' || definition?.access === true;
}

/**
 * 契约有没有把这条否定子句兑现:角色在这个实体上**做不到**那个动词。
 *
 * 审批类看边:实体状态列上通向「已批准/审批通过」一类状态、或标签里带「批准/审批」的每一条
 * `transitions`,只要有一条这个角色走得通(边不限 `allowedRoles` 或列了它,且角色对该实体的
 * `transitions` 授权为 true / 含这条边的标签),就没兑现。CRUD 类看授权本身。
 *
 * @returns {{ honored: boolean, why: string, edges?: string[] }}
 */
export function denialHonored({ verb, entity, roleId, definition }) {
  const grant = roleGrant(definition, entity?.name);
  if (unrestricted(definition)) {
    return { honored: false, why: `${roleId} 是 access:"*",在 ${entity?.name} 上什么都做得到` };
  }
  if (verb === 'approve') {
    const edges = [];
    for (const field of statusFields(entity)) {
      for (const edge of field.transitions ?? []) {
        if (!isApprovalEdge(edge)) continue;
        const to = optionValue(edge?.to);
        const label = String(edge?.label ?? '');
        const allowedRoles = Array.isArray(edge?.allowedRoles) ? edge.allowedRoles.map(String) : null;
        const edgeAdmits = !allowedRoles || allowedRoles.length === 0 || allowedRoles.includes(roleId);
        const granted = grant?.transitions === true
          || (Array.isArray(grant?.transitions) && grant.transitions.map(String).includes(label))
          // `allowedRoles` 列了它就是授了:编译器把边上的角色折进角色授权,两处写法等价。
          || (Array.isArray(allowedRoles) && allowedRoles.includes(roleId));
        if (edgeAdmits && granted) edges.push(`${field.name}: ${optionValue(edge?.from)} → ${to}${label ? `（${label}）` : ''}`);
      }
    }
    return edges.length > 0
      ? { honored: false, why: `${roleId} 走得通 ${entity?.name} 的审批边`, edges }
      : { honored: true, why: `${entity?.name} 的审批边都把 ${roleId} 排除在外` };
  }
  if (verb === 'read-only') {
    const writes = ['create', 'update', 'delete'].filter(name => grant?.[name] === true
      || (typeof grant?.[name] === 'string' && grant[name].trim() !== ''));
    return writes.length > 0
      ? { honored: false, why: `${roleId} 在 ${entity?.name} 上持有 ${writes.join('/')},不是只读` }
      : { honored: true, why: `${roleId} 在 ${entity?.name} 上只有 read` };
  }
  if (verb === 'own-only') {
    const read = grant?.read;
    const narrowed = (typeof read === 'string' && read.trim() !== '')
      || ['own', 'owner', 'self', 'subject', 'tenant'].includes(String(grant?.scope ?? ''));
    // payload 阶段的 `read: true` 还没编译:角色声明了 `subject`,而这张表有关系指向主体实体,
    // 编译器会把它改写成 `record.<关系> == user.subjectId`(`NOCODE_SUBJECT_READ_NARROWED`
    // 说的就是这一步)。这里得和它读同一条规则,否则 lint 一边说「会替你收窄」一边说「越权」。
    const via = subjectNarrows(entity, definition);
    if (read === true && !narrowed && via) {
      return { honored: true, why: `${roleId} 在 ${entity?.name} 上的 read 由 subject 按 ${via} 收窄到本人` };
    }
    if (read === true && !narrowed) {
      return { honored: false, why: `${roleId} 在 ${entity?.name} 上的 read 是 true —— 每一行都读得到,不止本人的` };
    }
    return narrowed
      ? { honored: true, why: `${roleId} 在 ${entity?.name} 上的 read 按行收窄（${typeof read === 'string' ? read : `scope: ${grant.scope}`}）` }
      : { honored: true, why: `${roleId} 在 ${entity?.name} 上没有无限定的 read` };
  }
  const value = grant?.[verb];
  const granted = value === true || (typeof value === 'string' && value.trim() !== '');
  return granted
    ? { honored: false, why: `${roleId} 在 ${entity?.name} 上持有 ${verb}${typeof value === 'string' ? `（${value}）` : ''}` }
    : { honored: true, why: `${roleId} 在 ${entity?.name} 上没有 ${verb}` };
}

/**
 * 一整行角色陈述对着契约:每条否定子句是否兑现。宾语对不到实体的子句不计(答不上不是矛盾)。
 *
 * @param {{ roleId: string, rest: string }} statement `roleStatement` 的返回
 * @param {Map<string, object>} entities name → 实体
 * @param {object} definition 角色定义
 * @returns {{ checked: Array<{clause: string, verb: string, entity: string, honored: boolean, why: string, edges?: string[]}>,
 *   contradicted: Array<object>, unresolved: string[] }}
 */
export function roleDenialsAgainstContract(statement, entities, definition) {
  const checked = [];
  const unresolved = [];
  for (const clause of denialClauses(statement?.rest)) {
    const entity = resolveEntity(clause.object, entities);
    if (!entity) { unresolved.push(clause.clause); continue; }
    const verdict = denialHonored({ verb: clause.verb, entity, roleId: statement.roleId, definition });
    checked.push({ clause: clause.clause, verb: clause.verb, entity: entity.name, ...verdict });
  }
  return { checked, contradicted: checked.filter(row => !row.honored), unresolved };
}

// 「审批角色 HR Manager / 直线经理」「审批：HR Manager」—— 一条状态链旁边点名谁能审批。
const APPROVER_CLAIM = /(?:审批(?:角色|人|者|方)|approvers?(?:\s+roles?)?)\s*[:：为是]?\s*([^，,；;。()（）\n→]{2,40})/iu;

/**
 * 状态链旁边点名的审批角色,对到契约角色 id;对不上的名字留在 `unmatched` 里。
 */
export function approverClaim(text, roles) {
  const match = APPROVER_CLAIM.exec(String(text ?? '').replace(BOLD, ''));
  if (!match) return null;
  const names = match[1].split(/\s*(?:\/|／|、|或|,|，|and|\|)\s*/u).map(name => name.trim()).filter(Boolean);
  const entries = roles instanceof Map ? [...roles.entries()] : Object.entries(roles ?? {});
  const matched = [];
  const unmatched = [];
  for (const name of names) {
    const folded = foldName(name);
    const hit = entries.find(([id, definition]) => [id, definition?.label, definition?.name]
      .map(foldName).some(candidate => candidate.length >= 2 && (candidate === folded
        || (folded.length >= 3 && candidate.length >= 3 && (folded.includes(candidate) || candidate.includes(folded))))));
    if (hit) matched.push(String(hit[0]));
    else unmatched.push(name);
  }
  return { names, matched, unmatched };
}

/**
 * 实体的审批边(通向已批准态、或标签带批准/审批)各自向谁开放。`null` = 不限角色。
 */
export function approvalEdges(entity) {
  const edges = [];
  for (const field of statusFields(entity)) {
    for (const edge of field.transitions ?? []) {
      if (!isApprovalEdge(edge)) continue;
      const to = optionValue(edge?.to);
      const label = String(edge?.label ?? '');
      edges.push({
        field: field.name,
        from: optionValue(edge?.from),
        to,
        label,
        allowedRoles: Array.isArray(edge?.allowedRoles) && edge.allowedRoles.length > 0
          ? edge.allowedRoles.map(String) : null,
      });
    }
  }
  return edges;
}

// 范围表的一行:「11｜人事｜请假类型、请假申请（员工自助 + 经理审批）｜考勤（简化）」。
// 第三格是功能清单,括号外按顿号切出来的名词就是它点名的实体。这种行本是 completeness 一族
// (「这些东西在不在」),只因格子里有「审批」二字被路由进 invariant。
// 模块格短而且不是一个问句:pt-comex 那份请求的「待决策项」表(「后续是否建设客户门户？｜一期已确认
// 不登录」)第一格是问题,不是模块。
const SCOPE_ROW = /^\s*[|｜]?\s*(?:[A-Z]{1,3}-?)?\d{1,3}\s*[|｜]\s*([^|｜？?]{1,8})\s*[|｜]\s*([^|｜]+?)\s*(?:[|｜]|$)/u;

/**
 * @returns {{ module: string, feature: string, nouns: string[] } | null}
 */
export function scopeRow(text) {
  const match = SCOPE_ROW.exec(String(text ?? '').replace(BOLD, ''));
  if (!match) return null;
  const feature = match[2].trim();
  const outside = feature.replace(/[（(][^）)]*[）)]/gu, ' ');
  const nouns = outside.split(/[、,，;；/／+]|\s{2,}/u).map(part => part.trim())
    .map(part => part.replace(/(?:管理|台账|模块|功能|维护|配置|记录)$/u, '') || part)
    .filter(part => part.length >= 2 && part.length <= 16);
  return { module: match[1].trim(), feature, nouns };
}
