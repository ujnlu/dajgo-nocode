// What each canonical kind's component actually draws — declared once, read by the
// corpus audit, and asserted against the components themselves by `tests/nocode.test.mjs`.
//
// The audit has to answer "does the surface this entity is reachable through render its
// lifecycle, its custom commands, its photograph, its money column as money". Re-deriving
// that by parsing TSX inside each rule would put a second, drifting reading of the
// renderer inside the checker. Hard-coding it in the rules would let the audit keep
// claiming a capability the component has since lost. So it is one table, and the test
// that guards it greps each component for the marker the capability leaves behind:
// a capability declared here and not implemented fails that test.
//
// This file is therefore also the changelog. `git diff` on it is the exact list of what
// the renderer gained between the before-corpus run and the after one, and no finding
// count may move without a corresponding line here and a passing guard test.
//
// `image` is not a boolean because *where* a photograph goes is the whole difference
// between a table with a thumbnail column and a card grid.

/** @typedef {'none'|'thumb'|'hero'|'cover'|'card'|'section'} ImageTreatment */

// How many columns a surface projects when the View declares none, matching
// `defaultProjection`'s own `limit` in `template-fragment/structures/field-render.tsx` —
// the guard test reads that default out of the component and fails if the two drift.
//
// It is here because the audit has to model the projection the renderer *actually*
// applies. It did not, and that is the whole of what the last renderer-owned findings
// were: 80 P2s across 29 packs reported as "all 21 fields become columns" against a
// component that had already been cutting to six. An audit that describes a renderer
// two versions old manufactures work.
export const DEFAULT_PROJECTION_LIMIT = 6;

// Dropped from an undeclared projection before the tail is cut, because a paragraph is
// not a table cell. Same two types `defaultProjection` skips.
export const LONG_TEXT_TYPES = new Set(['longtext', 'richtext']);
export const isLongTextType = (type) => LONG_TEXT_TYPES.has(String(type ?? '').toLowerCase());

/**
 * The column names a table renders, given the View and the entity's declared fields.
 *
 * A declared projection is returned untouched: the pack has already decided what the
 * table is for and browser QA holds the table to exactly that list. Only the undeclared
 * case is the renderer's, and this reproduces what the component does with it.
 */
export function projectedColumns(view, fields, capabilities) {
  const declared = view?.columns ?? [];
  if (declared.length > 0) return declared;
  const limit = capabilities?.defaultProjection;
  if (!limit || fields.length <= limit) return fields.map(field => field.name);
  const [primary, ...rest] = fields;
  return [primary, ...rest.filter(field => !isLongTextType(field.type))]
    .slice(0, limit)
    .map(field => field.name);
}

