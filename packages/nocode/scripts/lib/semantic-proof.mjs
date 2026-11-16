import { mkdir, readFile, writeFile, realpath, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { withAcceptanceLock } from './acceptance-lock.mjs';
import { canonicalKindFor } from '../archetype-map.mjs';
import { requestedCapabilities, CAPABILITY_CLAUSES } from './capability-plan.mjs';
import { navigationTarget } from './navigation-target.mjs';
import {
  approvalEdges, approverClaim, entitiesNamedLiterally, lifecycleMatch, resolveEntity,
  roleDenialsAgainstContract, roleStatement, scopeRow, stateChain,
} from './lifecycle-statement.mjs';

const CAPABILITY_NAMES = new Set(Object.keys(CAPABILITY_CLAUSES));

// A proof ledger is deliberately stricter than requirement tracing. A route, button, or
// contract key proves that a surface exists; it does not prove that a business sentence
// is enforced. Keep this module pure so derive, verify, and repair use the same verdict.

export const PROOF_STATES = new Set(['proved', 'repairable', 'needs-ai', 'blocked']);
export const PROOF_FAMILIES = new Set([
  'invariant', 'workflow', 'authorization', 'capability', 'transaction', 'completeness',
]);

// Family routing. `capability` is deliberately absent from this table: whether a sentence
// asks for a runtime capability is the shared criterion's question, and asking it twice is
// exactly the drift this module used to carry. `familyOf` consults
// `requestedCapabilities` first, so the row can only enter the capability branch when the
// same function that branch uses has already named a capability for it.
const FAMILY_PATTERNS = Object.freeze([
  ['transaction', /(?:同一|一个)?事务|原子(?:性|操作)|回滚|afterCreate|afterTransition/iu],
  // 「权限」不都是授权:「注册车辆时请求**通知权限**」「使用 Notification API,需请求权限」
  // 说的是浏览器向用户要一次许可,是一个能力,不是哪个角色能读能写。语料里这个词前面跟着
  // 通知/请求/相机/位置/存储的,没有一句是授权规则 —— 排在这里,不然那一族要 allow/deny 两侧
  // 证据,一个浏览器许可给不出 denied 那半,永远 needs-ai。
  ['authorization', /字段级|读取权限|readFields|脱敏|仅(?:本人|管理员)|无权|授权|(?<!通知|请求|申请|访问|相机|摄像头|麦克风|位置|定位|存储|Notification\s?)权限(?!请求|申请)/iu],
  ['invariant', /余额.{0,12}(?:为零|清零|等于\s*0)|退款.{0,12}(?:不超过|不得超过)|唯一(?:性)?|只有.{0,24}(?:才|方可)|必须.{0,24}(?:才能|才可)|批准|审批|幂等/iu],
  // 「提交」不是只有一种意思。`提交到代码仓库` 里的它是 git commit,不是把一张单子交上去 ——
  // 而一条「凭据必须走环境变量、不得硬编码或提交到代码仓库」的安全声明被归进 workflow 族之后
  // **永远证不了**:那个族问的是「这次动作的结果发生了没有」,而这句话根本没有动作。它的证据是
  // 一个属性(每条集成都指名一个环境变量、契约与种子里没有任何形如凭据的值),真跑过、回执也在,
  // 判据照旧说「没有可执行的动作结果」,`judge --business` 就一直 disqualified。
  // 语料标定:101 份请求里含「提交」的行 184 条,命中这个否定式的 1 条(0.5%)—— 这不是放宽,
  // 是把一个词的另一种意思从这张表里排掉。和 `chinese-status-words-hit-the-verb-rule`、
  // `explicitFieldPhrases` 的锚点是同一族毛病:中文没有词边界,靠语义属性排除,不靠放宽规则。
  ['workflow', /状态.{0,12}(?:流转|转换|迁移)|工作流|通知|取消|提交(?!到[^\n]{0,8}(?:代码|仓库|版本库|repo|git))|审核/iu],
  ['completeness', /增删改查|\bCRUD\b|筛选|过滤|搜索|列表|详情|表单|看板|日历/iu],
]);

function appOf(definition) {
  return definition?.app ?? definition ?? {};
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function digest(value) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

const execFileAsync = promisify(execFile);
const TAP_SKIPPED = /#\s*(?:skip|todo)\b/iu;

// The generated app picks its own runner and this has to follow it. `node --test` cannot
// execute a vitest suite -- no `describe`/`it`/`expect` globals, and a `.ts` file needs a
// transform -- so a hard-coded runner makes the author write every assertion twice: a
// measured laboratory run passed `vitest run` locally, met a bare `Command failed` here,
// and rewrote the whole file against `node:test` to publish the same receipts.
async function evidenceRunner(appRoot) {
  const entry = path.join(appRoot, 'node_modules/vitest/vitest.mjs');
  if (await realpath(entry).then(() => true, () => false)) return { kind: 'vitest', entry };
  const pkg = await readJson(path.join(appRoot, 'package.json'));
  const declared = /\bvitest\b/u.test(String(pkg?.scripts?.test ?? ''))
    || Boolean(pkg?.devDependencies?.vitest || pkg?.dependencies?.vitest);
  if (declared) {
    throw new Error('semantic evidence runner: this app declares vitest and none is installed');
  }
  return { kind: 'node' };
}

// `node --test` prints a `# pass N` summary; vitest's TAP reporter prints no summary and
// nests, one `ok` per level, indented, with the parent levels opening a brace:
//
//     ok 1 - probe.test.ts # time=25.46ms {
//         ok 1 - acceptance # time=20.07ms {
//             ok 1 - persists the write # time=18.72ms
//             ok 2 - is not run # SKIP
//
// Only the leaves are results. A parent carries no `# SKIP` even when every child has one,
// so counting every `ok` would read a skipped-only suite as passing -- the exact rule this
// is here to hold.
function tapPassCount(stdout) {
  const summary = /^# pass (\d+)\s*$/mu.exec(stdout);
  if (summary) return Number(summary[1]);
  return String(stdout).split('\n')
    .map(line => line.trim())
    .filter(line => /^ok \d+/u.test(line) && !line.endsWith('{') && !TAP_SKIPPED.test(line))
    .length;
}

async function runEvidenceTest(appRoot, absolute) {
  const runner = await evidenceRunner(appRoot);
  const args = runner.kind === 'vitest'
    ? [runner.entry, 'run', '--reporter=tap', '--root', appRoot, absolute]
    : ['--test', '--test-reporter=tap', absolute];
  const result = await execFileAsync(process.execPath, args, {
    cwd: appRoot, maxBuffer: 4 * 1024 * 1024, timeout: 120_000,
    env: Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'NODE_TEST_CONTEXT')),
  });
  if (tapPassCount(result.stdout) < 1) {
    throw new Error('semantic evidence executable reported no passing tests');
  }
  return result;
}
const RUNTIME_RECEIPTS = new Set([
  'counterexample-refused', 'success-persisted', 'atomic',
  'allowed', 'denied', 'masked', 'projected',
]);

export function semanticEvidenceIdentity(requirements = [], definition = {}) {
  return {
    requirementsDigest: digest((requirements ?? []).filter(row => (row?.source ?? 'user') === 'user')),
    contractDigest: digest({ app: appOf(definition), capabilityPlan: definition?.__capabilityPlan ?? definition?.capabilityPlan ?? {} }),
  };
}

// ---------------------------------------------------------------------------
// Receipt lifetime
//
// A receipt says «this requirement's behavior was executed and observed». Whether that
// statement still holds after the contract moves depends on whether *the part of the
// contract this requirement reaches* moved — not on whether any byte of the contract
// moved.
//
// The whole-file `contractDigest` above cannot express that distinction: it is one hash
// over the entire app plus the entire capability plan. `redomain` rewrites the contract
// by definition, so the hash always changes, so `boundEvidence` used to drop *every*
// requirement's receipts at once. Measured consequence: a delivery with 18 proved rows
// ran one `redomain` to retype a single unrelated field and the next `judge --business`
// reported `needsAi=4` with the wording «no requirement-owned runtime evidence» — while
// the tests were present, untouched and green. Re-running `evidence` restored 18/1. The
// receipts were never wrong; the binding was too coarse.
//
// So the binding is per requirement, over the projection of the contract that requirement
// actually names. Two rules make that sound rather than merely narrower:
//
//   1. The projection is derived from the requirement's own `contractKeys` — the entities,
//      views, actions and roles it is filed against, plus the capability plan entries its
//      prose requests. Nothing is whitelisted by name; a key the requirement does not
//      name cannot silently keep a stale receipt alive, and a key it does name invalidates
//      the receipt the moment its declaration changes in any way.
//   2. Global shape still counts. The requirement set itself and the contract-wide
//      switches a row cannot enumerate (locale, auth, roles table) stay in every scope, so
//      a change there invalidates everything, as before.
//
// Invalidation stays destructive — a stale receipt is never read as proof. What changes is
// that it is destructive *per row*, and that the row says so out loud: the reason carries
// «stale …, re-run `nocode evidence`» instead of the wording for a requirement that never
// had a test. That distinction is the whole point; the old message sent authors to write
// tests that already existed.
// ---------------------------------------------------------------------------

function capabilityScope(text) {
  return requestedCapabilities(text).sort();
}

/**
 * The contract projection one requirement's receipt depends on.
 *
 * Only declarations the requirement names, plus the contract-wide shape no row can
 * enumerate. A receipt survives a change outside its own projection and dies inside it.
 *
 * Exported because it is half of an invariant: the writer records this value beside each
 * receipt and the reader recomputes it. Anything that produces receipts must use this same
 * function, or receipts would appear stale the moment they were written.
 */
export function requirementScopeDigest(requirement, definition) {
  const app = appOf(definition);
  const plan = definition?.__capabilityPlan ?? definition?.capabilityPlan ?? {};
  const keys = [...new Set((requirement?.contractKeys ?? []).map(String))].sort();
  const entityNames = new Set();
  const viewIds = new Set();
  const actionIds = new Set();
  const roleIds = new Set();
  for (const key of keys) {
    const [kind, value = ''] = key.split(':', 2);
    if (kind === 'entity') entityNames.add(value);
    else if (kind === 'view') viewIds.add(value);
    else if (kind === 'action') actionIds.add(value);
    else if (kind === 'role') roleIds.add(value);
    else if (kind === 'field') entityNames.add(value.split('.', 2)[0]);
  }
  // A named view drags in the entities it is bound to: the requirement reaches those
  // fields through the surface even when it never spells the entity out.
  const views = allViews(app).filter(view => viewIds.has(view?.id));
  for (const view of views) {
    for (const entity of [view?.entity, ...(view?.entities ?? [])].filter(Boolean)) {
      entityNames.add(entity);
    }
  }
  const entities = (app.entities ?? []).filter(row => entityNames.has(row?.name));
  const actions = (app.actions ?? []).filter(action => actionIds.has(actionId(action)));
  const roles = [...rolesOf(app)].filter(([id]) => roleIds.has(id));
  // Rules are keyed by entity, so a requirement filed against an entity owns the
  // executable rules on it — those are exactly what an invariant receipt observed.
  const rules = allRules(app.rules).filter(rule => entityNames.has(rule?.entity));
  const requested = capabilityScope(requirement?.text);
  return digest({
    keys,
    entities,
    views,
    actions,
    roles,
    rules,
    requested,
    // Capability declarations this requirement's prose reaches, and nothing else.
    capabilities: requested.filter(capability =>
      (plan?.capabilities ?? app.capabilities ?? []).includes(capability)),
    // Contract-wide shape a single row cannot enumerate.
    shape: {
      locale: app.locale ?? null,
      auth: app.auth ?? app.authentication ?? null,
      evalAccess: app.evalAccess ?? null,
      roleIds: [...rolesOf(app).keys()].sort(),
    },
  });
}

/**
 * Receipts that still bind, plus the ids whose receipts went stale.
 *
 * `stale` is returned rather than discarded so the ledger can say which rows lost their
 * evidence and why, instead of presenting them as rows that never had any.
 */
function boundEvidence(requirements, definition, evidence) {
  if (evidence?.schemaVersion !== 2) return { evidence: {}, stale: new Set() };
  const expected = semanticEvidenceIdentity(requirements, definition);
  // The requirement set itself is global: if the sentences moved, every receipt is
  // about a different question and none of them binds.
  if (evidence.requirementsDigest !== expected.requirementsDigest) {
    return { evidence: {}, stale: new Set(Object.keys(evidence.runtime ?? {})) };
  }
  if (evidence.contractDigest === expected.contractDigest) {
    return { evidence, stale: new Set() };
  }
  // The contract moved somewhere. Keep the receipts whose own projection did not.
  const scopes = evidence.scopes ?? {};
  const runtime = {};
  const stale = new Set();
  for (const [id, receipts] of Object.entries(evidence.runtime ?? {})) {
    const requirement = requirements.find(row => (row?.id ?? '') === id);
    const recorded = scopes[id];
    // No recorded scope means the receipt predates per-requirement binding. It cannot be
    // shown to still hold, so it is stale — loudly, not silently.
    if (!requirement || typeof recorded !== 'string'
      || recorded !== requirementScopeDigest(requirement, definition)) {
      stale.add(id);
      continue;
    }
    runtime[id] = receipts;
  }
  return { evidence: { ...evidence, runtime }, stale };
}

function actionId(action) {
  return typeof action === 'string' ? action : action?.id ?? action?.name ?? action?.type ?? null;
}

function allViews(app) {
  const found = [];
  const visit = views => {
    for (const view of views ?? []) {
      if (view?.id) found.push(view);
      visit(view?.views ?? view?.children);
    }
  };
  visit(app?.views);
  return found;
}

function allRules(rules) {
  const found = [];
  const visit = value => {
    if (!value) return;
    if (Array.isArray(value)) return value.forEach(visit);
    if (typeof value !== 'object') return;
    if (value.type || value.effect || value.trigger || value.entity) found.push(value);
    else Object.values(value).forEach(visit);
  };
  visit(rules);
  return found;
}

function rolesOf(app) {
  const declared = app?.roles?.roles ?? app?.roles ?? {};
  return Array.isArray(declared)
    ? new Map(declared.map(role => [role?.id ?? role?.name, role]).filter(([id]) => id))
    : new Map(Object.entries(declared));
}

