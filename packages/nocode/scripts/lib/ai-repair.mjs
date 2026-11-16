const MAX_CONTRACT_BYTES = 16 * 1024;
const RESPONSE_KEYS = new Set(['requestIds', 'contractPatch', 'hook', 'cases']);
// `rules` **不在**这一组,而它曾经在。
//
// 这条补丁走的是 `forge extend`(`semantic-repair.mjs` 把 contractPatch 直接交给它),
// 而 `extend-contract.mjs` 对 `rules` 明确报错:「extend has no code path for `rules`:
// the patch would compile, report ok, and add nothing」。于是 schema 邀请 AI 写一个键,
// 落地那一侧必然拒绝它 —— **那一轮 AI 就这么花掉了**,而两轮是硬上限。
//
// 静默丢失早先已经被改成报错;这里补的是另一半:**不要承诺一个落不了地的键**。
// 规则要改契约,正确的路是 `redomain` 重述整个域(derive 有 rules 的编译路径),
// 那不是一轮定向修复能做的事。契约表达不了的规则写进生成应用的 `business-rules.ts`,
// 那条路是 `hook`,已经在这个 schema 里。
const PATCH_KEYS = new Set(['entities', 'views', 'actions', 'workflows', 'queries']);

export const REPAIR_RESPONSE_SCHEMA = Object.freeze({
  requestIds: ['requirement-id'],
  contractPatch: {
    entities: 'related entity amendments only',
    views: 'related view amendments only — a view already in the contract takes `{ id, actions }` '
      + 'and nothing else (extend refuses other keys on it); only a new view carries its full declaration',
    actions: 'related executable actions only',
    workflows: 'related workflows only',
  },
  // 规则不在 `contractPatch` 里:`extend` 没有 `rules` 的代码路径,交上来必被拒。
  // 契约层面的规则改动要 `redomain` 重述整个域;这一轮能做的是 `hook`。
  rulesGoWhere: 'declarative rules cannot be patched here — restate the domain with `redomain`, '
    + 'or express the rule as a `hook` below when the contract cannot state it',
  // 提前说,而不是等校验拒绝:一族键少改一处,这一轮就是负的。
  actionsNeedAView: 'every action in `actions` must be drawn somewhere: a `run_workflow` '
    + 'command on an entity is drawn on the record command bar of every record-drawing view '
    + 'over that entity already, so it needs no `views[].actions` entry; a CRUD-typed action '
    + 'needs a view over its entity declaring that verb. An action nothing draws raises '
    + '`needs-ai` instead of lowering it, and the round is spent.',
  hook: {
    target: 'beforeCreate | afterCreate | beforeUpdate | beforeTransition | afterTransition',
    source: 'code',
    when: 'only when EVERY requirement in requestIds carries `requiresHook: true`; a row the '
      + 'contract can already state is repaired by contractPatch alone, and offering a hook '
      + 'for one of those is refused',
    cases: 'a hook needs both a refusal and a success case in `cases` below',
  },
  cases: [{ kind: 'refusal | success', requestId: 'requirement-id' }],
});

function relatedIds(requirements) {
  const byKind = { entity: new Set(), view: new Set(), action: new Set(), role: new Set(), field: new Set() };
  for (const key of requirements.flatMap(row => row.contractKeys ?? [])) {
    const [kind, value = ''] = String(key).split(':', 2);
    byKind[kind]?.add(value);
    if (kind === 'field') byKind.entity.add(value.split('.', 1)[0]);
  }
  return byKind;
}

function rolesMap(roles) {
  return roles?.roles ?? roles ?? {};
}

function roleTouches(role, entities) {
  const grants = role?.entities ?? role?.permissions ?? role?.grants ?? {};
  if (Array.isArray(grants)) return grants.some(row => entities.has(row?.entity ?? row?.name));
  return Object.keys(grants).some(entity => entities.has(entity));
}

