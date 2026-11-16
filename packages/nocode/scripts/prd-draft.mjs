// A `derive` payload drafted from a PRD that states its domain in prose rather than tables.
//
// `prd-payload.mjs` compiles the generated-PRD dialect — `### <label> · \`entity-x\`` with a
// `| 字段 | 类型 |` table under each — and refuses anything else outright
// (`NOCODE_PRD_NOT_TABULAR`), on the reasoning that a payload built from nothing is worse
// than no payload. That reasoning holds. What it left uncovered is every request a person
// actually writes.
//
// Measured over the eight PRDs of one evaluation set (医疗实验室 / 经销商销售 / 事件上报 /
// 健身教练 / 个人预算 / 家庭开支 / 数字纪念馆 / 车辆安保 — seven industries, four locales):
// **`prd-payload` refuses 7 of 7 readable documents**, so the deterministic path was
// unreachable on 100% of them and every run paid the authoring turn in full. From each
// run's own `forge/nocode-flow.log`, the gap *before the first `derive`* — reading the
// request and enumerating the payload by hand — was **7.9 to 10.6 minutes on 7 of 8 runs,
// 64.2 minutes in total**, against 73.8 minutes of pipeline command time for all eight
// runs put together. The second `derive` of each run cost 0.5–1.3 minutes of gap, because
// by then `derive`'s own warnings were doing the work.
//
// That last number is the whole design. `derive`'s warnings are cheap and they land; they
// just land *after* the nine-minute turn. So this does not try to write the payload — it
// writes the part the document states outright, in under a second, so that `derive` can
// run at t=0 and the authoring turn begins with the full warning set in front of it
// instead of producing it.
//
// What the prose states and where it states it is `prd-prose.mjs`; this is what a payload
// makes of it — typing, naming, grants and the report.
//
// What it does **not** write, said here because a draft that hides its own holes is the
// failure mode this replaces: no actions, no workflows, no queries, no `entityPresentation`,
// no `imagery`. `derive` reports those, and the draft's report names every entity whose
// fields the request never stated, every ascii name it had to invent, every page it could
// not bind and every role whose write grants are still unauthored. Those lists are the
// authoring turn's agenda.
//
// Views and navigation *are* written, from the pages the request lists — see
// `prd-pages.mjs` for the measurement and `pageSurfaces` below for what is made of them.
import {
  fillable, grantedWriteVerbs, idFromEntity, idFromPath, prdFieldName, prdFieldType,
  prdPrimaryField, prdSchedule, prdViewKind, rawTypeDrawsCommands, rawViewType,
} from './prd-payload.mjs';
import { prdProsePages } from './prd-pages.mjs';
import { photosFor } from './photo-library.mjs';
import { requestFieldTables } from './request-fields.mjs';
import {
  bareLabel, LATIN_PARENTHETICAL, objectSectionCandidates, pascal, prdAccessRoles, prdEvalAccess,
  prdPersonaLabels, prdProseLifecycles, prdProseObjects, prdProseRoles, prdRepeatableLabels,
  prdProductName, sectionByHeading,
} from './prd-prose.mjs';
import {
  draftFieldNames, statedRelations, statedValueSets, unclaimedValueSets,
  unstatedBooleanControls, unstatedParenthesisedFields,
} from './lib/prose-domain.mjs';
// `integrations` 的缺口读的是 `CAPABILITY_CLAUSES` 那张唯一的表,不是第二份词表 —— 同一个
// 诉求已经让 `capabilityPlan` 把 transport 的依赖装进产物了,这里问的是契约有没有跟着说出来。
import { undeclaredDeclarations, undeclaredIntegrations } from './lib/capability-plan.mjs';
// The four things the authoring turn used to have to write by hand, once the fields have
// names — see `authoredDeclarations`. Reachable only from here: on a payload whose fields
// carry no `name`, `viewColorFields` cannot match a view's grouping column against any
// field and `structuralFormulas` has nothing to reference, so all four were silent on the
// prose path whatever the domain said.
import { authoredDeclarations } from './lib/authored-declarations.mjs';

// The heading `prdProseObjects` reads, asked again here for its *lines* rather than for the
// objects it makes of them. Spelled the same way because it is the same section: the
// relation summary this dialect writes (「关系：计划账单可关联账户或负债」) sits under it, and
// `prdProseObjects` deliberately skips it — `NOT_AN_OBJECT` reads 关系 as the document
// talking about itself. Skipping it was right for an *object* reader and is what left
// `relationEdges()` empty.
//
// 同义词表跟着 `CORE_OBJECT_HEADING` 一起放宽到人写的评审稿的措辞(业务概念 / 核心概念 /
// 概念与术语 / glossary …)——**同一个段**,两处拼法一旦分叉,关系摘要就会在 NightPOS 那一族
// 文档上从 `relationEdges()` 里整片消失,而对象照读,没有任何一处会说话。
const OBJECT_SECTION_HEADING =
  /(核心对象|核心实体|领域对象|业务对象|数据对象|数据模型|对象与关系|实体与关系|业务概念|核心概念|概念与术语|术语与概念|概念模型|概念与关系|core\s+(objects?|entities)|domain\s+(objects?|model|entities)|data\s+model|entities\s+and\s+relations|business\s+concepts?|concepts?\s+and\s+relations|glossary)/iu;

// The type a prose request never declares.
//
// `prdFieldType` reads a `| 类型 |` column first and the label second, and its label rules
// deliberately say nothing about dates — the tabular dialect always states them. A prose
// request states none at all, so every 出生日期 / 支付日期 / 提交时间 arrived as `text`: no
// date picker on the form, no date band from the seeder, and a column of blanks.
//
// Calibrated against the 11,073 field labels of the shipped corpus, whose own declared
// types are the answer key: this names **1,108** fields the corpus types `date`,
// `datetime` or `createdTime`, and **12** it does not — every one of those a time of day
// (出发时间, 开放时间, 预计等待时间) that the corpus itself types inconsistently as `text`,
// `duration` or `select`. It misses 120 more (预计收获, 有效期, `Joined`), which is the
// safe direction: a missed date is a text box, a wrong one is a broken form.
const DRAFT_DATETIME = /(?:时间|时刻)$|datetime$/iu;
const DRAFT_DATE = /(?:日期|日时|期日)$|^日期$|(?:date|time|at)$/iu;
// Same vocabulary and the same reason as `prd-payload`: `demo-fixtures.ts` strips a
// `sensitive` field before anything is written, and a request that names a 密码 column
// gets one seeded and returned by the API in plain text otherwise.
const CREDENTIAL = /secret|token|password|passwd|api[-_ ]?key|密钥|秘钥|密码|凭据|凭证|签名/iu;

function draftFieldType(label) {
  const declared = prdFieldType(label, '');
  if (declared !== 'text') return declared;
  if (DRAFT_DATETIME.test(label)) return 'datetime';
  return DRAFT_DATE.test(label) ? 'date' : 'text';
}

/**
 * An ascii schema name for a Chinese label, and an honest answer when there is not one.
 *
 * Three sources in order, and the third is a placeholder on purpose. The corpus index is
 * 1,137 label→name pairs the shipped packs already agree on; over the eight-request set
 * the parenthetical and the index between them resolve 25 of 55 objects. The remaining 30
 * get `Entity<n>` and a line in the report, because an invented transliteration would
 * reach the route table, the database and the contract as if somebody had chosen it.
 */
// A corpus name that is itself a placeholder. 68 of the index's 1,137 label→name pairs
// read `Capability311`, written by a derived pack where nobody named the entity — and
// their labels are 机构管理 / 角色管理 / 区域管理 / 床位管理 / 数据字典, the vocabulary of
// every back office there is. A hit on one of those looks resolved from here and puts
// `Capability321` in the route table, the database and every generated class name with no
// report line at all. `Entity<n>` plus the line that says so is the honest answer.
export const PLACEHOLDER_NAME = /^(?:capability|entity|object|model|item|role)\d+$/iu;

export function entityNaming(labels, dictionary = new Map()) {
  const names = new Map();
  const invented = [];
  const taken = new Set();
  const claim = candidate => {
    let name = candidate;
    let index = 2;
    while (taken.has(name)) { name = `${candidate}${index}`; index += 1; }
    taken.add(name);
    return name;
  };
  labels.forEach((label, position) => {
    const bare = bareLabel(label);
    const latin = LATIN_PARENTHETICAL.exec(label)?.[1]
      ?? (/^[A-Za-z0-9 _-]+$/u.test(label) ? label : null);
    // `pascal` on the dictionary hit too: the index carries a handful of lower-camel
    // names (`客户` → `customer`), and an entity name reaches the route table and the
    // generated class names, where `customer-list` and `Customer` are not the same thing.
    const hit = dictionary.get(bare) ?? dictionary.get(label) ?? null;
    const known = hit && !PLACEHOLDER_NAME.test(hit) ? hit : null;
    const resolved = (latin && pascal(latin)) || (known && pascal(known));
    if (resolved) {
      names.set(label, claim(resolved));
      return;
    }
    const name = claim(`Entity${position + 1}`);
    names.set(label, name);
    invented.push({ name, label });
  });
  return { names, invented };
}

// The role that legitimately holds every verb. Same vocabulary `prd-payload` uses for the
// same question, and it matches the administrator of all seven requests in the set —
// including the two where that role is not the first row of the table.
const ADMINISTRATOR = /管理员|超级管理|系统管理|所有者|站长|\badmin\b|-admin$|^admin|administrator|owner|super/iu;