function contractIndex(definition) {
  const app = appOf(definition);
  const entities = new Map((app.entities ?? []).filter(row => row?.name)
    .map(row => [row.name, row]));
  const views = allViews(app);
  const actions = new Map((app.actions ?? []).map(action => [actionId(action), action])
    .filter(([id]) => id));
  // Snapshot before the view-fallback merge below: those entries are bare CRUD verbs a
  // view already carries as a plain string, not a product-declared action, and matching
  // one against unrelated prose (`create` inside `createdAt`) is a false positive, not a
  // gap -- surfacing it would add a create button to a read-only ChartView.
  const declaredActionIds = new Set(actions.keys());
  for (const view of views) {
    for (const action of view.actions ?? []) {
      const id = actionId(action);
      if (id && !actions.has(id)) actions.set(id, action);
    }
  }
  const roles = rolesOf(app);
  const workflows = new Set((app.workflows ?? [])
    .map(workflow => workflow?.id ?? workflow?.name ?? workflow?.definition?.id)
    .filter(Boolean).map(String));
  const exists = key => {
    const [kind, value = ''] = String(key).split(':', 2);
    // The compiled contract spells this `auth`; `authentication` is a shape no compiled
    // definition has ever carried, so before `auth` was read here the second branch was
    // dead and every product without an `evalAccess` door failed `auth:primary` outright --
    // 42 rows of one measured 38-entity delivery, all of them reported as a missing contract
    // key against a contract that declares `auth: { enabled: true, providers: ['email'] }`.
    if (kind === 'auth') return value === 'primary' && Boolean(
      (app.evalAccess?.accounts?.length && (app.evalAccess.passcode || app.evalAccess.passcodeHash))
      || app.authentication?.provider || app.authentication?.providers?.length
      || (app.auth?.enabled && (app.auth.providers?.length || app.auth.loginRequired)));
    // `entry.view` alone read the 329 packs that spell it that way and silently answered
    // "no such navigation" for the 88 that spell it `viewId` -- see `navigationTarget`, which
    // is where both spellings and their measurement live. Every completeness row those packs
    // own sat at `needs-ai` forever, and the repair round they then paid for cannot patch
    // navigation at all.
    if (kind === 'navigation') return (app.navigation ?? []).some(entry => {
      const target = navigationTarget(entry);
      return (entry?.id === value || target === value) && views.some(view => view.id === target);
    });
    if (kind === 'entity') return entities.has(value);
    if (kind === 'view') return views.some(view => view.id === value);
    if (kind === 'action') {
      if (actions.has(value)) return true;
      // `action:<Entity>.<verb>` —— 视图自己声明的 CRUD 动词。
      //
      // 这是 `sync-implementation-coverage.mjs` 与 `selection-draft.mjs` 新发的那族键
      // （它们存在的理由：`REQUIREMENT_INTERACTION_GAP` 只认 `action:`/`workflow:`，
      // 而视图的 `actions: ["create"]` 从前不产生任何键，于是一句「点击按钮保存产品」
      // 会直接阻断 scaffold）。加一族契约键要改三处，这是第三处 —— 少了它，键映射得上、
      // 却在这里被判成「contract keys are missing」：实测同一个产品 needs-ai 从 1 涨到 30，
      // 30 条里 30 条都是 `contract keys are missing: action:Product.create`。
      const dot = value.lastIndexOf('.');
      if (dot <= 0) return false;
      const entityName = value.slice(0, dot);
      const verb = value.slice(dot + 1).toLowerCase();
      if (!['create', 'update', 'delete'].includes(verb)) return false;
      return views.some(view => view?.entity === entityName
        && (view?.actions ?? []).some(name => String(name).toLowerCase() === verb));
    }
    // `workflow:<id>` had no branch at all, so it fell to the `return false` below and was
    // reported as a *missing* contract key on a contract that declares it. `selection-draft`
    // mints one of these for every declared workflow and `requirement-coverage` pins them
    // (`PINNED_CONTRACT_KEY` names `workflow:`), so a payload that answers a state move with
    // a workflow -- the documented way to answer one -- had every requirement carrying that
    // key stuck at `needs-ai` for good. Measured on a product console with two declared
    // workflows: 2 of its 7 needs-ai rows read `contract keys are missing: workflow:open-sale`
    // against a `final-app-definition.json` whose `app.workflows` holds exactly that id, and
    // `judge --business` disqualified the delivery over the count.
    if (kind === 'workflow') return workflows.has(value);
    if (kind === 'role') return roles.has(value);
    if (kind === 'field') {
      const [entity, field] = value.split('.', 2);
      return (entities.get(entity)?.fields ?? []).some(candidate => candidate?.name === field);
    }
    return false;
  };
  return {
    app,
    // Kept whole because `canonicalKindFor` reads the *contract*, not the View: a View
    // spelling neither `archetype` nor `type` resolves through the structural fallback,
    // and that fallback reads sibling declarations. Callers that only hold the index would
    // otherwise have to thread the definition through every judgement.
    definition,
    plan: definition?.capabilityPlan ?? definition?.__capabilityPlan ?? {},
    entities,
    views,
    actions,
    declaredActionIds,
    roles,
    rules: allRules(app.rules),
    // 「到期提醒 / 通知」这一族的可执行物。见 `classifySemantic` 的 workflow 分支。
    reminders: Array.isArray(app.reminders)
      ? app.reminders.filter(reminder => reminder && typeof reminder.entity === 'string')
      : [],
    exists,
  };
}

function executableRule(rule) {
  const effect = rule?.effect;
  return Boolean(
    (typeof effect?.refuse === 'string' && effect.refuse.trim())
    || (Array.isArray(effect?.unique) && effect.unique.length > 0)
    || (typeof effect?.total?.via === 'string' && effect.total.via)
    || (typeof effect?.related?.via === 'string' && effect.related.via && effect.related.field)
    // 后加的三种声明式服务端规则。漏在这里的后果不是判错而是**判死**:一条真的会让服务端
    // 400/409 的规则被当成没有可执行物,那条需求就落回 needs-ai,而 `judge --business`
    // 逢 needsAi>0 即 disqualified。判据与 `record-invariants.ts` 的三个编译器一一对应。
    || (typeof effect?.requireParentState?.via === 'string' && effect.requireParentState.via
      && effect.requireParentState.field
      && Array.isArray(effect.requireParentState.values) && effect.requireParentState.values.length > 0)
    || (Array.isArray(effect?.freezeAfter?.states) && effect.freezeAfter.states.length > 0
      && Array.isArray(effect.freezeAfter.fields) && effect.freezeAfter.fields.length > 0)
    || (typeof effect?.noOverlap?.subject === 'string' && effect.noOverlap.subject
      && effect.noOverlap.start && effect.noOverlap.end)
    || (Array.isArray(effect?.approverRoles) && effect.approverRoles.length > 0
      && effect.stateField && effect.approvedState)
    || (effect?.set && typeof effect.set === 'object' && Object.keys(effect.set).length > 0)
    || (typeof effect?.create === 'object' && effect.create)
    || (typeof effect?.transition === 'object' && effect.transition),
  );
}

// 一句**说没有规则**的话，不是一条要规则的需求。
//
// `权限：未明确要求，由 Builder 自主设计`、`用户未明确其他权限或异常规则`、
// `权限：无特殊权限要求，所有用户功能相同` —— 三份不同的请求，三种写法，一件事：
// 这一维请求方没有提要求。而 `familyOf` 只看「句子里有没有『权限』这个词」，于是它们
// 全被路由进 `authorization`，然后那一族要 allow/deny 两侧证据 —— 一个明说没有权限的
// 产品给不出 denied 那一半，于是这条需求永远 needs-ai，而 `judge --business` 逢
// needsAi > 0 即 disqualified。七道盲测里有三道最后卡的就是这一条。
//
// 判据是**否定词与那一维的名字在同一句里**，不是「句子里出现了权限」。这一点要紧：
// 「未授权用户不能查看」也含否定词，但它要的是一条真规则，所以否定词必须落在
// 「要求/约束/规则」这类**元词**上，而不是落在业务动作上。
//
// 标定：本仓库 `temp/justice` 的 101 份请求里，这条命中 21 句，逐句读过 —— 全部是
// §6/§8 那两段的「未由用户约束」样板，没有一句是真需求。
const NO_REQUIREMENT_STATED = new RegExp([
  '未由用户(?:明确)?(?:约束|要求|指定)?',
  '由\\s*Builder\\s*.{0,24}自主设计',
  '不作为需求验收项',
  '(?:未|没有)(?:明确)?[^。；;，,]{0,10}?(?:约束|要求|规则|说明|指定)',
  '无特殊[^。；;，,]{0,10}?(?:要求|规则|处理)',
  // 评测交付协议自己的话,不是需求:「评测转译:…仅用于评测交付,不属于用户新增业务诉求」在
  // 101 份语料里出现 96 次,「基于 EVAL-WEB-001 …提供评测入口」是那一段的标题行。两句都没有
  // 一个契约键能接,于是永远 needs-ai —— 而 `judge --business` 逢 needsAi > 0 即 disqualified。
  '不属于用户(?:的)?(?:新增)?业务诉求',
  '仅用于评测交付',
  '基于\\s*EVAL-WEB-\\d+',
  // 「建议技术栈：Java 17+ Spring Boot…（可调整）」是一段给实现方的建议,自己写明可调整;
  // 「为便于评测…提供响应式Web界面,不改变业务语义」是评测转译说明。两句在语料里各出现
  // 几十次,没有一个契约键能接,永远 needs-ai。
  '建议技术栈',
  '不改变业务语义',
  // 评测契约自己的两行：`demo_data: 仅包含用于验收的 mock 行政数据…`(94/101 份语料)与
  // 「预置仅用于验收的 X mock 数据，覆盖本题核心流程」(82/101)。两句讲的是**交付时预置什么**,
  // 不是产品要做什么;契约里没有一个键能接,于是永远 needs-ai,而 `judge --business` 逢
  // needsAi > 0 即 disqualified。两条都要求同时出现「用于验收」与 `mock`,一句真需求写不成这样。
  'not constrained by the user',
  'no (?:special |specific )?(?:permission|requirement|constraint)s? (?:are |is )?(?:required|specified|stated)',
].join('|'), 'iu');

// 一句话里既有免责又有真要求时，真要求那半说了算。
//
// 语料里有三种这样的句子:「页面布局未由用户约束，**但用户指定**应用颜色为黑色和橙色」、
// 「具体布局未指定，**包含 4 个部分**」、「(具体错误处理未由用户明确)…**应返回**适当的错误
// 响应」。整条判成「没有要求」会把那半真要求一起丢掉,而丢掉的正是可验收的那半。
//
// `限制` 不在上面的元词表里,理由是同一族的第二类误判:「邮件链接 token 有效 7 天，应用/PC
// 登录**无限制**」和「是否**无时间限制**和打印限制」都是真陈述,而不是「这一维没有要求」。
// `应` 是「应当」的缩写才算要求;「响应式网页」「应用」里的那个不是 —— 评测协议那段
// 「基于 EVAL-WEB-001 响应式网页提供评测入口」曾因此被读成一条真要求。
// 「指定」只在有人真的指定了什么时才是要求:「用户指定应用颜色为黑色」是;「权限：未明确指定，
// 由 Builder 自主设计」不是 —— 那句里的「指定」跟在「未明确」后面,是免责语自己的一半。
// 实测一份会计台的这一句被路由进 authorization 家族、永远 needs-ai,judge --business 因此
// disqualified;语料里带「未明确指定 / 未指定 / 没有指定」的句子全是免责。
const STATES_A_DEMAND = /必须|应当|应该|(?<!响)应(?!用|式)|需(?!要其他|求)|不得|只能|仅(?:限|可)|限定|限于|范围内|(?<!未明确|未|没有)指定|包含|支持|验证|must|shall|should|only\s/iu;

// 评测契约在描述**它自己**:预置哪些账号、预置什么 mock 数据、这份交付形态是怎么转译来的。
//
// 与下面那张「没提要求」表的差别在于这些句子照样会写「包含」「支持」——讲的却是交付协议自身,
// 于是它们过不了 `STATES_A_DEMAND` 那一关:`demo_data: 仅包含用于验收的 mock 行政数据…` 里的
// 「包含」把整句判成有要求,而这一行出现在 94 of 101 份语料里,「预置仅用于验收的 X mock 数据」
// 出现在 82 份。两句都没有一个契约键能接,于是永远 needs-ai,而 `judge --business` 逢
// needsAi > 0 即 disqualified。所以这一族短路:命中即「没提要求」,不再问需求词。
//
// 每条都要求句子**自报是评测协议**(键名 `demo_data`、「用于验收…mock」、「仅用于评测」、
// 「不属于用户业务诉求」),一句真需求写不成这样。
const PROTOCOL_SELF_DESCRIPTION = new RegExp([
  'demo_data\\s*[:：]',
  '(?:仅|只)[^。；;]{0,8}用于验收的[^。；;]{0,24}mock',
  '仅用于(?:确定性)?评测',
  '不属于用户(?:的)?(?:新增)?业务诉求',
].join('|'), 'iu');

export function protocolSelfDescription(text) {
  return PROTOCOL_SELF_DESCRIPTION.test(String(text ?? ''));
}


// 「所有实体、流程、通知、角色由项目源码或声明式配置提供」「零胶水:自定义代码使用点记录在设计
// 文档」—— 说的是**交付物长什么样**,不是产品持有什么。这条流水线的整个前提就是它:每一页由
// 一个共享渲染器读契约画出来,没有手写页面。判据只收整句都在说交付形态的行,带业务宾语的
// (「审批流由配置提供且必须两级审批」)不算。
// 标定:101 份请求里命中 3 行,逐条读过都是交付形态。
const DECLARATIVE_DELIVERY = /(?:声明式|配置化|declarative|configuration[- ]driven)|由(?:项目|应用)?源码[^。；\n]{0,12}提供|零胶水|(?:不写|无需|避免)(?:手写|自定义)代码|自定义(?:代码|python|js)[^。；\n]{0,20}(?:记录|说明|文档)/iu;
const BUSINESS_DEMAND = /必须(?!.*(?:声明|配置|源码))|不得少于|至少\s*\d|每(?:天|周|月)|超过|不超过|余额|库存|金额/u;
export function statesDeclarativeDelivery(text) {
  const value = String(text ?? '').replace(/[（(][^）)]*[）)]/gu, ' ');
  return DECLARATIVE_DELIVERY.test(value) && !BUSINESS_DEMAND.test(value);
}

export function statesNoRequirement(text) {
  // 括号里的免责不算数:语料里有「数字输入区(具体输入控件由 Builder 自主设计)，以及
  // 「+ Incluir Resultado」按钮」和「产品售罄状态(具体判定方式未由用户约束)」——
  // 两句都在括号外说了真要求,括号里补一句免责。先把括号摘掉再问,剩下的还只是免责,
  // 这一条才成立。
  // 「包含：具体布局、交互细节由 Builder 自主设计」—— 开头的「包含：」是清单标签,不是「包含 4 个
  // 部分」那种真要求;标定:语料里以「包含：」起头的句子只有一句,且不带免责语,不受影响。
  const value = String(text ?? '').replace(/[（(][^）)]*[）)]/gu, ' ').replace(/^\s*包含[:：]\s*/u, '').trim();
  if (protocolSelfDescription(value)) return true;
  if (!value || !NO_REQUIREMENT_STATED.test(value)) return false;
  return !STATES_A_DEMAND.test(value);
}

// The capability family is decided by the shared criterion, not by a second pattern table.
// Precedence is preserved from when `capability` sat third in that table: `transaction` and
// `authorization` describe *how* a behavior must hold and still win, and the remaining
// families are only consulted once the shared criterion has named no capability.
const FAMILY_BEFORE_CAPABILITY = new Set(['transaction', 'authorization']);

// 「权限：无。」不是一条授权规则,是授权的**缺席声明**。
//
// authorization 族要 allow/deny 两侧的投影证据,而一份明说「无用户角色区分,所有内容公开」的
// 请求永远给不出 denied 那一半 —— 它的正确实现恰恰是谁都能读。于是这一句永久 needs-ai,
// `judge --business` 逢 needsAi 即 disqualified:一句「本产品不需要权限」把整份交付判死。
//
// 判据是「以权限/登录/角色为主语 + 否定谓语 + 句中没有任何谁能做什么的分化」。第三个条件是
// 必需的:「公开页面无需登录；管理面板需密码访问」「理发师需 PIN 登录,客户无需登录」都含否定,
// 而它们说的是**有**授权。101 份请求标定:授权族 457 行,命中这条 6 行,逐条读过全是真缺席
// (「权限：无。」「无特殊权限要求」「无用户角色区分,所有内容公开」…),被第三个条件排除的
// 3 行全都确有授权分化。落回 completeness,按契约键判定。
const AUTHORIZATION_ABSENT = /(?:^|[\s：:、，,])(?:权限|登录|注册|认证|鉴权|角色|用户角色|角色权限)[^。；\n]{0,10}(?:：|:)?\s*(?:无|没有|不需要|无需|不作要求|无要求|未要求|不设|不涉及)|无(?:需|须)?(?:用户)?(?:登录|注册|认证|鉴权|角色区分|角色权限|权限)(?:要求|限制|区分|机制)?(?:[，,。；\s]|$)/u;
const AUTHORIZATION_DIFFERENTIATED = /仅|只有|不可|无法|隐藏|需密码|需PIN|可配置|管理员可|不同角色|各角色|分别|除外/u;
export function statesNoAuthorization(text) {
  const value = String(text ?? '');
  return AUTHORIZATION_ABSENT.test(value) && !AUTHORIZATION_DIFFERENTIATED.test(value);
}

// 浏览器许可不是工作流。「通知权限需用户授予。」命中 workflow 族的「通知」,而 workflow 的
// 判据要的是**服务端可执行的动作结果**——一个由浏览器向本人索取的许可永远给不出这半边:
// 没有 procedure 会跑,没有记录会变,收据绑上去也仍旧 needs-ai,而 `judge --business` 逢
// needsAi 即 disqualified。同 [[semantic-proof]] 里「权限：无。」那条的形状。
//
// 判据是「浏览器许可的索取 + 整句没有别的动作」。第二个条件是必需的:
// 「注册车辆时请求通知权限,状态变为 Listo 时触发浏览器通知」既索取许可**又**声明了一条
// 状态触发的通知——那是真工作流,必须留在 workflow 族里。101 份请求标定:workflow 族 504 行,
// 命中许可句式 2 行,加上第二个条件后只剩 1 行(「通知权限需用户授予。」),被排除的那 1 行
// 正是上面这条有真动作的。落回 completeness,按契约键判定。
const BROWSER_PERMISSION_REQUEST = /(?:通知|推送|位置|定位|相机|摄像头|麦克风|存储|地理位置|剪贴板)[^。；\n]{0,8}权限[^。；\n]{0,12}(?:需|由|请求|申请|授予|同意|允许|开启)|(?:请求|申请|获取)[^。；\n]{0,4}(?:通知|推送|位置|定位|相机|摄像头|麦克风)[^。；\n]{0,2}权限|需(?:用户)?(?:授予|同意|允许|开启)[^。；\n]{0,10}权限/u;
const PERMISSION_CARRIES_ACTION = /触发|流转|变为|变更|发送|创建|生成|记录|保存|上传|开始|启动|自动|审核|取消|提交|归档|推送给|后[^。；\n]{0,12}(?:显示|展示|进入)/u;
export function requestsBrowserPermissionOnly(text) {
  const value = String(text ?? '');
  return BROWSER_PERMISSION_REQUEST.test(value) && !PERMISSION_CARRIES_ACTION.test(value);
}

