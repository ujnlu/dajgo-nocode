// 载荷的**形状**检查：键写在了错的位置、或者根本不会被读。
//
// 与 `derive-precheck.mjs` 的分工：那一份问的是语义（这份域说得通吗、请求要的东西declared
// 了吗），要读 root 下的 brief 与请求原文；这一份只看载荷自己，不需要 root、不需要请求、
// 不需要跑 derive。分开的理由是它能在**写完载荷的那一秒**跑，而不是撞一次门之后。
//
// 为什么值得单独有：语料上量过，第一次写载荷必犯的错里有两个是这一层的，而且都是最贵的——
//
//   `transitions` 写在实体上而不是 status 字段上：**不报错**。编译出来 `stateMachines[]`
//   的 transitions 是空数组，后果是 KanbanBoard 降成表格、详情里一个推进按钮都没有、
//   `verify` 全绿。一份合同审批系统的「固定审批路径」因此在界面上完全不可操作。
//
//   关系字段写 `entity` 而不是 `relationEntity`：报 `EXTEND_INVALID: X relates to (nothing)`，
//   而这句话出现在 derive 的**编译**阶段，也就是至少一次往返之后。
//
// 校准：49 份已交付的归档载荷上，下面每一条规则都是**零命中**（它们用的都是正确写法）；
// 在一份按真实事故还原的载荷上，四条全部命中。没有一条规则是凭想象加的。
//
// 后来又前移了四条「引用指向不存在的东西」。判据不是想出来的，是照抄下游那一句拒绝：
// `assertCommandReferences` / `assertQueryReferences`（`new-sKills/scripts/lib/contract-commands.mjs`）
// 和 `normalizeNavigation`（`derive-domain.mjs`）各自 `throw` 的那一行，连同它们在抛之前
// 做的 `asciiSlug` 归一化 —— 少复刻那一步，一份写 `wf_restock` 引 `wf-restock` 的合法载荷
// 就会被报成坏的。同一份 49 载荷语料上四条全部零命中，而且都不是空跑的：11 份带
// `actions[].workflowId`、13 份的视图带 `query`、49 份共 559 条 `navigation` 条目、38 份的
// 视图声明了 CRUD 动词。
// 授权与视图主体这两个判断不写第二份抄本。`grantedVerbsFor` 认得 `access: '*'`、数组授权、
// 归属表达式串（那是带行过滤的授权，不是拒绝）、`inherits` 继承和 `false` 显式撤销 —— 这五种
// 里漏读任何一种，都会把一份跑得通的载荷报成坏的。它读 `contract.app.roles ?? contract.roles`，
// 所以一份**未编译**的载荷直接以 `{ roles }` 传进去就是对的形状。
import { viewEntities } from './archetype-map.mjs';
import { grantedVerbsFor } from './capability-coverage.mjs';

const RELATION_TYPES = new Set(['relation', 'reference', 'lookup']);

// 下游怎么把一个 id 归一化，这里就怎么归一化。
//
// `normalizeContractEntries` 把每个 action / query / workflow 的 id 过一遍 `asciiSlug`，
// **然后** `assertCommandReferences` 才拿引用去比；`assertQueryReferences` 对引用侧也补一次
// slug。所以「声明写 `wf_restock`、引用也写 `wf_restock`」是能跑通的写法，而按字面比对会把它
// 判成悬空引用 —— 一条会在正常载荷上响的规则比没有规则更糟。
const SLUG = /^[a-z0-9][a-z0-9-]*$/u;

function asciiSlug(name) {
  const ascii = String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '');
  return SLUG.test(ascii) ? ascii : null;
}

// 日历的 `schedule.amountField` 能指的列：数得出来的那些。与渲染器
// `temporal-calendar-view.tsx` 的 `QUANTITY_TYPES` 是同一份名单。
const QUANTITY_TYPES = new Set([
  'currency', 'money', 'price', 'amount', 'number', 'integer', 'decimal', 'rating',
  'duration', 'percent',
]);