// The one field an object with no stated fields still needs, so that the draft is a payload
// `derive` can run rather than a document about one. Named as the request names the object
// and reported, never silently: `entitiesWithoutStatedFields` is the first list the
// authoring turn reads.
function identityPlaceholder(label) {
  return { name: 'name', label: `${bareLabel(label)}名称`, type: 'text', required: true };
}

// The key an entity gets when the request has already said its natural one repeats.
//
// Not an invention: `autonumber` is what the shipped corpus itself declares for this shape
// — `InspectionTask.taskNo`, `BookingOrder.orderNo`, `Payment.paymentNo` are all the
// `primaryField` of an entity whose business identity is not unique. The alternative is
// what one delivered run shipped: `primaryField` on a column the request's own first line
// said may repeat, three `repeats the identity` refusals out of `fixtures`, and a
// `redomain`.
function registrationKey(label, locale) {
  const zh = String(locale ?? '').split(/[-_]/u)[0].toLowerCase() === 'zh';
  return {
    name: 'registrationNo',
    label: zh ? `${bareLabel(label)}编号` : `${bareLabel(label)} No.`,
    type: 'autonumber',
  };
}

// `derive`'s own `LIST_COLUMN_CAP`, for the same reason `prd-payload.mjs` matches it: these
// are the columns nobody declared, and a page the request described is not being narrowed.
const DRAFT_COLUMN_CAP = 6;

// How many entities an overview page reads. Six is what the one delivered run that authored
// a household dashboard by hand chose for a 14-entity product, and `SummaryTiles` draws the
// first four of whatever it is given — so this is headroom over the band rather than a
// number picked to look full. Declaration order, because the request stated it.
const OVERVIEW_ENTITY_CAP = 6;

// An ascii label, where upper and lower case carry no meaning and a page list may pluralise.
const ASCII = /^[A-Za-z0-9 ._&-]+$/u;

// What a page title says about its *role* rather than about its subject. A title is
// `<subject><role>` far more often than it is a bare subject — 公告管理, 住户列表, 报修中心 —
// and the subject is the half that names an entity. Stripping it is a fallback, tried only
// after the whole title has failed to match anything, because 「事件类型管理」 must still
// reach 事件类型 rather than 事件.
//
// Needed because containment alone is one character short on an ordinary pair: entity
// 报修单, page 报修管理. Neither contains the other; both contain 报修.
const PAGE_ROLE_SUFFIX =
  /(?:管理|列表|清单|页面|页|中心|看板|面板|台|设置|配置|概览|总览|检索|查询|统计|记录|档案)+$/u;
// Two characters is the floor: a one-character stem matches half the entity labels in any
// domain, and a bind this draft cannot justify is a page drawn over the wrong records.
const STEM_FLOOR = 2;

// Where the pages the request lists become Views over the entities it declares.
//
// The join is a label match and nothing else: an entity whose label the page title contains
// (or is contained by) is what that page is about. It is deliberately the only rule, because
// every richer one is a guess about a request nobody has read yet — and it is safe to read
// this liberally precisely because a page that binds to nothing is **dropped and reported**,
// never emitted over an invented subject.
//
// The longest matching label wins, so 「事件类型管理」 binds to 事件类型 rather than to 事件.
// A page title that reads the records rather than maintaining them.
const ANALYTICAL_PAGE = /(统计|汇总|分析|占比|趋势|走势|报表|大屏|率)$|^(统计|报表|分析)/u;

// What a declared kind *requires of its subject*, read off the schema and nothing else.
//
// This is the fallback for a page `entityForPage` cannot answer, and it is why the measured
// 「日历页面（/calendar/）」 shipped as nothing at all: 日历 is not any entity's label, so the
// label match returned null, the page landed in `unbound`, and the product had no
// `/calendar` route for a request that routed one by hand. Meanwhile 「账单页面（/bills/）」 —
// over the one entity in that domain carrying a `date` column — shipped as a plain
// `EntityList`, so the calendar the request specified had neither a page nor a surface.
//
// The input is `page.kind`, which `prdProsePages` has *already* read with
// `surface-kind.mjs`'s own vocabulary before this file sees the page. Nothing new is being
// matched against a title: the kind is read once, in one place, and this reads the answer.
// Against that kind, the domain is asked a question about its **shape** —
//
//   `CalendarView` -> an entity with a `date` column. The same predicate `prdSchedule`
//     reads to decide whether it can name an axis at all, which is the point: a
//     `CalendarView` whose entity has no `date` renders a month grid of empty cells, so
//     binding one is strictly worse than reporting the page.
//   `KanbanBoard`  -> an entity whose `status` field declares `transitions`. A closed
//     option set is not a state machine — `prdViewKind` already turns on that distinction
//     for the same reason — and a board over one sorts records into 「启用」/「停用」 columns
//     and calls that a workflow.
//
// and nothing else is asked. `Dashboard` answers no single entity and has its own branch
// below; `ChartView` and `GalleryView` name a rendering rather than a shape the schema can
// be asked about, and the 416 shipped packs measured an image field predicting `Gallery` at
// 0% precision — a bind on that signal is the guess this rule exists to avoid making.
//
// **Exactly one candidate, or nothing**, and that clause is the whole rule rather than a
// caveat on it. Measured against the 417 shipped packs' own authored views, which are the
// answer key — `tests/page-kind-structural-bind.test.mjs` re-runs the whole measurement:
//
//   packs where exactly one entity is dated          120
//     of those, packs that authored a CalendarView     1
//     the authored view is over that entity            1  -> 100%
//   packs where exactly one entity has a machine      233
//     of those, packs that authored a KanbanBoard      50
//     the authored view is over that entity           50  -> 100%
//
// The calendar side fires on one pack in 417, and that is not a shortfall to be widened —
// it is the measurement saying most domains carry several dated entities, which is exactly
// the case this rule refuses to answer. What it buys is that when it does fire it is right.
//
// Where more than one entity qualifies, **every tie-breaker measurable on structure alone
// fails**, and this was measured before it was rejected rather than after — on the 86
// authored `CalendarView`s whose pack carries two or more dated entities:
//
//   the one that also carries an amount column     21.7% (unique on 23 of 86)
//   the one with no state machine                  21.4% (unique on 28 of 86)
//   the one with the most date columns             47.6% (unique on 21 of 86)
//   the one with the highest relation in-degree    39.3% (unique on 56 of 86)
//   the one with the highest relation out-degree   32.4% (unique on 34 of 86)
//   the first one in declaration order             36.0% (unique on 86 of 86)
//
// A coin flip, six ways, and not one of them reaches 50%. So an ambiguous page stays
// `unbound` and is reported with its candidates, which is the list the authoring turn
// answers from — and the reason that is the right answer rather than a shortfall is the
// failure mode: a calendar bound to 交易 instead of 计划账单 renders a full, populated,
// entirely plausible month grid that is silently about the wrong records. No gate sees it
// and a reader cannot tell, which makes a 40%-accurate bind strictly worse than the hole.
const KIND_REQUIREMENT = {
  // `dateRange` alongside `date`: `project-management`'s 排期日历 is authored over
  // `Task.plannedDate`, whose type is `dateRange`, and a `date`-only predicate read that
  // pack as "the calendar is over `Milestone`" — the single wrong answer in the whole
  // measurement above, and it was this predicate being narrow rather than the rule being
  // wrong. `datetime`/`createdTime` stay out for `prdSchedule`'s own stated reason: they are
  // audit stamps far more often than a planned-on day.
  CalendarView: entity => (entity.fields ?? [])
    .some(field => ['date', 'daterange'].includes(String(field?.type ?? '').toLowerCase())),
  KanbanBoard: entity => (entity.fields ?? [])
    .some(field => String(field?.type ?? '').toLowerCase() === 'status'
      && (field.transitions ?? []).length > 0),
};

/**
 * `{ entity }` for a kind exactly one entity satisfies, `{ candidates }` for one several
 * do, or `null` where the kind states no structural requirement at all.
 */
export function entityForDeclaredKind(rawType, entities) {
  const requirement = KIND_REQUIREMENT[String(rawType ?? '')];
  if (!requirement) return null;
  const candidates = entities.filter(entity => requirement(entity));
  if (candidates.length === 0) return null;
  return candidates.length === 1
    ? { entity: candidates[0] }
    : { candidates: candidates.map(entity => entity.name) };
}

function entityForPage(label, entities) {
  const title = String(label ?? '');
  const matches = subject => {
    let best = null;
    for (const entity of entities) {
      for (const candidate of [entity.label, entity.name].filter(Boolean)) {
        const value = String(candidate);
        const hit = subject.includes(value)
          || value.includes(subject)
          // `Expenses` names `Expense`: a request writing its own page list in English
          // pluralises it, and ascii case carries no meaning.
          || (ASCII.test(value) && ASCII.test(subject)
            && (subject.toLowerCase().includes(value.toLowerCase())
              || value.toLowerCase().includes(subject.toLowerCase())));
        if (!hit) continue;
        if (!best || value.length > best.matched.length) best = { entity, matched: value };
      }
    }
    return best?.entity ?? null;
  };
  const whole = matches(title);
  if (whole) return whole;
  const stem = title.replace(PAGE_ROLE_SUFFIX, '');
  return stem !== title && [...stem].length >= STEM_FLOOR ? matches(stem) : null;
}