function familyOf(text) {
  const value = String(text ?? '');
  if (statesNoAuthorization(value)) {
    return FAMILY_PATTERNS
      .find(([name, pattern]) => name !== 'authorization' && pattern.test(value))?.[0] ?? 'completeness';
  }
  if (requestsBrowserPermissionOnly(value)) {
    return FAMILY_PATTERNS
      .find(([name, pattern]) => name !== 'workflow' && pattern.test(value))?.[0] ?? 'completeness';
  }
  const matched = family => FAMILY_PATTERNS
    .find(([name, pattern]) => family(name) && pattern.test(value))?.[0];
  return matched(name => FAMILY_BEFORE_CAPABILITY.has(name))
    ?? (requestedCapabilities(value).length > 0 ? 'capability' : undefined)
    ?? matched(name => !FAMILY_BEFORE_CAPABILITY.has(name))
    ?? 'completeness';
}

// 一条需求「关于哪些实体」,`field:<Entity>.<field>` 和 `entity:<Entity>` 说的是同一件事。
//
// 这里原先只收 `entity:` 键,而 `requirement-trace` 给一句话分配的键是有噪声的:
// 「预约详情展示顾客、电话和完整模拟构图」拿到的是
// `view:appointment-detail, entity:TattooArtwork, field:Appointment.composition,
//  field:Appointment.customerName, field:Appointment.phoneNumber` —— 三个 `field:` 键
// 全指着 Appointment,唯一的 `entity:` 键却是 TattooArtwork。于是 `exactCompletenessGap`
// 拿着「顾客」去 TattooArtwork 的字段表里找,找不到,报
// `explicit field phrase "顾客" does not map to a declared field` —— 而 Appointment 上
// `customerName` 的标签逐字就是「顾客」。产品是对的,判据看错了地方。
//
// 只会**扩大**这个集合,不会缩小:一条需求点名了某个实体的字段,它当然是关于那个实体的。
function relatedEntities(requirement) {
  const named = new Set();
  for (const key of requirement.contractKeys ?? []) {
    const text = String(key);
    if (text.startsWith('entity:')) named.add(text.slice('entity:'.length));
    else if (text.startsWith('field:')) {
      const owner = text.slice('field:'.length).split('.')[0];
      if (owner) named.add(owner);
    }
  }
  return named;
}

/** 这些实体里有没有一个真的带状态机 —— 一次状态推进能不能在这个契约里被表达出来。 */
// 另一扇门：这些实体上有没有产品自己声明的命令。
//
// 只认 `index.actions` 里带 `entity` 的条目 —— 视图上的裸 CRUD 动词（`create`/`update`）
// 在 `contractIndex` 里也会并进这张表，那不是「产品声明的一条命令」，拿它当证据等于每个
// 实体都算数。
function entitiesDeclareAction(entities, index) {
  const named = new Set([...entities].map(String));
  for (const [, action] of index.actions ?? []) {
    const owner = action?.entity ?? action?.entityName;
    if (typeof owner === 'string' && named.has(owner)) return true;
  }
  return false;
}

// 与 `entities` 一跳相邻的实体:它们的关系字段指向的目标,以及关系字段指向它们的实体。
function adjacentEntities(entities, index) {
  const named = new Set([...entities].map(String));
  const adjacent = new Set();
  for (const [name, entity] of index.entities ?? []) {
    for (const field of entity?.fields ?? []) {
      const target = field?.relationEntity ?? field?.relation?.entity ?? field?.relation;
      if (typeof target !== 'string' || target === '') continue;
      if (named.has(name) && !named.has(target)) adjacent.add(target);
      if (named.has(target) && !named.has(name)) adjacent.add(name);
    }
  }
  return adjacent;
}

function adjacentEntitiesMoveState(entities, index) {
  const adjacent = adjacentEntities(entities, index);
  if (adjacent.size === 0) return false;
  return entitiesDeclareLifecycle(adjacent, index) || entitiesDeclareAction(adjacent, index);
}

function entitiesDeclareLifecycle(entities, index) {
  for (const name of entities) {
    const fields = index.entities.get(name)?.fields ?? [];
    if (fields.some(field => Array.isArray(field?.transitions) && field.transitions.length > 0)) return true;
  }
  return false;
}

function runtimeReceipts(requirement, evidence) {
  const values = evidence?.runtime?.[requirement.id] ?? [];
  return [...new Set(Array.isArray(values) ? values.map(String) : [])];
}

// ---------------------------------------------------------------------------
// Capability criteria: one copy, one namespace
//
// «does this sentence ask for this capability» had a third answer here. `capability-plan.mjs`
// owns the shared criterion (`CAPABILITY_CLAUSES` + `requestedCapabilities`, clause
// co-occurrence) and `requirement-trace.mjs` was already joined to it. This module kept a
// private table of `名词.{0,N}动词` character-distance windows — the same free parameter the
// shared criterion exists to have abolished — and, worse, a *different namespace*: it
// produced `ocr`/`xlsx`/`upload`/`session` where the contract vocabulary is
// `import.ocr`/`import.xlsx`/`identity.idleExpiry`.
//
// Two of those names, `upload` and `session`, are not capabilities at all. Nothing compiles
// them: they are absent from `PACKAGE_BY_CAPABILITY` and `capabilityPlan` never emits them.
// So a row the private table read as requesting `upload` demanded a capability no contract
// could ever declare, and `classifySemantic` answered `blocked: requested runtime capability
// is not compiled: upload` forever. Measured: one capability filed as blocked, the author
// unable to obtain the `action:` key, three phrasings attempted, none able to pass — because
// the thing being demanded had no name in the contract.
//
// Both ends now read the same function, so «classified as a capability» and «which
// capability» can no longer disagree. `declaredCapabilities` reads the shared names off the
// contract instead of pattern-matching substrings, which is what closes the loop: the
// question asked and the question answered are about the same vocabulary.
// ---------------------------------------------------------------------------

/** The shared names for what a contract actually compiled. */
function declaredCapabilities(index) {
  const declared = new Set();
  const named = [
    ...(index.plan?.capabilities ?? []),
    ...(index.app.capabilities ?? []),
  ].filter(Boolean).map(String);
  for (const value of named) {
    // Canonical form is what `capabilityPlan` writes and what every current contract
    // carries. The suffix match accepts the bare family name a hand-written or older
    // contract may still use (`ocr` for `import.ocr`) without inventing capability names:
    // the candidate must equal a declared capability or its dotted tail, so an unknown
    // word still declares nothing.
    for (const capability of CAPABILITY_NAMES) {
      if (value === capability || value === capability.split('.').pop()) {
        declared.add(capability);
      }
    }
  }
  // Integrations are declared by kind (`smtp`, `sms`) — the same mapping `capabilityPlan`
  // applies when it turns a contract into a plan.
  for (const row of index.app.integrations ?? []) {
    const kind = String(row?.kind ?? row?.type ?? row?.provider ?? '').toLocaleLowerCase('en');
    if (kind === 'smtp') declared.add('integration.smtp');
    if (kind === 'sms') declared.add('integration.sms');
  }
  if (Array.isArray(index.app.documents) && index.app.documents.length > 0) {
    declared.add('document.pdf');
  }
  if (Number(index.app.evalAccess?.idleMs) > 0) declared.add('identity.idleExpiry');
  return declared;
}

function viewEntities(view) {
  return new Set([
    view?.entity,
    ...(Array.isArray(view?.entities) ? view.entities : []),
  ].filter(Boolean));
}

function viewsForEntities(index, entities) {
  return index.views.filter(view =>
    entities.size === 0 || [...entities].some(entity => viewEntities(view).has(entity)));
}

function namedField(index, entities, pattern) {
  for (const entityName of entities) {
    const field = (index.entities.get(entityName)?.fields ?? []).find(candidate =>
      pattern.test(`${candidate?.name ?? ''} ${candidate?.label ?? ''}`));
    if (field) return { entity: entityName, field: field.name };
  }
  return null;
}

// 一个 Detail / Form 视图**不声明**投影时,画的是整条记录,不是零个字段。
//
// `entity-detail-view.tsx` 里那行的注释把机制写死了:「what this View declares it shows,
// or the whole record when it declares nothing」——`displayFields = view.columns?.length
// ? … : <整条记录>`;表单那一侧是 `formFieldsFor`,它同样返回实体的全部可填字段。
// 而这里只读声明数组,于是一个没写 `columns` 的 EntityForm 对任何字段都判「没投影」。
//
// 实测(产品管理系统):`product-form` 把 11 个字段全画了出来,产品描述就在页面上,
// 判据仍报 `named field Product.description is not projected by a related view`,
// 进 needs-ai,再把 `judge --business` 判成 disqualified。
//
// List 不适用这条:`columns` 缺席时它走 `defaultProjection(fields)`,那是**截到六列**的,
// 所以「没声明」在列表上真的等于「不一定画得出来」。只有单记录面才是「不声明即全画」。
const SINGLE_RECORD_VIEW = /form|detail|record|profile|envelope/iu;

function viewProjectsField(view, field) {
  const projections = [view?.columns, view?.fields, view?.summaryFields,
    view?.imageFields, view?.rollups, view?.metrics]
    .filter(Array.isArray).flat().map(String);
  if (projections.length > 0) return projections.includes(field);
  return SINGLE_RECORD_VIEW.test(String(view?.type ?? view?.kind ?? view?.archetype ?? ''));
}

function normalized(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('en').replace(/[\s_-]+/gu, '');
}

// ---------------------------------------------------------------------------
// Clause polarity
//
// A requirement sentence is not uniformly a demand. A PRD that scopes itself
// («暂不开发复杂筛选分类功能», «bulk export is out of scope») is asserting that a
// capability must be ABSENT. Reading such a clause as a demand inverts its meaning: the
// product is penalised precisely for obeying the request, and the better a PRD states its
// boundaries the more unproved rows it produces.
//
// The signal is deliberately structural rather than a phrase blacklist. Two things must
// both hold inside one clause:
//
//   1. a negation operator — a closed grammatical class (不/无/未/勿 · not/no/without), and
//   2. that operator governing a verb of PROVISION: 开发/支持/提供/落地 · develop/support.
//
// The provision requirement is what keeps this safe. «退款不得超过原始金额» and «records
// cannot be deleted» also carry a negation operator, but it governs a RUNTIME verb: those
// are prohibitions the system must enforce, so they stay demands and keep requiring
// executable evidence. Only build-time provision verbs move a clause out of scope.
//
// When in doubt the clause stays a demand. Under-detecting costs one unproved row that a
// human reviews; over-detecting silently excuses a genuinely missing feature.
// ---------------------------------------------------------------------------

// Clause boundaries. `、` is left in place: it enumerates items *inside* one clause, and
// splitting on it would strand «飞书数据变更提醒需求» outside the negation that governs it.
const CLAUSE_BOUNDARY = /[，,。；;!?！？\n]|(?:\.\s)/u;

const SCOPE_QUALIFIER = '(?:暂|暫|当前|當前|现阶段|現階段|目前|本期|此次|首期|后续|後續|短期|初期)?\\s*';
const CN_NEGATOR = '(?:不|无|無|未|勿|毋|没有|沒有)';
const CN_PROVISION = '(?:开发|開發|支持|支援|提供|实现|實現|落地|包含|涉及|建设|建設|接入|设置|設置|上线|上線|考虑|考慮|开放|開放|集成|对接|對接|做|搭建|新增|扩展|擴展|迭代)';

const NEGATED_SCOPE = new RegExp([
  // 暂不开发 X / 不支持 X / 无需提供 X
  `${SCOPE_QUALIFIER}${CN_NEGATOR}\\s*(?:再|会|會|需|须|須)?\\s*${CN_PROVISION}`,
  // 无需 X / 不需要 X — the negator lands on the demand itself, not on a verb.
  `${SCOPE_QUALIFIER}${CN_NEGATOR}\\s*(?:需要|需求|须|須|需)(?![^，,。；;\\n]{0,6}(?:超过|超過|低于|低於|大于|大於|小于|小於))`,
  // 当前无 …… 需求 — negator opens the clause, a demand noun closes it.
  `${SCOPE_QUALIFIER}(?:无|無|没有|沒有)[^，,。；;\\n]{0,30}?(?:需求|必要)`,
  // English: only build-time verbs, so «must not exceed» stays an invariant.
  '(?:will|shall|do|does|did)\\s*n[o\']?t\\s*(?:be\\s+)?(?:develop|implement|support|provide|build|includ|deliver|integrat|offer|add|cover)',
  '\\bno\\s+need\\s+(?:for|to)\\b',
  '\\bnot\\s+(?:in\\s+scope|planned|required|supported|provided|included)\\b',
  '\\bout\\s+of\\s+scope\\b',
  '\\b(?:excluded|deferred)\\s+(?:from|to)\\b',
].join('|'), 'iu');

// ---------------------------------------------------------------------------
// Presentation polarity
//
// 「必须提供高密度 Retool 风格的中文运营界面」不是一条可执行的业务需求 —— 它说的是交付出来
// 的东西**长什么样**。契约里没有一个键能指向「高密度」或「Retool 风格」,`contractKeys` 恒为空,
// 于是这一行永远停在 `request prose has no contract mapping` / needs-ai,而
// `requestSemanticRepairNeeded` 逢 `needsAi > 0` 即 disqualified(见 business-score.mjs 的
// `DISQUALIFYING`)。实测 NightPOS 那一跑:`judge --business` 72 分 disqualified,两条待证需求
// 里有一条正是这句。同一族毛病在 `statesNoRequirement`(0ab39ff3)那里已经修过一半 —— 那条接的是
// 「本维度未由用户约束」,这条接的是「界面要好看」。
//
// **边界**:一句话里既有风格形容又点名了可执行的界面构件(表格、筛选、状态徽标、表单、空态、
// 详情抽屉、分页……),不能整句免责 —— 剪掉风格那半,可执行那半留在原家族里继续要证据。这就是
// 为什么它做成**从句极性**而不是一个整行的短路:`clausePolarity` 已经按从句判过一次否定范围,
// 这里是同一台机器上的第三种极性。语料里这种混合句是主流:「表格支持高密度扫描,但移动端切换为
// 列表/详情和固定底部动作」——`高密度` 在里面,`表格`/`列表`/`详情` 也在,整句必须留下。
//
// 标定:`docs/verification/justice-loop/runs/*/{user-prompt,prd}.md` 26 份请求切成 1904 句,
// 命中 45 句(2.4%),其中 19 句整句为交付形态/风格陈述,26 句只被剪掉风格那半。逐条读过,
// 没有一句是业务规则、授权、状态流转或字段约束。第二份语料是 61 份 `decision.json` 的
// 6927 条 evidence 跨度 —— 流水线真正判定的那些行 —— 22 条翻成 proved、82 条只掉了风格半句,
// 同样逐条读过。两份都是拿 HEAD 的这个文件当「改前」跑出来的逐行对比,不是事后回忆。
//
// 中英两侧都要有措辞:语料全是中文,而 `family-patterns-are-chinese-only` 那条教训正是「英文
// 需求静默落回默认分支,门从未被查」。两侧都在下面的测试里钉死。
// ---------------------------------------------------------------------------

