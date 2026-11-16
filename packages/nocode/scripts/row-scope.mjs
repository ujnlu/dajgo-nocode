// Whether a role may read rows that are not its own, and whether the way the payload said
// so is a spelling the runtime can actually evaluate.
//
// The mechanism has been complete on the server the whole time and is invisible from the
// authoring turn. `allowed()` in `repository.ts` resolves a read grant per row, and the
// list endpoint filters through it (`.filter(record => allowed(actor, entityName, 'read',
// record))`), so a scoped read is a real row filter and not a decoration. 374 read grants
// across the 416 shipped packs use it. Nothing in `references/derive-payload.md` or in
// forge's own payload help mentioned it existed, so an authoring turn writes `read: true`
// because that is the only spelling it has been shown — and two acceptance reviews read
// the result off the page:
//
//   「客户可以读取全部训练、营养计划，未严格限定为自己的计划，存在隐私边界问题」
//   「导航权限设计不合理：客户却能看到排班、客户、账号、后台仪表盘等不属于自己的入口」
//
// The four spellings, run against the generated app's own `scopedPermissionValue` and
// `recordPermissionExpressionMatches` rather than read off the source:
//
//   { read: true }                          own=true   others=true    <- the leak
//   { read: true, scope: 'own' }            own=true   others=false   <- works
//   { read: 'record.customer == user.id' }  own=true   others=false   <- works, see below
//   { read: 'own' }                         own=FALSE  others=false   <- reads nothing at all
//
// The third row's `own=true` was measured against a record whose `customer` field literally
// held the actor's id, and no record in a shipped product ever does: a relation holds the
// *target record's* identity (`"李婷"`), and `user.id` is `persona-client` or an OAuth
// subject. So that measurement was true of its fixture and false of the product, and a
// delivered console shipped 「客户登录后所有个人数据为空」 behind it. What makes the row true
// now is `scopedGrantAllows` in the app's own `actor-subject.ts`: a grant naming `user.id`
// also admits a row the actor owns, which is the same predicate `personaScopedOwnership`
// already used when it handed that role its rows. `nocode verify`'s `row-visibility` gate
// is the one that measures it on the rows the product is about to seed rather than on a
// fixture written to agree.
//
// The last one is the trap this file exists to catch as much as the leak is. `read: 'own'`
// is the spelling somebody reaches for after seeing `scope: 'own'`, and it is not a syntax
// error anywhere: `allowed()` asks `value.includes('owner')` — which `'own'` does not
// satisfy — then hands it to the expression parser, whose regex does not match, and returns
// false for every row. The page ships empty and every static gate is green.

// The clause boundary and the subject × verb evaluator, read out of the capability table
// rather than restated — see `ownershipSentences` below for why that matters here.
import { clauseCriterionHolds, clausesOf } from './lib/capability-plan.mjs';

// What `allowed()` can do something with. Mirrors
// `recordPermissionExpressionMatches` in `actor-subject.ts`: the two substring branches
// first, then the expression grammar — `||`-separated disjunctions of `&&`-joined clauses
// of `record.<field> == user.subjectId | user.tenantId | user.id | "literal" | 'literal'`.
//
// **`user.subjectId` was missing here and the runtime has read it all along.** The cost was
// not a missed report: this predicate is what `NOCODE_GRANT_NOT_EVALUABLE` refuses on, and
// its fix line names `user.id` as one of "the three spellings that work" — so an author
// who wrote the row scope correctly was told to rewrite it as the weaker one. Measured on
// an ar-SA incident console: `record.assignee == user.subjectId` was refused at `derive`,
// rewritten to `user.id`, and the product then failed its own golden flow — the security
// officer assigned an incident and the assigned employee could not read it
// (`Role is not allowed to read Incident`), because `user.id` falls back to `_ownerId`,
// which records *who created the row*, never who it was later assigned to. That is the
// same defect `actor-subject.ts` documents at length as the reason the key exists.
//
// `&&` was missing for the same reason and fails the same way: the runtime splits on it
// before matching each clause.
// 右值还可以是字面量(true / false / null / 数字):`record.active == true` 是「列表只显示
// active=true」的读授权,运行时 `recordPermissionExpressionMatches` 同样认它。
const CLAUSE = /^record\.[A-Za-z_][A-Za-z0-9_]*\s*==\s*(?:user\.subjectId|user\.tenantId|user\.id|"[^"]*"|'[^']*'|true|false|null|-?\d+(?:\.\d+)?)$/u;