export const KIND_CAPABILITIES = {
  Map: {
    records: 'geographic-map', mutations: [], image: false, customActions: true,
    transitions: true, numericAlignment: false, attachments: true, chart: false,
    cardGrid: false, emptyState: true, loadingState: true,
  },
  List: {
    records: 'table',
    // Read from the component, not assumed: `entity-list-view.tsx` gates a create entry,
    // a row edit and a row delete on `canCreate`/`canUpdate`/`canDelete`. This key is what
    // `capability-coverage.mjs` compares a View's declared `actions` against — a verb the
    // surface cannot draw is a capability the contract promises and the product never offers.
    mutations: ['create', 'update', 'delete'],
    image: 'thumb',
    // Six columns when the View names none — see DEFAULT_PROJECTION_LIMIT.
    defaultProjection: DEFAULT_PROJECTION_LIMIT,
    customActions: true,
    // The record dialog every row opens now carries the lifecycle stepper. Before that,
    // an entity whose only surface was a table had no reachable transition control
    // anywhere in the product.
    transitions: true,
    numericAlignment: true,
    // A `file` or `url` column renders as an anchor rather than as its own URL printed
    // as body text.
    attachments: true,
    chart: false,
    cardGrid: false,
    emptyState: true,
    loadingState: true,
  },
  // Gallery and Attachments are `EntityListView` in another layout, so every capability
  // that comes from the plumbing is identical by construction — that is why they are one
  // component. Only the record presentation differs.
  Gallery: {
    defaultProjection: DEFAULT_PROJECTION_LIMIT,
    records: 'card-grid',
    // `EntityListView` in `cards` layout — same component, same three controls.
    mutations: ['create', 'update', 'delete'],
    image: 'card',
    customActions: true,
    transitions: true,
    numericAlignment: true,
    attachments: true,
    chart: false,
    cardGrid: true,
    emptyState: true,
    loadingState: true,
  },
  Attachments: {
    defaultProjection: DEFAULT_PROJECTION_LIMIT,
    records: 'file-list',
    // `EntityListView` in `files` layout — same component, same three controls.
    mutations: ['create', 'update', 'delete'],
    image: 'thumb',
    customActions: true,
    transitions: true,
    numericAlignment: true,
    attachments: true,
    chart: false,
    cardGrid: false,
    emptyState: true,
    loadingState: true,
  },
  // A chart is drawn above the list, not instead of it: routing an analytical View here
  // rather than to `List` must not cost the product an action, a grant or a lifecycle.
  Chart: {
    defaultProjection: DEFAULT_PROJECTION_LIMIT,
    records: 'chart+table',
    // Draws a chart and a read-only table; no mutation control of any kind.
    mutations: [],
    image: 'thumb',
    customActions: true,
    transitions: true,
    numericAlignment: true,
    attachments: true,
    chart: true,
    cardGrid: false,
    emptyState: true,
    loadingState: true,
  },
  Detail: {
    records: 'record',
    // `entity-detail-view.tsx` gates all three on the matching permission.
    mutations: ['create', 'update', 'delete'],
    image: 'hero',
    customActions: true,
    transitions: true,
    numericAlignment: false,
    // A file field renders as an anchor rather than as its own URL in a `dd`.
    attachments: true,
    chart: false,
    emptyState: true,
    loadingState: true,
  },
  Board: {
    records: 'columns',
    // `BoardView` has a create entry, a per-card edit and — since the hotel console
    // below — a per-card delete, behind the same native confirm the table row uses.
    //
    // The delete arrived last and did not arrive as polish. On a real 63-View 宴请酒店
    // console four Views resolved to `Board` — 宴会订单管理, 服务任务, 销售机会管理,
    // 线索管理 — each declared `delete`, their roles granted it, the server implemented
    // it, and the product offered no way to remove one of those records anywhere.
    // `capabilities.undrawable` named all four on that run and its `fix` line offered
    // two answers: move the verb to a List/Detail View over the same entity, or draw
    // the control. There was no other View over 宴会订单 or 服务任务 to move it to, so
    // the component was what was missing something — the same reading, and the same
    // conclusion, as `Dashboard` below.
    mutations: ['create', 'update', 'delete'],
    image: 'cover',
    customActions: true,
    transitions: true,
    numericAlignment: true,
    attachments: true,
    chart: false,
    cardGrid: true,
    // Primary field plus up to three more, chosen by declared type.
    cardSecondaryFields: true,
    emptyState: true,
    // Column-shaped skeletons in the lifecycle's own columns. These three kinds were the
    // only ones that drew nothing at all while a request was in flight — `records` is
    // `[]` until it lands, so each of them rendered its *empty* state instead, which
    // tells the reader the opposite of what is true.
    loadingState: true,
  },
  // A schedule and a gantt draw a record and, until the sweep, could not open one —
  // so an entity routed only to a calendar declared a lifecycle and a set of commands
  // that nothing in the shipped product could reach. Both primitives had offered the
  // hook all along (`ScheduleCalendar.renderRecord`/`onSelectDay`, `GanttChart.onSelect`);
  // the adapters passed neither. They now open the same `RecordDetailDialog` a table row
  // opens, which is why these two lines moved together and why the dialog is a file
  // rather than a block inside `entity-list-view.tsx`.
  Calendar: {
    records: 'month-grid',
    // An entry on the month opens `RecordDetailDialog`; beside it is an edit control, and
    // the header carries a create — the same pair `BoardView` draws, added for the same
    // reason.
    //
    // `delete` arrived third and late, and the reason it was refused is worth keeping
    // because it was correct about the wrong element: a day cell is ~100px and cannot
    // hold a third target, least of all a destructive one. So the row under the grid
    // draws it — `RecordAgenda`, a full-width list item, which the calendar already
    // rendered for its declared columns. The cell still holds two controls.
    //
    // Refusing it cost five products a control they had all declared. Across the
    // eight-PRD evaluation set, 5 of 5 Calendar Views (in four separate products) declare
    // `delete`, their roles grant it and the server implements it; `undrawable` named
    // every one, and every delivery report explained the warning away by pointing at a
    // List View over the same entity. Four independent products explaining one warning
    // away is a renderer finding rather than four contract findings — the same reading,
    // and the same conclusion, as `Board` and `Dashboard` above.
    mutations: ['create', 'update', 'delete'],
    image: 'none',
    customActions: true,
    transitions: true,
    numericAlignment: false,
    // `RecordFields` writes the anchor for a file field in the opened record.
    attachments: true,
    chart: false,
    emptyState: true,
    loadingState: true,
  },
  Timeline: {
    records: 'gantt+rows',
    // A bar opens `RecordDetailDialog`, and until the roster below it existed that was
    // the whole surface: a gantt drew none of the three verbs and none of the columns.
    // The evidence for both halves is the same set of pages.
    //
    // `defaultProjection` is what a bar could not carry. A Gantt row is a `10rem` label
    // column and a track, so the only field it renders is the record's own name — three
    // Views of the eight-PRD evaluation set declared 13 columns between them and this
    // kind drew 3. Two further products refused the kind rather than lose their columns:
    // one rewrote its audit View as a `List` (「7 个声明列只剩 2 个 … 改为列表后 7 列齐全」,
    // judge 99 → 100) and one declared an explicit kind on all 17 of its Views to stop
    // `derive` ever choosing it (「Gantt，只画主字段」). `RecordAgenda` under the axis
    // draws the declared projection, exactly as the calendar's list does.
    //
    // The mutations follow from the same component. They are gated on the View's own
    // declared verb as well as the grant, so a View that declares none draws none — which
    // is all 181 corpus Views of this kind and all 3 in the evaluation set. What changes
    // is the case where a contract *does* declare one and this row used to answer that
    // the surface could never draw it.
    mutations: ['create', 'update', 'delete'],
    image: 'none',
    customActions: true,
    transitions: true,
    // Both keys stay as the calendar beside it has them, and for the same reason: they
    // describe a *table*. `corpus-audit.mjs` reads `numericAlignment` only when `records`
    // is `table` or `chart+table`, and `defaultProjection` is the six-column cut
    // `field-render.tsx` applies to one. `RecordAgenda`'s undeclared projection is three
    // summary fields, which is the row's rule and not the table's; claiming the table's
    // number here would describe a component neither kind renders.
    numericAlignment: false,
    attachments: true,
    chart: false,
    emptyState: true,
    loadingState: true,
  },
  Form: {
    records: 'form',
    // `FormView` draws one verb per page, and which one is the View's own declaration.
    //
    // It was `create` alone for as long as this table existed, and that is what shipped a
    // settings page whose 保存 button created a second household — reviewed as a P0
    // (「/settings … 实际却使用创建记录逻辑」) on a product where every gate was green and
    // this row was the only thing that had noticed, at `warn`. `FormView` now dispatches on
    // `view.actions`: update-and-not-create is a settings surface and renders the existing
    // record through `useUpdateRecord`; everything else is the submission surface it was.
    //
    // So both verbs are drawable and neither is drawable *together*: a Form declaring both
    // still draws create, and `capabilityGaps` reports the other one — which is right, and
    // is why this stays a list rather than becoming `['create', 'update']` unconditionally.
    // `mutationsFor` below is what reads the View; this list is the union it chooses from,
    // and it is what `nocode.test.mjs` holds `FormView`'s own `canCreate`/`canUpdate` reads
    // against — a kind's row has to name every control its component can draw, or the two
    // drift the way this one did.
    mutations: ['create', 'update'],
    mutationsFor: view => (
      !actionVerbs(view).includes('create') && actionVerbs(view).includes('update')
        ? ['update']
        : ['create']
    ),
    image: 'none',
    customActions: false,
    transitions: false,
    numericAlignment: false,
    attachments: false,
    chart: false,
    emptyState: false,
    loadingState: false,
  },
  Dashboard: {
    records: 'stat-cards',
    // `DashboardView` has `CreateEntry`, an edit dialog, and — since the hotel console
    // below — a delete on each preview row, behind a native confirm.
    //
    // The delete was the last of the three to arrive and it did not arrive as polish.
    // Five entities on a real 62-View console (酒店门店, 运营参数开关, 单据与水牌样式,
    // 预订与账户策略, 厂商对接) each had exactly one View, that View resolved to
    // `Dashboard`, and their roles granted `delete` with a server that implements it. So
    // the product had no delete control for any of them, anywhere — the same defect class
    // as the delivered console scored 「删除模板 20 分得 0 —— 无删除入口」. `undrawable`
    // reported it correctly on every run; what it was asking for was this control.
    mutations: ['create', 'update', 'delete'],
    // Whose control it is, when the View names several entities. The only row that
    // carries this key, because this is the only kind that draws more than one entity on
    // one page — every other component reads `view.entities[0]` and stops.
    //
    // `dashboard-view.tsx` splits the verbs and says why in its own comments: one
    // `CreateEntry` in the page header over `entities[0]`, and `creatable={false}` on
    // every card ("A Dashboard's View-level create projection belongs to its primary
    // entity. Secondary cards are summaries, not extra mutation surfaces."), while
    // `canUpdate`/`canDelete` are View-level grants passed to every card ("`update` is a
    // View-level grant over the entities this View names, so it reaches every card here
    // rather than only the first").
    //
    // Read by `mutationSubjects` below. A page-wide count of controls is only a statement
    // about one entity when the surface draws that verb for exactly one, and `smoke`
    // counted the one create control on a three-entity dashboard, attributed it to the
    // entity it happened to be asking about, and reported a correct product as `blocked`
    // with exit 1 — the control it counted was the primary entity's, granted, and the
    // server would have accepted the press.
    mutationSubject: { create: 'primary', update: 'all', delete: 'all' },
    // A thumbnail on each preview row. An entity whose only surface is a dashboard card
    // otherwise declares a photograph nothing in the product ever renders.
    image: 'thumb',
    // Each preview row opens the shared `RecordDetailDialog`, which carries the entity's
    // declared commands and its lifecycle stepper. This is the ToB reading of Dashboard
    // and only the ToB one — see the `toc` override below, where a landing page keeps all
    // three false on purpose.
    //
    // It matters because a `CompositeView` names no entities of its own and therefore
    // resolves here, and the corpus's single largest remaining P0 was entities whose only
    // surface was one of those: 74 `lifecycle-unreachable` findings after every other kind
    // could already open a record.
    customActions: true,
    transitions: true,
    numericAlignment: false,
    // `RecordFields` in the opened record writes the anchor for a file field.
    attachments: true,
    // False on purpose, and `dashboard-summary.tsx` is why it stays false. `TrendCard`
    // does draw a real area chart above the entity grid, but only for an entity that has
    // a date field *and* records spread over at least two distinct days. The audit's
    // chart precondition is "a numeric field or a lifecycle" — a weaker test, satisfied
    // by 70% of the corpus where the trend card's own is satisfied by rather less. Claiming
    // `chart: true` here would silence `intent-unrendered` for every analytical View routed
    // to a dashboard, including the date-less ones where the card returns null.
    chart: false,
    cardGrid: false,
    // A composed View's declared sections head their own cards instead of collapsing
    // into an unlabelled entity grid.
    regions: true,
    // Each preview row carries the record's declared summary fields under its name.
    //
    // The row drew the name and nothing else for as long as this component existed — the
    // same defect `board-card-underfilled` measured on the Kanban card (392 findings
    // across 193 packs, closed by `summaryFieldsFor`) sitting unmeasured on the surface
    // beside it, because the rule that found it only ever asked `Board`. A dashboard over
    // 订单 listed 订单1号 … 订单6号.
    //
    // It reads the *region's* declared `summaryFields` first, then the View's, and ranks
    // its own only when neither declared any.
    //
    // The reachable count is smaller than the corpus count and the difference is the
    // whole of what makes this figure honest. 2,936 Views declare `summaryFields`; 2,121
    // of them are `--enterprise--` capability showcases, which no pack navigates and
    // `droppedShowcases` removes from every product, so they cannot reach a page. Of the
    // 815 that survive, **803 are regions of a `CompositeView`** and 2 are top-level
    // Views. 233 of the catalogue's 239 composed Views are named by their pack's own
    // navigation, so those 803 ship.
    //
    // Which is why the region branch exists at all: a first cut projected the key on the
    // View alone, passed every gate, and carried 2 of 815. Measured end to end on
    // `tob/agriculture-inspection` — 「巡检任务 SLA」 draws `plot` and `tenant`, the names
    // its region declares, while the entity cards beside it with no declaration of their
    // own still rank `status`/`plannedDate`/`inspector`.
    cardSecondaryFields: true,
    emptyState: true,
    loadingState: true,
  },
};