// 风格形容本身。
//
// **界面语言不在这张表里**,尽管 NightPOS 那句里就带着「中文运营界面」。标定时它自己现了形:
// 加上「界面语言」这一族之后,`j25-theraplay` 的「界面语言为意大利语」独立成句、直接翻成
// proved —— 而那是一条**真需求**,`translations` 有 13 个槽可以落地它(见 [[译表有 13 个槽]]),
// 一个交付成英文的产品会被这条豁免判成证明完毕。所以它被收窄掉了:语言词只有在同一从句里
// 还带着风格词时才跟着走(「高密度 Retool 风格的中文运营界面」命中的是 `高密度` 与 `风格`),
// 单独一句「阿拉伯语界面」照旧是一条要证据的需求。
const PRESENTATION_STYLE = new RegExp([
  '高密度|信息密度|(?:紧凑|密集)(?:型|的)?(?:布局|界面|排版|展示)?',
  // `Retool 风格` / `Notion 样式` —— 点名一个产品的外观。
  '[A-Za-z][\\w .+-]{1,20}?\\s*(?:风格|样式)',
  '(?:界面|视觉|设计|UI|交互|整体|页面|排版)\\s*风格',
  '(?:类似|参照|参考|仿照|仿|对标)[^。；;，,]{0,20}?(?:的)?(?:界面|风格|观感|外观|体验|UI|视觉)',
  '响应式',
  '美观|简洁|简约|清爽|现代化|现代感|大气|精美|美感|好看|赏心悦目',
  '专业(?:的)?(?:界面|观感|外观|视觉)',
  '视觉(?:效果|层次|统一|一致|风格|冲击)',
  '直观(?:的)?(?:界面|布局|视觉)',
  '\\bretool[- ]?style\\b|\\bhigh[- ]?density\\b',
  '\\b(?:clean|modern|polished|sleek|minimalist|elegant|professional|attractive|beautiful)'
    + '\\s+(?:ui|ux|interface|design|look|layout|styling|aesthetic)\\b',
  '\\bresponsive\\s+(?:design|layout|ui|web)\\b',
  '\\blook\\s+and\\s+feel\\b',
  '\\b(?:visually\\s+appealing|minimalist\\s+design|visual\\s+identity)\\b',
  '\\b(?:similar|comparable)\\s+to\\s+[^.,;]{1,24}?\\s*(?:ui|interface|style|look)\\b',
  '\\b(?:styled|modelled|modeled|patterned)\\s+(?:after|on)\\b',
  '\\b(?:ui|ux|interface|visual|design)\\s+style\\b',
].join('|'), 'iu');

// 可执行的界面构件。命中即**不能**当成风格 —— 这些词每一个都有契约键或渲染器行为接得住。
const EXECUTABLE_UI_CONSTRUCT = new RegExp([
  '表格|列表|清单|筛选|过滤|搜索|查询|排序|分页|徽标|标签页|状态标|表单|字段|下拉|输入框',
  '按钮|弹窗|弹框|对话框|抽屉|详情|空态|空状态|看板|日历|图表|报表|仪表盘|导出|导入|上传|下载',
  '新增|创建|编辑|修改|删除|提交|审核|审批|登录|注册|通知|提醒|打印|扫码|支付|结算|统计',
  // 交付物,不是外观:「同时提供移动端 PWA 安装和响应式布局」里的 PWA 是一件要装出来的东西,
  // 整条从句被 `响应式布局` 带走会把它一起丢掉。见 `delivery-mode-decides-the-ceiling`。
  'PWA|渐进式\\s*Web|小程序|离线(?:可用|访问|模式)',
  '\\b(?:table|list|filter|search|sort|pagination|badge|form|field|button|modal|dialog|drawer)\\b',
  '\\bempty\\s+state\\b',
  '\\b(?:kanban|calendar|chart|report|dashboard|export|import|upload|download|create|edit'
    + '|delete|submit|approve|login|notification)\\b',
].join('|'), 'iu');

// 「支持桌面和移动端访问」——「响应式」的另一种说法,语料里 10 处,全部与交付形态那句同段。
//
// 判据不是关键词而是**残差**:把设备名与可达动词都抹掉之后,这条从句里不能再剩下任何汉字或
// 拉丁字母。「支持移动端扫码签收」抹完还剩「扫码签收」,不算;「适配桌面和移动设备」抹完是空的,
// 算。这样写是因为设备名本身在真需求里到处都是,靠它当关键词必然误伤。
const DEVICE_WORDS = /桌面端?|移动端?|手机端?|平板|笔记本|电脑|PC端?|Web端?|网页端?|浏览器|多端|多设备|各类设备|不同设备|大屏|小屏|屏幕(?:尺寸|宽度)?|设备|终端/gu;
const DEVICE_REACH_WORDS = /支持|适配|兼容|优化|覆盖|针对|可在|访问|浏览|使用|查看|显示|流畅|完美|良好|正常|自适应|均|都|并|且|同时|需|应|可|要|以|上|中|的|和|与|及|或|在/gu;
function describesDeviceReachOnly(clause) {
  if (!/桌面|移动端|手机|平板|笔记本|PC|多端|多设备|屏幕|设备|终端/u.test(clause)) return false;
  return clause
    .replace(DEVICE_WORDS, ' ')
    .replace(DEVICE_REACH_WORDS, ' ')
    .replace(/[^\p{Script=Han}A-Za-z]/gu, '') === '';
}

/** 这条从句只在说「长什么样」,没有在要一件可执行的东西。 */
export function describesPresentationOnly(text) {
  const value = String(text ?? '').trim();
  if (!value) return false;
  // 点名了构件,或者要了一个运行时能力(`requestedCapabilities` 是共用判据,不是第二张表),
  // 这条从句就还是一条需求,风格词只是它的形容词。
  if (EXECUTABLE_UI_CONSTRUCT.test(value)) return false;
  if (requestedCapabilities(value).length > 0) return false;
  return PRESENTATION_STYLE.test(value) || describesDeviceReachOnly(value);
}

/** Split a requirement into clauses tagged with their polarity. */
function clausePolarity(text) {
  return String(text ?? '')
    .split(CLAUSE_BOUNDARY)
    .map(clause => clause.trim())
    .filter(Boolean)
    .map(clause => {
      const excluded = NEGATED_SCOPE.test(clause);
      // 否定范围先判:「暂不做响应式适配」是一条排除,不是一条风格陈述 —— 那一族还要反过来查
      // 契约有没有把被排除的能力编译进去,这一族没有可查的对立面。
      return { clause, excluded, presentational: !excluded && describesPresentationOnly(clause) };
    });
}

/**
 * The part of a requirement that still demands evidence, plus the clauses that declare
 * their own absence. Every downstream judgement reads `demanded` so a negated clause can
 * never be mined for field names, capabilities or action mentions.
 */
function scopePolarity(requirement) {
  const clauses = clausePolarity(requirement?.text);
  const excluded = clauses.filter(row => row.excluded).map(row => row.clause);
  const presentation = clauses.filter(row => row.presentational).map(row => row.clause);
  const demanded = clauses
    .filter(row => !row.excluded && !row.presentational)
    .map(row => row.clause);
  return {
    excluded,
    // 风格从句从 `demanded` 里剪掉,所以下游没有一处会把「高密度」当字段名、当能力请求或当
    // 一个被点名的动作去找 —— 与 `excluded` 同样的道理,只是它没有对立面可查。
    presentation,
    demanded: demanded.join('。'),
    // A sentence is out of scope only when every clause it has is an exclusion. A mixed
    // sentence keeps its affirmative half fully judged.
    whollyExcluded: excluded.length > 0 && demanded.length === 0,
    // 整句都在说长什么样,才是一条交付形态陈述。只要还剩一条要东西的从句,这一行照旧按它的
    // 家族要证据 —— 「剪免责语不剪整句」。
    whollyPresentational: presentation.length > 0 && demanded.length === 0 && excluded.length === 0,
  };
}

/**
 * The evidence-demanding text of a requirement: its affirmative clauses only. Judgements
 * mine this instead of `requirement.text` so a self-declared exclusion can never be read
 * as a field name, a capability request or a named-action mention.
 */
function demandText(requirement) {
  return requirement?.__demanded ?? String(requirement?.text ?? '');
}

// 拉丁字母的 token 要按词界找,不能当子串。
//
// `normalized` 把空格、下划线和连字符都抹掉 ——「可按“Alle Status”筛选」成了 `allestatus`,
// 而一个叫 `at` 的日期字段(两个字母,刚够 `length >= 2`)在 `st·at·us` 里命中。实测一份
// 处方台:这句话本来点名的是订单状态过滤器,判据却报
// `named filter field Appointment.at is not a filter on a related view`,进 needs-ai,
// `judge --business` 整份 disqualified。中文没有词界,子串是唯一能用的读法;拉丁文本自带
// 词界,不用就是在制造这种误伤。词界只认拉丁字母与数字 ——「按status筛选」里 `status`
// 前面是汉字,照样算命中。
function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function latinPhrase(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('en').replace(/[\s_-]+/gu, ' ').trim();
}

function mentionsToken(compactText, spacedText, token) {
  const spaced = latinPhrase(token);
  if (/^[a-z0-9 ]+$/u.test(spaced)) {
    return new RegExp(`(?<![a-z0-9])${escapeRegExp(spaced)}(?![a-z0-9])`, 'u').test(spacedText);
  }
  return compactText.includes(normalized(token));
}

function mentionedFields(requirement, index, entities) {
  const demanded = demandText(requirement);
  const text = normalized(demanded);
  const spacedText = latinPhrase(demanded);
  const matches = [];
  for (const entityName of entities) {
    for (const field of index.entities.get(entityName)?.fields ?? []) {
      const tokens = [field?.name, field?.label]
        .filter(token => normalized(token).length >= 2 && normalized(token) !== 'id');
      if (tokens.some(token => mentionsToken(text, spacedText, token))) {
        matches.push({ entity: entityName, field: field.name });
      }
    }
  }
  return matches;
}

// 界面控件不是字段。「进入该分类商品列表页，页面显示搜索框、商品列表」—— 第一条锚点
// (列表…显示)命中，捕获到的是「搜索框」：那是每个集合面自带的一只控件（`entity-list-view.tsx`
// 的 `searchable = true`），不是某一列的名字，而它落在 `explicit field phrase "搜索框" does
// not map to a declared field` → needs-ai → `judge --business` 整份 disqualified。
// 在 101 份请求上标定：这条判据抽出 211 个短语，以控件词收尾的 4 个 ——「搜索框」
// 「代理人排序」「按完成次数排序」「销售状态切换开关」—— 没有一个是字段。
const NON_FIELD_TARGET = /(?:结果|记录|数据|信息|内容|页面|界面|列表|详情|表单|看板|日历|仪表盘|总览|按钮|操作|入口|控件|动作|搜索框|搜索栏|筛选器|筛选栏|输入框|下拉框|下拉菜单|选择器|分页|分页器|排序|开关|标签页|导航栏|侧边栏|工具栏|弹窗|对话框|图标)$/iu;

// 「按什么筛选」这个锚点是必须的,不是可选的。
//
// 从前第二条规则写作 `(?:按|根据)?\s*([\p{L}\p{N}_ -]{2,24})(?:进行)?(?:筛选|过滤)` —— 锚点
// 带问号。英文有空格,少一个锚点只是少一层保险;中文没有词边界,于是那 24 个字符会从「筛选」
// 往左**吞掉整句话**。在 101 份真实请求上标定,它抽出 214 个「字段短语」,其中
// 「负责为每个客户配置招标搜索」「所有查询必须按用户角色强制」「登录后查看根据其配置」
// 「包括新添加的未分析想法」这一类句子碎片占了长尾的绝大多数。而这条判据的后果不是提示:
// 短语对不上字段 → needs-ai → `judge --business` 整份 disqualified。一句被切错的中文散文
// 就能把一份完整的交付判死。
//
// 所以锚点改成必需,并补上中文里真正常见的另一个语序 ——「筛选（按州、关键词）」,锚点在后。
// 同一批请求上重测:214 → 188,消失的全是上面那种碎片,新进来的是「产品组」「报价日期」
// 「紧急程度」「欠款金额」这样的名词。少报一个真缺口,好过把一份对的产品判死。
export function explicitFieldPhrases(text) {
  const value = String(text ?? '');
  const found = [];
  const patterns = [
    /(?:列表|详情|表单|看板|日历).{0,8}(?:展示|显示|呈现)\s*([\p{L}\p{N}_ 、,，/-]{2,40})/giu,
    /(?:按|根据|依据|以)\s*([\p{L}\p{N}_ 、,，/-]{2,24}?)\s*(?:进行)?(?:筛选|过滤|检索)/giu,
    /(?:筛选|过滤|检索|搜索)[^\p{L}\p{N}]{0,4}(?:按|根据|依据|以)\s*([\p{L}\p{N}_ 、,，/-]{2,24})/giu,
    /\bfilter(?:ed|ing)?\s+by\s+([\p{L}\p{N}_ ,/-]{2,40})/giu,
  ];
  for (const pattern of patterns) {
    for (const match of value.matchAll(pattern)) {
      const candidates = String(match[1] ?? '')
        // `或`/`与`/`以及` 与 `和`/`及` 是同一类连接词,只是没写进来。代价不是少切一刀:
        // 「按条形码或名称搜索」整条留成 `条形码或名称`,它当然匹配不上任何字段标签,于是
        // 一条完全被兑现的需求进 needs-ai,再把 `judge --business` 判成 disqualified。
        .split(/[、,，/]|(?:和|及|或|与|以及)/u)
        // 尾巴上的「信息」不能只削掉那两个字。「产品详细信息」削完是 `产品详细` —— 一个
        // 谁也不会拿来当字段名的半截词,而它前面那半 `产品` 本来能匹配上「产品名称」。
        // 「详细/全部/相关/基本/具体」是修饰「信息」的,要连着一起去掉,剩下的才是名词。
        .map(part => part.trim()
          .replace(/(?:的)?(?:详细|详尽|全部|相关|基本|具体)?(?:等信息|信息|资料|内容|字段|列)$/u, '')
          .trim())
        .filter(part => part.length >= 2 && !NON_FIELD_TARGET.test(part))
        // 「同一预约需在顾客预约列表和纹身师日程中呈现一致状态」—— 第一条规则的锚点
        // (列表…呈现)命中了,捕获到的却是「一致状态」:一句关于两侧读数相同的话,不是一个
        // 字段名。这一类修饰词打头的短语是状态的**性质**,不是某一列的名字。
        //
        // 在 417 个包的 5,509 个字段名与标签上标定:含「一致」「相同」「同样」的 **0** 个。
        // (「统一」只出现在「身份证/统一社会信用代码」里,是词的一部分而不是打头的修饰词,
        // 所以不收进来。)代价是明确的:不剪掉它,这条完全被兑现的需求永远停在
        // `explicit field phrase "一致状态" does not map to a declared field`,而
        // `judge --business` 逢 needs-ai 即 disqualified —— 一条判据把整个产品判死。
        .filter(part => !/^(?:一致|相同|同样)/u.test(part))
        // 同一族毛病的另一端:「客户余额……列表显示与账户明细一致」—— 第一条规则捕获到
        // 「与账户明细一致」,连接词切掉之后剩「账户明细一致」。以比较谓词收尾的短语说的是
        // 两处读数要相等,不是某一列的名字。在 98 份请求原文上标定:183 个字段短语里以
        // 一致/相符/相同/匹配/同步/无误收尾的 4 个(账户明细一致、保持相同、钮保持相同、
        // 属性匹配),没有一个是字段;而这一条曾让一份余额算得完全正确的产品
        // `judge --business` disqualified。
        .filter(part => !/(?:一致|相符|相同|匹配|同步|无误)$/u.test(part))
        // 第三端:「员工先按姓名、电话或其他允许条件检索顾客」—— 切完连接词剩「其他允许条件」。
        // 「其他…条件 / 方式 / 情况」是作者在说「这里还可以有别的」,它指的是一族没有列举的
        // 判据,不是某一列的名字;没有任何契约能声明一个叫「其他允许条件」的字段。
        // 两侧都标定过:101 份请求抽出的 201 个字段短语里命中 1 个(就是这一条),417 个出厂包的
        // 23,201 个字段标签里命中 0 个。而这一条曾让一份门店营业系统 judge --business
        // disqualified —— 536 条需求已证,剩这一条把整份产品判死。
        .filter(part => !/(?:其他|其它|其余|另外)(?:允许|可用|支持|适用)?(?:的)?(?:条件|方式|方法|情况|维度|条目)$/u.test(part))
        // 纯汉字的字段标签不会有十二个字那么长 —— 那是一句话。含拉丁字母或数字的
        // (`ANVISA注册号`)不受这条约束,它们自带边界。
        .filter(part => /[\p{Script=Latin}\p{N}]/u.test(part) || part.length <= 12);
      found.push(...candidates);
    }
  }
  return [...new Set(found)];
}

function unmappedExplicitField(requirement, index, entities) {
  const fields = [...entities].flatMap(entityName =>
    (index.entities.get(entityName)?.fields ?? []).flatMap(field =>
      [field?.name, field?.label].map(normalized).filter(Boolean)));
  // 「交易历史页：列表展示历史交易」—— 锚点（列表…展示）命中，捕获到的是「历史交易」，而
  // 「交易」正是这条需求所关于的实体的标签：一个修饰词打头、实体标签收尾的短语说的是**那些
  // 记录**，不是某一列。原先它落在 `explicit field phrase "历史交易" does not map to a
  // declared field`，一份把交易历史页完整兑现的产品因此 needs-ai → judge --business
  // disqualified。只认「以相关实体标签收尾」这一种形状：「交易金额」以「金额」收尾，照旧
  // 去字段表里找。
  const entityLabels = [...entities].flatMap(entityName => {
    const entity = index.entities.get(entityName);
    return [entity?.label, entity?.name].map(normalized).filter(Boolean);
  });
  for (const phrase of explicitFieldPhrases(demandText(requirement))) {
    const token = normalized(phrase);
    if (fields.some(field => field.includes(token) || token.includes(field))) continue;
    if (entityLabels.some(label => token.endsWith(label))) continue;
    // A localized requirement and a localized contract may legitimately use different
    // scripts (e.g. Chinese prose naming "客户", German field label "Kunde"). Treating
    // every unmatched CJK phrase as a missing field permanently disqualified otherwise
    // valid apps. Only report a gap when the contract has at least one field in the same
    // writing system, where an exact mapping is expected; cross-script phrases are left
    // for semantic/AI review instead of a false hard failure.
    const phraseIsCjk = /[\u3400-\u9fff]/u.test(phrase);
    const hasSameScript = fields.some(field => phraseIsCjk
      ? /[\u3400-\u9fff]/u.test(field)
      : /[A-Za-z]/u.test(field));
    if (hasSameScript) return phrase;
  }
  return null;
}