function relatedContract(definition, related) {
  const app = definition?.app ?? definition ?? {};
  const entities = (app.entities ?? []).filter(row => related.entity.has(row?.name));
  const entityNames = new Set(entities.map(row => row.name));
  const actions = (app.actions ?? []).filter(row => related.action.has(row?.id ?? row?.name)
    || entityNames.has(row?.entity));
  const views = (app.views ?? []).filter(row => related.view.has(row?.id)
    || entityNames.has(row?.entity)
    || (row?.entities ?? []).some(entity => entityNames.has(entity)));
  const workflows = (app.workflows ?? []).filter(row => {
    const entity = row?.entity ?? row?.trigger?.entity;
    const action = row?.action ?? row?.trigger?.actionId;
    return entityNames.has(entity) || related.action.has(action);
  });
  const relatedActions = new Set(actions.map(row => row?.id ?? row?.name).filter(Boolean));
  const keepRelated = value => {
    if (Array.isArray(value)) return value.map(keepRelated).filter(row => row !== undefined);
    if (!value || typeof value !== 'object') return undefined;
    const entity = value.entity ?? value.trigger?.entity;
    const action = value.action ?? value.actionId ?? value.trigger?.actionId;
    if (entity || action || value.effect || value.type) {
      return (entity && entityNames.has(entity)) || (action && relatedActions.has(action))
        ? value : undefined;
    }
    const entries = Object.entries(value)
      .map(([key, row]) => [key, keepRelated(row)])
      .filter(([, row]) => row !== undefined
        && (!Array.isArray(row) || row.length > 0)
        && (Array.isArray(row) || Object.keys(row).length > 0));
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  };
  const rules = keepRelated(app.rules ?? {}) ?? {};
  const queries = (app.queries ?? []).filter(row => entityNames.has(row?.source ?? row?.entity));
  const roles = Object.fromEntries(Object.entries(rolesMap(app.roles))
    .filter(([, role]) => roleTouches(role, entityNames)));
  return { entities, views, actions, workflows, queries, rules, roles };
}

function compactContract(contract) {
  if (Buffer.byteLength(JSON.stringify(contract)) <= MAX_CONTRACT_BYTES) return contract;
  // Labels and visual prose are not part of the semantic repair boundary. Retain names,
  // types, relations, actions, rules, and grants before considering any truncation.
  const compact = {
    ...contract,
    entities: contract.entities.map(entity => ({
      name: entity.name,
      primaryField: entity.primaryField,
      stateField: entity.stateField,
      // `options` 与 `transitions` 跟着字段走,哪怕在压缩过的切片里。它们不是散文,是这一轮
      // 要改的那台机器本身:响应 schema 的中心是 `set_state`,而一条 `set_state` 合不合法,
      // 只由目标字段的 `transitions` 决定。上面那句「保留 names, types, relations, actions,
      // rules, and grants」漏了它们,于是 16 KiB 一超,状态机就在递给模型的那一刻整片消失。
      //
      // 实测(2026-09-07,49 实体 / 11 角色的智慧医养交付):切片必然触发压缩,packet 里
      // `Payment.status` 只剩 `{name,type,required}`。模型据此写了一条把记录推向「已入账」的
      // `confirm-payment`,而 `Payment.status` 当时一条 transition 都没声明。`repair` 答
      // `compiled`,紧随的 `verify` 由绿转红(`contract-defects`),`extend` 又拒绝改已有字段的
      // transitions —— 只剩 `redomain` 全量重建:app 移开、preview 被杀、fixtures 重放。
      // 那一轮的净收益是 needs-ai 13 进 13 出(`progressed: false`)。
      //
      // 代价是切片变大,压缩后可能仍越界而返回 null,于是这一轮少带几行、多 `deferred` 几条。
      // 这个交换是刻意的:多摊一轮 packet 比发一条到不了的命令便宜一个 `redomain`。
      fields: (entity.fields ?? []).map(field => ({
        name: field.name, type: field.type, relationEntity: field.relationEntity,
        required: field.required, sensitive: field.sensitive,
        ...(field.options ? { options: field.options } : {}),
        ...(field.transitions ? { transitions: field.transitions } : {}),
      })),
    })),
    views: contract.views.map(view => ({
      id: view.id, type: view.type ?? view.kind, entity: view.entity,
      entities: view.entities, actions: view.actions,
    })),
  };
  if (Buffer.byteLength(JSON.stringify(compact)) <= MAX_CONTRACT_BYTES) return compact;
  return null;
}