// 语料里出现过的顶层键 ∪ `derive-domain.mjs` 里 `payload.<key>` 真正读到的键。
// 两个来源取并集：只用前者会把没人用过的合法键报成错，只用后者会漏掉经由别的模块读的键。
const KNOWN_TOP_LEVEL = new Set([
  'actions', 'audience', 'category', 'currency', 'description', 'documents', 'entities',
  'entityPresentation', 'evalAccess', 'imagery', 'integrations', 'knowledge', 'languages',
  'layout', 'locale', 'name', 'navigation', 'queries', 'reminders', 'reports',
  'roleLandingViews', 'roles', 'rules', 'seo', 'slug', 'subtitle', 'support',
  'translations', 'views', 'visual', 'visualSystem', 'workflows',
]);

const list = value => (Array.isArray(value) ? value : []);
const text = value => (typeof value === 'string' ? value.trim() : '');
const reference = value => (typeof value === 'string' ? value : '');

// `normalizeContractEntries` 编出来的 id，逐字复刻：`asciiSlug(id)` → `asciiSlug(label)` →
// `<entity>-<kind>` → `<kind>-<序号>`，撞名的补 `-2`。复刻而不是只比 `entry.id`，因为
// `assertCommandReferences` 比的是**编译后**的那份名单：一个 `id: "流程A"` 的工作流在名单里
// 叫 `contract-workflow`，按 `entry.id` 比会把每一个引用它的动作都报成悬空。
function contractEntryIds(kind, given) {
  const taken = new Set();
  const ids = [];
  for (const [index, entry] of list(given).entries()) {
    const item = typeof entry === 'string' ? { label: entry, type: 'custom' } : (entry ?? {});
    const entity = item.entity ?? item.source ?? null;
    const base = asciiSlug(item.id)
      ?? asciiSlug(item.label)
      ?? (entity ? `${asciiSlug(entity)}-${kind}` : `${kind}-${index + 1}`);
    let id = base;
    for (let suffix = 2; taken.has(id); suffix += 1) id = `${base}-${suffix}`;
    taken.add(id);
    ids.push(id);
  }
  return new Set(ids);
}

// 引用能不能落到名单上，问法与 `assertCommandReferences` 的 `resolveIn` 一样：先比字面，
// 再比 slug。两条都不中才是悬空。
function resolves(declared, ref) {
  if (ref === '' || declared.has(ref)) return true;
  const slug = asciiSlug(ref);
  return Boolean(slug) && declared.has(slug);
}

// `normalizeViewIds` 之后的视图 id，连同它顺手改写导航的那张重命名表。
//
// 两半都要：一个 `id: "supplier_payables"` 的视图编译成 `supplier-payables`，而导航里写着
// 同样的 `supplier_payables` 是**跟着改的**，不是悬空 —— 只比最终名单会把它误报。
function compiledViewIds(views) {
  const taken = new Set(list(views).map(view => String(view?.id ?? '')).filter(id => SLUG.test(id)));
  const renamed = new Map();
  const ids = new Set();
  for (const view of list(views)) {
    const given = String(view?.id ?? '');
    if (SLUG.test(given)) { ids.add(given); continue; }
    const base = asciiSlug(given)
      ?? asciiSlug(view?.title ?? view?.label)
      ?? (view?.entity ? asciiSlug(`${view.entity}-view`) : null);
    // ascii 做不出来的 id 由 `validateExtension` 单独说，这里原样留着，不当成一次改名。
    if (!base) { ids.add(given); continue; }
    let id = base;
    for (let suffix = 2; taken.has(id); suffix += 1) id = `${base}-${suffix}`;
    taken.add(id);
    if (given) renamed.set(given, id);
    ids.add(id);
  }
  return { ids, renamed };
}

const CRUD_VERBS = ['create', 'update', 'delete'];