// 契约里这个键叫 `filterFields`,不叫 `filters` —— `shipped-contract.mjs` 只投影前者
// (`filterFields: Array.isArray(view.filterFields) ? ... : []`),而 `open-shell.mjs` 也只
// 写这一个。只读 `filters` 的结果不是漏判某些视图,而是**没有任何视图能满足这条判据**:
// 一条写着「按州、关键词筛选」的需求,无论作者把 `filterFields` 声明得多完整,都永远落在
// `named filter field X is not a filter on a related view`,进 needs-ai,再把
// `judge --business` 判成 disqualified。两个拼法都读,是因为旧运行根里存过 `filters`。
// 列表面自带的那只搜索框搜的是**投影出来的列**,这不需要任何声明。
//
// `entity-list-view.tsx`:`const searchable = true`,而
// `const searchFields = lookup?.fields ?? columnFields.map(field => field.name)` ——
// 占位符自己就写着「在本页字段中搜索」/「Search these columns」,那句文案上面的注释还专门
// 解释了为什么名的是列而不是实体。
//
// 而 `filterFields` **根本不在 derive 的 payload 契约里**(`nocode payload derive` 的
// views 形状是 `{id,type,title,entity,route,routeParam,columns,actions,stateField,
// colorField,schedule,query,metrics}`)。也就是说:任何 derive 出来的产品 + 任何提到
// 筛选/搜索的需求 = 永久 needs-ai,作者没有任何写法能满足它。
//
// 实测(产品管理系统 /dashboard,声明列 stockCode/name/purchasePrice/saleStatus 等):
// 输入 `XLRP` 命中 1 条、`产品3` 命中 1 条、`2830` 命中 1 条、`在售` 命中 1 条、
// `ZZZNOPE` 命中 0 条并出空态 —— 四个列都真的在过滤,而判据说它一个过滤器也没有。
function viewFilterFields(view) {
  const declared = [
    ...(Array.isArray(view?.filterFields) ? view.filterFields : []),
    ...(Array.isArray(view?.filters) ? view.filters : []),
  ];
  const named = declared
    .map(filter => typeof filter === 'string' ? filter : filter?.field ?? filter?.name ?? filter?.id)
    .filter(Boolean).map(String);
  if (named.length > 0) return named;
  // 声明缺席时按渲染器的实际行为算:单记录面没有这只搜索框,集合面有。
  if (SINGLE_RECORD_VIEW.test(String(view?.type ?? view?.kind ?? view?.archetype ?? ''))) return [];
  return [
    ...(Array.isArray(view?.lookup?.fields) ? view.lookup.fields : []),
    ...(Array.isArray(view?.columns) ? view.columns : []),
  ].filter(Boolean).map(String);
}

// `action.type` 到视图 `actions` 里那个动词的映射。与 `action-utils.ts` 的
// `CRUD_VERB_ACTION_TYPES` 是同一张表 —— 那边用它决定**不画**，这边用它决定**去哪儿找**。
const CRUD_ACTION_VERB = {
  create: 'create', create_record: 'create',
  update: 'update', update_record: 'update',
  delete: 'delete', delete_record: 'delete',
};

function namedSurfaceActionGap(requirement, index, entities, views) {
  const text = normalized(demandText(requirement));
  for (const [id, action] of index.actions) {
    const actionEntity = action?.entity ?? action?.definition?.entity;
    if (entities.size > 0 && actionEntity && !entities.has(actionEntity)) continue;
    const names = [id, action?.label, action?.name].map(normalized).filter(value => value.length >= 2);
    if (!names.some(name => text.includes(name))) continue;
    // CRUD 动词类型的动作，界面就是视图自己的那个 CRUD 控件，不是第二个按钮。
    //
    // `customActionsFor` 用 `!CRUD_VERB_ACTION_TYPES.has(action.type)` **有意**把
    // `create_record` / `update_record` / `delete_record`（以及裸 `create`/`update`/`delete`）
    // 排除在自定义命令之外 —— 列表自己的「新建」、详情页自己的「编辑」就是它们的界面，
    // 再画一个同义按钮是重复入口。判据不知道这条约定，于是对一个完全正常的产品报
    // 「named action X is not offered by a related view」，进 needs-ai，
    // 再由 `judge --business` 判成 disqualified。
    //
    // 所以这类动作的「被呈现」判据是：有没有一个同实体的视图声明了对应的 CRUD 动词。
    const verb = CRUD_ACTION_VERB[String(action?.type ?? '').toLowerCase()];
    // 自定义动作画在**记录的命令条**上，不在视图的 `actions` 里。
    //
    // 视图的 `actions` 只收 create|update|delete —— 契约帮助写死了这一点（「a custom
    // command belongs to `actions:` at the payload's top level, keyed by entity, not
    // here」）。所以拿 `view.actions.includes(id)` 去找一个 `run_workflow` 动作，
    // **永远找不到**：这条判据对每一个自定义动作都恒为假。
    //
    // 而渲染器是画的：`customActionsFor` 只排除 CRUD 动词类型，其余的都进
    // `entity-detail-view` 与 `entity-view-adapters` 的记录命令条。实测（销售管理系统，
    // `cancel_sale` 类型 `run_workflow`，Sale 有一个 EntityDetail）：`/sale-detail` 上
    // `data-business-action` 含 transition/update/delete/create，且「取消销售」按钮计数为 1，
    // 判据仍报 `named action cancel-sale is not offered by a related view` —— 3 条需求
    // 因此进 needs-ai，`judge --business` 判 disqualified。
    //
    // 所以这类动作的判据是：这个实体有没有一个**画记录**的面。没有画记录的面（只有一张
    // 图表或一张表单），命令条确实无处安放，那时报缺失是对的。
    const drawsRecords = view => !/form/iu.test(String(view?.type ?? view?.kind ?? ''));
    const surfaced = verb
      ? views.some(view => (actionEntity ? view?.entity === actionEntity : true)
        // 两侧都过同一张表。`action.type` 那一侧一直在过(`create_record` → `create`),
        // 而视图这一侧原先只做小写 —— 于是契约里写 `create_record` 的视图
        // (渲染器认的那种拼法)`includes('create')` 为假,判据报「没有视图提供这个动作」;
        // 反倒是写裸 `create` 的视图能通过,而那正是 `crud-verb-actions-are-inert-buttons`
        // 记的死按钮。结论是反的:正确的写法被判缺,画不出按钮的写法被放行。
        //
        // 实测(土耳其语训练计划产品,`session-list` 契约里确实画着 `addsession`):
        // 两侧对齐后 `needs-ai` 10 → 7,关掉的 3 条全是 `named action … not offered`,
        // 剩下 7 条是另外两类理由。`judge --business` 对 needsAi>0 一律 disqualified,
        // 所以这三条是白扣的。
        && (view?.actions ?? [])
          .map(name => CRUD_ACTION_VERB[String(name).toLowerCase()] ?? String(name).toLowerCase())
          .includes(verb))
      : views.some(view => (view?.actions ?? []).map(actionId).includes(id))
        || views.some(view => (actionEntity ? view?.entity === actionEntity : true) && drawsRecords(view));
    if (!surfaced) return `named action ${id} is not offered by a related view`;
  }
  return null;
}

function relevantRoles(requirement, index) {
  const named = (requirement.contractKeys ?? [])
    .filter(key => String(key).startsWith('role:'))
    .map(key => String(key).slice('role:'.length));
  return named.length > 0
    ? named.map(id => index.roles.get(id)).filter(Boolean)
    : [...index.roles.values()];
}

function roleGrantsCrud(requirement, index, entityName) {
  return relevantRoles(requirement, index).some(role => {
    if (role?.access === '*') return true;
    const grant = role?.entities?.[entityName] ?? role?.permissions?.[entityName]
      ?? role?.grants?.[entityName];
    if (!grant || typeof grant !== 'object') return false;
    return ['read', 'create', 'update', 'delete'].every(verb => Boolean(grant[verb]));
  });
}

// 口令列永远不必「可读」。
//
// 服务端把这一族列当作凭据:`protectAccountPasscode` 写入时散列它,读取投影里把它剥掉。
// 一条需求写着「管理员初始密码为 Fmg12345」时,它点名的字段就是这一列 —— 而让这道判据
// 要求它可读,唯一的过法是把口令投影给某个角色读,也就是**为了过门把凭据摆到页面上**。
// 判据要的是「这句话有没有落到产品里」,而它已经落在登录本身:口令对得上才进得来。
const PASSCODE_FIELD_HINTS = ['password', 'passcode', 'passwd', 'pwd', '密码', '密碼', '口令'];
function isCredentialField(index, entityName, fieldName) {
  const entity = index.entities?.get?.(entityName);
  const field = (entity?.fields ?? []).find(candidate => candidate?.name === fieldName);
  const haystack = `${fieldName} ${field?.label ?? ''}`.toLocaleLowerCase('en');
  return PASSCODE_FIELD_HINTS.some(hint => haystack.includes(hint));
}

function roleReadsField(role, entityName, fieldName) {
  if (role?.access === '*') return true;
  const grant = role?.entities?.[entityName] ?? role?.permissions?.[entityName]
    ?? role?.grants?.[entityName];
  if (grant === true) return true;
  if (!grant || typeof grant !== 'object' || !grant.read) return false;
  return !Array.isArray(grant.readFields) || grant.readFields.includes(fieldName);
}

function roleCanReadField(requirement, index, entityName, fieldName) {
  if (index.roles.size === 0) return true;
  if (isCredentialField(index, entityName, fieldName)) return true;
  const named = relevantRoles(requirement, index);
  if (named.some(role => roleReadsField(role, entityName, fieldName))) return true;
  // 这条需求点名的角色**对这个实体整整没有授权**,而别的角色读得到这一列:字段确实画在
  // 产品里,这个角色被挡在外面是一次按实体的授权决定,不是一处遗漏。
  //
  // 实测一份号码生成产品:请求第 6 节写着「用户管理模块（仅管理员）」,评分标准也逐条要
  // 「普通用户不能看到用户管理界面」。而这道判据点名 `role:user` + `field:AppUser.role`,
  // 唯一的关掉办法是给普通用户开账号表的读权限 —— 判据把产品推去违反它自己的需求。
  //
  // 边界在「有没有那条授权」上,不在「读不读得到那一列」上:一个角色**有**这个实体的读
  // 授权而 `readFields` 恰好把这一列narrow掉了,那才是需求与授权对不上,照旧报缺
  // (`a role-bound field requirement is not proved by a different role` 钉的就是这一条)。
  const deniedOutright = named.every(role => {
    if (!role || role.access === '*') return false;
    const grant = role.entities?.[entityName] ?? role.permissions?.[entityName] ?? role.grants?.[entityName];
    return grant === undefined || grant === null || grant === false;
  });
  // 授权确实被作者写过:这个角色在别的实体上有授权,说明这份载荷的 roles 不是空着的。
  const authored = named.some(role => role
    && Object.keys(role.entities ?? role.permissions ?? role.grants ?? {}).length > 0);
  const elsewhere = [...index.roles.values()].some(role => roleReadsField(role, entityName, fieldName));
  return deniedOutright && authored && elsewhere;
}

function exactCompletenessGap(requirement, index, entities) {
  const text = demandText(requirement);
  const views = viewsForEntities(index, entities);
  const filtering = /(?:筛选|过滤|filter)/iu.test(text);
  const unmapped = unmappedExplicitField(requirement, index, entities);
  if (unmapped) return `explicit field phrase "${unmapped}" does not map to a declared field`;
  for (const named of mentionedFields(requirement, index, entities)) {
    if (!roleCanReadField(requirement, index, named.entity, named.field)) {
      return `named field ${named.entity}.${named.field} is outside every role's readable field scope`;
    }
    if (filtering) {
      // 「包含市镇、水道、年份、观测者、描述、附件等字段，数据继续丰富…可筛选数据」——
      // 一句里把字段清单和「可筛选」写在一起,判据便要求每个被点名的字段都是筛选器。
      // 附件、照片、视频、长文本没有一个渲染器会画成下拉筛选(一个 data URL 的取值集合
      // 不是筛选项),它们在这句里是「记录带着什么」,不是「按什么筛」。这类列跳过筛选
      // 判据;它们由详情面展示,`viewProjectsField` 那一支照旧管别的动词。
      const declared = (index.entities.get(named.entity)?.fields ?? []).find(field => field?.name === named.field);
      const mediaTyped = /^(?:file|image|video|attachment|document|longtext)$/iu.test(String(declared?.type ?? ''));
      if (mediaTyped) continue;
      if (!views.some(view => viewFilterFields(view).includes(named.field))) {
        return `named filter field ${named.entity}.${named.field} is not a filter on a related view`;
      }
    } else if (/(?:展示|显示|呈现|列表|详情|表单|看板|日历|show|display|list|detail|form)/iu.test(text)
      && !views.some(view => viewProjectsField(view, named.field))) {
      return `named field ${named.entity}.${named.field} is not projected by a related view`;
    }
  }
  const actionGap = namedSurfaceActionGap(requirement, index, entities, views);
  if (actionGap) return actionGap;
  const priceNamed = /成交价|成交价格|transaction[ -]?price|closing[ -]?price|deal[ -]?price/iu.test(text);
  if (priceNamed) {
    const price = namedField(index, entities,
      /成交价|成交价格|transaction[ -]?price|closing[ -]?price|deal[ -]?price/iu);
    if (!price) return 'exact transaction-price field is missing';
    if (!views.some(view => viewProjectsField(view, price.field))) {
      return `transaction-price field ${price.entity}.${price.field} is not projected by a related view`;
    }
  }

  const regionFilter = /(?:区域|地区|region).{0,8}(?:筛选|过滤|filter)|(?:筛选|过滤|filter).{0,8}(?:区域|地区|region)/iu.test(text);
  if (regionFilter) {
    const region = namedField(index, entities, /(?:区域|地区|region)/iu);
    if (!region) return 'exact region field is missing';
    const filters = views.flatMap(view => viewFilterFields(view));
    if (!filters.includes(region.field)) {
      return `region field ${region.entity}.${region.field} is not a filter on a related view`;
    }
  } else if (filtering) {
    // 第三处同一个死键。前两处报的是「这个字段不是过滤器」,这一处报的是「整个产品没有过滤
    // 行为」—— 而它读的仍然是永远为空的 `view.filters`,于是任何一句提到「筛选/过滤」的需求
    // 都落进 needs-ai。一个键写错三遍,是因为三处各写了一遍解包而不是共用一个读取器。
    // 死键修好之后剩下的那一半:这一处问的不是「哪些列可筛」,而是「这个产品有没有过滤行为」,
    // 而那个问题的答案不在声明里,在渲染器里。每一个记录面都无条件画列内搜索
    // ——`entity-list-view.tsx` 和三个 adapter 各自写着 `const searchable = true`,而
    // `record-search.tsx` 的头注释记着那道守卫还在时被判「核心车牌查询无法执行」的那份交付。
    // 所以一个画记录的 View **就是**已编译的过滤行为;继续要求 `filterFields` 等于把「有没有」
    // 问成了「声明得全不全」,而后者是一句加分项,不是这条判据的门槛。实测一台产品台账:在列表
    // 自带的搜索框里敲一个编码,8 行变 1 行,而这条规则说它完全没有过滤行为。
    //
    // 上面那条点名字段的分支原样保留:说出列名是一个关于「哪一列」的主张,只有声明能坐实它。
    const searchable = views.some(view => RECORD_SURFACE_KINDS.has(canonicalKindFor(view, index.definition)));
    const declared = views.some(view => viewFilterFields(view).length > 0);
    if (!searchable && !declared) return 'requested filtering has no compiled filter behavior';
  }

  const crud = /增删改查|\bCRUD\b/iu.test(text);
  if (crud && views.length > 0) {
    const required = ['create', 'update', 'delete'];
    const complete = views.some(view => {
      const actions = new Set((view?.actions ?? []).map(actionId).filter(Boolean));
      return required.every(action => actions.has(action));
    });
    if (!complete) return 'related surface is missing one or more CRUD actions';
    for (const entityName of entities) {
      if (!roleGrantsCrud(requirement, index, entityName)) {
        return `no role holds complete CRUD authority for ${entityName}`;
      }
    }
  }
  return null;
}