// The field types that mean money or a measurable quantity. Kept in step with
// `record-fields.tsx`'s own MONEY_TYPES/NUMERIC_TYPES, which formats the value — this
// list decides the *column* is numeric, and the two disagreeing is how a right-aligned
// column ends up holding a date.
export const MONEY_TYPES = new Set(['currency', 'money', 'price', 'amount']);
export const NUMERIC_TYPES = new Set([
  'number', 'integer', 'decimal', 'rating', 'duration', 'percent', 'autonumber',
]);
export const IMAGE_TYPES = new Set(['image', 'photo', 'picture']);
// `url` is deliberately absent here. A link is not an attachment, and treating one as a
// file everywhere would turn every 官网 field into a download.
export const FILE_TYPES = new Set(['file', 'attachment', 'document']);
// It is an attachment *in an attachment surface*, though, and that distinction is not
// hair-splitting — it is what the corpus actually declares. Across the 9 FileManagerViews
// in the packs, the entity behind them carries a `url` field six times and a literal
// `file` field three: `Contract` in creator-campaign-management declares
// `filePath: url` alongside `fileName`, `fileType` and `fileSize`, which is a document
// described four ways and typed as a link. Requiring `type: "file"` there degraded two
// thirds of the corpus's declared file surfaces back to a table with a URL printed in a
// cell. The archetype is the evidence: a View that says it manages files, over a field
// that holds a locator, means that locator is the file.
export const ATTACHMENT_TYPES = new Set([...FILE_TYPES, 'url', 'link']);