// The columns a drafted View declares, filtered exactly the way `prdSurfaces` filters the
// tabular dialect's: a field the seeder leaves blank is a field, not a column. Left to
// `derive`, `synthesizedColumns` fills them from declaration order knowing nothing about
// what the seeder can supply, and the blank ones come back.
function draftColumns(entity, hasMachine) {
  const primary = prdPrimaryField(entity.fields, entity.label);
  const identity = primary ? (primary.name ?? primary.label) : null;
  const names = entity.fields
    .filter(field => fillable(field, primary, hasMachine))
    .map(field => field.name ?? field.label);
  const ordered = identity && names.includes(identity)
    ? [identity, ...names.filter(name => name !== identity)]
    : names;
  // Same hoist as `prdSurfaces` above and as `derive`'s `synthesizedColumns`: the state a
  // record is in sits behind its identity, not at the end of declaration order where the
  // six-column cap drops it.
  //
  // Asked of `entity.stateField` rather than spelled `'status'`: the state column used to
  // be named that unconditionally, and now that every field carries a synthesized ascii
  // name it is named after its own label like the rest. A literal `'status'` here matched
  // nothing and the hoist silently stopped happening — the column was still in the payload,
  // just past the six-column cap on any entity with more than five other fields.
  const state = entity.stateField ?? null;
  return (hasMachine && state && ordered.includes(state)
    ? [ordered[0], state, ...ordered.slice(1).filter(name => name !== state)]
    : ordered).slice(0, DRAFT_COLUMN_CAP);
}

/**
 * The column a view groups or tints its rows by, or `null`.
 *
 * Two keys, and they are read at two different places, which is why both are written:
 *
 *   `stateField`  the column a `KanbanBoard` makes its *lanes* out of. Without it the board
 *                 has no columns to draw and `ViewRenderer` falls back to a table — 0 of 38
 *                 drafted views carried one, which is why the prose path had never rendered
 *                 a board at all.
 *   `colorField`  the column `chipColumnStates` tints. Note *where* that is worth writing:
 *                 the lifecycle branch in `status-tone.tsx` returns first, so on a view
 *                 whose `colorField` equals its `stateField` the key changes nothing — that
 *                 column was already being tinted by the state machine. It moves pixels
 *                 only on a **non-state** column with a closed value set, which is exactly
 *                 what the value-set reader now produces (频率, 客户类型) and exactly what a
 *                 drafted payload had none of before.
 */
function groupingKeys(entity, type) {
  const state = entity.stateField
    && entity.fields.some(field => field.name === entity.stateField)
    ? entity.stateField
    : null;
  // The first non-state column with a closed set, in declaration order — the request's own
  // order, so the same request always tints the same column.
  const enumerated = entity.fields.find(field => field.name !== state
    && field.type !== 'status'
    && (field.options ?? []).length >= 2);
  return {
    // A board's lanes are its state machine and nothing else: grouping a board by 频率
    // draws four columns of records that never move between them, which is a table with
    // gaps in it.
    ...(type === 'KanbanBoard' && state ? { stateField: state } : {}),
    ...(enumerated ? { colorField: enumerated.name } : {}),
  };
}

/**
 * The Views and navigation the request's own page list states, plus one list per entity no
 * page covered.
 *
 * The top-up is not optional. Declaring any `views` turns `derive`'s per-entity synthesis
 * off entirely, so without it an entity the page list never mentions would have **no
 * surface at all** — reported by `capability-coverage` as `unsurfaced`, long after the
 * payload was written. With it, this draft's view set is a superset of what `derive` would
 * have synthesized on its own, which is the property that makes emitting views safe at all.
 *
 * One View per (entity, kind) pair: a request that lists 「销售列表页」 and 「销售详情页」
 * states two readings of one entity and this draft can only draw one of them, so the second
 * would ship as a second identical table. The dropped ones are reported, not hidden.
 */
