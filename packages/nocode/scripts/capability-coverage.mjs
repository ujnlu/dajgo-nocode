// What the contract says this product can do, against what its pages will actually
// draw.
//
// The gap this exists for was measured on a delivered product, by people scoring it:
// `删除模板 20 分得 0 —— 无删除入口（UI 无 Delete）`. The roles granted delete, the server
// implemented it, the renderer draws the control whenever `view.actions` carries the
// verb — and no View over that entity carried it, so the capability existed everywhere
// except on screen. Nothing failed. Every static gate was green, because none of them
// asks this question.
//
// forge's own `projection` gate does ask it (`missing delete control`), and dajgo-nocode
// waives that gate wholesale — correctly, because it reads a View's own page-file source
// and every page here is a three-line pass-through to `ViewRenderer`. The question
// survives the waiver even though the evidence does not: the contract says what the
// product may do, `archetype-map.mjs` says which component each View becomes, and
// `render-capabilities.mjs` says which controls that component draws. Three facts this
// skill already owns, and the answer is arithmetic over them.
//
// Report-only, and that is a measurement rather than a preference. Across the 416 shipped
// packs, 953 of 1,144 maintained entities are missing a verb their own roles grant (932 of
// them `delete`) and 444 of 4,951 Views declare an action their kind cannot draw. A gate
// that blocks on the corpus's normal state is a gate everyone learns to pass with `--force`.
// So this names them, with the fix, and lets the caller decide.
import { canonicalKindFor, viewEntities } from './archetype-map.mjs';
import { capabilitiesOf } from './render-capabilities.mjs';

const VERBS = ['create', 'update', 'delete'];

function actionVerbsOf(view) {
  return (Array.isArray(view?.actions) ? view.actions : [])
    .map(action => (typeof action === 'string' ? action : action?.id ?? action?.type ?? action?.name))
    .filter(action => VERBS.includes(action));
}

/**
 * Every verb any role may perform on one entity.
 *
 * `verbs` defaults to the three write verbs because that is what this gate asks about — a
 * missing `read` control is not a thing. `nocode smoke` passes `['read']` to find the
 * roles a View is *closed* to, which is the same grant reading and must not become a
 * second copy of it: the shapes here (`access: '*'`, an array, an owner-scope expression
 * string that is a grant with a row filter rather than a denial) have each been read wrong
 * somewhere in this skill at least once.
 *
 * `access: '*'` is a grant over every entity written without naming one — the shape
 * `forge derive` writes for an unrestricted role — and a grant may be `true` or an
 * owner-scope expression string (`"record.ownerId == user.id"`), which is a grant with a
 * row filter on it, not a denial.
 */
export function grantedVerbsFor(contract, entityName, verbs = VERBS) {
  const roles = roleDefinitionsOf(contract);
  const granted = new Set();
  for (const roleId of roles.keys()) {
    for (const verb of verbs) {
      if (roleGrantsVerb(roles, roleId, entityName, verb)) granted.add(verb);
    }
  }
  return verbs.filter(verb => granted.has(verb));
}

function roleDefinitionsOf(contract) {
  const declared = contract?.app?.roles ?? contract?.roles ?? {};
  const source = declared?.roles && typeof declared.roles === 'object' && !Array.isArray(declared)
    ? declared.roles
    : declared;
  return new Map((Array.isArray(source) ? source.map((role, index) => [
    role?.id ?? role?.name ?? String(index), role,
  ]) : Object.entries(source ?? {}))
    .filter(([id, role]) => id && role && typeof role === 'object'));
}

function parentsOf(role) {
  return (Array.isArray(role?.inherits) ? role.inherits : role?.inherits ? [role.inherits] : [])
    .map(String);
}

function roleGrantsVerb(roles, roleId, entityName, verb, visiting = new Set()) {
  if (visiting.has(roleId)) return false;
  const role = roles.get(roleId);
  if (!role) return false;

  const grant = role.entities?.[entityName];
  if (Array.isArray(grant)) {
    // An array is the complete grant for this entity, just as it is when domain-plan
    // replaces a parent's object grant with the child's array during role compilation.
    return grant.includes(verb) || grant.includes('*');
  }
  if (grant && typeof grant === 'object'
    && Object.prototype.hasOwnProperty.call(grant, verb)) {
    const value = grant[verb];
    // `false` is not an omitted grant. It is how a child role removes one operation it
    // would otherwise inherit from its parent.
    return value === true || typeof value === 'string';
  }
  if (role.access === '*' || role.access === true) return true;

  const next = new Set(visiting).add(roleId);
  return parentsOf(role).some(parent => roleGrantsVerb(roles, parent, entityName, verb, next));
}

/** Every verb one named role may perform, with inheritance and explicit denial resolved. */
export function roleGrantedVerbsFor(contract, roleId, entityName, verbs = VERBS) {
  const roles = roleDefinitionsOf(contract);
  return verbs.filter(verb => roleGrantsVerb(roles, String(roleId), entityName, verb));
}

/**
 * The two questions, over a compiled contract.
 *
 * `undrawable`: a View declares a verb the component it becomes has no control for. Always
 * a defect — the declaration is what the brief prints, what the browser pass tries to
 * exercise, and what a reader is told the page can do.
 *
 * `unsurfaced`: an entity somebody maintains in this product (some View over it declares a
 * write verb) is missing a verb its roles grant, on every View. Deliberately not reported
 * for an entity no surface writes at all: a reference table the API can edit and the UI
 * deliberately does not is a product decision, and 307 of the corpus's entities are that.
 *
 * `unbuilt`: an entity the *request itself* named has no View at all — a table and a tRPC
 * router and no page. This is the half of the sentence above that does not hold. "A
 * reference table the UI deliberately does not edit is a product decision" is true of the
 * 307, and every one of them is a pack supplement; it is never true of something the person
 * asked for by name. Measured on a 养老院 request naming 住户档案 first: `Resident` came out
 * `provenance: "prompt"`, `rendered: false` — schema, API, no page — and the only line any
 * report gave it put it in one list with `AuditLog`, under "a pack supplement the request
 * never asked for is allowed to stay unused".
 *
 * The two facts were already written down and simply never read together: `provenance`
 * comes from `forge/brief.json`, and whether a View exists is arithmetic over this
 * contract. `provenance` is optional — without it this stays exactly the two questions it
 * asked before.
 */
// 一个只会长在产品自己身上的实体 —— 而这个产品身上没有长它的地方。
//
// 一份交付的 ko-KR 安防控制台在「重复操作与可恢复性」上被扣分,那一维只归档了这一条:
// 「让每次完成查询创建真实 SearchHistory 记录并在刷新后保持顺序与查询内容」。产品有查询页,
// 有历史页,历史页里是种子行 —— 查一次,历史不动。每一道静态门都是绿的,因为没有一道在问
// 这件事。
//
// 判据不能是「没有人被授权 create」。那条量过:语料里 1,399 个可见实体**全部**有 create 授权
// (1,366 个所在的包带一个 `access: '*'` 角色),所以它一次都不会响,包括在被记下的那个产品上。
// 真正的性质要窄一格:**一个人不会手打自己的查询历史**。一条活动日志的行该由产品的动作产生,
// 所以对这一类实体,「有个表单能新建」不算写入者 —— 只有 action / workflow 算。
//
// 名字按**切段**认,不按子串。`log` 是子串陷阱的教科书例:`Blog`、`Catalog`、`Dialog`、`Login`
// 每一个都含它。第一版正是这么写的,语料立刻回了 `PersonalBlogSubscriber`。切段之后这件事
// 结构性地不成立,不需要维护一张排除名单 —— 见 [[exemption-keyed-on-words-is-too-loose]]。
//
// 标定:1,399 个可见实体里 79 个是这个形状 (5.6%),其中 73 个没有写入者 (5.2%)。68 个是
// `AuditLog`。那 68 个还有一层额外的可惜:服务端**一直在写** `manus_audit`(repository.ts 的
// `audit()`,每次审批、工作流建档和记录命令都写一行),只是它和契约里的 `AuditLog` 实体是两张
// 表,而前者从来没有读路径。所以那些产品的审计页永远只有种子行,而真正的审计轨迹就在隔壁。
//
// 报告,不设门:5.2% 低到是个信号而不是噪音,但它命中 68 个已发布的包 —— 一道在语料常态上
// 就红的门,是一道所有人都学会用 `--force` 过掉的门(这个文件顶上那段话已经说过一次)。
const IDENTIFIER_SEGMENTS = /[A-Z]+(?![a-z])|[A-Z][a-z]+|[a-z]+|[0-9]+/gu;
const LOG_SEGMENTS = new Set(['log', 'logs', 'audit', 'history', 'trail', 'journal', 'ledger']);
const LOG_WORDS = /日志|审计|审核记录|访问记录|查询记录|操作记录|履历|变更记录|이력|기록|로그/u;

/** 这个实体的行,是不是该由产品自己的动作产生的一条活动记录。 */
export function isActivityLog(name, label = '') {
  const segments = String(name ?? '').match(IDENTIFIER_SEGMENTS) ?? [];
  if (segments.some(segment => LOG_SEGMENTS.has(segment.toLowerCase()))) return true;
  return LOG_WORDS.test(String(label ?? '')) || LOG_WORDS.test(String(name ?? ''));
}