export function grantIsEvaluable(value) {
  if (typeof value !== 'string' || value.trim() === '') return true;   // true/false/absent
  if (value.includes('owner') || value.includes('tenant')) return true;
  return value.split(/\s*\|\|\s*/u)
    .every(disjunction => disjunction.split(/\s*&&\s*/u)
      .every(clause => CLAUSE.test(clause.trim())));
}

// The only two `scope` values `scopedPermissionValue` recognises. Any other one is ignored
// in silence and the grant stays as wide as it was written — which fails *open*, unlike an
// unevaluable expression, and is the more dangerous of the two.
export const SCOPE_VALUES = new Set(['own', 'tenant']);

/**
 * The verbs a `scope` narrows, which is also the set of grant keys that can hold an
 * expression. Exported because `derive-precheck.mjs` asks 「does this contract declare row
 * scope *anywhere*」 and must answer it out of the same two facts `allowed()` uses —
 * `SCOPE_VALUES` and an expression on one of these keys — rather than restating them.
 */
export const VERBS = ['read', 'update', 'delete'];

/**
 * Every grant in a payload whose spelling the runtime cannot honour, as
 * `{ role, entity, verb, value, effect }`. `effect` is what actually happens, because that
 * is the part a reader cannot work out from the value alone.
 */
export function unevaluableGrants(payload) {
  const found = [];
  const roles = payload?.roles?.roles ?? payload?.roles ?? {};
  for (const [role, definition] of Object.entries(roles)) {
    if (role === 'defaultRole' || !definition || typeof definition !== 'object') continue;
    for (const [entity, policy] of Object.entries(definition.entities ?? {})) {
      if (!policy || typeof policy !== 'object') continue;
      if (typeof policy.scope === 'string' && !SCOPE_VALUES.has(policy.scope)) {
        found.push({
          role, entity, verb: 'scope', value: policy.scope,
          effect: `\`scope\` is only read for the values ${[...SCOPE_VALUES].join(' / ')}; `
            + 'this one is ignored and every granted verb stays unscoped — the role reads '
            + 'every row.',
        });
      }
      for (const verb of VERBS) {
        if (grantIsEvaluable(policy[verb])) continue;
        found.push({
          role, entity, verb, value: policy[verb],
          effect: 'the runtime can neither match this as an owner/tenant scope nor parse it '
            + 'as an expression, so it evaluates false for every row — the role is refused '
            + `${verb} on its own records too, and the page ships empty.`,
        });
      }
    }
  }
  return found;
}