function minimalRequirement(row) {
  return {
    id: row.id,
    text: row.text,
    family: row.family,
    contractKeys: row.contractKeys ?? [],
    requiresHook: Boolean(row.requiresHook),
    reason: row.reason,
  };
}

// The 16 KiB ceiling is a context budget, and on a large product the whole unresolved set
// blows straight through it: a measured 38-entity run left 397 rows needing repair, whose
// related slice is every entity in the contract, and `compactContract` threw an uncaught
// error -- a bare stack trace on the one command that exists to get the delivery unstuck.
//
// Batch by entity instead of refusing. That is the axis the ceiling is actually about (the
// slice is entities and their fields), and it is also the axis the *answers* are about: one
// entity's missing projection closes every row that named a field on it. The rows left over
// are reported, not dropped, and the next `nocode repair <root>` returns the next batch.
function entityOf(row) {
  for (const key of row.contractKeys ?? []) {
    const [kind, value = ''] = String(key).split(':', 2);
    if (kind === 'entity') return value;
    if (kind === 'field') return value.split('.', 1)[0];
  }
  return '';
}

function batchWithinBudget(unresolved, definition) {
  const owed = new Map();
  for (const row of unresolved) {
    const key = entityOf(row);
    owed.set(key, (owed.get(key) ?? 0) + 1);
  }
  // Narrow rows first, then the entities owing the most. A row naming one entity costs the
  // slice almost nothing, so leading with those fits far more rows into the same 16 KiB
  // than leading with the broad `authorization` rows, whose keys reach half the contract.
  const ordered = [...unresolved].sort((a, b) => {
    const width = relatedIds([a]).entity.size - relatedIds([b]).entity.size;
    return width !== 0 ? width : (owed.get(entityOf(b)) ?? 0) - (owed.get(entityOf(a)) ?? 0);
  });
  let taken = [];
  let contract = null;
  for (const row of ordered) {
    const candidate = [...taken, row];
    const slice = compactContract(relatedContract(definition, relatedIds(candidate)));
    if (!slice) continue;   // this row widens the slice past the budget; a later, narrower one may still fit
    taken = candidate;
    contract = slice;
  }
  return { taken, contract };
}

/**
 * @param {string[]} statedRules 请求自己写下的业务规则(PRD「状态、规则、权限与异常」一章)。
 *   在这之前,这个 packet 装的是 `semantic-proof` 判出的 needs-ai 行 —— 那是从整篇 PRD
 *   抽出来的、含章节标题与实体清单噪声的句子。**作者明确写下的那一章从来没进过 packet**,
 *   于是模型在猜一件请求早就说清楚了的事。
 *
 *   实测:20 份 PRD 的第 6 章共 161 条,每题都有,平均 8.1 条;而 14 个生成产物里 9 个的
 *   `business-rules.ts` 与模板字节相同 —— 一条规则都没实现。这些条目里只有约 28% 能
 *   机械映射到契约结构(状态机/唯一/编号格式/终态锁定/权限/校验),剩下 72% 形状各异
 *   (颜色映射、货币因子、PIN 超时、权限分级),追正则追不上 —— 那正是这一轮 AI 该做的事。
 *
 *   不增加时间:同一轮 AI、同一个 packet,只是输入更准。体量也小 —— 每题约 320 字。
 */