function classifySemantic(requirement, family, index, evidence, stale = new Set()) {
  const entities = relatedEntities(requirement);
  // 「**LeaveRequest**：Draft → Pending → …」逐字点了名,而 `requirement-trace` 按词元打分把它
  // 分给了 JobOpening(「Manager」撞上了 hiringManager)。句子里逐字出现的契约实体名是这条需求
  // 「关于谁」的最强证据,只会扩大集合。
  for (const name of entitiesNamedLiterally(demandText(requirement), [...index.entities.keys()])) entities.add(name);
  const receipts = runtimeReceipts(requirement, evidence);
  const relatedRules = index.rules.filter(rule => entities.size === 0 || entities.has(rule?.entity));
  const executable = relatedRules.filter(executableRule);
  const keys = requirement.contractKeys ?? [];
  const missing = keys.filter(key => !index.exists(key));
  const structuralEvidence = keys.filter(key => index.exists(key)).map(key => `contract:${key}`);
  const scope = requirement.__scope
    ?? { excluded: [], presentation: [], whollyExcluded: false, whollyPresentational: false };
  // This row had receipts and the projection of the contract it depends on moved under
  // them, so the receipts are gone. Every «no evidence» verdict below is then a statement
  // about staleness rather than about a missing test, and has to say which one it is — the
  // silent version is what sent authors to write tests that already existed.
  //
  // A row that reaches `proved` without needing its receipts (its structural keys alone
  // carry it) is not reported as stale: nothing about its verdict is waiting on a re-run.
  const lostReceipts = stale.has(requirement.id);
  const staleNote = 'stale semantic evidence: the contract this requirement depends on '
    + 'changed after the receipts were recorded — re-run `nocode evidence`';
  const result = (state, reason, extra = {}) => {
    const isStale = lostReceipts && state !== 'proved';
    return {
      id: requirement.id,
      text: String(requirement.text ?? ''),
      source: requirement.source ?? 'user',
      contractKeys: keys.map(String),
      family,
      state,
      // A stale row keeps its own diagnosis and gains the reason its evidence is gone, so
      // the reader is told to re-run rather than to write what is already written.
      reason: isStale ? `${staleNote} (${reason})` : reason,
      evidence: { structural: structuralEvidence, runtime: receipts },
      ...(isStale ? { staleEvidence: true } : {}),
      ...(scope.excluded.length > 0 ? { scopeExclusions: scope.excluded } : {}),
      ...extra,
    };
  };

  // 请求方在这一维**没有提要求** —— 那不是一条待证明的需求。
  //
  // `familyOf` 只看句子里出现了哪个词,于是「权限：未明确要求，由 Builder 自主设计」
  // 因为含「权限」被路由进 `authorization`,而那一族要 allow/deny 两侧证据;一个明说没有
  // 权限的产品给不出 denied 那一半,于是这条永远 needs-ai,而 `judge --business` 逢
  // needsAi > 0 即 disqualified。七道盲测里有三道最后卡的就是这一句。
  //
  // 与上面那条 `whollyExcluded` 的区别:那一条是请求**划出了范围**(「暂不做复杂筛选」),
  // 这一条是请求**没有给出要求**(「本维度未由用户约束」)。两者都不是待证明的需求,
  // 但前者还要反过来查「契约有没有把被排除的能力编译进去」,后者没有可查的对立面 ——
  // 没有要求就没有被违反的东西。
  //
  // 标定:`temp/justice` 的 101 份请求切成 12,566 句,这条命中 **159 句**,逐条读过。
  // 两类误判在标定中被排掉:括号里的免责(「数字输入区(具体控件由 Builder 自主设计)，
  // 以及…按钮」——括号外说了真要求)先摘括号再问;`限制` 不进元词表(「登录无限制」
  // 「无时间限制」都是真陈述而不是「这一维没有要求」)。
  if (statesNoRequirement(demandText(requirement))) {
    return result('proved', 'the request states no requirement for this dimension');
  }

  // 整句都在说**交付出来的东西长什么样** —— 那不是一条可执行的业务需求。
  //
  // 「必须提供高密度 Retool 风格的中文运营界面」在契约里没有一个键可以指向,`contractKeys` 恒为
  // 空,于是它落到本函数最后一行 `request prose has no contract mapping` / needs-ai,而
  // `requestSemanticRepairNeeded` 逢 `needsAi > 0` 即 disqualified —— 一句界面口味把整份交付
  // 判死。实测 NightPOS:72 分 disqualified,两条待证需求里就有这一条。
  //
  // 这里只接**整句**都是风格陈述的行。混合句在 `scopePolarity` 里已经被剪成两半:风格那半进
  // `presentation` 不再被任何判据读到,可执行那半留在 `demanded` 里,照它的家族继续要证据。
  if (scope.whollyPresentational) {
    return result('proved',
      'the request states a presentation preference, not an executable business rule',
      { presentationClauses: scope.presentation });
  }

  // A sentence whose every clause declares an absence is satisfied by that absence. The
  // one thing still worth checking is the opposite failure: the contract shipping the very
  // capability the request excluded. That is a real defect, so it is reported rather than
  // proved. Structural keys are not evidence against the row — a PRD that says «暂不做
  // 复杂筛选» is still filed against the entity it is scoping.
  if (scope.whollyExcluded) {
    const declared = declaredCapabilities(index);
    const contradicted = requestedCapabilities(scope.excluded.join('。'))
      .filter(value => declared.has(value));
    return contradicted.length > 0
      ? result('needs-ai',
        `contract compiles a capability the request excluded: ${contradicted.join(', ')}`)
      : result('proved', 'request declares this out of scope and the contract honors it');
  }

  // ── 契约自己就能回答的三种句子 ──────────────────────────────────────────────
  //
  // 一份 HR 交付的账上剩了 12 条 needs-ai、`judge --business` disqualified,而逐条读下来没有一条
  // 是页面上看得见的缺陷:6 条是状态链(「草稿→审批→招聘中→暂停→关闭」)、4 条是角色表的行
  // (「HR User｜…；不可审批 Offer」)、2 条是交付形态(「由源码或声明式配置提供」)。它们全被
  // `familyOf` 的「审批」路由进 invariant 族,那一族要一个 `business-rules.ts` 钩子加两张回执 ——
  // 对一条契约逐字声明着的句子,那是永远给不出的证据,而 AI 修复轮对它也无话可答
  // (`authorization-repair-is-a-closed-loop`)。
  //
  // 这不是放宽:三种句子各有自己的**反例**。角色行的否定子句(不可审批 / 只读 / 仅本人)逐条对
  // 契约查,契约授了请求没授的就是 needs-ai 并点名那条边;状态链旁点名了审批角色而审批边对
  // 谁都开放的,同样 needs-ai。判据读的是 `transitions[].allowedRoles` 和角色授权 —— 服务端
  // 强制的正是这两样。运行时回执照旧记在 `evidence.runtime` 里,有就写进理由。
  const demand = demandText(requirement);
  if (statesDeclarativeDelivery(demand)) {
    return result('proved',
      'delivery form: every entity, lifecycle, workflow and role is compiled from the declarative '
      + 'contract (industry/final-app-definition.json) with no hand-written page or rule, which is what this sentence asks for',
      { family: 'completeness' });
  }
  const roleRow = roleStatement(demand, index.roles);
  if (roleRow) {
    const definition = index.roles.get(roleRow.roleId);
    const denials = roleDenialsAgainstContract(roleRow, index.entities, definition);
    const projected = receipts.some(value => /(?:allowed|denied|masked|projected)/u.test(value));
    if (denials.contradicted.length > 0) {
      return result('needs-ai',
        `role ${roleRow.roleId} is granted what the request withholds: ${denials.contradicted
          .map(row => `「${row.clause}」— ${row.why}${row.edges ? `（${row.edges.join('; ')}）` : ''}`).join('; ')}`,
        { family: 'authorization', roleStatement: roleRow.roleId, contradictedGrants: denials.contradicted });
    }
    const grants = definition?.entities ?? definition?.permissions ?? definition?.grants ?? {};
    const declared = definition?.access === '*' || definition?.access === true
      || (Array.isArray(grants) ? grants.length > 0 : Object.keys(grants).length > 0);
    if (declared) {
      const withheld = denials.checked.length > 0
        ? `; ${denials.checked.length} restriction(s) confirmed in the contract: ${denials.checked.map(row => row.why).join('; ')}`
        : '';
      return result('proved',
        `role ${roleRow.roleId} is declared with its grants${withheld}${projected ? '; runtime allow/deny receipts recorded' : ''}`,
        { family: 'authorization', roleStatement: roleRow.roleId,
          ...(denials.unresolved.length > 0 ? { unresolvedClauses: denials.unresolved } : {}) });
    }
  }
  const chain = stateChain(demand);
  const notifies = /通知|提醒|notif|remind/iu.test(demand);
  // 「状态 草稿→审批中→已批准 时通知候选人」要的是那条通知,不是状态机:「审批」把它路由进
  // invariant,而 workflow 一族才问「通知发出去了没有」。链只是它的触发条件。
  if (chain && notifies && family === 'invariant') family = 'workflow';
  // 范围表的一行按 completeness 问:它点名的实体在不在;格子里说了「审批」的,那些实体得有
  // 一条审批边。没有的是 needs-ai,并说出缺的是哪一条。
  const row = family === 'invariant' && !chain ? scopeRow(demand) : null;
  if (row) {
    const resolved = row.nouns.map(noun => resolveEntity(noun, index.entities)).filter(Boolean);
    const named = [...new Set(resolved.map(entity => entity.name))];
    if (named.length > 0) {
      for (const name of named) entities.add(name);
      if (/审批|批准|approv/iu.test(row.feature)) {
        const withEdge = named.filter(name => approvalEdges(index.entities.get(name)).length > 0);
        if (withEdge.length === 0) {
          return result('needs-ai',
            `the scope row names approval for ${named.join(' / ')}, and none of them declares a transition into an approved state`,
            { family: 'completeness', scopeEntities: named });
        }
        return result('proved',
          `scope row: ${named.join(', ')} declared, approval edges on ${withEdge.join(', ')}`,
          { family: 'completeness', scopeEntities: named });
      }
      family = 'completeness';
    }
  }
  if (chain && !notifies && (family === 'invariant' || family === 'completeness' || family === 'workflow')) {
    const literal = entitiesNamedLiterally(demand, [...index.entities.keys()]);
    const pool = literal.length > 0 ? literal : entities.size > 0 ? [...entities] : [...index.entities.keys()];
    let hit = null;
    for (const name of pool) {
      const match = lifecycleMatch(chain.nodes, index.entities.get(name), { named: literal.includes(name) });
      if (match && (!hit || match.matched > hit.match.matched)) hit = { entity: name, match };
    }
    if (hit) {
      const claim = approverClaim(demand, index.roles);
      const edges = approvalEdges(index.entities.get(hit.entity));
      if (claim && claim.matched.length > 0 && edges.length > 0) {
        const open = edges.filter(edge => !edge.allowedRoles);
        if (open.length === edges.length) {
          return result('needs-ai',
            `the request names ${claim.names.join(' / ')} as the approver, but every approval edge on `
            + `${hit.entity}.${hit.match.field} is open to every role (${open.map(edge => `${edge.from} → ${edge.to}`).join('; ')}); `
            + 'declare `allowedRoles` on those transitions',
            { lifecycleEntity: hit.entity, lifecycleField: hit.match.field, approverClaim: claim });
        }
        const reachable = edges.filter(edge => !edge.allowedRoles || claim.matched.some(role => edge.allowedRoles.includes(role)));
        if (reachable.length === 0) {
          return result('needs-ai',
            `the request names ${claim.names.join(' / ')} as the approver, and no approval edge on `
            + `${hit.entity}.${hit.match.field} admits ${claim.matched.join(' / ')}`,
            { lifecycleEntity: hit.entity, lifecycleField: hit.match.field, approverClaim: claim });
        }
      }
      const how = hit.match.by === 'names'
        ? `${hit.match.matched}/${chain.nodes.length} states matched by name`
        : `${hit.match.options.length} states and ${hit.match.transitions} transitions declared for a ${chain.nodes.length}-node chain`;
      return result('proved',
        `lifecycle declared: ${hit.entity}.${hit.match.field} covers ${chain.nodes.join(' → ')} (${how}`
        + `${claim?.matched?.length ? `; approval edges admit ${claim.matched.join(' / ')}` : ''})`
        + `${receipts.includes('success-persisted') ? '; a transition persisted at runtime' : ''}`,
        { lifecycleEntity: hit.entity, lifecycleField: hit.match.field });
    }
  }

  if (family === 'capability') {
    // Same function that routed this row here, so the two ends cannot disagree and
    // `requested` is never empty in this branch. The old code treated an empty set as
    // `blocked: unresolved capability` — a verdict no author could act on, because it named
    // no capability to compile.
    const requested = requestedCapabilities(demandText(requirement));
    const declared = declaredCapabilities(index);
    const missingCapabilities = requested.filter(value => !declared.has(value));
    if (missingCapabilities.length > 0) {
      return result('blocked',
        `requested runtime capability is not compiled: ${missingCapabilities.join(', ')}`);
    }
    return receipts.length > 0
      ? result('proved', 'compiled capability has runtime evidence')
      : result('needs-ai', 'compiled capability has no requirement-owned runtime evidence');
  }

  // «Is this sentence backed by something executable» has two possible answers and the
  // contract's `rules[]` is only one of them.
  //
  // `executableRule` reads declarative keys — `effect.refuse`, `unique`, `total.via`,
  // `set`, `transition`. A product whose invariant lives in `server/manus-domain/
  // business-rules.ts` — which is exactly what `repair`'s `requiresHook: true` packet tells
  // the author to write — declares no such rule, so `executable` is 0 for it forever. The
  // receipts are the *other* answer: a `counterexample-refused` receipt is a recording that
  // some executable thing refused a counterexample, and it cannot be produced without one.
  //
  // Measured deadlock: a delivery's ledger carried
  // `runtime: ['counterexample-refused','success-persisted']` on rows whose reason read
  // «business sentence has no executable invariant» — the receipts sat in the same record
  // the verdict denied. `executable.length === 0` returned before either receipt was read,
  // so the two lines computing them were dead code. `judge --business` then reported
  // `needsAi=4` with «you wrote no test» while the tests were present and green, and
  // `repair` handed back `requiresHook: true`, asking for the hook that had already been
  // written. Nothing an author could do closed it.
  //
  // The correct shape was already in this file, 14 lines down: `workflow` reads
  // `executable.length > 0 || receipts.includes('success-persisted')`. These two families
  // now read the same way, so «executable» means one thing here rather than two.
  //
  // This is not a loosened gate. The receipts still have to be *there*, and each family
  // still demands its own full set — an invariant without `counterexample-refused` is not
  // proved by a happy path alone, and a transaction without `atomic` is not proved at all.
  // A row with no receipts and no declarative rule is refused exactly as before, and still
  // carries `requiresHook` so the packet asks for the hook that genuinely is missing.
  //
  // What each family demands of its receipts is unchanged; only «what counts as executable»
  // is. For `transaction` the two happen to coincide: the receipt that answered its demand,
  // `atomic`, is also the receipt that proves something executable ran, because a test
  // cannot record a rollback it did not observe. So once the rule is no longer the only
  // admissible source, `atomic` alone carries that row — which is why the condition below
  // reads as one term rather than two.
  const evidencedBy = (...required) => required.every(receipt => receipts.includes(receipt));

  if (family === 'invariant') {
    const evidenced = evidencedBy('counterexample-refused', 'success-persisted');
    // 「每个服务生成唯一 ID,确保不重复」—— 这句要的不变量是服务端自己配号,而契约说得出来:
    // 一个 `sourceType: "autonumber"` 的列由 `autonumber-format.ts` 在同一事务里按已有最大值
    // 加一分配,唯一性是它的定义而不是一条规则。没有这一行,这句永远 `needs-ai` 并要一个
    // `business-rules.ts` 钩子去重复一件运行时已经做了的事。只认「唯一/不重复/自动生成 + 编号/
    // 标识/ID」同句,而且契约里真有一列 autonumber。
    const autonumbered = uniqueIdentifierSentence(demandText(requirement)) ? autonumberFields(index) : [];
    if (autonumbered.length > 0 && executable.length === 0 && !evidenced) {
      return result('proved',
        `a server-allocated autonumber is the unique identifier this sentence asks for (${autonumbered.join(', ')})`);
    }
    if (executable.length === 0 && !evidenced) {
      return result('needs-ai', 'business sentence has no executable invariant', { requiresHook: true });
    }
    return evidenced
      ? result('proved', 'executable invariant rejected a counterexample and persisted a valid case')
      : result('needs-ai', 'executable invariant is missing refusal or success evidence');
  }

  if (family === 'transaction') {
    return evidencedBy('atomic')
      ? result('proved', 'transactional behavior has an executable rule and atomicity evidence')
      : result('needs-ai', 'transactional behavior lacks an executable hook or atomicity evidence', { requiresHook: true });
  }

  if (family === 'workflow') {
    const actionKeys = keys.filter(key => String(key).startsWith('action:'));
    const hasAction = actionKeys.length > 0 && actionKeys.every(key => index.exists(key));
    const actionGap = namedSurfaceActionGap(
      requirement, index, entities, viewsForEntities(index, entities),
    );
    if (actionGap) return result('needs-ai', actionGap);
    // 「到期时通知/提醒」这一族的可执行物不是 action,是 `reminders`:契约声明它,`reminders.ts`
    // 算到期、`outbox-sweep.ts` 每分钟(以及每次写入后)写发件箱、壳里的 `ReminderInbox` 露出来
    // —— 编译出来的运行时行为,和一条 `effect.refuse` 一样是声明即执行,不需要谁再按一个按钮。
    // 之前这一支只认 `action:` 键与生命周期,于是一份声明了两条 reminders 的律所产品,六条
    // 「到期通知」需求全判 needs-ai,`judge --business` 因此 disqualified,而 AI 修复轮对它无话
    // 可答:没有 action 可补。判据按这条需求自己的实体问;需求落在没有日期列的实体上(「成员
    // 在应用内查看通知」映射到 Member)时,通知面是全产品共用的一个壳控件,契约里任何一条
    // reminder 都是它的证据。
    const notifies = /提醒|通知|remind|notif/iu.test(demandText(requirement));
    const ownReminders = index.reminders.filter(reminder => entities.has(reminder.entity));
    // 四档,由近到远。需求映射是启发式的:「为每个案件记录待办及其日期,并在相应日期通知」
    // 落在 Case 上,而提醒声明在 Task 上 —— Task 通过 `case` 指向 Case,那条提醒就是案件的
    // 待办提醒,不是别处借来的。反过来,一句点名了自己实体上某一列日期(「案件**立案日期**
    // 当天通知」)而那一列没人盯着的话,子实体的提醒证不了它:那是另一列。都没点名、自己实体
    // 也没有日期列(Member、或者根本没点名实体)时,这句话说的是通知面本身,契约里任何一条
    // reminder 都是它的证据。
    const isDate = field => /^(?:date|datetime)$/iu.test(String(field?.type ?? ''));
    const relationTarget = field => String(field?.relationEntity ?? field?.relation ?? '');
    const text = demandText(requirement);
    const namedUnwatchedDate = [...entities].some(name => (index.entities.get(name)?.fields ?? [])
      .some(field => isDate(field) && String(field?.label ?? '').trim()
        && text.includes(String(field.label).trim())
        && !index.reminders.some(reminder => reminder.entity === name && reminder.dateField === field.name)));
    const childReminders = index.reminders.filter(reminder => (index.entities.get(reminder.entity)?.fields ?? [])
      .some(field => String(field?.type ?? '').toLowerCase() === 'relation' && entities.has(relationTarget(field))));
    const ownDated = [...entities].some(name => (index.entities.get(name)?.fields ?? []).some(isDate));
    const pool = ownReminders.length > 0 ? ownReminders
      : namedUnwatchedDate ? []
        : childReminders.length > 0 ? childReminders
          : ownDated ? [] : index.reminders;
    const reminderIds = notifies ? pool.map(reminder => String(reminder.id ?? '')).filter(Boolean) : [];
    if (reminderIds.length > 0) {
      return result('proved', `reminder declared and compiled for this notification: ${reminderIds.join(', ')}`);
    }
    // A multi-step workflow requirement is one assertion, not N unrelated assertions.
    // Its receipt records the observed end-to-end outcome; requiring one receipt per
    // prose clause made valid composed workflows impossible to prove, while `some()` on
    // action keys let one present action hide another missing one. Require every declared
    // action key structurally, then accept the requirement-owned end-to-end receipt.
    // 一次状态推进不一定是一条自定义命令。契约里搬动状态的两扇门是 `actions` 和字段自己的
    // `transitions`,而 `requirement-trace` 只会发 `action:` 键 —— 于是一个用生命周期迁移
    // (而不是自定义命令)实现状态流转的产品,它的每一条 workflow 需求都拿不到 `action:` 键,
    // `hasAction` 恒假,无论跑出多少运行时证据都判 needs-ai。测到的样子:
    // 「纹身师取消预约后,顾客侧同一预约显示已取消,不能显示为可用」—— 可执行测试真跑过
    // (取消、换身份读回、断言不是「可用」),回执 `success-persisted` + `counterexample-refused`
    // 都在,判据照旧说「没有可执行的动作结果」。
    //
    // 所以没点名任何动作时,退到「这些实体确实声明了状态机」——「这次推进能不能被表达」这一问
    // 由契约回答,「它有没有真的发生」仍旧由回执回答,后半句一个字没松。
    // 上面那段注释说得对：「契约里搬动状态的两扇门是 `actions` 和字段自己的 `transitions`」。
    // 而这个回退只查了后一扇。于是一个用**自定义命令**（不是生命周期）实现流程的实体，
    // 它的 workflow 需求恒判 needs-ai —— 实测「财务管理员：配置预算、审核偏差理由、生成报表」
    // 映射到 `entity:Orcamento`，该实体没有状态机、这条需求也没拿到 `action:` 键，
    // 而产品的 `justificar` 命令**正声明在 Orcamento 上**，一条跑过的 `success-persisted`
    // 收据也在 `evidence.runtime` 里。两扇门都查，才是这段注释本来说的意思。
    //
    // 仍然是**按这条需求自己的实体**问的，不是「契约里随便哪儿有个动作就算」——
    // 后者会让一条与动作无关的散文借到别处的收据。
    // 第三扇门,和前两扇同一个问题:「这次推进能不能被表达」。需求映射到的实体常常不是
    // 搬动状态的那个 —— 「取消：学生取消课程的操作，受24小时期限约束」按名词落到
    // `entity:Cancellation`(一张只读的取消记录账),而状态机在 `Enrollment.status` 上,
    // 取消记录是那次迁移的副作用。实测:一份 22 条 workflow 需求的普拉提产品,四条映射到
    // Cancellation 的需求带着 `success-persisted` 回执照样 needs-ai。
    //
    // 所以映射实体自己没有状态机也没有命令时,再问它**直接相邻**的实体:它用关系指着的、
    // 或者用关系指着它的。仍然按这条需求自己的实体问,不是「契约里随便哪儿有个状态机」——
    // 相邻是一跳,不传递;而且只在这条需求真有运行时回执时才走这一步,「有没有真的发生」
    // 那半句一个字没松。
    const canMoveState = actionKeys.length > 0 ? hasAction
      : entitiesDeclareLifecycle(entities, index) || entitiesDeclareAction(entities, index)
        || (receipts.includes('success-persisted')
          && adjacentEntitiesMoveState(entities, index));
    // 两条 reason 都点名这条需求自己的动作。判据读的是这一句:一份账面上并排列着十几条
    // workflow 需求,"workflow prose is not backed by an executable action outcome" 每条
    // 都一模一样,读的人无从知道该去补哪个动作的回执。没有 `action:` 键时(走上面那个
    // 生命周期/自定义命令的回退)才退回只说实体。
    const named = actionKeys.length > 0
      ? actionKeys.map(key => String(key).slice('action:'.length)).join(', ')
      : [...entities].join(', ');
    return canMoveState && (executable.length > 0 || receipts.includes('success-persisted'))
      ? result('proved', `workflow action is executable and evidenced: ${named}`)
      : result('needs-ai', `workflow prose is not backed by an executable action outcome: ${named}`);
  }

  if (family === 'authorization') {
    // Authorization requirements are often phrased as prose ("only designated
    // users" / "授权用户") without a generated `role:*` contract key.  When the
    // compiled app does declare roles and runtime evidence contains both sides
    // of the projection, that evidence is sufficient; requiring a role key here
    // made valid allow/deny tests report needs-ai indefinitely.
    const hasRole = keys.some(key => String(key).startsWith('role:') && index.exists(key))
      || index.roles?.size > 0;
    return hasRole && receipts.some(value => /(?:allowed|denied|masked|projected)/u.test(value))
      ? result('proved', 'authorization declaration has allow/deny projection evidence')
      : result('needs-ai', 'authorization declaration lacks allow/deny projection evidence');
  }

  if (missing.length > 0) {
    return result('needs-ai', `contract keys are missing: ${missing.join(', ')}`);
  }

  const completenessGap = exactCompletenessGap(requirement, index, entities);
  if (completenessGap) return result('needs-ai', completenessGap);

  const crud = /增删改查|\bCRUD\b/iu.test(demandText(requirement));
  if (crud && entities.size === 1) {
    const [entity] = entities;
    if (!roleGrantsCrud(requirement, index, entity)) {
      return result('needs-ai', `no role holds complete CRUD authority for ${entity}`);
    }
    const surfaced = index.views.some(view => view?.entity === entity
      || (view?.entities ?? []).includes(entity));
    if (!surfaced) return result('repairable', 'one prompt-owned entity needs a generic CRUD surface');
  }
  if (keys.length > 0) return result('proved', 'all structural contract keys are compiled');
  // 没有契约键,但有一条绑在这条需求上的运行时收据 —— 那条收据比契约键更强,不是更弱。
  //
  // 其余每一族都读 `receipts`:invariant 要 `counterexample-refused` 加 `success-persisted`,
  // transaction 要 `atomic`,workflow 要 `success-persisted`,authorization 要
  // `allowed`/`denied`。只有 completeness 在这里止步于「契约里有没有对应的键」,于是**一整类
  // 需求永远证不出来**:请求的非功能那一半 —— 交付形态、体验、风格、响应式 —— 没有任何契约
  // 键可以表达它们,`contractKeys` 恒为空,状态恒为 needs-ai。而 `judge --business` 逢
  // needsAi > 0 即 disqualified,所以那半份请求本身就是一张永久的否决票:实测 30 个交付产品
  // 全部 disqualified,本产品 53 条里 51 条 proved,剩的两条正是「响应式网页」和「非洲中心
  // 或皇家风格」—— 两条都**已经实现**,一条有四个视口的浏览器实测,一条有编译进 CSS 变量的
  // 配色,证据都在,只是这一行不看。
  //
  // 收据不是自称。要拿到一条,必须在生成的 app 里写一个可执行测试、它必须**通过**、
  // `nocode evidence` 把它绑到 requirement id + 契约摘要 + 测试文件摘要上,而契约一变绑定
  // 立即作废(`boundEvidence`)。失败、跳过、改过的测试都拿不到收据。所以这条路比一个契约键
  // 难伪造,不是更容易 —— 放开它不会放进散文,只会放进**被跑过的**断言。
  if (receipts.length > 0) {
    return result('proved', `no contract key can express this requirement; a bound runtime receipt does (${receipts.join(', ')})`);
  }
  // `receiptOnly` 是给 `buildAiRepairRequest` 的路由标记,不是新的状态:这一行没有任何契约键,
  // 于是 packet 的相关切片里没有它的实体,`validateAiRepairResponse` 的 `unrelated entity` 会
  // 拒掉**每一种** contractPatch;而 `requiresHook` 在这条路上恒为假,hook 那条路也是关的。
  // 换句话说这一行在 AI 修复轮里不存在可用的答案形状 —— 把它放进 packet 只有两种结果:白扣
  // 一轮,或者更坏,它跟着别人的补丁被标成已修(`requestIds` 里多一个 id,校验器不会拦)。
  // 它的答案在上面那个分支里:一条跑过的运行时收据。
  return result('needs-ai', 'request prose has no contract mapping', { receiptOnly: true });
}