// The request saying a role's records belong to one person, in the ways requests actually
// say it.
//
// Calibrated against the 13 `forge/user-prompt.md` on disk — a small sample and stated as
// one. Both requests behind the two acceptance reviews above fire, each through a different
// half, and the remaining six distinct prompts (including a 785 KB PRD) stay silent:
//
//   RESTRICTED     「管理员管理理发师和服务项目，顾客只能看自己的预约」
//   PERSONAL_AREA  「客户通过登录访问个人区域，查看训练与营养计划…」
//
// The second half is why this is a warning and not a block: 个人中心 is a profile page in
// plenty of products where nothing else is per-person. It names a decision for the author,
// and the payload half below keeps it quiet whenever there is nothing to decide.
//
// A third way, added because a delivered console lost a major on it and both halves above
// were silent. A dealer sales console's PRD says it twice and neither is an *action*:
//
//   「用户属于某个经销商（branch_id），…，报价存档仅属于创建者。」
//   「**报价存档（Teklif Arşivim）**：仅Kurucu和Developer可见，个人报价存档，…」
//
// `RESTRICTED` wants a viewing verb next to 只/仅 — 「仅属于创建者」 has none, it states
// *attribution*, not an action. `PERSONAL_AREA` wants one of a closed list of nouns —
// 个人报价存档 is 个人 + this product's own noun, which no list can enumerate. Measured on
// that whole PRD the old rule fired once, on a `branch`-dimension sentence, and never on the
// entity that shipped every owner's rows to every reader.
//
// So the attribution family is expressed as what it is — a subject × verb co-occurrence
// inside one clause — and it reads the clause boundary and the evaluator out of
// `capability-plan.mjs` rather than adding a fourth hand-written window. That is not a
// stylistic preference: this repository has shipped the same defect four times by keeping
// two copies of one piece of vocabulary, and the sentence above is a *clause* under the
// capability rule's own boundary while being nothing at all under this file's old one.
//
// Deliberately narrow, because a false positive here is worse than a miss (see
// `entitiesRequestedPerPerson`): `subjects` is the possessive pronoun family only, and
// `verbs` the attribution family only. 「个人中心」-style nouns stay in `PERSONAL_AREA`.
// 「我的X」里那个 X 的闭合词表 —— 记录种类,不是地点。
//
// 闭合是刻意的,放宽到任意名词会立刻误报:「我的市场」是一张共享目录,把它收窄成 `own` 会让整页
// 清空,而清空比不收窄更糟(见 `entitiesRequestedPerPerson` 的说明)。所以这里只列**记录种类**,
// 词表本身来自语料而不是想象 —— 本仓库两批语料共 85 种不同的「我的X」标题,下面这些是其中真实
// 出现过的结尾。
const PERSONAL_RECORD_NOUN = '预约|订单|计划|课程|档案|记录|方案|工单|申请|需求|报名|订阅|委托|咨询|请求|登记|预订|订座|订位|收藏|事件|任务';
const RESTRICTED = /[只仅][^。；\n]{0,12}?(?:查看|看到|浏览|访问|读取|见到|看)[^。；\n]{0,8}?(?:自己|本人|自身|个人)|(?:自己|本人|自身)的[^。；\n]{0,10}?[只仅]|\bonly\b[^.;\n]{0,40}?\b(?:see|view|access|read)\b[^.;\n]{0,30}?\bown\b/iu;
// 名词允许隔着产品自己的定语 —— 「我的**服务**工单」「我的**门诊**预约」。和 `PERSONAL_NOUN`
// 对 `个人` 做的事对称;旧写法要求名词紧贴「我的」,在 80 个真实标题上只认得出 4 个。
const PERSONAL_AREA = new RegExp(`个人区域|个人中心|会员中心|个人主页|我的[\\u4e00-\\u9fff]{0,6}(?:${PERSONAL_RECORD_NOUN})|personal (?:area|space|dashboard)|\\bmy (?:bookings?|orders?|plans?|appointments?|courses?|records?)\\b`, 'iu');
// View 标题上的同一句声明。比散文那条路多认几个英文复数,因为标题是名词短语而散文是句子。
const PERSONAL_SURFACE_TITLE = new RegExp(`我的[\\u4e00-\\u9fff]{0,6}(?:${PERSONAL_RECORD_NOUN})|\\bmy (?:bookings?|orders?|plans?|appointments?|courses?|records?|requests?|enquir(?:y|ies)|tickets?|tasks?|assignments?)\\b`, 'iu');