const EVIDENCE_ONLY_REASON = /missing refusal or success evidence|not backed by an executable action outcome|lacks allow\/deny projection evidence/u;
export const evidenceOnlyReason = reason => EVIDENCE_ONLY_REASON.test(String(reason ?? ''));

export function buildAiRepairRequest(ledger, definition, attempts = 0, statedRules = []) {
  const unresolved = (ledger?.requirements ?? []).filter(row => row.state === 'needs-ai');
  if (attempts >= 2) {
    return { schemaVersion: 1, status: 'blocked', attempts,
      reason: 'semantic repair is limited to two AI rounds' };
  }
  // 有一族 needs-ai 行,这一轮**在结构上没有可用的答案形状**,而它们从前照样进 packet。
  //
  // 它们是 `semantic-proof` 的 `request prose has no contract mapping`:请求的非功能那一半
  // (交付形态、响应式、视觉风格、后台布局),没有任何契约键能表达,于是 `contractKeys` 为空。
  // 两条路都是关的,且都不是概率问题:
  //
  //   - contractPatch —— packet 的相关切片由这些行的契约键并集算出(`relatedIds`),空键贡献
  //     不了任何实体,于是 `validateAiRepairResponse` 的 `unrelated entity` 拒掉每一个补丁。
  //     只有这类行时,切片本身就是空的。
  //   - hook —— 这条路上 `requiresHook` 恒为假,而校验器明说「a hook offered for a requirement
  //     whose packet row says `requiresHook: false`」要被退回。
  //
  // 更坏的一种不是被拒:当它们和有键的行同处一个 packet 时,模型可以把它们的 id 写进
  // `requestIds`、补丁只动别人的实体 —— 校验器不会拦,于是一条谁也没碰的需求被标成已修。
  //
  // 所以它们不进 packet,单独报出来并指向它们**真正**的那条路:`nocode evidence` 绑一条跑过的
  // 收据(`semantic-proof` 的收据分支收它们)。这不放松任何判据 —— 它们仍然计入
  // `unresolvedTotal`,`judge --business` 仍然为它们判 disqualified。
  // 第二族：契约里**已经有**可执行的不变量 / 命令 / 授权声明，缺的只是运行时收据 ——
  // 「missing refusal or success evidence」「not backed by an executable action outcome」
  // 「lacks allow/deny projection evidence」。补丁改不出一张收据：实测（2026-09-07，HR 交付）
  // 一个 9 行的 packet 全是这三种理由，模型交了两轮补丁（第二轮还把命令 id 塞进
  // `views[].actions`），`progressed: false`、两轮烧光，needs-ai 15 进 15 出。它们和无键行
  // 走同一条路：不进 `requirements`，在 `receiptOnly` 里点名并指向 `nocode evidence`。
  const receiptOnly = unresolved.filter(row => row.receiptOnly === true || evidenceOnlyReason(row.reason));
  const answerable = unresolved.filter(row => !(row.receiptOnly === true || evidenceOnlyReason(row.reason)));
  const receiptOnlyBlock = receiptOnly.length === 0 ? {} : {
    receiptOnly: {
      rows: receiptOnly.map(row => ({ id: row.id, text: row.text, family: row.family })),
      why: 'these requirements either carry no contract key (no `contractPatch` can name them, '
        + 'and their `requiresHook` is false) or already have their executable half in the '
        + 'contract and lack only a runtime receipt (a refusal, a persisted success, an '
        + 'allow/deny projection). A contract patch produces neither; an AI round has no answer '
        + 'shape for them and is spent either way. They are left out of `requirements` for that '
        + 'reason, not because they are satisfied.',
      decide: 'Prove them the way the ledger already accepts: write one executable test in the '
        + 'generated app that observes the behaviour, then bind it with `nocode evidence <root> '
        + '--requirement <id> --test <file> --receipts <comma-list>`. Until then they keep '
        + 'counting against `unresolvedTotal` and `judge --business`.',
    },
  };
  if (answerable.length === 0) {
    // 没有可答的行 = 这一轮 AI 无事可做。仍然把 receipt-only 那一族原样交出去,否则
    // `status: ok` 会被读成「已经没问题了」,而 `judge --business` 下一秒还在判 disqualified。
    return { schemaVersion: 1, status: 'ok', attempts, requirements: [],
      unresolvedTotal: unresolved.length, ...receiptOnlyBlock };
  }
  const whole = compactContract(relatedContract(definition, relatedIds(answerable)));
  const { taken, contract } = whole
    ? { taken: answerable, contract: whole }
    : batchWithinBudget(answerable, definition);

  if (contract === null) {
    // One entity alone overflows the budget. Say which, rather than throwing a stack trace.
    const widest = entityOf(answerable[0]) || '<unnamed>';
    return { schemaVersion: 1, status: 'blocked', attempts,
      reason: `the related contract slice for \`${widest}\` alone exceeds 16 KiB`,
      unresolved: answerable.length,
      decide: 'Narrow the entity before repairing it: a contract slice this wide is a domain '
        + 'that declares more on one entity than a repair round can read. `nocode extend` the '
        + 'missing surface directly, or split the entity in the derive payload.' };
  }

  const deferred = answerable.length - taken.length;
  return {
    schemaVersion: 1,
    status: 'needs-ai',
    attempts,
    // What the round is measured against: a repair that lowers this made progress, however
    // many rows its own packet happened to carry.
    unresolvedTotal: unresolved.length,
    requirements: taken.map(minimalRequirement),
    contract,
    // 作者自己写下的规则,原样带上。它不是需求账本的替代品:账本说「哪一条还没有证据」,
    // 这一章说「作者认为这个产品有哪些规则」,两者都要在场才判断得了缺什么。
    ...(statedRules.length ? {
      statedRules: statedRules.slice(0, 40),
      // 认出类别的那些带着 `kinds`,那是「请映射到契约的这个位置」而不是「随便实现」。
      // 没有 `kinds` 的条目是要读懂才知道怎么落的 —— 那正是这一轮存在的理由。
      statedRulesNote: '`statedRules` 是请求「状态、规则、权限与异常」一章的原文。'
        + '带 `kinds` 的条目请优先落到契约的对应位置(`transitions`/`unique`/'
        + '`generatedOnCreate`/`terminalLock`/`roles`/`validation`/`workflow`)——'
        + '那些 `verify` 看得见;契约表达不了的才写进 `business-rules.ts`。',
    } : {}),
    responseSchema: REPAIR_RESPONSE_SCHEMA,
    forbidden: ['authority-widening', 'generated-page-edit', 'unrelated-entity'],
    ...receiptOnlyBlock,
    ...(deferred > 0 ? { batch: {
      inThisPacket: taken.length,
      deferred,
      why: `${answerable.length} rows need repair and their whole related contract is over `
        + 'the 16 KiB budget, so this packet carries the rows whose contract slice fits, '
        + 'narrowest first. Answer it, then run `nocode repair <root>` again for the next '
        + 'batch. Repairing one entity usually closes rows beyond the ones listed here, so '
        + '`deferred` is an upper bound rather than a queue length.',
    } } : {}),
  };
}