export function pageSurfaces(text, entities, lifecycleLabels = [], roles = {}, audience = 'toc') {
  const machines = new Set(lifecycleLabels);
  // The one entity whose records move through a state machine, when there is exactly one.
  //
  // `prdViewKind` answers `'Board'` only for `prdKind === 'domain-entity'`, which the
  // tabular dialect sets and this draft never does — so 0 of 38 drafted views were boards,
  // on requests whose §6 states a lifecycle outright. The criterion here is the one that was
  // measured instead of inferred: across the 417 factory packs, **233** have exactly one
  // entity with a state machine, **50** of those ship a `KanbanBoard`, and all 50 put it on
  // that entity — 50/50. Above two machines the count says nothing about which one the board
  // is for, so nothing is emitted; the request's own page list still gets its 看板 page
  // bound the way it always did, through `rawViewType`.
  const soleMachine = machines.size === 1
    ? entities.find(entity => machines.has(entity.label)) ?? null
    : null;
  const views = [];
  const navigation = [];
  const taken = new Set();
  const covered = new Set();
  const unbound = [];
  const repeated = [];
  const claim = wanted => {
    let id = wanted;
    for (let suffix = 2; taken.has(id); suffix += 1) id = `${wanted}-${suffix}`;
    taken.add(id);
    return id;
  };
  const pages = prdProsePages(text);
  let overview = null;
  // The verbs this payload's own roles grant, on a surface that can draw them. Declaring
  // `views` turns off `derive`'s per-entity synthesis, and that synthesis is what used to
  // attach them — see `grantedWriteVerbs`.
  const commands = (entity, type) => {
    if (!rawTypeDrawsCommands(type)) return null;
    const verbs = grantedWriteVerbs(roles, entity.name);
    return verbs.length > 0 ? verbs : null;
  };

  // A calendar page carries the axis it is about. Only a `CalendarView` — every other
  // surface reads no `schedule`, and `ViewRenderer` mounts the schedule-driven component
  // on that kind alone. Spelled once here because both emission sites below need it: the
  // page the request named, and the per-entity top-up that covers the ones it did not.
  const schedule = (entity, type) => (type === 'CalendarView' ? prdSchedule(entity) : null);

  // Which page claims each (entity, kind) surface, decided before anything is emitted so
  // that document order does not decide it. An unqualified title wins over a qualified one
  // wherever both exist — see `QUALIFIED_PAGE`; otherwise the first statement wins, which
  // is what document order means. Everything not chosen is reported, not hidden.
  const chosen = new Map();
  const surfaceOf = new Map();
  // The entity each page is about, resolved once. Both loops below used to ask
  // `entityForPage` again, which was free when the answer was a label match and is not once
  // the fallback below can also report an ambiguity — asking twice would report it twice.
  const boundTo = new Map();
  const ambiguous = [];
  // The entity each page's first *bound child* names, for the parent pages that head a
  // group. Read in a pass of its own because `pages` is in document order and a group's
  // children come after it, so the loop below cannot ask the question when it needs it.
  //
  // 「个人纪念馆页」 names no entity — the request calls the object 逝者 — and the pages
  // indented under it in §7 do: 「逝者信息：主照片、全名、…」 is its first child and binds to
  // 逝者 by label. A group's subject is what its first child is about; nothing else in the
  // request states it, and the alternative was leaving this page in `pagesWithoutEntity`,
  // which is where the memorial page has been every run.
  //
  // First child rather than a vote among all six: the children are page *sections* in reading
  // order (逝者信息 / 媒体 / 位置信息 / 互动 / 分享 / 统计) and only the first one is about
  // the record itself — a vote would let 统计 or 分享 speak for the page. Measured across the
  // 5 evaluation PRDs: 2 parent pages head a group, and for both the first child agrees with
  // the parent's own subject.
  const childEntity = new Map();
  for (const page of pages) {
    if (!page.group || childEntity.has(page.group)) continue;
    const bound = entityForPage(page.label, entities);
    if (bound) childEntity.set(page.group, bound);
  }
  for (const page of pages) {
    const labelled = entityForPage(page.label, entities);
    // The kind the page names out loud, needed here rather than after the bind: it is the
    // input the structural fallback reads. A page whose title matched an entity keeps
    // `prdViewKind`'s reading of that entity, which is the behaviour that was already here.
    const named = page.kind ? rawViewType(page.kind) : null;
    let entity = labelled;
    if (!entity && named) {
      const structural = entityForDeclaredKind(named, entities);
      if (structural?.entity) entity = structural.entity;
      else if (structural?.candidates) {
        ambiguous.push({ page: page.label, kind: named, candidates: structural.candidates });
      }
    }
    // Only for a single-record page, and only after both readings above have declined.
    //
    // Scoped to `EntityDetail` because that is the kind whose subject the group states and
    // whose miss is total: `entityForDeclaredKind` has no predicate for it (every entity has
    // fields, so a predicate would answer "all 8 candidates" and report an ambiguity), so
    // without this a Detail page that names no entity is dropped outright. A List page in the
    // same position is already covered — the per-entity top-up below draws every entity a
    // table whether its page bound or not, so borrowing an entity there would only duplicate
    // one.
    if (!entity && named === 'EntityDetail') entity = childEntity.get(page.label) ?? null;
    boundTo.set(page, entity);
    if (!entity) continue;
    const hasMachine = machines.has(entity.label);
    const inferred = prdViewKind(page.label, entity, { hasMachine, audience });
    // A page the request calls a 统计 / 汇总 / 分析 / 入住率 is a reading of the same records
    // its list page holds, and until now it lost to that list page: same entity, same
    // inferred `EntityList`, same signature, so the second one was reported as `repeated`
    // and dropped. 报表中心's three pages disappeared that way on the request this came
    // from — and with them the only bar chart the product would have had, on a console
    // whose acceptance complaint was that its pages carry no chart at all.
    //
    // Not added to `surface-kind`'s shared vocabulary, deliberately: that table also
    // decides what `verify` holds a product *to*, and 「统计」 in a requirement sentence is
    // not the same claim as 「统计」 in a page title.
    const type = ANALYTICAL_PAGE.test(page.label)
      ? 'Chart'
      : named ?? rawViewType(inferred) ?? 'EntityList';
    const signature = `${entity.name} ${type}`;
    surfaceOf.set(page, { entity, type, signature });
    const held = chosen.get(signature);
    if (!held || (held.qualified && !page.qualified)) chosen.set(signature, page);
  }

  for (const page of pages) {
    const entity = boundTo.get(page);
    // The one page that legitimately answers no single entity. 6 of the 8 requests in the
    // measured set name a 仪表盘 in their page list, and `verify`'s `surface-kind` gate
    // fails a product that ships none of the kinds its request named — one run's first
    // `verify` failed on exactly that, four requirements naming 仪表板 all bound to an
    // `EntityList`, which cost a second authoring turn and a `redomain`.
    //
    // Shaped like the one a delivered run authored by hand: several entities, a region per
    // entity, no `actions`. Declaring actions on a composed View is what `prd-payload.mjs`
    // does for a workbench §5 described; an overview page nobody described is a summary,
    // and `smoke` reads a create control on a Dashboard against the *first* entity's
    // grants — a refusal one delivered run had to disprove with a browser by hand.
    if (!entity && page.kind === 'Dashboard' && !overview && entities.length >= 2) {
      const subjects = entities.slice(0, OVERVIEW_ENTITY_CAP);
      const id = claim((page.route ? idFromPath(page.route) : null) ?? 'dashboard');
      overview = {
        id,
        ...(page.route ? { route: page.route } : {}),
        title: page.label,
        type: 'Dashboard',
        // `entities` and no `entity`: `derive` reads `view.entity ?? entities[0]` and writes
        // the answer back, so naming the first one here says nothing new — and it makes the
        // overview page answer a search for "the view over Notice", which is a different
        // page standing right beside it.
        entities: subjects.map(subject => subject.name),
        // `children[].inline`, not `regions`: `projectContract` builds the contract's
        // `regions` out of `view.children` and reads no key called `regions` at all, so a
        // payload writing the destination name lands nowhere and says nothing. Same reason
        // and same shape as `prdSurfaces`.
        children: subjects.map((subject, index) => ({
          inline: { id: `${id}-r${index + 1}`, title: subject.label, entity: subject.name },
        })),
      };
      navigation.unshift({ label: page.label, view: id, ...(page.group ? { group: page.group } : {}) });
      continue;
    }
    if (!entity) { unbound.push(page.label); continue; }
    const hasMachine = machines.has(entity.label);
    // The kind the page names out loud wins; `prdViewKind` reads the title and the entity
    // when it does not. `rawViewType` answers `null` for a canonical kind the corpus has no
    // spelling of (`Timeline`), and such a page falls through to the shape below it.
    const { type, signature } = surfaceOf.get(page);
    if (chosen.get(signature) !== page) { repeated.push(page.label); continue; }
    // A surface that cannot draw this entity's granted verbs does not answer for it. 「公告
    // 仪表盘」 binds to 公告 and is a Dashboard, so without this the entity's only page would
    // be one with no create, update or delete on it — and the top-up below, which exists for
    // exactly that hole, would think it was already filled.
    if (rawTypeDrawsCommands(type) || grantedWriteVerbs(roles, entity.name).length === 0) {
      covered.add(entity.name);
    }
    const columns = draftColumns(entity, hasMachine);
    // The id becomes the route: `viewRoutePaths` answers `/<id>` for a view that states no
    // `route`, and `render-app.mjs` writes that straight into `<Route path=…>`. So a
    // `-list` id on a detail page ships `/entity4-list-2`, which reads as a second table.
    // Named after the surface for the same reason the board below is (`-board`).
    const idBase = type === 'EntityDetail'
      ? `${idFromEntity(entity.name).replace(/-list$/u, '')}-detail`
      : idFromEntity(entity.name);
    const id = claim((page.route ? idFromPath(page.route) : null) ?? idBase);
    const actions = commands(entity, type);
    const axis = schedule(entity, type);
    views.push({
      id,
      ...(page.route ? { route: page.route } : {}),
      title: page.label,
      entity: entity.name,
      ...(type === 'EntityList' ? {} : { type }),
      // A Dashboard draws region cards rather than a table and reads no `columns`.
      ...(type !== 'Dashboard' && columns.length > 0 ? { columns } : {}),
      ...(type === 'Dashboard' ? {} : groupingKeys(entity, type)),
      ...(actions ? { actions } : {}),
      ...(axis ? { schedule: axis } : {}),
    });
    navigation.push({
      label: page.label,
      view: id,
      ...(page.group ? { group: page.group } : {}),
    });
  }

  for (const entity of entities) {
    if (covered.has(entity.name)) continue;
    const hasMachine = machines.has(entity.label);
    const type = rawViewType(prdViewKind(entity.label, entity, { hasMachine, audience })) ?? 'EntityList';
    const columns = draftColumns(entity, hasMachine);
    const id = claim(idFromEntity(entity.name));
    const actions = commands(entity, type);
    const axis = schedule(entity, type);
    views.push({
      id,
      title: entity.label,
      entity: entity.name,
      ...(type === 'EntityList' ? {} : { type }),
      ...(type !== 'Dashboard' && columns.length > 0 ? { columns } : {}),
      ...(type === 'Dashboard' ? {} : groupingKeys(entity, type)),
      ...(actions ? { actions } : {}),
      ...(axis ? { schedule: axis } : {}),
    });
    navigation.push({ label: entity.label, view: id });
  }

  // The board for the one entity that has a state machine, when the request's own page list
  // did not already ask for one. Added after the per-entity top-up rather than instead of it:
  // a board and a table are two readings of the same records and the table is the one every
  // other page links into, so the entity keeps both — which is also the shape the 50 factory
  // packs measured above ship.
  if (soleMachine && !views.some(view => view.entity === soleMachine.name && view.type === 'KanbanBoard')) {
    const grouping = groupingKeys(soleMachine, 'KanbanBoard');
    // Only with lanes. A `KanbanBoard` whose `stateField` names no field of the entity draws
    // an empty frame, and `ViewRenderer` has no fallback that puts the records back.
    if (grouping.stateField) {
      const id = claim(`${idFromEntity(soleMachine.name).replace(/-list$/u, '')}-board`);
      const actions = commands(soleMachine, 'KanbanBoard');
      views.push({
        id,
        title: `${soleMachine.label}看板`,
        entity: soleMachine.name,
        type: 'KanbanBoard',
        ...(draftColumns(soleMachine, true).length > 0
          ? { columns: draftColumns(soleMachine, true) }
          : {}),
        ...grouping,
        ...(actions ? { actions } : {}),
      });
      navigation.push({ label: `${soleMachine.label}看板`, view: id });
    }
  }

  // Ahead of every list: it is the page the reader opens first, and `derive` reads the
  // navigation order as the order the shell draws.
  if (overview) views.unshift(overview);
  const bound = pages.length - unbound.length - repeated.length;
  return {
    views,
    navigation,
    report: {
      listed: pages.length,
      bound,
      overview: overview ? overview.title : null,
      synthesized: views.length - bound - (overview ? 1 : 0),
      unbound,
      repeated,
      // A page whose declared kind names a structural requirement several entities satisfy.
      // Not bound, on purpose — see `entityForDeclaredKind`. Carried separately from
      // `unbound` because the two are different agendas: an `unbound` page may be an entity
      // §3 never declared, while an ambiguous one has the entity and needs the *choice*, and
      // the candidates are right here.
      ambiguous,
    },
  };
}

/**
 * One command per state move, which is what a lifecycle is for.
 *
 * `forge scaffold` refuses a payload whose requirements include commands and whose
 * `actions` are empty — `REQUIREMENT_INTERACTION_GAP`, one stage and one full lap after
 * `derive` — and a request that states four lifecycles states four sets of commands
 * outright. The measured run wrote sixteen of these by hand, in the shape below, and they
 * passed every gate plus the interaction smoke: an action of type `run_workflow`, and a
 * workflow whose one step sets the state the transition names.
 *
 * Only for transitions this draft actually read, so a request with no lifecycle still
 * declares none and is still reported — the alternative, inventing a command per entity,
 * is a button that does nothing on a page nobody asked for.
 */
/**
 * The entities whose records a person *looks at*, decided by whether this library can
 * actually supply a photograph of them.
 *
 * `derive` reports `photographs: { fields: [] }` on every drafted domain and says to add
 * the field — and nothing does, because the draft never declares one and the report is
 * read after the fact. So a product whose records are rooms, dishes, vehicles or exhibits
 * ships as text on white, which is most of what 「页面看起来很空洞」 is about.
 *
 * The predicate is supply, not enthusiasm. `photosFor` answers three tiers, and only
 * `entity` means the label itself named something the library holds pictures of: 房间 and
 * 菜品 match that way, while 老人, 账单 and 请假记录 fall through to the product tier and
 * come back with the *same* five industry photographs. Declaring an image on one of those
 * puts an identical stock picture on every row of three unrelated tables, which is the
 * "decorative furniture" the catalogue rejects in 124 of its own anti-patterns — worse
 * than the empty column it was meant to fill.
 */
export function photographedEntities(objects, productText) {
  return new Set(objects
    .filter(object => photosFor(bareLabel(object.label), productText)?.tier === 'entity')
    .map(object => object.label));
}