/** 会写这个实体的 action / workflow 步骤的 id,可能是空的。 */
function automationWriting(app, entity) {
  const steps = [
    ...(Array.isArray(app?.actions) ? app.actions : []),
    ...(Array.isArray(app?.workflows) ? app.workflows.flatMap(flow => flow?.steps ?? []) : []),
  ];
  const written = steps
    .filter(step => (typeof step === 'string' ? '' : step?.entity ?? step?.target ?? '') === entity)
    .map(step => (typeof step === 'string' ? step : step?.id ?? step?.type ?? step?.name ?? '?'));
  // 第三种写入者:另一个实体的 `lookup.history` 把每一次查询记成这张表的一行
  // (`lookup-controls.tsx` 在每次检索落定后 `create`)。实测一份车辆控制台按契约接好了
  // 检索历史,这道判据仍报「没有任何 action 或 workflow 写它」—— 它只认前两种写法。
  for (const owner of Array.isArray(app?.entities) ? app.entities : []) {
    if (owner?.lookup?.history?.entity === entity && owner?.name) written.push(`lookup:${owner.name}`);
  }
  return written;
}

// 一个按状态命名的时间戳,而这个产品从不给它盖那个戳。
//
// 一份交付的账单产品被记下:「在支付写入时生成 paidAt」。记录推进到「已支付」了,而它旁边那一
// 列在每一行都是空的 —— 于是没有任何东西能按「什么时候付的」排序或对账,而这正是那份 PRD 的
// 核心动作。每一道静态门都是绿的:字段声明了,状态机也对,只是没有一步会写它。
//
// **服务端一直做得到这件事**。`transitionSideEffectValues`(`manus-domain/repository.ts`)
// 把一条迁移的 `sideEffects` 逐个求值写回记录,`{{ $now }}` 就在它的取值语言里。缺的从来
// 不是实现,是契约说不出来:`sideEffects` 这个键在 `payload-help.mjs` 里一个字都没有,所以
// 没有任何一次授权turn写过它。和 `approval_gate` 一模一样的形状。
//
// 判据要窄。第一版是「有状态机的实体上任何一个事件时间戳没人写」,语料上 61.5% —— 而看一眼
// 命中的名字就知道为什么:`dueDate`、`preferredDate`、`requestedDate`、`plannedDate`,那些是
// **人填的计划日期**,不是盖出来的戳。所以两条同时要成立:
//
//   1. 名字以 `At` / `Time` 结尾(不认 `Date` —— 那一族是人填的);
//   2. `At` 前面那个动词,对得上这台机器能到达的某个状态(paid ↔ 已支付,signed ↔ 已签署)。
//
// 收紧之后语料上是 **6 / 1,178 个有状态机的实体(0.5%)，而这 6 个里被写的是 0 个** ——
// 命中得少,且每一次命中都是真的。那个 0 本身就是根因的证据:没人知道这个键存在。
const NAME_SEGMENTS = /[A-Z]+(?![a-z])|[A-Z][a-z]+|[a-z]+|[0-9]+/gu;
const STAMP_TAILS = new Set(['at', 'time']);
const DEADLINE_VERBS = new Set(['due', 'expire', 'expiry', 'deadline']);
const DATE_TYPES = new Set(['date', 'datetime', 'timestamp']);