// One clause saying these records are one person's — the same `{ subjects, verbs }` shape the
// capability table uses, evaluated by the same function.
//
// `subjects` is the possessive family and nothing else; `verbs` the attribution family and
// nothing else. Notably 只/仅 is **not** a verb here: 「仅Kurucu和Developer可见」 says who may
// read, not that each of them reads only their own, and admitting it would fire on every
// role-visibility line a PRD writes.
const ATTRIBUTION_CRITERION = Object.freeze({
  subjects: [/自己|本人|自身|创建者|创建人|所有者|\bown\b|\bowner\b|\bcreator\b/iu],
  verbs: [/属于|归属|私有|\bbelongs? to\b|\bprivate to\b/iu],
});
// 「个人报价存档」: 个人 immediately bound to a noun is itself the whole statement, so it needs
// no verb — the same role `always` plays in the capability table. Kept as its own pattern
// rather than widened into `PERSONAL_AREA`'s list, because the noun between 个人 and 存档/档案
// is the product's to name and no list can enumerate it.
const PERSONAL_NOUN = /个人[\u4e00-\u9fff]{2,8}(?:存档|档案|记录|列表|空间|数据)/u;

/**
 * The **spans** in which the request says these records are one person's — the tightest text
 * each rule actually matched, not the clause and certainly not the sentence.
 *
 * Narrowing twice, because a real PRD produced a false positive at each width.
 *
 * *Sentence → clause.* One sentence, three clauses:
 *
 *   「用户属于某个经销商（branch_id），销售记录关联客户、产品和支付信息，报价存档仅属于创建者。」
 *
 * Only the third says anybody owns anything privately; the first states which 经销商 a 用户
 * belongs to, which is an org chart. Matching entity names against the sentence named 经销商
 * beside 报价存档 — and 经销商 is the shared dimension every role reads, so scoping it would
 * empty every dealer list in the product.
 *
 * *Clause → matched span.* Two more, both measured on the same PRD:
 *
 *   「Bayi Müdürü和Çalışan仅可查看自己branch_id的活动」   -> matched by RESTRICTED
 *   「… | 跨门店销售、活动流和个人报价档案 |」              -> matched by PERSONAL_NOUN
 *
 * The first is a *branch*-dimension rule and mentions `Bayi` only because it is the prefix of
 * a role name; the second is a credentials table cell listing what a role sees **across**
 * stores, the opposite of per-person, and mentions 销售 nowhere near the ownership words. Both
 * clauses are correctly accepted as ownership statements — the mistake was letting an entity
 * name anywhere inside them count. `RESTRICTED` matched 「仅可查看自己…」 and `PERSONAL_NOUN`
 * matched 「个人报价档案」; neither span contains `Bayi` or 销售, and both contain 报价.
 *
 * So the span is the unit, and every rule returns the text it matched. The clause boundary is
 * still the capability table's own (`clausesOf`), so the two ends cannot drift.
 */
export function ownershipSpans(request) {
  const spans = [];
  for (const clause of clausesOf(String(request ?? ''))) {
    if (clause.trim() === '') continue;
    // An attribution clause's span is the clause: 「报价存档仅属于创建者」 is subject, verb and
    // object with nothing else in it, and the object is the entity being attributed.
    if (clauseCriterionHolds([clause], ATTRIBUTION_CRITERION)) spans.push(clause.trim());
    // The other three rules match a phrase inside a clause that may say much more.
    for (const pattern of [PERSONAL_NOUN, RESTRICTED, PERSONAL_AREA]) {
      const hit = pattern.exec(clause);
      if (hit) spans.push(hit[0]);
    }
  }
  return spans;
}

export function ownershipSentences(request) {
  const text = String(request ?? '');
  const spans = ownershipSpans(text);
  return text
    .split(/[。；\n]/u)
    .map(line => line.trim())
    .filter(line => line && spans.some(span => line.includes(span)));
}