const lower = (value) => String(value ?? '').toLowerCase();

export const isMoneyType = (type) => MONEY_TYPES.has(lower(type));
export const isNumericType = (type) => MONEY_TYPES.has(lower(type)) || NUMERIC_TYPES.has(lower(type));
export const isImageType = (type) => IMAGE_TYPES.has(lower(type));
export const isFileType = (type) => FILE_TYPES.has(lower(type));
// Used only where an attachment archetype has already been declared.
export const isAttachmentType = (type) => ATTACHMENT_TYPES.has(lower(type));

// One kind, two components, and the audit could not see the second one.
//
// `ViewRenderer` routes Dashboard by audience —
// `AUDIENCE === 'toc' ? <ToCLandingView/> : <DashboardView/>` — so on the 198 ToC packs
// the thing that renders a Dashboard View is a marketing landing page, not a grid of
// stat cards. The table above described only the ToB half, which is why
// `ToCLandingView` was able to discard every declared region for months: the rule that
// reports a dropped region fires on `!capabilitiesOf(kind).regions`, `Dashboard` says
// `regions: true`, and so the checker asserted a capability of a component it was not
// looking at. A capability table that is blind to a routing branch does not describe
// the renderer, it describes half of it.
//
// Only the overrides are listed; everything else is inherited from the entry above.
export const AUDIENCE_CAPABILITIES = {
  toc: {
    Dashboard: {
      // Titled content sections down the page, each a card grid over one entity.
      records: 'sections',
      // The first entity that declares a photograph fills half the hero.
      image: 'hero',
      // What the other half holds when no entity on the page declares one, which is
      // **144 of 164** ToC landing Views in `new-sKills/precomputed/packs` — the
      // majority case, not the fallback. The fields the product records, as chips.
      // Counted rather than assumed: the centred hero was correct and read as an
      // unfinished page because there was nothing in it to look at.
      heroFacts: 'fields',
      cardGrid: true,
      // The product's other Views, as an index of destinations on the page itself.
      //
      // Also measured, and the reason this key exists at all: **157 of 164** ToC
      // landing Views render zero content sections (141 packs declare exactly one
      // entity, and the CTA's own subject consumes it), so what shipped for ~88% of
      // the corpus was a header, a hero, and the end of the document. Every one of
      // those products has other Views; the only place they appeared was the header
      // nav, at 14px, right-aligned, sharing a row with the role switcher.
      viewDirectory: true,
      // Twice, deliberately: in the hero and again in a closing band. A reader who
      // reached the bottom had passed the only call to action on the page — which on
      // the 157 packs above means it appeared exactly once, above the fold.
      callToAction: true,
      // Now true, and this line is the fix's receipt: the landing page reads
      // `view.regions` and titles its sections from them.
      regions: true,
      // The three the ToB Dashboard gained and this page deliberately did not. A visitor
      // is not an operator: a stepper here publishes 待审核/已转化 to the public and hands
      // whoever submitted the lead the button that advances it, and a declared command is
      // 审批/驳回 offered to the person being approved. `scripts/scaffold.mjs`
      // (`consumerLifecycleExposure`) already refuses to guess which state is public; this
      // is the same refusal, one layer down.
      //
      // So a ToC pack that declares an operational machine over a lead and gives the app
      // no back office keeps its `lifecycle-unreachable` finding. `scripts/corpus-audit.mjs`
      // attributes it to `contract` rather than to `renderer`, because the fix is a
      // surface the pack does not have, not a change to this component.
      customActions: false,
      transitions: false,
      // The same refusal, in the vocabulary `capability-coverage.mjs` reads: a landing
      // page carries a call to action and no editor. `ToCLandingView` gates its one
      // control on `canCreate` and has no update or delete anywhere.
      mutations: ['create'],
      attachments: false,
      // A section with no records still renders its heading, what the product records
      // about that thing, and where to submit one — it does not render `EmptyState`,
      // which is a back-office empty table. Declared false so the guard test does not
      // demand a marker this component is right not to have.
      emptyState: false,
      loadingState: true,
    },
  },
};