export function lifecycleCommands(entities, locale = 'zh-CN') {
  // The state is a noun (已入住) and a button needs a verb. The request states no verb for
  // a move it wrote as an enumeration, so the label is built from the one word it did
  // state rather than invented around it.
  const verb = /^zh/iu.test(locale) ? (to => `标记为${to}`) : (to => `Mark as ${to}`);
  const actions = [];
  const workflows = [];
  const taken = new Set();
  for (const entity of entities) {
    const state = entity.fields.find(field => field.type === 'status' && (field.transitions ?? []).length > 0);
    if (!state) continue;
    // The id is ascii and the state it moves to is not, so it is numbered rather than
    // transliterated — the label carries the request's own word, which is what every
    // button, menu row and audit line prints. `idFromEntity` ends every id `-list`, which
    // is right for a View and wrong for a command.
    const base = idFromEntity(entity.name).replace(/-list$/u, '');
    let move = 0;
    for (const transition of state.transitions) {
      // A state two transitions arrive at is one command as far as the reader is concerned.
      const destination = `${entity.name}:${transition.to}`;
      if (taken.has(destination)) continue;
      taken.add(destination);
      move += 1;
      const slug = `${base}-move-${move}`;
      const label = transition.label ?? verb(transition.to);
      actions.push({ id: slug, label, entity: entity.name, type: 'run_workflow', workflowId: slug });
      workflows.push({
        id: slug,
        label,
        enabled: true,
        trigger: { type: 'record_command', entity: entity.name, actionId: slug, label },
        steps: [{ id: 'set', type: 'set_state', field: state.name, to: transition.to }],
      });
    }
  }
  return { actions, workflows };
}

/**
 * The draft, and the list of what it could not read.
 *
 * `dictionary` is the corpus's label→name index, passed in rather than loaded here so the
 * whole compiler stays synchronous and testable without the corpus on disk. `nocode
 * prd-payload --draft` supplies it; a caller without it gets `Entity<n>` names and a
 * report that says so.
 */
// `{ passcode, accounts: [{ identifier, role }] }`,或 null —— 表里既没有标识也没有口令时
// 就没有这扇门,身份选择器照旧。
//
// 这一段的实现搬到了 `prd-prose.mjs` 的 `prdEvalAccess`,和读那张表的 `prdAccessRoles` 摆在
// 一起。原因是主线也要它:一份 `brief` 命中行业 pack 的交付走 `brief → scaffold`,不经过这里,
// 而它同样要把请求印出来的那把钥匙写进 `app.evalAccess`。在那一侧照抄一份等于同一个语义两份
// 实现,而这两份一旦分开走,一条分支发出的就是另一条分支拒绝的凭据 —— 那正是被判了三轮的
// 那条缺陷的形状。所以这里只剩一次调用。