const UNIQUE_IDENTIFIER_SENTENCE = new RegExp([
  '唯一(?:的)?(?:标识|编号|序号|号码|ID|id)',
  '(?:ID|编号|标识|序号|单号|工单号|流水号)[^。；;]{0,20}?(?:唯一|不重复|不得重复|自动(?:生成|递增|编号|分配))',
  '自动(?:生成|递增|分配)[^。；;]{0,12}?(?:编号|ID|标识|序号|单号)',
  'unique (?:id|identifier|number|code)',
  'auto(?:-| )?(?:increment(?:ed|ing)?|generated) (?:id|number|code)',
].join('|'), 'iu');

export function uniqueIdentifierSentence(text) {
  return UNIQUE_IDENTIFIER_SENTENCE.test(String(text ?? ''));
}

// 契约里由服务端配号的列:`sourceType: "autonumber"`(编译后的 plan 与 payload 同一拼法)。
export function autonumberFields(index) {
  const out = [];
  for (const [name, entity] of index?.entities ?? []) {
    for (const field of entity?.fields ?? []) {
      if (field?.sourceType === 'autonumber' || field?.type === 'autonumber') out.push(`${name}.${field.name}`);
    }
  }
  return out;
}

export function buildSemanticProofLedger(requirements = [], definition = {}, evidence = {}) {
  const index = contractIndex(definition);
  const { evidence: verifiedEvidence, stale } = boundEvidence(requirements, definition, evidence);
  const rows = requirements
    .filter(row => (row?.source ?? 'user') === 'user')
    .map((row, position) => {
      const scope = scopePolarity(row);
      const requirement = {
        ...row,
        id: row?.id ?? `requirement-${position + 1}`,
        __scope: scope,
        __demanded: scope.demanded,
      };
      // Family is read from the demanded clauses too: «暂不落地复杂自动化工作流» must not
      // be routed to the invariant family by the workflow noun it is excluding.
      const family = familyOf(scope.whollyExcluded ? row?.text : scope.demanded);
      return classifySemantic(requirement, family, index, verifiedEvidence, stale);
    });
  return {
    schemaVersion: 1,
    summary: Object.fromEntries([...PROOF_STATES]
      .map(state => [state, rows.filter(row => row.state === state).length])),
    requirements: rows,
  };
}

export function semanticProofSummary(ledger) {
  return {
    proved: Number(ledger?.summary?.proved ?? 0),
    repairable: Number(ledger?.summary?.repairable ?? 0),
    needsAi: Number(ledger?.summary?.['needs-ai'] ?? 0),
    blocked: Number(ledger?.summary?.blocked ?? 0),
  };
}

const readJson = file => readFile(file, 'utf8').then(JSON.parse).catch(() => null);

async function writeEvidence(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    await rename(temporary, file);
  } finally { await rm(temporary, { force: true }); }
}

/**
 * A probe row's own binding.
 *
 * A test row is re-verified by hashing the test file: the receipt stands only while the bytes
 * that produced it stand. A probe row has no file to hash — it is an observation of a running
 * product — so what binds it is the run that made it: which app root, which URL, and the
 * contract projection recorded in `scopes` (checked by `boundEvidence`, which drops the row
 * the moment the part of the contract it reaches moves).
 *
 * That is a weaker binding than a test's, and stated rather than hidden: a probe row survives
 * an edit to the generated app's own source where a test row would not. Both are equally blind
 * to source edits that leave the contract alone — `recordSemanticEvidence` pins the test file,
 * not the application under it — so this narrows no guarantee the ledger previously had.
 */
function probeBinding(appRoot, probe) {
  return typeof probe?.appRoot === 'string' && typeof probe?.at === 'string'
    && path.resolve(probe.appRoot) === path.resolve(appRoot);
}

async function verifiedStoredEvidence(appRoot, evidence) {
  if (evidence?.schemaVersion !== 2) return { ...evidence, runtime: {} };
  const tests = evidence.tests && typeof evidence.tests === 'object' ? evidence.tests : {};
  const probes = evidence.probes && typeof evidence.probes === 'object' ? evidence.probes : {};
  const runtime = {};
  for (const [requirementId, receipts] of Object.entries(evidence.runtime ?? {})) {
    const proof = tests[requirementId];
    if (proof && typeof proof.path === 'string' && typeof proof.digest === 'string') {
      const absolute = path.resolve(appRoot, proof.path);
      const relative = path.relative(appRoot, absolute);
      if (relative.startsWith('..') || path.isAbsolute(relative)) continue;
      const source = await readFile(absolute).catch(() => null);
      if (!source || createHash('sha256').update(source).digest('hex') !== proof.digest) continue;
      runtime[requirementId] = receipts;
      continue;
    }
    if (probeBinding(appRoot, probes[requirementId])) runtime[requirementId] = receipts;
  }
  return { ...evidence, runtime };
}