/**
 * 作者**自己**在 View 标题上说这一页只属于本人的那些页。
 *
 * 上面那一整套读的都是请求散文,而丢掉 D0 的那两份交付里,散文一个字都没说。判词是
 * 「授权员工的**我的事件**和指定员工的**我的分配事件**均返回全部事件,通知页也显示其他
 * 收件人记录」——「我的事件」不在请求里,它是 payload 里一个 View 的 `title`。作者写下这四个
 * 字的时候就已经声明了这一页的行范围,只是没人读过这句声明。
 *
 * 标题是比散文**更紧**的 span,这一点是这条判据能存在的全部理由。上一轮试过把散文判据放宽成
 * `我的[\u4e00-\u9fff]{1,8}`,span 会跨句吞进「我的卡片页面应显示新」这类串,而 span 被
 * `entitiesRequestedPerPerson` 用来归属实体名 —— 跨句 span 会把不属主的实体算进来,而错误地
 * 收窄一张共享目录会把整张列表清空,比不收窄更糟。一个 View 标题没有这个问题:它自己就是边界,
 * 而它 `entities` 里的名字就是它自己声明的归属,不需要从文本里猜。
 *
 * 词表仍然是闭合的,而且是**同一份**闭合词表 —— 只是允许产品自己的定语插在中间,和
 * `PERSONAL_NOUN` 对 `个人` 做的事完全对称(`个人[中文]{2,8}存档`)。旧写法要求名词紧贴
 * 「我的」,于是「我的服务工单」「我的维修工单」「我的门诊预约」「我的打样订单」一个都不认:
 * 实测本仓库两批语料共 80 个中文「我的X」标题,旧写法认出 **4** 个,允许定语后认出 **68** 个。
 *
 * 仍然认不出的 12 个正是应该认不出的那些 —— 「我的市场」(共享目录,收窄会清空)、「我的项目」、
 * 「我的卡片」、「我的作答与解释」、三个「我的 RSVP」。**少报优于误报**在这里不是口号:
 * 那 12 个里只要错收窄一个,交付的那一页就是空的。
 *
 * 带 `query` 的 View 跳过 —— 那是作者在 surface 上自己声明了收窄。实测 417 个出厂包里声明
 * `queries` 的有 **0** 个,所以这条豁免今天不生效;留着是因为它一旦生效就该生效。
 *
 * 标定:417 个出厂包里 70 个(16.8%)有这样一页而没有任何角色在它的实体上声明行范围,样本逐个
 * 看过都是真的 —— 「我的工单」对 `support-case`、「我的试驾预约」对 `TestDriveBooking`、
 * 「我的入园申请」对 `ChildcareEnrollmentRequest`。26 份真实请求散文上新增命中 **0** 处,
 * 也就是说这条判据不碰散文那条路。
 *
 * @returns {{title:string,entity:string}[]}
 */
export function ownershipTitledSurfaces(payload) {
  const found = [];
  for (const view of payload?.views ?? []) {
    if (!view || typeof view !== 'object') continue;
    const title = typeof view.title === 'string' ? view.title : '';
    if (title === '' || !PERSONAL_SURFACE_TITLE.test(title)) continue;
    if (typeof view.query === 'string' && view.query.trim() !== '') continue;
    for (const entity of view.entities ?? []) {
      if (typeof entity === 'string' && entity !== '') found.push({ title, entity });
    }
  }
  return found;
}