export function prdDraft(text, {
  name, locale, audience = 'tob', dictionary = new Map(), fieldNames = new Map(),
  roleDictionary = new Map(), interfaceLanguages = [], interfaceLocale = undefined,
  // 铁律 4 的那半:这道门必须能被放行。开关不是「让门变松」,是让作者在读过拒绝信息之后
  // 仍然有一条能走的路 —— 一道拒绝而无法放行的门比没有门更糟。
  //
  // 打开它读的是**同一份**整文档候选段,也就是被量出 0/11 精确率的那条路。所以它只该用在
  // 一次性跑通管线的场合,报告里 `rawProseDomain` 会把这件事写在产物上。
  allowRawProseDomain = false,
} = {}) {
  // A tabular request routed here would come out *worse* than refused: its
  // `### <label> · \`entity-x\`` headings open objects and its `| 字段 | 类型 |` rows are
  // skipped as table lines, so every entity would arrive with a placeholder identity field
  // and none of the 791 the document states. The tabular compiler is not a fallback for
  // this one, it is the better answer whenever it applies.
  const tables = requestFieldTables(text);
  if (tables.length > 0) {
    throw new Error(
      `NOCODE_PRD_IS_TABULAR: this request states its domain in ${tables.length} field `
      + 'table(s), which `prd-payload` compiles in full — fields, types, requiredness, state '
      + 'machines, personas and the page tree. Drafting from its prose would read the '
      + 'headings and skip the tables. Run `nocode prd-payload <prd.md> --out domain.json` '
      + 'without `--draft`.',
    );
  }
  // The access table first, its prose equivalent second. A generated PRD closes with the
  // table and a request somebody wrote closes with 「## 5. 角色与访问」 and six bullets; the
  // second was read as no roles at all, and `derive` reads no roles as one unrestricted
  // `admin`.
  const tabulated = prdAccessRoles(text);
  const accessRoles = tabulated.length > 0 ? tabulated : prdProseRoles(text, roleDictionary);
  // The same door the pack mainline declares, read by the same function. Asked of the
  // request rather than of `accessRoles` above: the prose fallback carries no identifier
  // and no passcode, so both readings answer `null` for a request with no table, and one
  // of the two is the reading the other branch makes.
  const declaredDoor = prdEvalAccess(text);
  let objects = prdProseObjects(text, { excluded: prdPersonaLabels(text) });
  // 开关放行时读出来的那份东西,记在报告里 —— 一次放行必须留下痕迹,否则下一个读产物的人
  // 无法分辨「这 11 张表是文案里真有的」还是「这 11 张表是被放行读出来的」。
  let rawProseDomain = null;
  if (objects.length === 0) {
    // 这道门点名它**读过哪几段**,而不只是说「没找到」。
    //
    // `objectSectionCandidates` 是「这份文档在哪儿声明对象」的唯一权威,所以它给出的候选段就
    // 是这道门的全部视野;把视野印出来,作者一眼看出是「§3 写了而我读错了」还是「文档里根本
    // 没有这一段」。`internal-admin-system-base` 是后者 —— 那份请求是用户原始文案
    // (`prd_source_field: 用户原始文案`),全文只有一个 `## 评测访问契约`,连一个候选段都没有。
    //
    // 为什么不退而求其次拿整份文档当候选段:量过。把那份文案整体喂给对象读者,读出的是
    // 11 个「实体」—— 首页工作台可视化展示、费用与成本页面、核心展示逻辑、数据统计规则、
    // 流转规则配置、版本管理规则、权限与登录、操作与通知…… 每一个都是页面要求或者一条规则,
    // **11 个里 0 个是实体**。它们会带着 `首页工作台可视化展示名称` 这样的主键进路由表、进
    // 数据库、进每一个生成页面,而后面每一道门都拿产物比载荷,所以全绿。一份看起来是对的
    // 11 表产品比一次退出 1 更难查,所以这道门是对的,它只是需要说清楚。
    const candidates = objectSectionCandidates(text);
    // 「结构化 PRD」与「原始文案」的分界,读的是**同一个权威**给出的候选段计数,而不是第二份
    // 判据。`objectSectionCandidates` 已经是「这份文档在哪儿声明对象」的唯一答案,所以
    // 「它一个候选段都没给出」就是「这份文档没有域小节」——不需要另发明一个探测器。
    //
    // 在五道题上量过这条分界,混淆矩阵 5/5 全对,零误判:
    //   internal-admin-system-base   候选段 0 → raw prose   (prd_source_field: 用户原始文案) ✓
    //   complex-saas-01              候选段 3 → structured                                  ✓
    //   frappe-light-c-only-02       候选段 3 → structured                                  ✓
    //   light-web-b-plus-c-03        候选段 3 → structured                                  ✓
    //   frappe-complex-03            候选段 3 → structured                                  ✓
    // 四份结构化 PRD 没有一份被误判成原始文案,这是这道门必须保的那一侧:误判成 raw 会把一份
    // 读得出域的文档推去手写。
    //
    // 为什么不读 `meta.json` 的 `prd_source_field`:它是自由文本的来源出处,不是分类字段 ——
    // 五道题上的取值是 `用户原始文案`、`类PRD项目描述v2 → 九维结构归一（无新增事实）`、
    // `final_projects_40.projects[].detailed_prd_v2_cn`(两题同值)、
    // `all30_final_prds.rows[].new_prd_cn`。要靠它就得维护一张字符串白名单,那是第 12 个
    // 猜测器,而且它在仓库外的文件里,`prd-draft` 压根拿不到。
    const rawProse = candidates.length === 0;
    if (rawProse && allowRawProseDomain) {
      // 放行路径。**没有第二个解析器**:同一个 `prdProseObjects`、同一个
      // `objectSectionCandidates`,只是给整份文档扣上一个 declaring 标题,让「候选段」这个概念
      // 覆盖全文。这正是上面那段注释里被量出 0/11 的那条路,原封不动 —— 开关的意思是
      // 「我知道它是 0/11,这一趟我只要管线跑通」,不是「换一个更聪明的读法」。
      const forced = `## 核心对象与关系\n${text}`;
      objects = prdProseObjects(forced, { excluded: prdPersonaLabels(forced) });
      rawProseDomain = {
        allowedBy: '--allow-raw-prose-domain',
        objectsRead: objects.length,
        labels: objects.map(object => object.label),
        warning: 'NOCODE_PRD_RAW_PROSE_DOMAIN_ALLOWED: these labels were read by treating the '
          + 'whole document as a declaring section, the path measured at 0 entities out of 11 '
          + 'on this request family. Every one of them may be a page requirement or a rule '
          + 'rather than a business object, and each reaches the route table, the database and '
          + 'every generated page as a table with a primary key named after it. Re-author the '
          + 'domain by hand against references/derive-payload.md, section '
          + '「原始文案：`--draft` 读不出骨架时，这一节就是那一步」, before this ships.',
      };
    }
    if (objects.length === 0) {
    if (rawProse) {
      // 这一侧不是「作者写错了」,是「这份文档还没有域」。所以拒绝信息要做的不是解释语法,
      // 而是**点名下一步做什么、在哪儿读怎么做**。
      //
      // R14 的结论是文档改变不了行为:`payload-help` 早就详述了 `rollup`/`formula`,作者照样
      // 在 61 个字段上只写了 1 个声明键。所以那份指引必须由这道门点名到**路径 + 节名**,
      // 而不是指望作者自己想起去读 references/。
      throw new Error(
        'NOCODE_PRD_RAW_PROSE_NO_DOMAIN: this request is raw prose — it states no domain at '
        + 'all. `objectSectionCandidates`, the one authority on where a document declares '
        + 'objects, found 0 candidate sections: no heading names 核心对象与关系 / core objects '
        + '/ data model, and none names 功能模块 / 页面与信息架构 either. There is no field '
        + 'table and no entity list, so there is nothing here to draft and nothing to fix by '
        + 'rewording. **The next step is yours to author, not this command\'s to guess.**\n'
        + '\n'
        + 'Translate the prose into a domain skeleton by hand, then send that to `derive`:\n'
        + '  1. Read `references/derive-payload.md`, section '
        + '「原始文案：`--draft` 读不出骨架时，这一节就是那一步」. It gives all nine dimensions '
        + '(product identity / entities / fields / relations / lifecycles / derived figures / '
        + 'roles and the door / pages / integrations and reminders) as a table of which keys '
        + 'to write, what shape each key takes, and how to tell an entity from a page — plus '
        + 'one minimal complete payload to copy the shape of.\n'
        + '  2. Print the key contract with `nocode payload derive` — that is the authority '
        + 'on every key\'s legal values, and it costs no round trip.\n'
        + '  3. Write the payload, then `nocode derive <root> --stdin < payload.json`.\n'
        + '\n'
        + 'Why this command will not read the prose for you (measured, and rejected): fed the '
        + 'whole document as a declaring section, the object reader returns 11 "entities" of '
        + 'which **0 are entities** — 首页工作台可视化展示, 费用与成本页面, 核心展示逻辑, '
        + '数据统计规则, 流转规则配置, 版本管理规则, 权限与登录, 操作与通知, 自动化配置, … '
        + 'every one a page requirement or a rule. Each would carry a primary key like '
        + '`首页工作台可视化展示名称` into the route table, the database and every generated '
        + 'page, and every gate downstream measures the product against the payload — so all '
        + 'of them would pass. An 11-table product that looks right is harder to find than '
        + 'this exit 1.\n'
        + '\n'
        + 'To draft anyway — accepting those 11 non-entities, for a throwaway run where the '
        + 'domain does not have to be right — re-run with `--allow-raw-prose-domain`.',
      );
    }
    const seen = candidates.map(
      candidate => `${candidate.role}(${candidate.lines.length} lines)`,
    ).join(', ');
    throw new Error(
      'NOCODE_PRD_NO_OBJECT_SECTION: this request states no object declarations. `--draft` '
      + 'reads a section whose heading names the domain (核心对象与关系 / core objects / data '
      + 'model) and, under it, lines of the shape `<label>：<field>、<field>、…`. Candidate '
      + `sections found: ${seen}. None of them declared an object, so there is nothing here `
      + 'to draft and the domain is the authoring turn described in '
      + 'references/derive-payload.md. Add a '
      + '`## 核心对象与关系` section naming one object per line, then re-run; a section whose '
      + 'heading says 功能模块 / 页面与信息架构 is read for *fields of objects this section '
      + 'already declared* and never for objects of its own — its labels are modules and '
      + 'pages (measured: 41 candidates, 0 entities across the five-request set).',
    );
    }
  }
  const labels = objects.map(object => object.label);
  const { names, invented } = entityNaming(labels, dictionary);
  const lifecycles = prdProseLifecycles(text, labels);
  // Every label this draft is about to declare, asked of the request once: which of them
  // does it say may hold the same value twice? Answered before the entities are built,
  // because the answer decides one of each entity's fields.
  const repeatable = prdRepeatableLabels(
    text,
    objects.flatMap(object => [object.label, ...object.fields]),
  );

  const photographed = photographedEntities(objects, text);
  const withoutStatedFields = [];
  const keyedByRegistration = [];
  // The value sets the request states for the fields it declares, and the relations it
  // states between the objects it declares — both read once, before the entities are built,
  // because both are questions about the *whole* request rather than about one object.
  const valueSets = statedValueSets(text, objects);
  const relations = statedRelations(sectionByHeading(text, OBJECT_SECTION_HEADING), objects);
  // Which object each relation's target is, so a `relation` field can name the entity rather
  // than the label. Grouped by source, in declaration order, so the columns land in a stable
  // place: the same request always produces the same payload.
  const relationsFrom = new Map();
  for (const relation of relations) {
    if (!relationsFrom.has(relation.from)) relationsFrom.set(relation.from, []);
    relationsFrom.get(relation.from).push(relation.to);
  }
  const fieldNamesSynthesized = [];
  const valueSetsUnstated = [];
  const entities = objects.map(object => {
    const entityName = names.get(object.label);
    const lifecycle = lifecycles.get(object.label);
    const fields = object.fields.map(label => {
      // The values the request lists for this column, wherever in the request it lists
      // them. `select` rather than `text` for a column that has them, which is what makes
      // it a dropdown on the form and a coloured chip in the table; `status` is reserved for
      // a column §6 gave a *machine*, and a closed option set is not one — `prdViewKind`
      // already turns on that same distinction.
      const values = valueSets.get(`${object.label}\u0000${label}`) ?? null;
      const declared = draftFieldType(label);
      return {
        label,
        // A stated value set outranks the label's own reading only where that reading was
        // `text`: 「价格（USD/IQD）」 is a currency whose *unit* is one of two, not a
        // two-valued enumeration, and typing it `select` would take the number box away.
        type: values && declared === 'text' ? 'select' : declared,
        ...(values && declared === 'text' ? { options: values.map(value => ({ value, label: value })) } : {}),
        ...(CREDENTIAL.test(label) ? { sensitive: true } : {}),
      };
    });
    // The relation columns the request's own relation summary states, appended after the
    // fields it stated: they are columns the request implies rather than lists, and an
    // implied one reading after the listed ones is the order every form draws.
    //
    // A column per target, named by the target rather than numbered — `relationEntity` is
    // what forge reads, and `relationEdges()` walks exactly this key. Skipped where the
    // object already stated a field of that label, because then the request listed it and
    // the listed one keeps its place.
    const targets = (relationsFrom.get(object.label) ?? [])
      .filter(target => !object.fields.some(field => bareLabel(field) === bareLabel(target)));
    const related = targets.map(target => ({
      label: bareLabel(target),
      type: 'relation',
      relationEntity: names.get(target),
    }));
    // A bare 状态 the object section states loses to the lifecycle §6 states for it, which
    // is the same join `prd-payload` makes between a `status` column and a state machine
    // three sections away. Only when there *is* one: an object whose 状态 nothing elaborates
    // keeps the field, and dropping it unconditionally took 纪念馆状态 off the one entity a
    // memorial portal publishes by.
    const body = lifecycle
      ? [...[...fields, ...related].filter(field => !/^状态$/u.test(field.label)), {
        label: `${bareLabel(object.label)}状态`,
        type: 'status',
        options: lifecycle.states.map(value => ({ value, label: value })),
        // `terminalType` is deliberately absent, and the reason is written where the
        // measurement is: `state-polarity.mjs` reads it as `strong` evidence (0.9902
        // per-edge), and the two values it may take — `completed` / `terminated` — differ
        // only in what the last state is *called*. This draft's transitions are declaration
        // order read as a chain, so "the last edge reaches a terminal state" is true of
        // every one of them and says nothing about which. 「待处理→已交付→已取消」 and
        // 「待处理→进行中→已完成」 are isomorphic edge for edge. A guess here paints a
        // finished column in cancelled ink, and a half-correctly coloured board is worse
        // than an uncoloured one because it looks right. Reported instead — see
        // `terminalTypesUnstated`.
        transitions: lifecycle.transitions,
      }]
      : [...fields, ...related];
    if (body.length === 0) {
      withoutStatedFields.push({ name: entityName, label: object.label });
      body.push(identityPlaceholder(object.label));
    }
    // A field the request says repeats cannot be the identity: `fixtures` fails a seed plan
    // whose records share one, and the identity is in `--review`'s `doNotChange` list, so
    // the only way back is `redomain`. Chosen from what is left; when nothing is left the
    // records get a key of their own rather than a duplicate one.
    const unique = body.filter(field => !repeatable.has(field.label));
    let primary = prdPrimaryField(unique, object.label);
    if (!primary && body.some(field => repeatable.has(field.label))) {
      primary = registrationKey(object.label, locale);
      body.unshift(primary);
      keyedByRegistration.push(
        `${entityName}.${primary.name} ← ${[...repeatable.keys()]
          .filter(label => body.some(field => field.label === label))
          .join(', ')}`,
      );
    }
    // The photograph goes in last and is never a candidate for anything: after the
    // identity is chosen, because a picture is not what a record is called (`车辆`
    // declares one repeatable 车牌号, so the identity picker's last resort had nothing but
    // the photo left and named every vehicle by it), and before the state field, because
    // 状态 reads last on every form in the product.
    const pictured = photographed.has(object.label) && !body.some(field => field.type === 'image')
      ? [{ name: 'photo', label: `${bareLabel(object.label)}照片`, type: 'image' }]
      : [];
    // 状态 by type *or* by label: an object that states 状态 with nothing elaborating it
    // keeps a `text` field of that name, and it still reads last on the form.
    const trailing = field => field.type === 'status' || /^状态$/u.test(String(field.label ?? ''));
    const stated = body.filter(field => !trailing(field));
    const states = body.filter(trailing);
    const ordered = [...stated, ...pictured, ...states];
    // Every field gets an ascii `name`, and this is the single change the other three
    // depend on.
    //
    // The policy it replaces was to omit the name and let `derive` synthesize one. That is
    // still what `derive` does — `normalizeFieldNames` writes `asciiCamel(label) ?? field<n>`
    // — and the reason it could not be left there is that `<n>` is the field's *index in the
    // entity*, which this draft cannot predict because it reorders (stated → picture →
    // state) after the fields are read. So nothing written here could reference a column by
    // name, and `formula`, `lookupField`, `rollup` and a view's `colorField` were all
    // unreachable on the prose path — measured at 57.6% of 99 fields carrying no name.
    //
    // Written here with the *same expression*, over the final order, so `derive`'s
    // `given !== ''` branch passes each one through untouched and both sides agree.
    const known = new Map(ordered
      .map(field => [field.label, prdFieldName(field.label) ?? fieldNames.get(field.label) ?? null])
      .filter(([, name]) => name));
    // A field this draft already named for a reason of its own — `status`, `photo`,
    // `registrationNo` — keeps that name: the lifecycle, the picture and the generated key
    // are all referenced by it elsewhere in this file.
    for (const field of ordered) if (field.name) known.set(field.label, field.name);
    const { names: fieldNameList, synthesized } = draftFieldNames(
      ordered.map(field => field.label),
      known,
    );
    for (const entry of synthesized) fieldNamesSynthesized.push(`${entityName}.${entry.name} ← ${entry.label}`);
    const named = ordered.map((field, index) => ({ name: fieldNameList[index], ...field }));
    const byLabel = new Map(named.map(field => [field.label, field.name]));
    // A column the request states values for but nothing declared as a field. Reported
    // rather than added: adding it would be inventing a column off a parenthetical.
    for (const field of named) {
      if ((field.options ?? []).length > 0 || field.type === 'status') continue;
      if (!valueSets.has(`${object.label}\u0000${field.label}`)) continue;
      valueSetsUnstated.push(`${entityName}.${field.name} ← ${field.label}`);
    }
    return {
      name: entityName,
      label: bareLabel(object.label),
      ...(primary ? { primaryField: byLabel.get(primary.label) ?? primary.name ?? primary.label } : {}),
      ...(lifecycle ? { stateField: byLabel.get(`${bareLabel(object.label)}状态`) ?? 'status' } : {}),
      fields: named,
    };
  });

  // Grants, written the one way that fails loudly rather than open. An administrator holds
  // every verb; every other role holds `read` and nothing else, and the report names them.
  // The alternative — an empty grant map — is what `derive` reads as *unrestricted*, so a
  // draft that left grants out would ship a product with no permission boundary at all and
  // no gate would say so. Under-granting is the opposite: `capabilities` and `smoke` both
  // report a verb no role can reach, which is the authoring turn's own checklist.
  const readOnlyRoles = [];
  const roles = {};
  const entityNames = entities.map(entity => entity.name);
  for (const role of accessRoles) {
    const administrator = ADMINISTRATOR.test(role.label) || ADMINISTRATOR.test(role.id);
    roles[role.id] = {
      label: role.label,
      entities: Object.fromEntries(entityNames.map(entity => [entity, administrator
        ? { read: true, create: true, update: true, delete: true, actions: true, transitions: true }
        : { read: true }])),
    };
    if (!administrator) readOnlyRoles.push(role.id);
  }
  const defaultRole = accessRoles.find(role => ADMINISTRATOR.test(role.label) || ADMINISTRATOR.test(role.id))
    ?? accessRoles[0] ?? null;

  // The page tree, from the request's own list of pages. After the entities because it binds
  // to them and after the grants because a surface's commands are what the roles allow.
  const surfaces = pageSurfaces(text, entities, [...lifecycles.keys()].map(bareLabel), roles, audience);

  // Two different questions that shared one key, and stamping the answer to the second
  // onto the first is how a delivered product ended up speaking a language its own
  // request never asked for.
  //
  // `locale` says what the *product* speaks. It used to default to `'zh-CN'` outright —
  // not resolved from anything, just the language most requests measured were written
  // in — and `derive` treats a declared locale as the author's own statement, so that
  // hardcoded default outranked what `brief` had already resolved from the request. A
  // Chinese-language PRD for an Iraqi medical laboratory, saying
  // `系统需支持阿拉伯语和英语双语界面`, had its `ar-SA` overwritten by this line.
  //
  // So: the interface language the request names, when it names one; otherwise the key
  // is left off entirely and `brief`'s own resolution stands, which is what the payload
  // contract documents as the default. `--locale` still wins over both.
  //
  // The wording this file *generates* (`标记为已完成` vs `Mark as done`) is the second
  // question, and it follows the script of the labels this draft extracted — which are
  // the request's own words, verbatim — rather than the target locale. A draft that
  // names an Arabic interface still holds Chinese labels lifted out of a Chinese PRD,
  // and an English verb in front of one of them is a third language in the same row.
  // `interfaceLocale` is `generation-locale.mjs`'s answer to *which* named language the
  // product is written in when the request names several -- English never outranks the
  // other one. Taking `interfaceLanguages[0]` instead took the first row of a constant
  // table, and one Iraqi laboratory PRD drafted an RTL console one run and an LTR one
  // the next. The fallback stays for a caller that passes only the list.
  const declaredLocale = locale ?? interfaceLocale ?? interfaceLanguages[0];
  const commands = lifecycleCommands(entities, /\p{Script=Han}/u.test(text) ? 'zh-CN' : 'en-US');
  const payload = {
    name: name ?? prdProductName(text) ?? 'Drafted product',
    ...(declaredLocale ? { locale: declaredLocale } : {}),
    audience,
    entities,
    ...(commands.actions.length > 0
      ? { actions: commands.actions, workflows: commands.workflows }
      : {}),
    ...(accessRoles.length > 0
      ? { roles: { defaultRole: defaultRole.id, roles } }
      : {}),
    // 那张表的另外两列。PRD 写它是为了让审阅者照着登进去,而这个流程给出的门是一个身份
    // 选择器 —— 一份交付因此被判「指定评测账号无法按要求登录」。口令由服务端校验,不进
    // `client/src/contract.ts`(投影白名单上没有这个键)。
    //
    // 一份口令,不是每个账号一份:这一族 PRD 给的就是同一个(`EvalOnly!2026` 两行都写着),
    // 而两份不同的口令会让这扇门读起来像一套账号体系,它不是。表里给了几份就取第一份,
    // 其余账号照样能用它进来,交付说明照实写。
    ...(declaredDoor ? { evalAccess: declaredDoor } : {}),
    views: surfaces.views,
    navigation: surfaces.navigation,
  };

  // The four declarations R15 wrote and measured, applied here for the first time.
  //
  // Nothing changed in that module — this is one call and it is the whole of the wiring. It
  // was written, tested and re-exported a round ago and had **zero effect on the prose path**
  // for one reason: every one of the four is keyed on a field's `name`. `viewColorFields`
  // matches a view's grouping column against `field.name`, `closedValueFields` keys on
  // `entity.name\0field.name`, `structuralFormulas` writes `DATEDIFF(<name>, <name>)`. On a
  // payload where 57.6% of fields carried no name at all, none of the four could resolve
  // anything. Naming the fields above is what turned it on.
  //
  // Its own value-set reader (`closedValueFields`, keyed on the author's `options`) and the
  // one in `prose-domain.mjs` answer different questions and both run: this file reads the
  // request for values nobody wrote into a field yet, that module normalises the values a
  // field already has. Running it second means the request's own values go through the same
  // `value`/`label` treatment as an authored payload's.
  const declared = authoredDeclarations(payload);
  const enriched = {
    ...payload,
    entities: declared.entities,
    ...(declared.views ? { views: declared.views } : {}),
  };
  return {
    payload: enriched,
    report: {
      status: 'draft',
      // 放行留下的那道痕迹。一次 `--allow-raw-prose-domain` 必须写在产物上,否则下一个读这份
      // 草稿的人看到 11 张表,分不清它们是文案里真声明过的还是被开关读出来的。
      ...(rawProseDomain ? { rawProseDomain } : {}),
      read: {
        entities: entities.length,
        statedFields: objects.reduce((total, object) => total + object.fields.length, 0),
        lifecycles: lifecycles.size,
        stateCommands: commands.actions.length,
        // An `image` field on every entity this product's own photographs are *of*. Drop
        // one the request means as a record rather than as a picture; `fixtures --apply`
        // seeds a photograph into whatever survives.
        photographed: [...photographed],
        roles: accessRoles.length,
        landings: accessRoles.filter(role => role.landing).map(role => `${role.id} → ${role.landing}`),
        // `listed` is what the request's page sections name; `bound` is how many of those
        // answer an entity it also declared, and `synthesized` is one list per entity no
        // page covered. The three together are the whole view set.
        pages: surfaces.report.listed,
        views: surfaces.views.length,
      },
      toAuthor: {
        // The labels below are the request's own words, so they are written in the
        // request's language. When the request also names a *different* language for its
        // interface, every one of them has to be rewritten in it — nothing here can
        // translate them, and `derive` refuses the payload until one of the two is
        // answered. Said here so the authoring turn sees it before derive does.
        ...(interfaceLanguages.length > 0
          ? {
            interfaceLanguage: `the request names ${interfaceLanguages.join(', ')} as its `
              + `interface language(s), so this payload declares ${declaredLocale}; every label `
              + 'below is the request\'s own wording and has to be rewritten in it',
          }
          : {}),
        entityNames: invented.map(entry => `${entry.name} ← ${entry.label}`),
        // A field whose name is `field<n>` rather than a word. Not a transliteration, on
        // purpose: a transliteration writes an English word nobody chose into the route
        // table, the database and the contract as though somebody had, while `field3`
        // printed in a report is visibly undecided — and *referenceable*, which is the whole
        // point. Every one of these is a rename this turn should make.
        fieldNamesSynthesized,
        // A column the request lists values for that no field declaration names. Reported
        // rather than added: 「客户类型（个人/企业）」 in a §5 module list, on an entity whose
        // §3 line states no fields at all, is a column this draft would be inventing off a
        // parenthetical — and the criterion that reads only the parenthetical was measured at
        // 5 of 12 candidates (42%) on these same four requests. The label printed is the
        // token the values sit against, verbatim, so the fix is visible: name that field in
        // §3. frappe-complex-03 has three of them.
        valueSetsUnstated: [
          ...valueSetsUnstated,
          ...unclaimedValueSets(text, objects)
            .map(entry => `${entry.label} ← ${entry.values.join(' / ')} (no field declares it)`),
        ],
        // 请求点名了一个开关控件,而这份域里一个 `boolean` 字段都没有。
        //
        // 逐层量过才放在这里:渲染器**有**这个分支(`entity-form.tsx` 的
        // `type === 'boolean' ? <Checkbox …>`),断口在声明端 —— 一句
        // 「在账单页面每个账单名称前方添加复选框」写在 §5 的页面清单里,而 §3 的字段那一句
        // 没有这一列,于是 payload 的类型直方图上 `boolean: 0`,契约上 0,DOM 里 checkbox 0。
        // 把同一件事补进 §3 就一路通到 `<Checkbox>`。
        //
        // 报位置而不是补字段:从「复选框」三个字反推不出这一列属于哪个实体、该叫什么。猜错了
        // 页面上会长出一个能勾、勾了也存得住、和产品语义无关的复选框 —— 看起来是对的,
        // 而这正是最难被发现的那一类。所以给出句子的位置,让作者把那一列写进 §3。
        booleanControlsUnstated: unstatedBooleanControls(text, entities)
          .map(entry => `${entry.control} ← 「${entry.where}」 (no field is boolean)`),
        // 请求点名了一个 transport,而这份草案的 `integrations` 里没有它。
        //
        // 这是本轮量到的三处里唯一一处 PRD **说清楚了**的:SMTP 在 §5、§6、§8 各出现一次。
        // 断口在草案端 —— `prd-draft.mjs` 与 `prd-payload.mjs` 里 `integrations` 出现 0 次,
        // 从来没有 producer,于是 `plan.ts` 是 `"integrations": []`、`manus_outbox` 永远 0 行,
        // 而 `compileIntegrations`、smtp 适配器、`nodemailer`、配置面板、README 全都就绪。
        //
        // 判据复用 `requestedCapabilities` 那张唯一的表,不新增词表:同一个诉求已经让
        // `capabilityPlan` 把 `nodemailer` 装进产物了,而契约那一侧说没有任何 transport ——
        // 一个语义两个权威、两边都不喊,正是这里要打破的那个沉默。
        integrationsUndeclared: undeclaredIntegrations(text, [])
          .map(kind => `${kind} ← 请求点名了这个 transport，而 \`integrations\` 是空的`
            + `（声明一条 { id, kind: "${kind}", config } —— config 只放环境变量名）`),
        // 请求点名了一个能力,而这份草案里那个键不存在 —— 而运行时对它有完整实现。
        //
        // `integrationsUndeclared` 上面那一条的同一个形状,第二次:同一个语义有两个各自作答的
        // 权威,声明端一个字没写,运行时那一半整个就绪,而没有任何一道门觉得这有问题。四个键
        // 逐层量在 `undeclaredDeclarations` 的注释里,连同 417 个出厂包上的
        // `reports` 0/417、`deletion` 0/417、`pinHash` 0/417。
        //
        // 报出来而不是替作者写:`deletion.managerRoles` 猜宽一格就是回收站对不该看见的角色
        // 可见,而 PRD 那一句的原文是「已删除文件**仅** Admin 可查看」;`pinHash` 是
        // `scrypt-v1$salt$digest`,根本猜不出来,而把明文 PIN 编译进 `domain-plan.json` 是把
        // 口令提交进仓库。每条带着运行时逐字节要求的形状,让作者写那一句。
        declarationsUndeclared: undeclaredDeclarations(text, payload)
          .map(gap => `${gap.key} ← 「${gap.where}」 —— ${gap.shape}`),
        // What `authoredDeclarations` said, verbatim. Its `findings` are the places it
        // refused to write for the author — one entity's rollup with no relation to walk, a
        // board with no lanes — and they are worth carrying here rather than dropping,
        // because on this path the author is the next turn of this same run.
        declarationFindings: declared.findings,
        declarationsApplied: {
          colorFields: declared.colorFields.length,
          formulas: declared.formulas.length,
        },
        // Every state machine, because none of them carries a `terminalType` and the reason
        // is not that this draft forgot. `state-polarity.mjs` reads that key as `strong`
        // evidence — 0.9902 per-edge, 96.4% of terminal states covered — and pure topology
        // answers nothing at all on terminal states (done/cancelled recall both 0). The two
        // values differ only in what the last state is *called*, and this draft reads
        // declaration order, so 「待处理→已交付→已取消」 and 「待处理→进行中→已完成」 are the
        // same chain to it. One wrong `terminated` tints a finished lane in cancelled ink on
        // a board that otherwise looks correct, so: silence, and the list.
        terminalTypesUnstated: entities
          .filter(entity => (entity.fields ?? []).some(field => (field.transitions ?? []).length > 0))
          .map(entity => `${entity.name}.${entity.stateField}`),
        entitiesWithoutStatedFields: withoutStatedFields.map(entry => `${entry.name} ← ${entry.label}`),
        // 作者用括号列出来、而这份域里没有的那些字段。
        //
        // 和上面那一条配对读:`entitiesWithoutStatedFields` 说的是「这些实体没声明字段」,而在
        // frappe-complex-03 上那句话**是不准的** —— PRD §5 L23 用一个括号列了 7 个销售字段、
        // §6 L37 又列了支付的两个,作者写了,是读的这一侧没读到。只报前一条会让作者以为自己漏
        // 写了,于是去补一份已经写过的清单;两条一起报,作者看到的是「你写在这里,把『字段』两
        // 个字加上就读得到」。
        //
        // 后果是链式的,所以这条报告的收益不止一列:那 9 个实体平均 1.4 个字段 →
        // `fixtures --apply` 判 `FIXTURE_PLAN_INVALID`(7 个实体除名字外完全相同)→ `verify`
        // 的 mutation-readiness / fixtures / seeding 三门 fail → `bug_penalty = 0.5` 把总分
        // 直接砍掉一半。
        fieldsStatedInParentheses: unstatedParenthesisedFields(text, entities)
          .map(entry => `「${entry.where}」 → ${entry.fields.join('、')}`
            + `（把「字段」二字写进这一行，\`elaborateSection\` 就会读出同一串）`),
        transitionsInferredFromOrder: [...lifecycles.keys()].map(label => names.get(label)),
        rolesHoldingOnlyRead: readOnlyRoles,
        // A role whose id nothing could resolve. The label is the request's own and every
        // page prints that; the id is what a persona header and a grant key spell, so an
        // unresolved one is a rename this turn should make rather than a defect.
        roleIdsUnresolved: accessRoles
          .filter(role => /^role\d+$/u.test(role.id))
          .map(role => `${role.id} ← ${role.label}`),
        // Every page the request lists that no declared entity answers. Each one is either
        // an entity §3 never stated, or a surface this draft cannot draw (a login door, a
        // layout note, a section of another page) — the authoring turn decides which, and
        // this is the list it decides from.
        pagesWithoutEntity: surfaces.report.unbound,
        // A page that named its own surface kind, where more than one entity satisfies what
        // that kind structurally requires — a 日历页面 over a domain with two `date` columns.
        // Deliberately not bound: a calendar drawn over the wrong records renders a full,
        // populated, plausible month grid that no gate can see is about the wrong thing. Each
        // entry carries its candidates, so answering it is naming one of them.
        pagesWithAmbiguousSubject: surfaces.report.ambiguous
          .map(entry => `${entry.page} (${entry.kind}) ← ${entry.candidates.join(' | ')}`),
        // A second page over the same entity in the same shape. This draft draws one of
        // them; the reading the request wanted for the other is still unwritten.
        pagesSharingASurface: surfaces.report.repeated,
        // An entity whose stated key the request says may repeat, and the generated key it
        // got instead. Review both: the request may name a second column that *is* unique.
        keyedByRegistrationNumber: keyedByRegistration,
        unwritten: [
          // One command per state move is written above wherever a lifecycle was read;
          // every other command this product performs is still this turn's to write.
          ...(commands.actions.length > 0 ? [] : ['actions', 'workflows']),
          'queries', 'entityPresentation', 'imagery', 'knowledge'],
      },
    },
  };
}