/** 状态值的词干 —— 去掉「已/待/未」这类前缀,`已支付` -> `支付`。 */
function stateStem(value) {
  return String(value ?? '')
    .replace(/^(已|待|未|正在|进行中)/u, '')
    .replace(/[\s（(].*$/u, '')
    .toLowerCase();
}

/**
 * 这个字段记的是哪个状态到达的时刻,答不上就是 `null`。
 *
 * 返回状态而不是布尔:修法那句话要说出**哪一条迁移**上写 `sideEffects`,而「哪一条」就是这里
 * 认出来的那个状态。第一版返回布尔,调用方只好自己再匹配一次 —— 而它拿英文字段名去比中文
 * 词干,一次都匹配不上,于是每条修法都指向 `states[0]`,也就是「待支付」:一条把人送去改错
 * 迁移的建议。同一个判断只能有一处。
 */
export function stampedState(field, states, reached = new Set()) {
  if (!DATE_TYPES.has(String(field?.type ?? '').toLowerCase())) return null;
  const segments = (String(field?.name ?? '').match(NAME_SEGMENTS) ?? []).map(part => part.toLowerCase());
  if (segments.length < 2 || !STAMP_TAILS.has(segments[segments.length - 1])) return null;
  const verb = segments.slice(0, -1).join('');
  // 期限,不是戳。`*Date` 那一族(`dueDate`、`preferredDate`)已经被 `STAMP_TAILS` 挡在外面,
  // 而 `dueAt` 是同一族戴了个 `At`:它记的是「应当在什么时候之前」,不是「什么时候发生了」。
  // 语料上它还额外中了一次子串意外 —— `overdue` 包含 `due`,和 `Blog` 包含 `log` 一模一样。
  if (DEADLINE_VERBS.has(verb)) return null;
  const label = String(field?.label ?? '');
  const matches = states.filter(state => {
    const stem = stateStem(state);
    return stem && (verb.includes(stem) || stem.includes(verb) || label.includes(stem));
  });
  if (matches.length === 0) return null;
  // 一个戳记的是**到达**过的状态,所以在同样匹配的几个里,迁移的终点赢。
  //
  // 「待支付」和「已支付」去掉前缀后是同一个词干,而字段标签「支付时间」对两个都成立 —— 取
  // 先出现的那个,给出的修法就是「在通向『待支付』的那条迁移上写」,而那是一条把人送去改错
  // 迁移的建议。终点才是这个戳要记的那一刻。
  return matches.find(state => reached.has(state)) ?? matches[0];
}

/** 这个实体上,任何一步会写到的字段名。 */
function fieldsWrittenOn(app, entity) {
  const written = new Set();
  for (const field of entity.fields ?? []) {
    for (const transition of field.transitions ?? []) {
      for (const name of Object.keys(transition?.sideEffects ?? {})) written.add(name);
      for (const step of transition?.postFunctions ?? []) {
        if (step?.config?.field) written.add(step.config.field);
      }
    }
  }
  const steps = [
    ...(Array.isArray(app?.actions) ? app.actions : []),
    ...(Array.isArray(app?.workflows) ? app.workflows.flatMap(flow => flow?.steps ?? []) : []),
  ];
  for (const step of steps) {
    const text = JSON.stringify(step ?? {});
    for (const field of entity.fields ?? []) {
      if (field?.name && text.includes(`"${field.name}"`)) written.add(field.name);
    }
  }
  return written;
}

export function capabilityGaps(contract, { audience = 'tob', provenance = null } = {}) {
  const app = contract?.app ?? {};
  const views = Array.isArray(app.views) ? app.views : [];
  const undrawable = [];
  const declaredByEntity = new Map();
  const askedFor = provenance instanceof Map
    ? provenance
    : new Map(Object.entries(provenance ?? {}));
  // Every entity some View renders, whatever that View declares. Not the same question as
  // `declaredByEntity`, which only counts Views carrying a write verb: a read-only list
  // page is still a page, and an entity with one is built.
  const surfaced = new Set();

  for (const view of views) {
    const verbs = actionVerbsOf(view);
    const kind = canonicalKindFor(view, contract);
    const drawn = capabilitiesOf(kind, audience, view).mutations ?? [];
    for (const entity of viewEntities(view)) {
      surfaced.add(entity);
      const seen = declaredByEntity.get(entity) ?? new Set();
      for (const verb of verbs) seen.add(verb);
      declaredByEntity.set(entity, seen);
    }
    const missing = verbs.filter(verb => !drawn.includes(verb));
    if (missing.length > 0) {
      const requestOwned = viewEntities(view)
        .some(entity => askedFor.get(entity) === 'prompt');
      undrawable.push({
        view: view.id,
        kind,
        ...(requestOwned ? { provenance: 'prompt' } : {}),
        declared: verbs,
        undrawable: missing,
        why: `${view.id} renders as ${kind}, which draws ${drawn.length > 0 ? drawn.join('/') : 'no mutation control'}`,
        fix: `Move ${missing.join('/')} to a List or Detail View over the same entity, or drop it from this View's \`actions\`.`,
      });
    }
  }

  const unsurfaced = [];
  for (const entity of app.entities ?? []) {
    const declared = declaredByEntity.get(entity.name) ?? new Set();
    if (declared.size === 0) continue;
    const missing = grantedVerbsFor(contract, entity.name).filter(verb => !declared.has(verb));
    if (missing.length > 0) {
      unsurfaced.push({
        entity: entity.name,
        ...(askedFor.get(entity.name) === 'prompt' ? { provenance: 'prompt' } : {}),
        maintainedBy: views.filter(view => viewEntities(view).includes(entity.name) && actionVerbsOf(view).length > 0)
          .map(view => view.id),
        granted: grantedVerbsFor(contract, entity.name),
        unsurfaced: missing,
        fix: `Add ${missing.join('/')} to the \`actions\` of a List or Detail View over ${entity.name} `
          + '(`nocode extend`), or withhold the grant the roles do not intend.',
      });
    }
  }

  // The request's own entities that no View renders. Empty whenever the caller passed no
  // provenance, which is every caller holding nothing but a contract.
  const unbuilt = [];
  for (const entity of app.entities ?? []) {
    if (askedFor.get(entity.name) !== 'prompt') continue;
    if (surfaced.has(entity.name)) continue;
    unbuilt.push({
      entity: entity.name,
      label: entity.label ?? entity.name,
      provenance: 'prompt',
      granted: grantedVerbsFor(contract, entity.name),
      why: `${entity.label ?? entity.name} came from the request itself, and no View renders it `
        + '— it exists in the schema and in the domain API and on no page. A pack supplement '
        + 'may stay unused; something the request named may not.',
      fix: `Give ${entity.name} a surface with \`nocode extend <root> --stdin\`, or write to it `
        + `from a page that already exists (\`useRecords('${entity.name}')\`) when it belongs `
        + "inside another entity's page rather than on one of its own.",
    });
  }

  // 读者看得见的活动日志,而没有任何一步会往里写。见 `isActivityLog` 上面那段。
  const frozenLogs = [];
  for (const entity of app.entities ?? []) {
    if (!entity?.name || !surfaced.has(entity.name)) continue;
    if (!isActivityLog(entity.name, entity.label)) continue;
    if (automationWriting(app, entity.name).length > 0) continue;
    const label = entity.label ?? entity.name;
    frozenLogs.push({
      entity: entity.name,
      label,
      surfacedBy: views.filter(view => viewEntities(view).includes(entity.name)).map(view => view.id),
      why: `${label} 是一条活动记录,而这个产品里没有任何 action 或 workflow 写它 —— `
        + '它的页面此后永远只有种子行。有角色被授权「新建」不算数:没有人会手打自己的操作记录。',
      fix: `让产生这条记录的那个动作把它写出来 —— 在 ${entity.name} 上声明一个 `
        + '`create_record` action,由它所记录的那个流程调用(`nocode extend <root> --stdin`);'
        + `或者承认它是参考数据,把 ${entity.name} 的页面从导航里拿掉。`,
      ...(/audit|审计|감사/iu.test(`${entity.name} ${label}`)
        ? {
          note: '服务端已经在写审计轨迹了 —— `manus_domain/repository.ts` 的 `audit()` 每次审批、'
            + '工作流建档和记录命令都往 `manus_audit` 写一行。它和这个契约实体是两张表,而那张表'
            + '至今没有读路径,所以这一页拿不到它。',
        }
        : {}),
    });
  }

  // 按状态命名、而从不被盖上的戳。见 `stampsAState` 上面那段。
  const unstamped = [];
  for (const entity of app.entities ?? []) {
    const stateFields = (entity.fields ?? [])
      .filter(field => field?.type === 'status' || (field?.transitions ?? []).length > 0);
    if (stateFields.length === 0) continue;
    const states = stateFields.flatMap(field => (field.options ?? []).map(option =>
      (typeof option === 'string' ? option : option?.value ?? '')));
    // 任何一条迁移能到达的状态。一个戳记的是到达,不是出发。
    const reached = new Set(stateFields.flatMap(field =>
      (field.transitions ?? []).map(transition => transition?.to).filter(Boolean)));
    const written = fieldsWrittenOn(app, entity);
    for (const field of entity.fields ?? []) {
      const stamped = stampedState(field, states, reached);
      if (stamped === null || written.has(field.name)) continue;
      unstamped.push({
        entity: entity.name,
        field: field.name,
        label: field.label ?? field.name,
        state: stamped,
        why: `${entity.name}.${field.name} 记的是「${stamped}」发生在什么时候,而这个产品里没有`
          + '任何一步写它 —— 记录会推进到那个状态,这一列在每一行都留空。',
        fix: `在通向「${stamped}」的那条迁移上写 \`sideEffects: { ${field.name}: "{{ $now }}" }\``
          + '(`nocode payload derive` 里有这个键的全文)。服务端一直在应用它'
          + '(`transitionSideEffectValues`),缺的只是契约把它说出来。',
      });
    }
  }

  return { undrawable, unsurfaced, unbuilt, frozenLogs, unstamped };
}

// The two authorization gates a hand-authored page silently drops.
//
// Neither of them lives in a page file. Route access is `viewReachableBy(...) →
// <RouteDenied/>` inside `ViewRenderer`, and entity read access is `<ReadGate entity>`
// inside each structure component — so a page rewritten as bespoke JSX goes through
// neither, and loses both at once. The server still refuses the data; what is gone is the
// page's own behaviour, which is the thing an evaluation actually scores (one delivered
// product took a full 15/15 on `Doctor 显示 No access 并返回安全提示`, which is this one
// component).
//
// This is the check that makes "generate the skeleton, then author the landing page"
// safe, and what it reads is *structure*, not vocabulary. The first cut was three
// keyword regexes over the raw file, and every one of them was satisfied by a page that
// performs no check at all: an unused `import { ReadGate } from '@/business'`, a comment
// saying which guard the page ought to have, an `if (false)` branch left behind by a
// debugging session, a bare `const denied = RouteDenied;`. A gate that a page passes by
// mentioning the right word is a gate that certifies its own documentation.
//
// So the source is reduced to what actually runs — comments and the bodies of string,
// template and regex literals blanked — and what is read of the remainder is the body of
// the function the module `export default`s, and nothing else in the file. The proof
// required of it is a *canonical* shape, deliberately narrow:
//
//   route  an `if` among the page's own top-level statements — not nested inside another
//          `if`, a loop or a `try` — whose test, after constant-folding its boolean
//          structure, is exactly `!viewReachableBy(…)`: one surviving term, read negated,
//          and no second one. Its consequent must `return`, and it must be the page that
//          returns there — directly on that branch, rather than a callback or a nested
//          declaration that merely contains the word. That is the same call `ViewNav`
//          filters the navigation with, so a page cannot be reachable there and refused
//          here, or the reverse. `RouteDenied` itself is not looked for: it is a local
//          function inside `ViewRenderer`, not an export, so a hand-authored page
//          necessarily names its refusal something else — requiring the name would be
//          requiring a name nobody can import.
//   read   a `<ReadGate entity={…}>` that is what the page renders: its one unconditional
//          return, with every other return in the body either empty, `null`, `undefined`,
//          that same gate again, or inside a refusal of the page's own that returns on
//          that branch — the same refusal the route guard has to be. Or an `if` over
//          `canRead` of the same shape as the route guard. `ReadGate` *is* exported, so
//          here the element is the ordinary answer and the conditional is the escape hatch
//          for a page that wants its own refusal copy.
//
// Narrow because every widening of it has turned out to be a page that passes without
// guarding. This has been rewritten four times, each time after a review read the code
// rather than the tests, and the rewrites failed in different directions.
//
// The first tried to delete the dead code and then search whatever was left, which is the
// wrong way round: deleting dead code correctly means knowing the language, and every gap
// in that knowledge is a branch that reads as live. Four got through. A `<ReadGate>` in
// the unreachable arm of `false ? … : …` counted, because nothing asked what a ternary's
// arms were conditional on. `if (false && debug || !viewReachableBy(id))` was reported
// unguarded — the opposite error — because a `false &&` operand was blanked out to the
// enclosing bracket, which is not where an operand ends, and the live `||` half went with
// it. `</p>` was read as the start of a regular expression, which on the 1,097 `.tsx`
// files here silently dropped live code in 914 of them. And `rendersThroughRenderer`, the
// sibling question `verify.mjs` waives forge's findings on, had the ternary hole too.
//
// The second asked for a shape instead — the right move — but asked too little of it. It
// checked that a term survived the fold and never checked the sign it survived under, so
// `if (viewReachableBy(id)) return <Denied/>`, which refuses precisely the actors who are
// allowed in, read as a guard. It allowed any number of surviving terms, so
// `if (ready && !viewReachableBy(id))` counted although the page renders unrefused every
// time `ready` is false. And it read the whole file, so a `return <ReadGate …>` inside a
// helper nothing calls was the page's read gate, and an uncalled `return <ViewRenderer …>`
// beside it collected the hand-authored waiver as well.
//
// The third had the shape right and the reachability wrong: it asked which *function* a
// statement belonged to and stopped there, so a guard the page only sometimes reaches
// counted as one it always runs. `if (mode) { if (!viewReachableBy(id)) … }` is the
// rejected `if (mode && !viewReachableBy(id))` written over two lines and it passed, and
// `if (ready) return <ReadGate …>; return <Hero />;` — a page that renders `<Hero />`
// ungated whenever `ready` is false — was read as a page behind a read gate, its
// `<ViewRenderer>` twin collecting the waiver on the same reasoning. It also resolved
// `export default Page;` through the first declaration of that name anywhere in the file,
// so a `const Page` inside a helper could stand in for the page and answer for it.
//
// The fourth read returns properly everywhere except inside the guard it was certifying.
// A refusal's consequent was searched for the word `return`, so `if (!viewReachableBy(id))
// { items.map(x => { return <No/>; }); }` counted as a refusal although it refuses nobody
// — the callback returns to `map` and the page carries on to whatever it renders next —
// and so did a `function deny() { return <No/>; }` declared in the consequent, which
// nothing calls. The two questions the rest of the module already asked of a return, whose
// function it belongs to and whether the branch reaches it, were the two missing here.
//
// That word-search had two readers, and the first cut of the fix reached one of them. The
// other decides which returns a page may perform besides the one that renders it — the
// consequents of its own refusals — and left that way, `if (!canRead(…)) { if (x) return
// <Hero />; }` above a `return <ReadGate …>` still read as a gated page, and the same
// nesting above a `return <ViewRenderer …>` still collected the waiver. Both readers now
// call `returnsOnBranch`, because a page is refusing on a branch or it is not.
//
// What is here now reads one function — the one the module's own `export default` names,
// resolved at module scope — asks for one condition, asks that the page always reach it,
// and reports a gap for everything else: an unparseable test, an unfamiliar export shape,
// a guard behind a conjunct it cannot evaluate, a gate on one branch of two. The only
// dead code it removes is the consequent of an `if` that folds to a constant false, and
// it removes that because a returned element would otherwise be proof of nothing. The
// cost is a page told to write its check the ordinary way; the cost of the alternative is
// a page certified by code that never runs, or runs only sometimes.

// ── Reducing a page to the code that runs ────────────────────────────────────

const OPENERS = '({[';
const CLOSERS = ')}]';

// Where each bracket closes, and which one it closed. One left-to-right pass, because
// the question is asked once per `if` and per `{`, and re-scanning per question is how a
// linear check becomes a quadratic one on a 1,300-line page.
function bracketScan(code) {
  const closeOf = new Map();
  const openOf = new Map();
  const stack = [];
  for (let index = 0; index < code.length; index += 1) {
    const character = code[index];
    if (OPENERS.includes(character)) stack.push(index);
    else if (CLOSERS.includes(character)) {
      const open = stack.pop();
      if (open !== undefined) {
        closeOf.set(open, index);
        openOf.set(index, open);
      }
    }
  }
  return { closeOf, openOf };
}

// A `/` opens a regular expression only where a value may begin. Checked because a
// blanked regex body is the one place a `//` or `/*` can appear without being a comment —
// `/https:\/\//` otherwise eats the rest of its line, and the line it eats may be the
// guard.
//
// `<` is deliberately absent: in TSX `</` is a closing tag, and reading it as a regex
// opener made the scanner swallow from the first `</p>` to the next `/` on the line —
// which on a page of markup is most of the page. `}` is absent for the same reason
// (`{a}/{b}`), and `)` and `]` because `f(x) / 2` and `a[0] / 2` are division. The cost
// of each absence is a genuine regex read as division and left unblanked; the cost of
// including them is live markup blanked away. Both are bounded by the scan stopping at
// the newline — a regex literal cannot span one — so an ambiguity damages its own line
// and no other, and `STATEMENT_POSITION` below is what stops an unblanked regex body
// from spelling a guard.
//
// Measured, on the 1,097 `.tsx` files in this repository: with `<` and `}` in the set the
// scanner silently dropped live code in 914 of them, and in the other direction — text it
// should have blanked and did not — in none. `tests/fragment-syntax.mjs` reached the same
// two exclusions from the other end, over 695 files, and its comment names the same two
// shapes: `</div>` and `{expr}/{expr}`.
const VALUE_POSITION = /[(,=:[!&|?{;+\-*%~^>]$|\b(?:return|typeof|instanceof|in|of|case|do|else|yield|await|new|delete|void)$/u;

/**
 * The page's source with everything that is not executable code blanked out: line and
 * block comments, the bodies of string, template and regex literals. Delimiters are kept
 * so the result still parses the way the original did; only the contents go.
 *
 * @param {string} source
 * @returns {string}
 */
export function liveCode(source) {
  const text = String(source ?? '');
  let out = '';
  let tail = '';
  const emit = character => {
    out += character;
    tail = (tail + character).slice(-16);
  };
  let index = 0;
  while (index < text.length) {
    const character = text[index];
    const after = text[index + 1];
    if (character === '/' && after === '/') {
      while (index < text.length && text[index] !== '\n') index += 1;
      continue;
    }
    if (character === '/' && after === '*') {
      index += 2;
      while (index < text.length && !(text[index] === '*' && text[index + 1] === '/')) index += 1;
      index += 2;
      emit(' ');
      continue;
    }
    if (character === '"' || character === '\'' || character === '`') {
      // 单引号与双引号字符串**不能跨行** —— 未转义的换行在两者里都是语法错误。而 JSX 正文里
      // 的撇号写起来一模一样:`<p>A parent's figure is the sum of the …</p>` 里那一个 `'`
      // 从这里一路吞到文件后面某处的下一个引号,连同中间的活代码一起。整页因此读不出它自己的
      // 守卫:`pageGuards` 的两问都答 false,`judge --business` 记一条 `authorizationGuardMissing`
      // blocker,整份交付 disqualified —— 而那一页的 `viewReachableBy` 与 `<ReadGate>` 一个字
      // 没少。实测最小复现就是往一段 JSX 文本里加一个撇号。
      //
      // 与这个文件对正则的处理同一条道理,它的注释已经写过:「扫描停在换行 —— 一处歧义只损伤
      // 自己那一行,不损伤别的行」。没闭合就不是字符串,把这个引号当普通字符放过去。
      // 反引号照旧跨行,模板字面量本来就可以。
      //
      // 全树标定(758 个 `.tsx`):输出改变 6 个文件,方向全部是**改动后多保留活代码**
      // (465 到 12,371 字符,`ComponentShowcase.tsx` 最多),没有一个反向。
      let scan = index + 1;
      let closed = false;
      while (scan < text.length) {
        if (text[scan] === '\\') { scan += 2; continue; }
        if (text[scan] === character) { closed = true; break; }
        if (character !== '`' && text[scan] === '\n') break;
        scan += 1;
      }
      if (!closed) { emit(character); index += 1; continue; }
      index = scan + 1;
      emit(character);
      emit(character);
      continue;
    }
    const trailing = tail.replace(/\s+$/u, '');
    if (character === '/' && (trailing === '' || VALUE_POSITION.test(trailing))) {
      index += 1;
      let inClass = false;
      while (index < text.length && text[index] !== '\n') {
        const inside = text[index];
        if (inside === '\\') { index += 2; continue; }
        if (inside === '[') inClass = true;
        else if (inside === ']') inClass = false;
        else if (inside === '/' && !inClass) break;
        index += 1;
      }
      index += 1;
      while (index < text.length && /[a-z]/u.test(text[index])) index += 1;
      emit('/');
      emit('/');
      continue;
    }
    emit(character);
    index += 1;
  }
  return out;
}

// ── Can this test still be true, and is it exactly the question? ─────────────

// The grammar an `if` test has to fit: `&&`, `||`, `!`, parentheses, and opaque atoms.
// Everything inside an atom — a call and its arguments, a member chain, a comparison —
// is text this never interprets, because it never has to: the only question is what the
// boolean skeleton around it leaves behind.
//
// A test that does not fit returns null and the guard is not claimed. That is the whole
// safety argument, and it is why this is a tokenizer rather than another regex: an
// unrecognised construct fails closed instead of matching by accident.
function tokenizeTest(text) {
  const tokens = [];
  let index = 0;
  // True where a value may begin: the start, or just after `!`, `&&`, `||` or `(`. It is
  // also what tells a grouping `(` from a call's argument list — `(` here is a group,
  // `(` mid-atom belongs to whatever it is calling.
  let expectValue = true;
  while (index < text.length) {
    const character = text[index];
    if (/\s/u.test(character)) { index += 1; continue; }
    if (character === '!' && text[index + 1] !== '=') {
      tokens.push('!');
      index += 1;
      expectValue = true;
      continue;
    }
    if (character === '&' && text[index + 1] === '&') {
      if (expectValue) return null;
      tokens.push('&&');
      index += 2;
      expectValue = true;
      continue;
    }
    if (character === '|' && text[index + 1] === '|') {
      if (expectValue) return null;
      tokens.push('||');
      index += 2;
      expectValue = true;
      continue;
    }
    if (character === ')') {
      if (expectValue) return null;
      tokens.push(')');
      index += 1;
      expectValue = false;
      continue;
    }
    if (character === '(' && expectValue) {
      tokens.push('(');
      index += 1;
      continue;
    }
    if (!expectValue) return null;
    // An atom: everything up to the next `&&`, `||` or unmatched `)` at this level.
    const start = index;
    let depth = 0;
    for (; index < text.length; index += 1) {
      const inside = text[index];
      if (OPENERS.includes(inside)) depth += 1;
      else if (CLOSERS.includes(inside)) {
        if (depth === 0) break;
        depth -= 1;
      } else if (depth === 0
        && ((inside === '&' && text[index + 1] === '&')
          || (inside === '|' && text[index + 1] === '|'))) break;
    }
    const atom = text.slice(start, index).trim();
    // A conditional inside an atom is a second boolean structure this does not read, and
    // `cond ? false : x` is exactly the shape that would slip past it. `?.` and `??` are
    // ordinary member access and defaulting, and stay atoms.
    if (atom === '' || /\?(?![.?])/u.test(atom)) return null;
    tokens.push({ atom });
    expectValue = false;
  }
  return expectValue ? null : tokens;
}

// Every literal, not just `false` and `true`: a truthy operand of an `||` short-circuits
// past the call the same way a falsy operand of an `&&` does, so `if (1 || !viewReachableBy(x))`
// has to fold to a constant rather than to a live term that happens to mention the call.
// Falsy is tested first, so `0` and `0n` do not fall through to the numeric truthy form.
//
// `''` is here because `liveCode` empties string bodies, which makes every string literal
// read as the empty one. That is the harmless direction — a bare `'debug' && …` folds to
// false and the guard is reported rather than claimed — and it never reaches an atom like
// `role !== 'admin'`, which stays one live term whatever its body says.
const FALSY_LITERAL = /^(?:false|null|undefined|NaN|-?0n?|''|""|``)$/u;
const TRUTHY_LITERAL = /^(?:true|-?\d+n?|\[\]|\{\})$/u;

// `x === false` and `false == x` are `!x` written out, and a page is entitled to write it
// that way. The lookbehind and lookahead are what keep `x !== false`, `x >= false` and
// `x ==== false` out: only a `==` or `===` with no other operator character welded to it
// is this comparison.
const FALSE_COMPARISON = /^(?:(.+?)\s*(?<![=!<>])===?(?!=)\s*false|false\s*(?<![=!<>])===?(?!=)\s*(.+))$/u;

function parseTest(tokens) {
  let at = 0;
  const parseOr = () => {
    const parts = [parseAnd()];
    while (tokens[at] === '||') { at += 1; parts.push(parseAnd()); }
    if (parts.includes(null)) return null;
    return parts.length === 1 ? parts[0] : { or: parts };
  };
  const parseAnd = () => {
    const parts = [parseUnary()];
    while (tokens[at] === '&&') { at += 1; parts.push(parseUnary()); }
    if (parts.includes(null)) return null;
    return parts.length === 1 ? parts[0] : { and: parts };
  };
  const parseUnary = () => {
    if (tokens[at] === '!') { at += 1; const inner = parseUnary(); return inner && { not: inner }; }
    const token = tokens[at];
    if (token === '(') {
      at += 1;
      const inner = parseOr();
      if (inner === null || tokens[at] !== ')') return null;
      at += 1;
      return inner;
    }
    if (token === undefined || typeof token === 'string') return null;
    at += 1;
    return token;
  };
  const tree = parseOr();
  return tree !== null && at === tokens.length ? tree : null;
}

// `!` over a folded test. A single live term keeps its identity and flips its sign — that
// sign is the whole point, because `viewReachableBy(id)` and `!viewReachableBy(id)` are
// the same call and opposite guards. `!(a && b)` is not distributed: a test with more
// than one live term is refused whatever its signs are, so there is nothing to get right.
function negate(folded) {
  if (folded.constant !== undefined) return { constant: !folded.constant };
  const [only] = folded.terms;
  return folded.terms.length === 1
    ? { terms: [{ negated: !only.negated, atom: only.atom }] }
    : folded;
}

function foldAtom(text) {
  const atom = text.replace(/\s+/gu, ' ').trim();
  if (FALSY_LITERAL.test(atom)) return { constant: false };
  if (TRUTHY_LITERAL.test(atom)) return { constant: true };
  const compared = FALSE_COMPARISON.exec(atom);
  if (compared) return negate(foldAtom(compared[1] ?? compared[2]));
  return { terms: [{ negated: false, atom }] };
}

// Folded to one of: `{ constant: boolean }`, or `{ terms: [{negated, atom}, …] }` naming
// every term whose value the answer still depends on, with the sign it is read under.
// `false && x` folds to a constant and `false && x || y` folds to `y` — the operand of a
// dead `&&` is that operand alone, not everything up to the enclosing bracket.
function foldTest(node) {
  if (node.atom !== undefined) return foldAtom(node.atom);
  if (node.not) return negate(foldTest(node.not));
  const parts = (node.and ?? node.or).map(foldTest);
  const short = node.and ? false : true;
  if (parts.some(part => part.constant === short)) return { constant: short };
  const terms = parts.flatMap(part => part.terms ?? []);
  return terms.length === 0 ? { constant: !short } : { terms };
}

// `{ constant: … }` or `{ terms: [{negated, atom}, …] }` for the source between an `if`'s
// parentheses, or null when the test does not fit the grammar.
function foldedTest(test) {
  const tokens = tokenizeTest(test);
  if (tokens === null) return null;
  const tree = parseTest(tokens);
  return tree === null ? null : foldTest(tree);
}

// ── The one condition a refusal is accepted in ───────────────────────────────

// The permission questions, and the atom has to be the whole call rather than contain it:
// `viewReachableBy(id) && ready` reaching this as one atom would otherwise read as the
// bare call. (It cannot — the tokenizer splits on `&&` — but `viewReachableBy(id) + 1`
// could, and the guard it would certify is arithmetic.)
const REACHABILITY_HEAD = /^(?:[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)*\.)?viewReachableBy\s*\(/u;
const READ_HEAD = /^(?:[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)*\.)?canRead\s*\(/u;
// `canRead` is a boolean field on `usePermissions()`'s result as often as it is a call,
// so a plain member chain ending in it is the same question.
const READ_REFERENCE = /^(?:[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)*\.)?canRead$/u;

function callsExactly(atom, head) {
  const match = head.exec(atom);
  if (!match) return false;
  let depth = 0;
  for (let index = match[0].length - 1; index < atom.length; index += 1) {
    if (atom[index] === '(') depth += 1;
    else if (atom[index] === ')') {
      depth -= 1;
      if (depth === 0) return index === atom.length - 1;
    }
  }
  return false;
}

const ASKS_REACHABILITY = atom => callsExactly(atom, REACHABILITY_HEAD);
const ASKS_READ = atom => READ_REFERENCE.test(atom) || callsExactly(atom, READ_HEAD);

/**
 * Whether an `if` test is a refusal of exactly this permission and nothing else.
 *
 * One live term, read negated, and that term is the permission call. Everything else is
 * refused, and the two interesting refusals are opposite mistakes:
 *
 *   `if (viewReachableBy(id)) return <Denied/>` asks the right question and acts on the
 *   wrong answer — it refuses precisely the actors allowed in. A check that only asked
 *   whether the term survives folding cannot see that, because the term is identical.
 *
 *   `if (ready && !viewReachableBy(id)) return <Denied/>` is the right refusal behind a
 *   value this cannot read. Whatever `ready` is, the page renders unrefused whenever it
 *   is false, and a guard that runs on some renders is not a guard. `ViewRenderer`'s own
 *   `!loading && !viewReachableBy(…)` is this shape, and it is safe there only because
 *   what follows the guard is a spinner rather than the data — which is a fact about the
 *   rest of that file, not about the condition. So it is refused here too, and a page
 *   that wants to wait for its data refuses first and waits after.
 *
 * @param {string} test the source between the test's parentheses, already `liveCode`d
 * @param {(atom: string) => boolean} asks
 */
function refusesExactly(test, asks) {
  const folded = foldedTest(test);
  if (folded?.terms === undefined || folded.terms.length !== 1) return false;
  const [term] = folded.terms;
  return term.negated && asks(term.atom);
}

// ── Which code is the page's own ─────────────────────────────────────────────

// Where the statement after an `if (...)` ends: its block, or its single statement.
function consequentEnd(code, from, closeOf) {
  let index = from;
  while (index < code.length && /\s/u.test(code[index])) index += 1;
  if (code[index] === '{') {
    const close = closeOf.get(index);
    return close === undefined ? code.length : close + 1;
  }
  let depth = 0;
  for (; index < code.length; index += 1) {
    const character = code[index];
    if (OPENERS.includes(character)) depth += 1;
    else if (CLOSERS.includes(character)) {
      if (depth === 0) return index;
      depth -= 1;
    } else if (character === ';' && depth === 0) return index + 1;
  }
  return code.length;
}

// `if` as a statement, never `x.if(` and never the tail of an identifier. `if` cannot
// appear in expression position in JavaScript, so a word boundary that is not a property
// access is the whole test.
const IF_STATEMENT = /(^|[^\w$.])if\s*\(/gu;

// What an `if` statement may follow. Measured rather than guessed: across the 9,270
// `if (` statements in this repository's 1,888 `.ts`, `.tsx` and `.mjs` files the
// preceding significant token is `;` (5,193), `{` (2,107), `}` (1,621), `else` (319) or
// `)` (30), and nothing else — no bare newline, so no semicolon-free style to allow for.
// `:` is in the set for a `switch` case, the one statement position the repository
// happens not to use.
//
// This is also what stops a regular expression from spelling a guard. `liveCode` reads a
// `/` after `}`, `)`, `]` or `<` as division and leaves the text alone, because in TSX
// each of those is far more often `{a}/{b}`, `f(x) / 2`, `a[0] / 2` or `</div>` than a
// literal — and one of the readings blanks live markup. The residue is a regex body left
// live, and `/if (!viewReachableBy(x)) return/` is a body that would otherwise read as
// the guard itself. It cannot here: the character before its `if` is the opening `/`.
const STATEMENT_POSITION = /(?:^|[;{}):]|\belse)$/u;

function atStatementPosition(code, start) {
  return STATEMENT_POSITION.test(code.slice(0, start).replace(/\s+$/u, ''));
}

// A `{` after `)` is either a function body or a control statement's block, and nothing
// else in the language — so the control keywords are the whole exception list. A `{`
// after `=>` is always a function body; a `{` after anything else (`try`, `else`, `do`,
// an object literal, a JSX expression container, a class body) is not.
const CONTROL_HEAD = /(?:^|[^\w$.])(?:if|for|while|switch|catch)$/u;

function opensFunctionBody(code, brace, openOf) {
  let before = code.slice(0, brace).replace(/\s+$/u, '');
  if (before.endsWith('=>')) return true;
  if (!before.endsWith(')')) {
    // A return-type annotation sits between the parameter list and the body:
    // `export default function Page(): JSX.Element {`. Step over it and ask again.
    const annotation = /:[^;{}()=]*$/u.exec(before);
    if (annotation === null) return false;
    before = before.slice(0, annotation.index).replace(/\s+$/u, '');
    if (!before.endsWith(')')) return false;
  }
  const open = openOf.get(before.length - 1);
  return open !== undefined && !CONTROL_HEAD.test(code.slice(0, open).replace(/\s+$/u, ''));
}

/**
 * For every offset: the `{` of the innermost function whose body contains it, or -1, and
 * how deep in braces it sits.
 *
 * The scope is what makes a `return` the page's own. A page whose only
 * `return <ReadGate …>` sits inside a helper it never calls has no read gate — the helper
 * is dead code with a `return` in it — and before this the helper's `return` was
 * indistinguishable from the page's, which also handed the file `verify.mjs`'s
 * hand-authored waiver.
 *
 * The depth is what makes a *declaration* the module's own, and it counts every `{`,
 * function or not: `export default Page;` names the `Page` declared at module scope, and
 * a `const Page` inside a helper is a different binding the name never reaches. A `}` is
 * recorded at the depth of what it closes, so a body's `{` and its statements agree.
 */
function functionScopes(code, openOf) {
  const scopes = new Int32Array(code.length).fill(-1);
  const braceDepth = new Int32Array(code.length);
  const braces = [];
  const enclosing = [];
  let current = -1;
  let depth = 0;
  for (let index = 0; index < code.length; index += 1) {
    const character = code[index];
    if (character === '{') depth += 1;
    scopes[index] = current;
    braceDepth[index] = depth;
    if (character === '{') {
      const opens = opensFunctionBody(code, index, openOf);
      braces.push(opens);
      if (opens) { enclosing.push(current); current = index; }
    } else if (character === '}') {
      depth -= 1;
      if (braces.pop()) current = enclosing.pop() ?? -1;
    }
  }
  return { scopes, braceDepth };
}

const DEFAULT_EXPORT = /(?:^|[^\w$.])export\s+default\s+/u;

function skipSpace(code, from) {
  let index = from;
  while (index < code.length && /\s/u.test(code[index])) index += 1;
  return index;
}

// The body of the function at `from`, in any of the spellings a page is written in:
// `function Page(…)`, `(props) => …`, `props => …`, each optionally `async`, and the
// arrow with an expression body rather than a block. Anything else is null, and null is
// a reported gap — this would rather send an author back to the ordinary shape than
// guess which of a file's functions is the page.
function functionBodyAt(code, closeOf, from) {
  let at = skipSpace(code, from);
  if (/^async[\s(]/u.test(code.slice(at))) at = skipSpace(code, at + 'async'.length);
  if (/^function[\s(<*]/u.test(code.slice(at))) {
    // The parameter list, over an optional name and an optional type parameter list. A
    // statement boundary in between means the `(` belongs to something else.
    const parameters = code.indexOf('(', at);
    if (parameters === -1 || /[;{}]/u.test(code.slice(at, parameters))) return null;
    const close = closeOf.get(parameters);
    if (close === undefined) return null;
    at = skipSpace(code, close + 1);
    // `function Page(): JSX.Element {` — step over the return type to the body.
    if (code[at] === ':') at = code.indexOf('{', at);
  } else {
    // `(props) => …` or `props => …`, and the arrow has to be adjacent to the
    // parameters: an `=>` further down the file belongs to some other function.
    let afterParameters;
    if (code[at] === '(') {
      const close = closeOf.get(at);
      if (close === undefined) return null;
      afterParameters = close + 1;
    } else {
      const name = /^[A-Za-z_$][\w$]*/u.exec(code.slice(at));
      if (name === null) return null;
      afterParameters = at + name[0].length;
    }
    const arrow = /^\s*(?::[^;={}]*)?=>/u.exec(code.slice(afterParameters));
    if (arrow === null) return null;
    at = skipSpace(code, afterParameters + arrow[0].length);
    if (code[at] !== '{') {
      // A concise body: the expression *is* the return, and it runs to the end of the
      // statement. No `if` can live in one, so only the returned element is readable here.
      let depth = 0;
      let end = at;
      for (; end < code.length; end += 1) {
        if (OPENERS.includes(code[end])) depth += 1;
        else if (CLOSERS.includes(code[end])) depth -= 1;
        else if (code[end] === ';' && depth === 0) break;
      }
      return { block: false, scope: -1, start: at, end };
    }
  }
  if (code[at] !== '{') return null;
  const close = closeOf.get(at);
  return close === undefined ? null : { block: true, scope: at, start: at, end: close };
}

/**
 * The body of the page — the function this module reads, and the only one it reads.
 *
 * `export default function Page() {…}` is what the scaffold writes and what a hand-
 * authored page is asked for; `export default Page;` after a `function` or `const`
 * declaration resolves through the name. Every other spelling returns null and every
 * guard is reported absent, which is the fail-closed direction: a page whose shape this
 * cannot find is a page whose guards it cannot prove.
 */
function pageBody(code, closeOf, braceDepth) {
  const marker = DEFAULT_EXPORT.exec(code);
  if (marker === null) return null;
  const from = marker.index + marker[0].length;
  const named = /^([A-Za-z_$][\w$]*)\s*;/u.exec(code.slice(from));
  if (named === null) return functionBodyAt(code, closeOf, from);
  const name = named[1].replace(/[$]/gu, '\\$&');
  const declarations = new RegExp(
    `(?:^|[^\\w$.])(function\\s+${name}\\s*[(<]|(?:const|let|var)\\s+${name}\\s*(?::[^=;]*)?=)`,
    'gu',
  );
  for (const declared of code.matchAll(declarations)) {
    const head = declared.index + declared[0].length - declared[1].length;
    // Module scope, and nowhere else. `export default Page;` names the module's `Page`; a
    // `const Page` inside a helper is a different binding that the export never reaches,
    // and taking the first declaration of the name anywhere in the file let one shadow
    // the page — reading a helper's guards, and its `<ViewRenderer>`, as the page's own.
    if (braceDepth[head] !== 0) continue;
    // A `function` declaration is read from its keyword; an assignment, from after its `=`.
    return functionBodyAt(code, closeOf,
      declared[1].startsWith('function') ? head : declared.index + declared[0].length);
  }
  return null;
}

// ── Which of the page's statements run unconditionally ───────────────────────

// Every control statement's consequent, as a range. A `return` inside one of these runs
// only when a condition holds, and brace depth alone cannot say which: `if (x) return
// null;` puts its `return` at exactly the depth of the statement after it.
//
// The parenthesised forms hand their consequent the text after the matching `)`; the bare
// ones (`else`, `do`, `try`, `finally`) hand it the text after the keyword. A block
// consequent is marked as well as counted by depth, which costs nothing and keeps the two
// readings from disagreeing. Over-marking is the safe direction wherever this is used: a
// return wrongly called conditional is a guard wrongly reported absent.
const CONTROL_STATEMENT = /(^|[^\w$.])(?:(?:if|for|while|switch|catch)\s*\(|(?:else|do|try|finally)\b)/gu;

function controlledRanges(code, closeOf, body) {
  const ranges = [];
  for (const match of code.matchAll(CONTROL_STATEMENT)) {
    const start = match.index + match[1].length;
    if (start < body.start || start >= body.end) continue;
    let from = match.index + match[0].length;
    if (code[from - 1] === '(') {
      const close = closeOf.get(from - 1);
      if (close === undefined) continue;
      from = close + 1;
    }
    ranges.push([from, consequentEnd(code, from, closeOf)]);
  }
  return ranges;
}

const RETURN_STATEMENT = /(^|[^\w$.])return\b/gu;

// Every `return` the page itself performs, with what it returns — to the first `;`
// outside brackets, or to whatever bracket ends the statement without one.
function returnStatements(code, scopes, body) {
  const found = [];
  for (const match of code.matchAll(RETURN_STATEMENT)) {
    const at = match.index + match[1].length;
    if (scopes[at] !== body.scope) continue;
    let depth = 0;
    let end = at + 'return'.length;
    for (; end < code.length; end += 1) {
      const character = code[end];
      if (OPENERS.includes(character)) depth += 1;
      else if (CLOSERS.includes(character)) {
        if (depth === 0) break;
        depth -= 1;
      } else if (character === ';' && depth === 0) break;
    }
    found.push({ at, value: code.slice(at + 'return'.length, end).trim() });
  }
  return found;
}

/**
 * Whether the page itself returns on the branch whose statement begins at `from`.
 *
 * Searching the consequent for the word `return` reads the text rather than the page.
 * `if (!viewReachableBy(id)) { items.map(x => { return <No/>; }); }` refuses nobody: the
 * callback returns to `map`, and the page goes on to render whatever it renders next. A
 * `function deny() { return <No/>; }` declared in the consequent refuses nobody either,
 * because nothing calls it. Both spelled a guard that certified the page and did nothing.
 *
 * So the branch is asked the two questions the rest of this module asks of a return:
 * whose function it belongs to — `returns` holds the page's own and no others — and
 * whether the branch arrives at it without a further condition in the way.
 */
function returnsOnBranch(page, from) {
  const { code, closeOf, braceDepth, controlled, returns } = page;
  const at = skipSpace(code, from);
  const end = consequentEnd(code, from, closeOf);
  // One measurement for both spellings of a consequent: a block's `{` is recorded at the
  // depth of the statements inside it, and a lone statement sits at its own.
  const level = braceDepth[at];
  return returns.some(one => one.at >= at && one.at < end
    && braceDepth[one.at] === level
    // The consequent's own range starts at or before `at`, so `start > at` reads the
    // control statements *within* the branch and never the `if` this belongs to.
    && !controlled.some(([start, stop]) => start > at && one.at >= start && one.at < stop));
}

// ── The canonical guard shapes ───────────────────────────────────────────────

// An `if` in the page's own body that refuses on `asks` and returns instead of falling
// through. The `return` is what makes it a guard rather than a mention: a call whose
// answer changes nothing decides nothing.
function refusesOn(page, asks) {
  const { code, closeOf, scopes, body, topLevel } = page;
  if (!body.block) return false;
  for (const match of code.matchAll(IF_STATEMENT)) {
    const start = match.index + match[1].length;
    // The page's own statements, not a helper's — and the ones it always runs. An `if`
    // nested inside another `if` is `if (mode && !viewReachableBy(…))` spelled over two
    // lines: a guard that runs only when `mode` does, which is not a guard on the route.
    // The same reasoning that rejects the unknown conjunct rejects the nesting.
    if (scopes[start] !== body.scope || !topLevel(start)) continue;
    const open = match.index + match[0].length - 1;
    const close = closeOf.get(open);
    if (close === undefined) continue;
    // Strict here and deliberately absent from `withoutDeadConsequents` below: the two
    // uncertainties point opposite ways. An `if` this is unsure about must not be
    // *claimed* as a guard, and an `if` that pass is unsure about must still be *blanked*.
    if (!atStatementPosition(code, start)) continue;
    if (!refusesExactly(code.slice(open + 1, close), asks)) continue;
    if (returnsOnBranch(page, close + 1)) return true;
  }
  return false;
}

// An element reached through a `?`, a `&&` or a wrapper may or may not be rendered, and
// this cannot tell which — so it does not pretend to. `return false ? <ReadGate …> :
// <Hero/>` is the shape that made the difference matter, and `function Unused() { return
// <ReadGate …>; }` beside a page that renders something else is the shape that made the
// *scope* matter.
const RENDERER_ELEMENT = '<ViewRenderer[\\s/>]';

// The eleven surfaces `ViewRenderer` dispatches to, handed a View directly by a page.
//
// "The generic surface, plus a header of my own" is the most ordinary thing an author
// wants, and it was the one shape this flow punished: a page rendering `<EntityListView
// view={view} />` is not `<ViewRenderer>`, so every `projection` finding was reinstated
// against it — `missing empty state`, `missing create entry`, `missing create fields` —
// all of them about markup that very component draws. The repair on offer was to
// hand-roll what it already renders.
const SURFACE_ELEMENT = '<(?:EntityList|EntityDetail|Board|Calendar|Timeline|Form|Chart'
  + '|Gallery|Attachments|Dashboard|ToCLanding)View[\\s/>]';

// The nine of them that put the entity's result behind `ReadGate`. Read off the sources
// rather than assumed: `GalleryView` and `AttachmentsView` carry no `ReadGate` of their own
// and are `EntityListView` in another layout, so they inherit it; `FormView` skips it
// deliberately (a create-only submission surface is the ordinary shape of a public form)
// and `ToCLandingView` has none because a landing page is the shop window.
//
// Route access is on neither list, and that is the point of having two. `ViewRenderer`
// refuses an unreachable route before it dispatches; not one of these components does, so
// a page that renders a surface directly still owes its reader the refusal. Folding this
// into `rendersThroughRenderer` would have skipped the page in `pageGuardGaps` entirely and
// waived the route gate in silence — the shape of false green this file exists to close.
const READ_GATED_SURFACE = '<(?:EntityList|EntityDetail|Board|Calendar|Timeline|Chart'
  + '|Gallery|Attachments|Dashboard)View[\\s/>]';
const READ_GATE_ELEMENT = '<ReadGate\\b[^>]*\\bentity\\b';

// What a `return` other than the page's own may return without the page having a path
// around its gate: nothing at all, or nothing to render.
const HARMLESS_RETURN = /^(?:null|undefined)?$/u;

/**
 * Whether the page renders `element` on every path on which it renders anything.
 *
 * A `return` somewhere in the page's body was the old question, and it answered a
 * different one: `if (ready) return <ReadGate …>; return <Hero />;` is a return position
 * in the page's own body, and the page it describes renders `<Hero />` ungated whenever
 * `ready` is false. The same shape around `<ViewRenderer>` collected `verify.mjs`'s
 * hand-authored waiver for a page that mostly is not the scaffold's.
 *
 * What a gate needs is that no path escapes it, so this asks for the canonical shape and
 * reports everything else: exactly one unconditional return, which is the element, and
 * every other return in the body either empty, `null`, `undefined`, that same element
 * again, or inside a refusal of the page's own.
 *
 * The scaffold's three lines are that shape — `if (!view) return null;` above `return
 * <ViewRenderer view={view} />;` — and so is the gated page the fix text asks for, whose
 * `if (!viewReachableBy(…)) return <YourDenial />;` is a refusal rather than a way past
 * the gate. `if (loading) return <Spinner />;` above the gate is not, and reports as
 * ungated: whether a `<Spinner />` shows the entity's rows is a question about a
 * component this cannot read, and the answer it would have to assume is the unsafe one.
 */
function returnsDirectly(page, element) {
  const { code, body, topLevel, returns } = page;
  const isElement = new RegExp(`^\\(?\\s*${element}`, 'u');
  // A concise arrow body is the whole return, and there is no other path through it.
  if (!body.block) return isElement.test(code.slice(body.start, body.end).trim());
  const unconditional = returns.filter(one => topLevel(one.at));
  if (unconditional.length !== 1 || !isElement.test(unconditional[0].value)) return false;
  const refusals = refusalRanges(page);
  return returns.every(one => topLevel(one.at)
    || HARMLESS_RETURN.test(one.value)
    || isElement.test(one.value)
    || refusals.some(([from, to]) => one.at >= from && one.at < to));
}

// The consequents of the page's own refusals. A `return` inside one of these returns a
// denial, which is why a page may refuse an unreachable route on the line above its gate
// without that gate ceasing to cover everything the page renders.
//
// A refusal by the same reading `refusesOn` uses, and for the same reason: what earns the
// excuse is a branch that refuses, and a branch whose `return` sits behind a further
// condition does not. `if (!canRead(…)) { if (x) return <Hero />; }` above a
// `return <ReadGate …>` was read as a page behind a read gate that also renders its own
// refusal copy; it is a page that renders `<Hero />` on a path of its own. Asking one
// question in two places and answering it differently is how this file has gone wrong
// before, so the two readers share the answer rather than each computing one.
function refusalRanges(page) {
  const { code, closeOf, scopes, body } = page;
  const ranges = [];
  for (const match of code.matchAll(IF_STATEMENT)) {
    const start = match.index + match[1].length;
    if (scopes[start] !== body.scope) continue;
    const open = match.index + match[0].length - 1;
    const close = closeOf.get(open);
    if (close === undefined) continue;
    if (!atStatementPosition(code, start)) continue;
    const test = code.slice(open + 1, close);
    if (!refusesExactly(test, ASKS_REACHABILITY) && !refusesExactly(test, ASKS_READ)) continue;
    if (!returnsOnBranch(page, close + 1)) continue;
    ranges.push([close + 1, consequentEnd(code, close + 1, closeOf)]);
  }
  return ranges;
}

// The consequent of an `if` whose test folds to a constant false, blanked.
//
// This is the *only* dead code removed, and it is removed because a returned element is
// otherwise proof of nothing: `if (false) return <ReadGate entity="X" />;` is a return
// position in the page's own body, and a check that reads return positions and nothing
// else would certify it. It is not the earlier pass under a new name — that one blanked a
// `false &&` operand out to the enclosing bracket, which is not where an operand ends,
// and swallowed live code after the `||`. This asks `foldTest` where the whole test lands
// and touches nothing whose answer is anything but a constant false.
//
// Blanked in place, so every offset stays where it was and the `else` of a dead `if` —
// which does run — is left alone.
function withoutDeadConsequents(code) {
  const { closeOf } = bracketScan(code);
  let out = code;
  for (const match of code.matchAll(IF_STATEMENT)) {
    const start = match.index + match[1].length;
    const open = match.index + match[0].length - 1;
    const close = closeOf.get(open);
    if (close === undefined) continue;
    if (foldedTest(code.slice(open + 1, close))?.constant !== false) continue;
    const end = consequentEnd(code, close + 1, closeOf);
    out = out.slice(0, start) + ' '.repeat(Math.max(0, end - start)) + out.slice(end);
  }
  return out;
}

function readPage(source) {
  const code = withoutDeadConsequents(liveCode(source));
  const { closeOf, openOf } = bracketScan(code);
  const { scopes, braceDepth } = functionScopes(code, openOf);
  const body = pageBody(code, closeOf, braceDepth);
  if (body === null) return null;
  const controlled = body.block ? controlledRanges(code, closeOf, body) : [];
  const returns = body.block ? returnStatements(code, scopes, body) : [];
  // A statement of the page itself: at the body's own brace depth, and not the consequent
  // of anything. Both halves are needed — a block puts its statements a depth down, and a
  // one-line consequent does not.
  const topLevel = at => braceDepth[at] === braceDepth[body.start]
    && !controlled.some(([from, to]) => at >= from && at < to);
  return { code, closeOf, braceDepth, scopes, body, controlled, returns, topLevel };
}

/**
 * What a page file's own code does about authorization.
 *
 * @param {string} source
 * @returns {{rendersThroughRenderer: boolean, refusesRoute: boolean, refusesRead: boolean}}
 */
// The component a page hands its whole render to, when that is all it does.
//
// `export default function View() { return <RoleConsole />; }` is a page whose guards are
// in `RoleConsole`, and reading only the three lines reports it as having none. It is the
// shape `references/changing-generated-code.md` produces: the compiler keeps writing the
// page file, so an author who wants the file back writes the bespoke part beside it and
// delegates. Measured on exactly that composition — the guards were in the delegate, the
// page was reported unguarded, and the repair the message asks for (put a `ReadGate` in
// the three-line file) guards nothing that was not already guarded.
//
// Sound because it is narrow. Only a page whose *own* body directly returns the element,
// by the same `returnsDirectly` reading the other three answers use, and only a bare
// element: `<RoleConsole />` renders on every render of this route, so the delegate's own
// top-level guards are this page's. A delegation carrying props is still delegation, but a
// page that computes props is doing something, and something is what this must not
// hand-wave past — it stays reported here and the author names the guard.
const BARE_DELEGATION = '<([A-Z]\\w*)\\s*/>';

export function delegatesTo(source) {
  const page = readPage(source);
  if (page === null) return null;
  if (!returnsDirectly(page, BARE_DELEGATION)) return null;
  const { code, body } = page;
  const matched = code.slice(body.start, body.end).match(new RegExp(BARE_DELEGATION, 'u'));
  const component = matched?.[1];
  if (!component || component === 'ViewRenderer') return null;
  // Where it comes from, read off the file's own imports. A default import, aliased or
  // relative; anything else is not something this can follow and the page is reported as
  // it stands.
  const imported = source.match(
    new RegExp(`\\bimport\\s+${component}\\s+from\\s+['"]([^'"]+)['"]`, 'u'),
  );
  return imported?.[1] ? { component, specifier: imported[1] } : null;
}

// The element rendered somewhere in what this page returns, rather than at the head of it.
//
// `returnsDirectly` is the right reading for a *gate*: a `ReadGate` that only one branch
// returns is a gate the other branch walks past. It is the wrong reading for "whose markup
// is this": a page that wraps the surface in a `<div>` with a sentence above it —
// `<div><p>…</p><EntityListView view={view} /></div>`, the most ordinary thing an author
// wants — renders every marker the surface draws, and reading only the head of the return
// reported all of them missing. Measured on exactly that page: `missing empty state`,
// `missing create entry` and `missing create fields`, all three drawn by the component two
// lines down.
//
// Still a *return*, not the file: an element named in an import, a comment or an uncalled
// helper renders nothing, which is the distinction `rendersThroughRenderer` already paid
// for once.
function rendersInReturn(page, element) {
  const isElement = new RegExp(element, 'u');
  return page.returns.some(one => isElement.test(one.value));
}

export function pageGuards(source) {
  const page = readPage(source);
  if (page === null) {
    return {
      rendersThroughRenderer: false, rendersRendererSurface: false,
      refusesRoute: false, refusesRead: false,
    };
  }
  return {
    rendersThroughRenderer: returnsDirectly(page, RENDERER_ELEMENT),
    rendersRendererSurface: returnsDirectly(page, RENDERER_ELEMENT)
      || rendersInReturn(page, SURFACE_ELEMENT),
    refusesRoute: refusesOn(page, ASKS_REACHABILITY),
    refusesRead: returnsDirectly(page, READ_GATE_ELEMENT)
      || rendersInReturn(page, READ_GATED_SURFACE)
      || refusesOn(page, ASKS_READ),
  };
}

/**
 * Whether this page still hands its View to `ViewRenderer` — the one fact the waived
 * `projection`/`authorship` gates are waived on. Exported because `verify.mjs` asks it of
 * the same files and a second copy of the question is a second answer waiting to drift:
 * a page whose only `<ViewRenderer>` is inside a comment is hand-authored, and the copy
 * that read it as generated kept waiving forge's findings against it.
 *
 * Return position in the page's own body, like the guards: a page that reaches
 * `<ViewRenderer>` through a ternary, or from a helper it never calls, is not the
 * scaffold's three-line pass-through, and waiving forge's findings on it because the name
 * appears somewhere that does not run is the same mistake one layer out.
 *
 * @param {string} source
 * @returns {boolean}
 */
export function rendersThroughRenderer(source) {
  return pageGuards(source).rendersThroughRenderer;
}

/**
 * Whether this page's markup is the renderer's — through `ViewRenderer`, or by handing the
 * View to one of the surfaces it dispatches to.
 *
 * What the `projection`/`authorship` waiver asks. Deliberately *not* what `pageGuardGaps`
 * asks: a surface draws the empty state, the create entry and the field projection those
 * gates are about, and refuses no route at all.
 */
export function rendersRendererSurface(source) {
  return pageGuards(source).rendersRendererSurface;
}

// The repair, said once for the whole report rather than once per page.
//
// This paragraph is fixed prose: it argues about the mechanism, not about any one file,
// and it was built into every entry — 1,647 bytes apiece, so a run reporting six
// hand-authored pages spent 9,882 bytes saying the same thing six times, and paid it
// again on every later turn because a tool result stays in the context that follows it.
// That is the defect `summariseWaived` and `omitRepeatedRationale` already closed twice
// over on this same response; the per-entry `why` stays per-entry because it names the
// file and the half that is missing, which is the part that changes.
export const UNGUARDED_FIX = 'Return the page through `<ReadGate entity={…}>` from '
  + '`@/business` — `return <ReadGate entity={…}>…</ReadGate>;` — and refuse an unreachable '
  + 'route with the same call `ViewRenderer` refuses on, as the whole condition: `if '
  + '(!viewReachableBy(view.id, role, navigationRolesFor(view.id), visibleViewIds)) return '
  + '<YourDenial />;`. Do not copy `ViewRenderer`\'s own line, which reads `!loading && '
  + '!viewReachableBy(…)`: that conjunct is accepted there because what follows it is '
  + '`ReadGate`\'s loading skeleton rather than the data, which is a fact about the rest of '
  + 'that file and not about the condition — here it reports as unguarded, and a page that '
  + 'wants to wait for its actor refuses first and waits after. Or render the View through '
  + '`ViewRenderer` and put the bespoke markup in the structure it dispatches to. This reads '
  + 'control flow rather than words, in the body of the `export default` function — resolved '
  + 'at module scope, so a helper that declares the same name is not it — and nowhere else, '
  + 'and only in the plain shape above. Both halves have to hold on every render. The '
  + 'condition must be the negated call by itself, so `if (ready && !viewReachableBy(…))` '
  + 'reports as unguarded: `ready` is a value this cannot read, and the guard it gates is '
  + 'one that may not run. The two statements must be the page\'s own top-level ones, so a '
  + 'guard nested in another `if` reports the same way, and so does `if (ready) return '
  + '<ReadGate …>;` above a `return <Hero />;` — a gate one branch of the page walks past is '
  + 'not a gate. Put the refusal and the gate at the top level of the page, with nothing '
  + 'else returned between them but `null`, and let the refusal return from the page itself, '
  + 'and directly: a `return` inside a callback or a helper declared in the branch returns '
  + 'somewhere else, or to nobody, and one behind a further `if` of its own is a refusal '
  + 'that refuses only sometimes. An unused import, a comment, a dead branch, an uncalled '
  + 'helper that returns `<ReadGate>` and a `<ReadGate>` reached through a ternary all report '
  + 'exactly as an absent guard does.';

/**
 * @param {{file: string, source: string}[]} pages every file under `pages/views`
 */
export function pageGuardGaps(pages) {
  const gaps = [];
  for (const { file, source } of pages) {
    const guards = pageGuards(source);
    if (guards.rendersThroughRenderer) continue;
    const missing = [
      ...(guards.refusesRoute ? [] : ['route access']),
      ...(guards.refusesRead ? [] : ['entity read access']),
    ];
    if (missing.length === 0) continue;
    // `neither X nor Y` reads as `neither route access` when only one half is gone, which
    // is how a real report described `plate-search.tsx`. Both halves missing is the common
    // case and the sentence was written for it alone.
    const lacks = missing.length > 1
      ? `checks neither ${missing.join(' nor ')}`
      : `does not check ${missing[0]}`;
    gaps.push({
      file,
      unguarded: missing,
      why: `${file} is hand-authored — it does not render through \`ViewRenderer\` — and `
        + `${lacks}. The server still refuses the data; the page does not refuse the visit.`,
    });
  }
  return gaps;
}