// 一个视图声明的 CRUD 动词，读法与 `capability-coverage.mjs` 的 `actionVerbsOf` 一致。
function viewCrudVerbs(view) {
  return list(view?.actions)
    .map(action => (typeof action === 'string' ? action : action?.id ?? action?.type ?? action?.name))
    .filter(verb => CRUD_VERBS.includes(verb));
}

/**
 * `{ code, severity, detail, fix, why }[]`，与 `derivePrecheck` 同形，可以直接合并。
 *
 * 每条都带 `why`：一个只说「写错了」的报告，读的人下一步还是要去翻代码。
 */
export function payloadShapeDefects(payload) {
  if (!payload || typeof payload !== 'object') return [];
  const findings = [];
  const entities = list(payload.entities);
  const declared = new Set(entities.map(entity => text(entity?.name)).filter(Boolean));

  // ① `transitions` 属于 status 字段，不属于实体。这一条不报错、编译得过、门全绿。
  const onEntity = entities.filter(entity => Array.isArray(entity?.transitions));
  if (onEntity.length > 0) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_TRANSITIONS_ON_ENTITY',
      detail: `${onEntity.length} 个实体把 \`transitions\` 写在实体上：`
        + `${onEntity.map(entity => text(entity.name)).join('、')}。编译器只从 \`status\` 字段读它。`,
      fix: '把 `transitions` 移进那个实体的 `status` 类型字段里，和它的 `options` 并列。',
      why: '写在实体上不会报错——`stateMachines[].transitions` 编译成空数组，于是 KanbanBoard '
        + '降成表格、详情弹窗里一个推进按钮都没有，而 `verify` 全绿。一份合同审批系统的'
        + '「固定审批路径」因此在界面上完全不可操作，只有服务端规则还在拦。',
      entities: onEntity.map(entity => text(entity.name)),
    });
  }

  // ② 关系字段的键是 `relationEntity`。
  const misnamed = [];
  const dangling = [];
  for (const entity of entities) {
    for (const field of list(entity?.fields)) {
      if (!RELATION_TYPES.has(text(field?.type))) continue;
      if (!field.relationEntity && field.entity) {
        misnamed.push(`${text(entity.name)}.${text(field.name)}`);
        continue;
      }
      const target = text(field?.relationEntity);
      if (target !== '' && !declared.has(target)) {
        dangling.push(`${text(entity.name)}.${text(field.name)} → ${target}`);
      }
    }
  }
  if (misnamed.length > 0) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_RELATION_KEY_MISNAMED',
      detail: `${misnamed.length} 个关系字段用了 \`entity\` 而不是 \`relationEntity\`：${misnamed.join('、')}。`,
      fix: '把 `entity` 改成 `relationEntity`。',
      why: 'derive 的编译阶段会报 `EXTEND_INVALID: X relates to (nothing)` —— 也就是至少一次往返之后。',
      fields: misnamed,
    });
  }
  if (dangling.length > 0) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_RELATION_TARGET_UNDECLARED',
      detail: `${dangling.length} 个关系指向没有声明的实体：${dangling.join('、')}。`,
      fix: '要么补上那个实体，要么把关系指向已声明的实体。',
      why: '同上，这是编译阶段的 `EXTEND_INVALID`，能在写完载荷时就知道。',
      fields: dangling,
    });
  }

  // ③ `roles` 是按 id 的映射时，顶层 `defaultRole` 被静默丢掉。
  const roles = payload.roles;
  const rolesIsMap = roles && typeof roles === 'object' && !roles.roles;
  if (rolesIsMap && text(payload.defaultRole) !== '') {
    findings.push({
      severity: 'block',
      code: 'NOCODE_DEFAULT_ROLE_TOP_LEVEL',
      detail: `顶层 \`defaultRole: "${text(payload.defaultRole)}"\` 与按 id 映射的 \`roles\` 并存。`,
      fix: '写成 `"roles": { "defaultRole": "<角色>", "roles": { … } }`，去掉顶层那个。',
      why: '`defaultRole` 只在包装形里被读到。顶层那个被丢掉之后，默认角色落成第一个声明的'
        + '角色——一份把顾客写成默认角色的商店，匿名访客会以第一个角色的身份渲染。',
    });
  }

  // ④ `colorTokens` 的键是 `token`；`typography` 才用 `role`。
  const tokens = list(payload.visualSystem?.colorTokens);
  const wrongToken = tokens.filter(token => token && token.role !== undefined && token.token === undefined);
  if (wrongToken.length > 0) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_COLOR_TOKEN_KEY',
      detail: `${wrongToken.length} 个 \`colorTokens\` 条目用了 \`role\` 而不是 \`token\`。`,
      fix: '`colorTokens` 用 `{ token, value }`；`typography` 才是 `{ role, family }`。两者不同。',
      why: '主题编译报 `Invalid visual color token: unknown`，整套调色板回落到模板默认值——'
        + '请求里写下的颜色一个都不生效。',
    });
  }

  // ⑤ 不会被读的顶层键。
  const unknown = Object.keys(payload).filter(key => !KNOWN_TOP_LEVEL.has(key) && key !== 'defaultRole');
  if (unknown.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_TOP_LEVEL_KEY_UNREAD',
      detail: `${unknown.length} 个顶层键没有任何读者：${unknown.join('、')}。`,
      fix: '对照 `nocode payload-help`；把内容搬进它真正的键，或者删掉。',
      why: 'derive 静默丢弃不认识的顶层键。实测过一次把整份载荷包进 `app: {}` 的：产品名丢失，'
        + '中文站的 H1 印成 `Authored domain`，零警告。',
      keys: unknown,
    });
  }

  // ⑥ `schedule.amountField` 指到一列数不出来的东西上。
  //
  // 实测一份 NightPOS 排班表：`{ dateField: "workDate", amountField: "startAt" }`，`startAt`
  // 是 `datetime`。渲染器把「这一天的量」按数字读，`Number(ISO 串)` 是 NaN，格式化到
  // 「解析不出就原样印」那一支，于是桌面视口 12 条记录后面吊着 12 个字面的 `NaN`，
  // `judge --url` 判 blocker。同一个声明还把新建按钮改成「添加计划账单」、空态改成
  // 「尚无计划账单」——一张排班表通篇在说账单。typecheck、build、契约门、`smoke` 全绿：
  // 声明合法、列存在、类型正确，只是那一列不是一个量。
  //
  // 渲染器现在把数不出来的列挡在「量」之外（不再出 NaN，也不再改文案），所以这一条报的是
  // 剩下的那一半：这个键从此**什么都不做**。想在格子里显示时间的产品要的不是它。
  const scheduleAmounts = [];
  for (const view of list(payload.views)) {
    const named = text(view?.schedule?.amountField);
    if (!named) continue;
    const owner = text(view?.entity) || text(list(view?.entities)[0]);
    const entity = entities.find(row => text(row?.name) === owner);
    if (!entity) continue;
    const field = list(entity.fields).find(row => text(row?.name) === named);
    // 列本身不存在是另一条毛病（`derive` 自己会说），这里只判类型。
    if (!field) continue;
    const type = text(field.type).toLowerCase();
    if (!type || QUANTITY_TYPES.has(type)) continue;
    scheduleAmounts.push({ view: text(view.id) || owner, field: `${owner}.${named}`, type });
  }
  if (scheduleAmounts.length > 0) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_SCHEDULE_AMOUNT_NOT_NUMERIC',
      detail: `${scheduleAmounts.length} 个 \`schedule.amountField\` 指向数不出来的列：`
        + `${scheduleAmounts.map(row => `${row.field}（${row.type}）`).join('、')}。`,
      fix: '把 `amountField` 指到这个实体真正的量上（工时、数量、金额），或者整个删掉——'
        + '删掉之后日历就是一张「这一天有哪些记录」的日程表，条目仍然画主字段、关系和状态。'
        + '想让格子里显示开始时间的，`amountField` 不是那个键。',
      why: '「这一天的量」按数字读。一个 `datetime`/`text`/`status` 列数不出来：渲染器现在把它'
        + '挡在量之外，于是这个键一件事都不做——声明在，日历上没有任何东西对应它，而且没有'
        + '任何一道门会说话。挡住之前它印的是 12 个字面的 `NaN`。',
      amounts: scheduleAmounts,
    });
  }

  // ⑦ `actions[].workflowId` / `workflows[].trigger.actionId` 指向没有声明的那一头。
  //
  // 下游那一句在 `new-sKills/scripts/lib/contract-commands.mjs`：`assertCommandReferences`
  // 第 239 行 `throw` 出 `DERIVE_INVALID: action <id> runs workflow "<ref>", which this
  // payload does not declare.`，第 254 行 `throw` 出 `DERIVE_INVALID: workflow <id> triggers
  // on action "<ref>", which this payload does not declare.`。`derive-domain.mjs:3521` 用默认
  // 的 `DERIVE_INVALID` 调它，`extend-contract.mjs:700` 用 `EXTEND_INVALID` 调同一个函数 ——
  // 两条路都是**拒绝**，不是警告。
  const declaredWorkflows = contractEntryIds('workflow', payload.workflows);
  const declaredActions = contractEntryIds('action', payload.actions);
  const unboundCommands = [];
  for (const [index, action] of list(payload.actions).entries()) {
    if (typeof action === 'string') continue;
    const ref = reference(action?.workflowId);
    if (ref === '' || resolves(declaredWorkflows, ref)) continue;
    unboundCommands.push(`action ${text(action?.id) || text(action?.label) || `#${index + 1}`} → workflow ${ref}`);
  }
  for (const [index, workflow] of list(payload.workflows).entries()) {
    if (typeof workflow === 'string') continue;
    const trigger = workflow?.trigger;
    // `type: 'record_command'` 是下游那个 `continue` 的条件，照抄：别的触发类型上的
    // `actionId` 它根本不看，这里也不能看。
    if (!trigger || trigger.type !== 'record_command') continue;
    const ref = reference(trigger.actionId);
    if (ref === '' || resolves(declaredActions, ref)) continue;
    unboundCommands.push(`workflow ${text(workflow?.id) || `#${index + 1}`} → action ${ref}`);
  }
  if (unboundCommands.length > 0) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_COMMAND_REFERENCE_UNDECLARED',
      detail: `${unboundCommands.length} 条命令绑在没有声明的那一头：${unboundCommands.join('、')}。`,
      fix: '把被引用的 `workflows[].id` / `actions[].id` 补上，或者把引用改到已经声明的那个 id。'
        + '两侧的拼写要一致：`workflows[].id` 会被 `asciiSlug` 改写成 kebab-case ascii，'
        + '`流程A` 这类做不出 ascii 的 id 编译后叫 `<entity>-workflow`，谁也引不到它。',
      why: 'derive 在编译阶段直接 `throw`：`DERIVE_INVALID: action X runs workflow "Y", which '
        + 'this payload does not declare`（`extend` 那条路是 `EXTEND_INVALID`，同一个函数）。'
        + '也就是一次往返之后 —— 而判据只用到载荷里已经有的两张 id 名单。',
      references: unboundCommands,
    });
  }

  // ⑧ `views[].query` 指向没有声明的查询。
  //
  // `assertQueryReferences`（同一份 `contract-commands.mjs`，第 291 行）`throw`：
  // `DERIVE_INVALID: view <id> reads query "<ref>", which this payload does not declare.`
  // 它自己那段注释还写着更晚的那一次：scaffold 在 `create-vite-app` 深处答
  // `CONTRACT_LAYER_INVALID: surface <id> references unknown query <ref>` —— 那时包已经写出来了。
  //
  // 与 `derive-precheck` 的 `NOCODE_QUERY_ID_RENAMED_REFERENCE` 不重：那一条问的是「查询 id
  // 会被改名而引用没跟着改」，`asciiSlug` 之后两边仍然对得上；这一条问的是那个查询压根不存在。
  const declaredQueries = contractEntryIds('query', payload.queries);
  // 作者按字面写下的那些 id。引用命中其中一个就**不是这条**：那个查询是存在的，只是它的 id
  // 会被改名，而引用没跟着走 —— `derive-precheck` 的 `NOCODE_QUERY_ID_RENAMED_REFERENCE`
  // 就是那一条，说得比这里细。同一处毛病报两个 code，读的人会以为是两处。
  const spelledQueries = new Set(list(payload.queries)
    .map(query => (typeof query === 'string' ? '' : String(query?.id ?? '')))
    .filter(Boolean));
  const danglingQueries = [];
  for (const view of list(payload.views)) {
    const ref = typeof view?.query === 'string' ? view.query : reference(view?.query?.id);
    if (ref === '' || spelledQueries.has(ref) || resolves(declaredQueries, ref)) continue;
    danglingQueries.push(`${text(view?.id) || text(view?.title) || '(无 id 的视图)'} → ${ref}`);
  }
  if (danglingQueries.length > 0) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_VIEW_QUERY_UNDECLARED',
      detail: `${danglingQueries.length} 个视图读了没有声明的查询：${danglingQueries.join('、')}。`,
      fix: '在 `queries` 里声明它，或者把 `query` 从视图上去掉 —— 去掉之后这一页直接读实体的'
        + '默认投影，仍然是一张能用的列表。',
      why: 'derive 编译时 `throw` `DERIVE_INVALID: view X reads query "Y", which this payload '
        + 'does not declare`；躲过这一层的话 scaffold 会在包已经写出来之后答 '
        + '`CONTRACT_LAYER_INVALID: surface X references unknown query Y`，那一次要多付一整趟。',
      views: danglingQueries,
    });
  }

  // ⑨ `navigation[].view` 指向没有声明的视图。
  //
  // `derive-domain.mjs:1406` 的 `normalizeNavigation` `throw`：`DERIVE_INVALID: navigation
  // points at view "<id>", which this payload does not declare. Declared views: …`。
  //
  // 只在载荷**自己**声明了视图时问。两个不能问的形状，都是下游明写的：`views` 为空时 derive
  // 从 `entities` 合成视图（`normalizeViews` 的 `entityListViews`），名单不在这份载荷里；
  // `navigation` 为空时导航是照着视图现编的，不可能悬空。
  const declaredViews = list(payload.views);
  const suppliedNavigation = list(payload.navigation);
  if (declaredViews.length > 0 && suppliedNavigation.length > 0) {
    const { ids: viewIds, renamed } = compiledViewIds(declaredViews);
    const danglingNavigation = [];
    for (const entry of suppliedNavigation) {
      const ref = typeof entry === 'string' ? entry : reference(entry?.view) || reference(entry?.viewId);
      // 一条谁都没点名的条目是另一句拒绝（`navigation entry … names no view.`），归它自己说。
      if (ref === '') continue;
      if (viewIds.has(renamed.get(ref) ?? ref)) continue;
      danglingNavigation.push(ref);
    }
    if (danglingNavigation.length > 0) {
      findings.push({
        severity: 'block',
        code: 'NOCODE_NAVIGATION_VIEW_UNDECLARED',
        detail: `${danglingNavigation.length} 条导航指向没有声明的视图：${danglingNavigation.join('、')}。`
          + `已声明的视图 id：${[...viewIds].join('、') || '（一个都没有）'}。`,
        fix: '把这些条目指到上面那张名单里的某个 id，或者补上它们点名的那个视图。',
        why: 'derive 的 `normalizeNavigation` 直接 `throw` `DERIVE_INVALID: navigation points at '
          + 'view "X", which this payload does not declare` —— 整份载荷一个视图都编不出来，'
          + '而缺的只是一个 id 的拼写。',
        entries: danglingNavigation,
      });
    }
  }

  // ⑩ 视图声明了一个 CRUD 动词，而没有任何角色被授予它。
  //
  // 渲染器画控件的条件是**与**：`entity-view-adapters.tsx` 通篇写的是
  // `permissions.canCreate && viewAllows(view, 'create')`（删除是 `canDelete`，编辑是
  // `canUpdate`）。没有任何角色握着那个授权时左边对**每一个**角色都是假，于是这一页对所有人
  // 都是只读的 —— 而契约、`forge/brief.md` 打印的 `actions: create,update` 和浏览器审计要去
  // 按的那份名单，说的都是它能新建。
  //
  // `warn` 而不是 `block`：下游没有一处**拒绝**它。`smoke` 只在这件事对契约里每一个画得出来的
  // 写口都成立时才答 `flow-coverage-zero`（`smoke.mjs` 的 `zeroCoverageVerdict`，status
  // `fail`）；只有一两个视图这样时，`smokeFlows` 那句 `if (roles.length === 0) continue` 把它
  // 悄悄丢掉，静态门全绿。
  //
  // 反过来那半（角色有 create、没有视图画它）**不在这里**，而且不该在：49 份已交付载荷里 12 份
  // 会命中、共 62 处。它是 `capability-coverage.mjs` 的 `unsurfaced`，那份文件自己标定过
  // 「416 个包里 1,144 个可维护实体有 953 个缺一个自己角色被授予的动词」并因此定为 report-only；
  // 而且 `view-actions.mjs` 的 `viewActionDefaults` 会在 derive 之后按角色授权把动词补回去。
  const ungrantedVerbs = [];
  if (payload.roles !== undefined && payload.roles !== null) {
    const grantedFor = new Map();
    const grantsOn = entityName => {
      if (!grantedFor.has(entityName)) {
        grantedFor.set(entityName, grantedVerbsFor({ roles: payload.roles }, entityName));
      }
      return grantedFor.get(entityName);
    };
    for (const view of declaredViews) {
      for (const verb of viewCrudVerbs(view)) {
        for (const entity of viewEntities(view)) {
          // 实体没有声明是另一条毛病，`normalizeContractEntries` 和 derive 自己会说。
          if (!declared.has(entity)) continue;
          if (grantsOn(entity).includes(verb)) continue;
          ungrantedVerbs.push({ view: text(view?.id) || entity, entity, verb });
        }
      }
    }
  }
  if (ungrantedVerbs.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_VIEW_VERB_UNGRANTED',
      detail: `${ungrantedVerbs.length} 个视图动词没有任何角色被授予：`
        + `${ungrantedVerbs.map(row => `${row.view} 上的 ${row.entity}.${row.verb}`).join('、')}。`,
      fix: `在该角色的实体授权里补上（\`"entities": { "${ungrantedVerbs[0].entity}": { "${ungrantedVerbs[0].verb}": true } }\`），`
        + '或者把这个动词从视图的 `actions` 里删掉 —— 一个永远画不出来的声明，只会让 `brief`、'
        + '契约和验收各自读到一个这个产品没有的能力。',
      why: '控件的条件是 `permissions.can<Verb> && viewAllows(view, verb)`，两边都要真。没有角色'
        + '握着授权时左边恒假，于是这一页对每一个角色都画不出那个控件，而 `brief` 里印着 '
        + '`actions: create,update`、契约里声明着它、`judge --business` 按它给这个产品记能力。'
        + '没有一道门会拒：`smoke` 只在契约里每一个写口都这样时才答 `flow-coverage-zero`，'
        + '否则它把这条流程悄悄丢掉，静态门全绿。',
      verbs: ungrantedVerbs,
    });
  }

  return findings;
}