/**
 * 请求**自己**给每个角色声明的数据范围，读的是角色表里的那一列。
 *
 * `ownershipSpans` 上面那一套认的是散文里的跨度（「仅可查看自己 branch_id 的活动」）。而 PRD
 * 形态的请求不这么写 —— 它开一张表，专门开一列：
 *
 *     | 角色       | 职责                             | 数据范围 |
 *     | 平台运营   | 开通与停用商户、查看跨商户的经营汇总 | 全平台   |
 *     | 商户管理员 | 维护门店、商品与员工档案，审阅结算   | 本商户   |
 *     | 店长       | 排班、审阅当日营收、处理明细更正     | 本门店   |
 *     | 服务员     | 开台、点单、提交结账               | 本门店   |
 *
 * 而且它还在概念表里给这一列下了定义：「数据范围｜一个角色能看到的行的边界，本期统一按商户与
 * 门店两级收窄，不做更细的行级授权」。也就是说这不是一句可以解释的话，是一条口径。
 *
 * 没人读过这一列。实测那份交付因此同时丢了 D0（`core.auth-scope`：「员工和商户管理员均取得跨
 * 商户 12 店数据，员工还能结账其他门店订单」，D0 是乘数）和 D5.1（判成 0）。而
 * `NOCODE_OWNERSHIP_SCOPE_MISSING` 全程没开口 —— 实测 `ownershipSentences` 对这份请求返回 **0
 * 句**，它的前置条件就没成立：分区口径根本不在散文里，在表格的一列里。
 *
 * 只在这一列真的存在时开口。实测 11 份请求里 1 份带它（其余那 9 份的「角色」表是评测协议表，
 * 列是 登录标识 / 密码 / 预期落点，不是职责表），所以这道判据不在时天然沉默，代价是零。
 *
 * 返回 `Map<角色标签, { cell, narrowed }>`。`narrowed` 为真表示请求说这个角色**看不到全部**。
 */
const ROLE_SCOPE_COLUMN = /数据范围|数据权限|可见范围|可见性|data\s*scope/iu;
const ROLE_LABEL_COLUMN = /^(角色|职位|人员|role)$/iu;
// 「全」开头的一档说的是不收窄；其余（本商户 / 本门店 / 本人 / 自己的 / 所属…）都是收窄。
const UNRESTRICTED_SCOPE = /^(全平台|全部|全公司|全商户|全部门|所有|不限|无限制|all|global)/iu;

export function declaredRoleScopes(request) {
  const scopes = new Map();
  const lines = String(request ?? '').split(/\r?\n/u);
  const cellsOf = line => line.trim().replace(/^\|/u, '').replace(/\|$/u, '').split('|')
    .map(cell => cell.trim());
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.trim().startsWith('|')) continue;
    const header = cellsOf(line);
    if (!ROLE_LABEL_COLUMN.test(header[0] ?? '')) continue;
    const column = header.findIndex(cell => ROLE_SCOPE_COLUMN.test(cell));
    if (column < 1) continue;
    // 表头下面第一行是分隔行（`| --- |`），数据从第二行起。
    for (let row = index + 2; row < lines.length; row += 1) {
      if (!lines[row].trim().startsWith('|')) break;
      const cells = cellsOf(lines[row]);
      const label = cells[0] ?? '';
      const cell = cells[column] ?? '';
      if (label === '' || cell === '' || /^-+$/u.test(label)) continue;
      scopes.set(label, { cell, narrowed: !UNRESTRICTED_SCOPE.test(cell) });
    }
  }
  return scopes;
}

/**
 * The entities the *request* names as one person's, as a Set of the payload's own entity
 * names.
 *
 * This is the half that keeps the `access: '*'` widening below from becoming a false positive
 * machine. It does not decide which contract entity is per-person — it asks which entity's own
 * declared `label` / `name` the request wrote **inside one of the spans above**, so the
 * vocabulary is the contract's and the judgment is the request's. Neither is maintained here.
 *
 * Under-report over over-report, deliberately. Marking a shared catalogue `scope: "own"`
 * empties the whole list — `scope` matches the `_ownerId` the server stamps at create and
 * seeded rows carry `system-initial-data` — which is worse than not narrowing at all. So an
 * entity whose name the request never places in an ownership span is left alone even when
 * every other signal points at it.
 */
export function entitiesRequestedPerPerson(payload, request) {
  const spans = ownershipSpans(request);
  if (spans.length === 0) return new Set();
  const named = new Set();
  for (const entity of payload?.entities ?? []) {
    if (!entity || typeof entity !== 'object') continue;
    const name = typeof entity.name === 'string' ? entity.name : entity.id;
    if (typeof name !== 'string' || name === '') continue;
    // The label is what a Chinese PRD writes; the name is what an English one writes. Both
    // are the contract's own words. Two characters minimum, because a one-character label
    // matches inside unrelated prose.
    const words = [entity.label, name].filter(word => typeof word === 'string' && word.length >= 2);
    if (spans.some(span => words.some(word => span.includes(word)))) named.add(name);
  }
  return named;
}