/**
 * Bank read-only probe observations as runtime receipts.
 *
 * Same file, same identity and scope digests, same closed receipt vocabulary as
 * `recordSemanticEvidenceBatch` — a probe row is not a second kind of evidence with its own
 * rules, it is the same row with a different witness. Rows whose requirement is unknown, or
 * whose receipts are outside `RUNTIME_RECEIPTS`, are refused rather than written: a writer
 * that reports keys it never wrote is a failure this repository has already shipped.
 */
export async function recordProbeEvidence(appRoot, entries, { url = null } = {}) {
  const rows = (entries ?? []).filter(row => row?.requirementId && Array.isArray(row.receipts));
  if (rows.length === 0) return { evidencePath: null, requirementsBound: 0, recorded: [] };
  const [coverage, definition, capabilityPlan, previous] = await Promise.all([
    readJson(path.join(appRoot, 'industry/requirement-coverage.json')),
    readJson(path.join(appRoot, 'industry/final-app-definition.json')),
    readJson(path.join(appRoot, '.manus/capability-plan.json')),
    readJson(path.join(appRoot, '.manus/semantic-evidence.json')),
  ]);
  if (!coverage || !definition) return { evidencePath: null, requirementsBound: 0, recorded: [] };
  const requirements = (coverage.requirements ?? []).filter(row => (row?.source ?? 'user') === 'user');
  const scopeDefinition = { ...definition, __capabilityPlan: capabilityPlan ?? {} };
  const identity = semanticEvidenceIdentity(requirements, scopeDefinition);
  const byId = new Map(requirements.map(row => [row?.id, row]));

  const accepted = [];
  for (const row of rows) {
    const requirement = byId.get(row.requirementId);
    if (!requirement) continue;
    const receipts = [...new Set(row.receipts)].filter(receipt => RUNTIME_RECEIPTS.has(receipt));
    if (receipts.length === 0) continue;
    accepted.push({ requirementId: row.requirementId, receipts });
  }
  if (accepted.length === 0) return { evidencePath: null, requirementsBound: 0, recorded: [] };

  const sameIdentity = previous?.schemaVersion === 2
    && previous.requirementsDigest === identity.requirementsDigest
    && previous.contractDigest === identity.contractDigest;
  const kept = sameIdentity ? await verifiedStoredEvidence(appRoot, previous) : null;
  const at = new Date().toISOString();
  const runtime = {
    ...(kept?.runtime ?? {}),
    ...Object.fromEntries(accepted.map(row => [row.requirementId, row.receipts])),
  };
  const next = {
    schemaVersion: 2,
    ...identity,
    runtime,
    tests: Object.fromEntries(Object.entries(kept?.tests ?? {}).filter(([id]) => runtime[id])),
    probes: {
      ...Object.fromEntries(Object.entries(kept?.probes ?? {}).filter(([id]) => runtime[id])),
      ...Object.fromEntries(accepted.map(row => [row.requirementId,
        { appRoot: path.resolve(appRoot), url, at }])),
    },
    scopes: Object.fromEntries(Object.keys(runtime)
      .map(id => [id, byId.has(id) ? requirementScopeDigest(byId.get(id), scopeDefinition) : null])
      .filter(([, value]) => typeof value === 'string')),
  };
  const evidencePath = path.join(appRoot, '.manus/semantic-evidence.json');
  await writeEvidence(evidencePath, next);
  return { evidencePath, requirementsBound: accepted.length, recorded: accepted };
}

/**
 * Run a requirement-owned executable test, then bind its receipts to both the current
 * contract and the exact test bytes. Model output alone can never call a row proved.
 */
export async function recordSemanticEvidence(
  appRoot,
  entry,
  options = {},
) {
  const result = await recordSemanticEvidenceBatch(appRoot, [entry], options);
  return { evidencePath: result.evidencePath, ...result.recorded[0] };
}

// A manifest binds explicit receipts per requirement while executing shared tests once.
// It is one transaction for the evidence file: failed or stale tests publish no rows.
export async function recordSemanticEvidenceBatch(
  appRoot,
  entries,
  { runTest = absolute => runEvidenceTest(appRoot, absolute), onWait } = {},
) {
  return withAcceptanceLock(appRoot, 'evidence', async () => {
    if (!Array.isArray(entries) || entries.length === 0) throw new Error('semantic evidence manifest must be a nonempty array');
    const readInputs = () => Promise.all([
      readJson(path.join(appRoot, 'industry/requirement-coverage.json')),
      readJson(path.join(appRoot, 'industry/final-app-definition.json')),
      readJson(path.join(appRoot, '.manus/capability-plan.json')),
    ]);
    const [coverage, definition, capabilityPlan] = await readInputs();
    const requirements = coverage?.requirements ?? [];
    const definitionWithPlan = { ...definition, __capabilityPlan: capabilityPlan ?? {} };
    const identity = semanticEvidenceIdentity(requirements, definitionWithPlan);
    const canonicalRoot = await realpath(appRoot);
    const ids = new Set();
    const tests = new Map();
    const prepared = [];
    for (const entry of entries) {
      const { requirementId, receipts, testFile } = entry ?? {};
      if (!definition || !requirements.some(row => row?.id === requirementId && (row?.source ?? 'user') === 'user')) {
        throw new Error(`unknown user requirement: ${requirementId}`);
      }
      if (ids.has(requirementId)) throw new Error(`duplicate user requirement: ${requirementId}`);
      ids.add(requirementId);
      if (typeof testFile !== 'string') throw new Error('semantic evidence test must be a test/spec file inside the generated app');
      const absolute = await realpath(path.resolve(appRoot, testFile));
      const relative = path.relative(canonicalRoot, absolute);
      if (relative.startsWith('..') || path.isAbsolute(relative)
        || !/(?:^|\/)[^/]+\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(relative)) {
        throw new Error('semantic evidence test must be a test/spec file inside the generated app');
      }
      if (!Array.isArray(receipts)) throw new Error('semantic evidence receipts must be an array');
      // The refusal names the vocabulary, and an unrecognized value is refused rather than
      // dropped.
      //
      // `RUNTIME_RECEIPTS` is a closed seven-value enum, it appears in no reference this
      // command points at, and the old message -- «semantic evidence has no recognized
      // runtime receipt» -- named neither the value it rejected nor a single value it would
      // have taken. A run authoring its own acceptance suite therefore had one bit of
      // feedback and seven guesses, on the last command of a 38-stage flow.
      //
      // The other half is worse, because it is silent: `["success-persisted", "notified"]`
      // used to bind `success-persisted` and drop `notified` with no output at all. Each
      // family demands a *set* -- `invariant` wants `counterexample-refused` AND
      // `success-persisted`, `transaction` wants `atomic` -- so a receipt lost on the way in
      // resurfaces as `needs-ai` on a requirement whose test ran, passed and was bound, and
      // nothing in between says which word was thrown away. A closed vocabulary can say so.
      const seen = [...new Set(receipts)];
      const accepted = seen.filter(receipt => RUNTIME_RECEIPTS.has(receipt));
      const unknown = seen.filter(receipt => !RUNTIME_RECEIPTS.has(receipt));
      if (unknown.length > 0 || accepted.length === 0) {
        throw new Error(
          `semantic evidence receipts for ${requirementId} ${unknown.length > 0
            ? `name ${unknown.map(receipt => JSON.stringify(receipt)).join(', ')}, which `
              + `${unknown.length === 1 ? 'is not a receipt' : 'are not receipts'}`
            : 'name no receipt'}. `
          + `The vocabulary is closed: ${[...RUNTIME_RECEIPTS].join(', ')}. `
          + 'An invariant needs counterexample-refused and success-persisted, a transaction '
          + 'needs atomic, a workflow needs success-persisted, an authorization rule needs '
          + 'one of allowed / denied / masked / projected. Assign what the test actually '
          + 'asserted; see references/batched-acceptance.md.',
        );
      }
      if (!tests.has(absolute)) tests.set(absolute, createHash('sha256').update(await readFile(absolute)).digest('hex'));
      prepared.push({ requirementId, receipts: accepted,
        test: { path: relative.split(path.sep).join('/'), digest: tests.get(absolute) } });
    }
    const evidencePath = path.join(appRoot, '.manus/semantic-evidence.json');
    const previous = await readJson(evidencePath);
    const sameIdentity = previous?.requirementsDigest === identity.requirementsDigest
      && previous?.contractDigest === identity.contractDigest;
    if (sameIdentity) {
      const revoked = structuredClone(previous);
      const touched = new Set(prepared.map(row => row.test.path));
      for (const [id, proof] of Object.entries(revoked.tests ?? {})) {
        if (ids.has(id) || touched.has(proof?.path)) {
          delete revoked.runtime?.[id];
          delete revoked.tests[id];
        }
      }
      // Revoke before execution: failure, timeout or a killed runner must not leave
      // last run's green receipts standing for the failing current run.
      await writeEvidence(evidencePath, revoked);
    }
    for (const absolute of tests.keys()) await runTest(absolute);
    for (const [absolute, before] of tests) {
      if (createHash('sha256').update(await readFile(absolute)).digest('hex') !== before) {
        throw new Error('semantic evidence test changed while its executable was running');
      }
    }
    const [afterCoverage, afterDefinition, afterPlan] = await readInputs();
    const afterIdentity = semanticEvidenceIdentity(afterCoverage?.requirements ?? [], {
      ...afterDefinition, __capabilityPlan: afterPlan ?? {},
    });
    if (identity.requirementsDigest !== afterIdentity.requirementsDigest
      || identity.contractDigest !== afterIdentity.contractDigest) {
      throw new Error('semantic evidence contract or requirements changed while tests were running');
    }
    const preserved = sameIdentity ? await verifiedStoredEvidence(appRoot, previous) : null;
    const scopeDefinition = { ...afterDefinition, __capabilityPlan: afterPlan ?? {} };
    const byId = new Map((afterCoverage?.requirements ?? [])
      .filter(row => (row?.source ?? 'user') === 'user')
      .map(row => [row?.id, row]));
    // The projection of the contract each receipt depends on, recorded next to the receipt.
    // Without this a later contract change can only be compared against the whole-file
    // digest, which is why every `redomain` used to void every row at once.
    const scopeFor = id => {
      const requirement = byId.get(id);
      return requirement ? requirementScopeDigest(requirement, scopeDefinition) : null;
    };
    const runtime = {
      ...(preserved?.runtime ?? {}),
      ...Object.fromEntries(prepared.map(row => [row.requirementId, row.receipts])),
    };
    const next = {
      schemaVersion: 2,
      ...identity,
      runtime,
      tests: {
        ...Object.fromEntries(Object.entries(preserved?.tests ?? {}).filter(([id]) => preserved.runtime?.[id])),
        ...Object.fromEntries(prepared.map(row => [row.requirementId, row.test])),
      },
      // A probe row's binding lives in `probes`, and this writer used to drop that map while
      // keeping the receipts it binds. The row then stayed in `runtime` looking banked and
      // `verifiedStoredEvidence` — which asks for a test digest *or* a probe binding — dropped
      // it on the very next read: a receipt nobody would ever count again, and no message
      // anywhere. Measured on a Korean space-rental product: the browser pass banked
      // `projected` for 「响应式设计，PC与移动端适配」, one `evidence --manifest` run orphaned it,
      // and `judge --business` stayed `disqualified` on a requirement whose evidence was in
      // the file. Carried through the same way `tests` is, filtered to what `runtime` still holds.
      probes: Object.fromEntries(Object.entries(preserved?.probes ?? {}).filter(([id]) => runtime[id])),
      scopes: Object.fromEntries(Object.keys(runtime)
        .map(id => [id, scopeFor(id)])
        .filter(([, value]) => typeof value === 'string')),
    };
    await writeEvidence(evidencePath, next);
    return { evidencePath, testsRun: tests.size, requirementsBound: prepared.length,
      recorded: prepared, scope: 'Explicit requirement bindings; a shared test is not independent UI coverage.' };
  }, { onWait });
}

export async function semanticProofReport(appRoot) {
  const [coverage, definition, capabilityPlan, evidence] = await Promise.all([
    readJson(path.join(appRoot, 'industry/requirement-coverage.json')),
    readJson(path.join(appRoot, 'industry/final-app-definition.json')),
    readJson(path.join(appRoot, '.manus/capability-plan.json')),
    readJson(path.join(appRoot, '.manus/semantic-evidence.json')),
  ]);
  if (!coverage || !definition) return null;
  const definitionWithPlan = {
    ...definition,
    __capabilityPlan: capabilityPlan ?? {},
  };
  const verifiedEvidence = await verifiedStoredEvidence(appRoot, evidence ?? {});
  const ledger = buildSemanticProofLedger(coverage.requirements ?? [], definitionWithPlan, verifiedEvidence);
  const reportPath = path.join(appRoot, '.manus', 'semantic-proof.json');
  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(ledger, null, 2)}\n`, 'utf8');
  return { reportPath, summary: semanticProofSummary(ledger), ledger };
}

function viewId(entityName, taken) {
  const stem = String(entityName ?? 'entity')
    .replace(/([a-z0-9])([A-Z])/gu, '$1-$2').toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '') || 'entity';
  let id = `${stem}-management`;
  let suffix = 2;
  while (taken.has(id)) id = `${stem}-management-${suffix++}`;
  taken.add(id);
  return id;
}

const ACTION_GAP_REASON = /^named action (.+) is not offered by a related view$/u;

// Only these three canonical kinds read `permissions.actions` / call `customActionsFor` in
// the renderer (template-fragment/structures/{entity-list,entity-detail}-view.tsx and
// BoardView in entity-view-adapters.tsx). Chart, Gallery, Calendar and Timeline draw a
// records surface with no per-record command slot at all -- adding the id to one of those
// would compile clean and stay permanently unreachable, the same "declared but nothing
// wired to it" shape as every other silent-200 in this family.
const ACTION_CAPABLE_KINDS = new Set(['List', 'Detail', 'Board']);

// The kinds that draw a list of records, and therefore draw the in-page column search with
// them. `Gallery` and `Attachments` are `EntityListView` in another layout (catalog-views.tsx
// delegates both); `Board`/`Calendar`/`Timeline` each hold their own `searchable = true`.
// `Form`, `Detail`, `Dashboard`, `Chart` and `Map` are not records surfaces and are absent
// for that reason rather than by oversight.
const RECORD_SURFACE_KINDS = new Set(['List', 'Gallery', 'Attachments', 'Board', 'Calendar', 'Timeline']);

// `namedSurfaceActionGap` only needs one related view to carry the action, and `extend`
// merges a `{ id, actions }` patch into whatever that view already has (dedup union, not a
// replace) -- so the fix is the missing id alone, not the full actions array.
function actionGapRepairs(ledger, index, definition) {
  const additions = new Map();
  const requirementIds = [];
  for (const row of ledger?.requirements ?? []) {
    if (row.state !== 'needs-ai') continue;
    const match = ACTION_GAP_REASON.exec(String(row.reason ?? ''));
    if (!match) continue;
    const missingActionId = match[1];
    if (!index.declaredActionIds.has(missingActionId)) continue;
    const action = index.actions.get(missingActionId);
    if (!action) continue;
    const actionEntity = action?.entity ?? action?.definition?.entity;
    const candidates = viewsForEntities(index, relatedEntities(row))
      .filter(view => ACTION_CAPABLE_KINDS.has(canonicalKindFor(view, definition)));
    const target = (actionEntity && candidates.find(view => viewEntities(view).has(actionEntity)))
      ?? candidates[0];
    if (!target) continue;
    if (!additions.has(target.id)) additions.set(target.id, new Set());
    additions.get(target.id).add(missingActionId);
    requirementIds.push(row.id);
  }
  const views = [...additions].map(([id, actions]) => ({ id, actions: [...actions] }));
  return { views, requirementIds };
}

export function deterministicRepairs(ledger, definition = {}) {
  const index = contractIndex(definition);
  const taken = new Set(index.views.map(view => view.id));
  const views = [];
  const navigation = [];
  const requirementIds = [];
  for (const row of ledger?.requirements ?? []) {
    if (row.state !== 'repairable') continue;
    const entityName = [...relatedEntities(row)][0];
    const entity = index.entities.get(entityName);
    if (!entity) continue;
    const id = viewId(entityName, taken);
    const title = /管理$/u.test(String(entity.label ?? ''))
      ? entity.label : `${entity.label ?? entityName}管理`;
    views.push({ id, type: 'EntityList', title, entity: entityName,
      actions: ['create', 'update', 'delete'] });
    navigation.push({ label: title, view: id });
    requirementIds.push(row.id);
  }
  const actionGap = actionGapRepairs(ledger, index, definition);
  views.push(...actionGap.views);
  requirementIds.push(...actionGap.requirementIds);
  return { views, navigation, requirementIds };
}