// The CRUD verbs a View declares. Spelled here rather than imported from
// `capability-coverage.mjs`, which imports *this* file — one four-line reader is cheaper
// than the cycle, and both read the same two shapes a View's `actions` comes in.
const MUTATION_VERBS = ['create', 'update', 'delete'];

function actionVerbs(view) {
  return (Array.isArray(view?.actions) ? view.actions : [])
    .map(action => (typeof action === 'string' ? action : action?.id ?? action?.type ?? action?.name))
    .filter(action => MUTATION_VERBS.includes(action));
}

// `view` is optional, and a caller that has one gets the answer for *that* View.
//
// Every kind but `Form` draws the same controls whatever the View says, so `mutations`
// alone is the whole answer for ten of the eleven. `Form` is the exception because it is
// the one kind that renders a single surface per page rather than a collection plus its
// commands — see the note on its row. A caller with no View in hand (the corpus audit,
// the precompute) keeps reading `mutations`, which stays the union.
export function capabilitiesOf(kind, audience, view = null) {
  const base = KIND_CAPABILITIES[kind] ?? KIND_CAPABILITIES.Dashboard;
  const override = AUDIENCE_CAPABILITIES[audience]?.[kind];
  const resolved = override ? { ...base, ...override } : base;
  if (!view || typeof resolved.mutationsFor !== 'function') return resolved;
  return { ...resolved, mutations: resolved.mutationsFor(view) };
}

/**
 * Which of a View's entities a drawn `verb` control belongs to, subject first.
 *
 * Ten of the eleven kinds render one subject and hang every command off it, so a control
 * found anywhere on such a page is that entity's and this returns the subject alone. The
 * `mutationSubject` row above is the exception, and it is per-verb rather than per-kind
 * because the one multi-entity component draws its three verbs in two different places.
 *
 * The caller this exists for is any check that counts controls on a page and then names
 * an entity in its finding. Such a count is evidence about `mutationSubjects(...)[0]`
 * only when the list has one member; when it has more, the DOM carries no marker saying
 * which entity a given button belongs to, and a check that guesses is the misattribution
 * this function replaces rather than a stricter version of it.
 *
 * @param {object} capabilities the resolved row from `capabilitiesOf`
 * @param {string} verb one of `create`/`update`/`delete`
 * @param {readonly string[]} entities the View's entities, subject first (`viewEntities`)
 */
export function mutationSubjects(capabilities, verb, entities) {
  const named = [...new Set((entities ?? []).filter(Boolean))];
  if (named.length <= 1) return named;
  return capabilities?.mutationSubject?.[verb] === 'all' ? named : named.slice(0, 1);
}