/**
 * Roles holding an unscoped `read: true`, as `{ role, label, entities }`.
 *
 * `entities` is ordered by whether the role also *creates* that entity, and that ordering is
 * the finding's only claim about which grant is the wrong one. A barbershop's 顾客 reads
 * `Service`, `Barber` and `Appointment` unscoped; the first two are the shop's public
 * catalogue and correct, and the third is the one the request meant. What separates them is
 * that the customer submits appointments and does not submit barbers — a role reading every
 * row of a table it also writes rows into is reading rows other people wrote.
 *
 * A signal, not a verdict: the caller reports both groups, because an entity the role only
 * reads can still be somebody's (a coach assigns a training plan the client never creates).
 *
 * ## `access: '*'` used to be skipped entirely, and that is what shipped the major
 *
 * The old reason — 「a role that is the administrator is not reading anybody's records but
 * its own product's」 — is right about a shared catalogue and wrong about an entity the
 * request calls one person's. A dealer console declared 报价存档 with **no** role grant at
 * all: only `Kurucu` and `Developer`, both `access: '*'`, could reach it. Two different
 * accounts read the same 12 rows, `identicalSets: true`, and the previous round had already
 * ruled out 「the seed did not distinguish owners」 by writing two different `ownerId` values
 * into it. `unscopedReaders` returned two *other* roles and never mentioned that entity, so
 * `NOCODE_OWNERSHIP_SCOPE_MISSING` stayed silent through the whole run.
 *
 * `access: '*'` means「every verb on every entity」, not「may read other people's private
 * archive」. So such a role is now included — but **only** for the entities the request
 * itself placed inside an ownership clause (`request` argument absent ⇒ behaviour is
 * byte-identical to before, which is what keeps every existing caller and the 13 calibrated
 * prompts unchanged). That gate is the whole reason this cannot become a false-positive
 * machine: an admin reading a product's catalogue is not named by any such clause.
 *
 * `scope` on a wildcard role is honoured the same way: a role that already declares it is
 * not reported.
 */
export function unscopedReaders(payload, request) {
  const roles = payload?.roles?.roles ?? payload?.roles ?? {};
  const perPerson = request === undefined
    ? new Set()
    : entitiesRequestedPerPerson(payload, request);
  const found = [];
  for (const [role, definition] of Object.entries(roles)) {
    if (role === 'defaultRole' || !definition || typeof definition !== 'object') continue;
    const label = typeof definition.label === 'string' ? definition.label : role;
    const grants = definition.entities && typeof definition.entities === 'object'
      ? definition.entities
      : {};
    if (definition.access === '*') {
      // Only the request-named ones, and only where this role declares no scope of its own.
      const unscoped = [...perPerson].filter(entity => {
        const policy = grants[entity];
        return !(policy && typeof policy === 'object' && SCOPE_VALUES.has(policy.scope));
      });
      if (unscoped.length > 0) {
        found.push({
          role,
          label,
          access: '*',
          entities: unscoped,
          // A wildcard role writes every entity, so `alsoCreates` carries no signal here —
          // reported as the whole set rather than as a claim this file cannot make.
          alsoCreates: unscoped,
        });
      }
      continue;
    }
    const unscoped = Object.entries(grants)
      .filter(([, policy]) => policy?.read === true && !SCOPE_VALUES.has(policy?.scope));
    if (unscoped.length === 0) continue;
    found.push({
      role,
      label,
      entities: unscoped.map(([entity]) => entity),
      alsoCreates: unscoped.filter(([, policy]) => policy?.create === true).map(([entity]) => entity),
    });
  }
  return found;
}