function responseError(message) {
  throw new Error(`AI_REPAIR_RESPONSE_INVALID: ${message}`);
}

export function validateAiRepairResponse(packet, response) {
  if (!response || typeof response !== 'object' || Array.isArray(response)) {
    responseError('response must be an object');
  }
  const unknown = Object.keys(response).filter(key => !RESPONSE_KEYS.has(key));
  if (unknown.length > 0) responseError(`unknown response key: ${unknown.join(', ')}`);
  const allowedRequests = new Set((packet?.requirements ?? []).map(row => row.id));
  const requestIds = [...new Set(response.requestIds ?? [])];
  if (requestIds.length === 0 || requestIds.some(id => !allowedRequests.has(id))) {
    responseError('requestIds must name only unresolved requirements from the packet');
  }
  const patch = response.contractPatch ?? {};
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) responseError('contractPatch must be an object');
  if ('roles' in patch || 'permissions' in patch || 'grants' in patch) {
    responseError('repair widens authority; role grants are immutable in AI repair');
  }
  const unknownPatch = Object.keys(patch).filter(key => !PATCH_KEYS.has(key));
  if (unknownPatch.length > 0) responseError(`unknown contract patch key: ${unknownPatch.join(', ')}`);

  // 一个具名动作要三处齐才算数:契约里声明它、某个视图把它画出来、以及一条能产出
  // 运行时回执的路。少一处,这一轮不是没收益 —— 它是**负的**。
  //
  // 实测(2026-09-05,端到端跑完一轮):补丁只加了三个 `actions`、没在任何 view 上暴露,
  // `extend` 报 `compiled`、契约里确实多了三个动作、`plan.ts` 与 `contract.ts` 都重新
  // 生成了 —— 而复跑证明账本 `needs-ai` 从 **8 涨到 10**:原需求一条没关,还多出两条,
  // 因为每个新动作自己又成了一个「声明了但没人画、没有回执」的缺口。
  //
  // `ai-repair` 的进度判据是 `unresolvedTotal` 下降、两轮无进展即停,所以这样一轮补丁
  // 吃掉硬上限里的一轮,并把下一轮推向一个更大的账本。这里拒绝它 —— 形状错误走
  // `reserveShapeAttempt`,**不消耗那两轮**,所以当场拒比让它落地便宜得多。
  const patchedActions = (patch.actions ?? [])
    .map(row => String(row?.id ?? row?.name ?? '').trim())
    .filter(Boolean);
  if (patchedActions.length > 0) {
    // 判据说的是「**相关**视图」,不是「任何视图」。实测:一个补丁把 `addsession` 加进了
    // `session-list`,而提出这条需求的两句话指向的是 `plan-detail` 的会话区域 ——
    // 判据照旧报 `named action addsession is not offered by a related view`,
    // needs-ai 反而多了两条。只检查「有没有视图画它」会放过这种补丁。
    //
    // 「相关」按需求自己的 `contractKeys` 里的 `view:` 算,那正是判据用的那一组。
    // 这一轮没点名任何视图的需求(只指实体/字段)退回宽松判定:那种情况判据也不挑视图。
    const exposes = view => (view?.actions ?? []).map(entry => String(entry?.id ?? entry).trim());
    const namedViews = new Set(requestIds.flatMap(id => {
      const row = (packet?.requirements ?? []).find(item => item.id === id);
      return (row?.contractKeys ?? [])
        .map(String).filter(key => key.startsWith('view:')).map(key => key.slice('view:'.length));
    }));
    const relevant = view => namedViews.size === 0 || namedViews.has(String(view?.id ?? ''));
    const exposed = new Set([
      ...(patch.views ?? []).filter(relevant).flatMap(exposes),
      ...(packet?.contract?.views ?? []).filter(relevant).flatMap(exposes),
    ]);
    const stranded = patchedActions.filter(id => !exposed.has(id));
    if (stranded.length > 0) {
      responseError(
        `action(s) declared but no *related* view draws them: ${stranded.join(', ')}`
        + `${namedViews.size ? ` (these requirements name: ${[...namedViews].join(', ')})` : ''}. `
        + '一个具名动作要三处齐:`actions` 里声明、某个 `views[].actions` 里画出来、'
        + '以及一条能产出运行时回执的路。只加声明会让 needs-ai 变多而不是变少 —— '
        + '把这些动作加进相关视图的 `actions`,或者这一轮不要动 `actions`',
      );
    }
  }
  const relatedEntities = new Set((packet?.contract?.entities ?? []).map(row => row.name));
  const relatedActions = new Set((packet?.contract?.actions ?? []).map(row => row?.id ?? row?.name).filter(Boolean));
  for (const entity of patch.entities ?? []) {
    if (!relatedEntities.has(entity?.name)) responseError(`unrelated entity: ${entity?.name ?? '<missing>'}`);
  }
  for (const row of [...(patch.views ?? []), ...(patch.actions ?? []), ...(patch.workflows ?? [])]) {
    const entity = row?.entity ?? row?.trigger?.entity;
    if (entity && !relatedEntities.has(entity)) responseError(`unrelated entity: ${entity}`);
  }
  const validateReferences = value => {
    if (Array.isArray(value)) return value.forEach(validateReferences);
    if (!value || typeof value !== 'object') return;
    const entity = value.entity ?? value.source ?? value.trigger?.entity;
    const action = value.action ?? value.actionId ?? value.trigger?.actionId;
    if (entity && !relatedEntities.has(entity)) responseError(`unrelated entity: ${entity}`);
    if (!entity && action && !relatedActions.has(action)) responseError(`unrelated action: ${action}`);
    Object.values(value).forEach(validateReferences);
  };
  validateReferences(patch.rules ?? {});
  validateReferences(patch.queries ?? []);
  // A response that patches nothing and hooks nothing has not answered, and that is a
  // *shape* problem rather than a spent round.
  //
  // Without this it reached `forge extend` with `{}` and came back
  // `EXTEND_INVALID: nothing to add`, which the caller counts as a failed compile — one of
  // the two AI rounds, gone, for a response the schema above never permitted. Two of those
  // and the requirement is unrepairable for the rest of the delivery, which is the same
  // outcome `reserveShapeAttempt`'s own header says it exists to prevent ("its three
  // unproved rows became permanently unrepairable over two JSON keys").
  //
  // Measured on an `authorization` row: that family carries `requiresHook: false`, so a hook
  // is refused; the only patch that could state an authorization is a role grant, and role
  // grants are refused above as authority widening. An AI with nothing admissible to send
  // was charged a round for saying so.
  const patchIsEmpty = Object.values(patch).every(value =>
    value === undefined || value === null
    || (Array.isArray(value) ? value.length === 0 : Object.keys(value).length === 0));
  if (patchIsEmpty && !response.hook) {
    responseError('response adds nothing: send a `contractPatch` with at least one entity, '
      + 'view, action, query or workflow, or a `hook` where the packet allows one. '
      + 'A requirement this response cannot answer should be left out of `requestIds`');
  }
  const cases = response.cases ?? [];
  if (!Array.isArray(cases)) responseError('cases must be an array');
  if (cases.some(row => !requestIds.includes(row?.requestId))) {
    responseError('case requestId must be included in requestIds');
  }
  if (response.hook) {
    const hookRows = (packet.requirements ?? []).filter(row => requestIds.includes(row.id));
    // Name them. `hook is not allowed for this requirement` over a 17-id response says
    // nothing about which id, and a measured run answered it by guessing.
    const unwilling = hookRows.filter(row => !row.requiresHook).map(row => row.id);
    if (unwilling.length > 0) {
      responseError(`hook is not allowed for ${unwilling.join(', ')}: `
        + 'those requirements carry `requiresHook: false` and are repaired by contractPatch. '
        + 'Split the hook into its own response naming only the `requiresHook: true` rows');
    }
    if (!/^(?:beforeCreate|afterCreate|beforeUpdate|beforeTransition|afterTransition)$/u.test(response.hook?.target ?? '')) {
      responseError('hook target is not supported');
    }
    if (typeof response.hook?.source !== 'string' || !response.hook.source.trim()
      || Buffer.byteLength(response.hook.source) > 8 * 1024) {
      responseError('hook source must be a non-empty string no larger than 8 KiB');
    }
    const kinds = new Set(cases.map(row => row?.kind));
    if (!kinds.has('refusal') || !kinds.has('success')) {
      responseError('hook cases must contain both refusal and success');
    }
  }
  return { requestIds, contractPatch: patch, hook: response.hook ?? null, cases };
}
