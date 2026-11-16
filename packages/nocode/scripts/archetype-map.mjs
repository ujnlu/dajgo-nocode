// Normalizes a View's open-vocabulary `archetype`/raw pack `type` string into one of
// a small set of canonical layout kinds the generic ViewRenderer actually knows how to
// draw. This exists because the vocabulary is not a small enum: a full-corpus scan of
// all 416 packs' nested view trees (assets/manus-web-dev/IndustryPacks/*/*/app-definition.json)
// found 152 distinct raw `type` strings (EntityList, KanbanBoard, SLAMonitorView,
// TerritoryBoardView, RiskRadarView, ...), and nothing anywhere in the repo dispatches
// on it as a render key — the shipped Skill treats it as prose for a human/model author,
// not a component selector (`forge explain "house style"` territory).
//
// CANONICAL_KIND covers every raw type down to ~10 occurrences in that scan (roughly
// 80 of the 152, the overwhelming majority of real view instances). Anything below
// that — the long tail of bespoke, low-frequency names — falls through to
// `structuralFallback`, which classifies from the View's own shape (columns/stateField/
// actions) instead of its name. There is deliberately no "unclassified" result: every
// View a scaffolded contract can hold resolves to exactly one of the kinds below.
//
// Ten, not seven. `Chart`, `Gallery` and `Attachments` were added after a full-corpus
// audit measured what the original seven were doing to the packs that asked for them:
// 143 analytical Views rendered as a count in a card, 85 catalogue Views rendered as a
// table with a 40px thumbnail column, and 11 document libraries rendering their files as
// signed URLs in a text cell. Each of the three costs no new dependency — the chart
// wrapper and recharts already ship in the template, and the other two are layouts of
// the list surface.
import { ATTACHMENT_TYPES, IMAGE_TYPES } from './render-capabilities.mjs';
export const CANONICAL_KINDS = /** @type {const} */ ([
  'List',
  'Form',
  'Detail',
  'Board',
  'Calendar',
  'Timeline',
  'Dashboard',
  'Chart',
  'Gallery',
  'Attachments',
  'Map',
]);

// Curated from a corpus-wide frequency scan (see references/authoring-contract.md for
// the full counts). Keyed on the raw pack `type` string. Kept as a flat literal table,
// not inferred at runtime, so precompute can assert its own coverage against the corpus
// once and the runtime lookup stays a single object access.
export const TYPE_MAP = {
  EntityList: 'List',
  KanbanBoard: 'Board',
  CompositeView: 'Dashboard',
  RecordHighlightsView: 'Dashboard',
  GlobalSearchView: 'List',
  QuickActionBarView: 'Dashboard',
  AIRecordSummaryView: 'Detail',
  ApprovalPanelView: 'List',
  BulkEditView: 'Form',
  ImportWizardView: 'Form',
  EntityForm: 'Form',
  PageSection: 'Dashboard',
  AgentPanel: 'Dashboard',
  ProcessTimelineView: 'Timeline',
  DataQualityView: 'Dashboard',
  QuickActionsView: 'Dashboard',
  Dashboard: 'Dashboard',
  EntityDetail: 'Detail',
  StatsGridView: 'Dashboard',
  TabContainerView: 'Dashboard',
  LogView: 'List',
  CalendarView: 'Calendar',
  ChartView: 'Chart',
  Customer360View: 'Detail',
  ServiceConsoleView: 'Dashboard',
  ActivityTimelineView: 'Timeline',
  TimelineView: 'Timeline',
  AccountPlanView: 'Detail',
  GalleryView: 'Gallery',
  CustomerSuccessView: 'Dashboard',
  SLAMonitorView: 'List',
  SalesCadenceView: 'Timeline',
  RiskRadarView: 'List',
  InventoryView: 'List',
  ApprovalCenterView: 'List',
  Timeline: 'Timeline',
  CatalogView: 'Gallery',
  ContractRenewalView: 'List',
  TerritoryBoardView: 'Board',
  ResourceUtilizationView: 'Dashboard',
  ContactRelationshipView: 'Detail',
  OpportunityStageView: 'Board',
  MapView: 'Map',
  PartnerPipelineView: 'Board',
  AnomalyDetectionView: 'List',
  MilestoneTrackerView: 'Timeline',
  ComparisonView: 'Dashboard',
  ShiftSchedulerView: 'Calendar',
  ForecastCommitView: 'Dashboard',
  LeadRoutingView: 'List',
  BentoGridView: 'Dashboard',
  DependencyMapView: 'Dashboard',
  WorkloadView: 'Dashboard',
  ForecastTrendView: 'Chart',
  DetailView: 'Detail',
  AnnouncementView: 'List',
  NotificationView: 'List',
  TaskTriageView: 'List',
  ReleaseTrackerView: 'List',
  KnowledgeSuggestionView: 'List',
  AuditTrailView: 'List',
  FileManagerView: 'Attachments',
  LeaderboardView: 'List',
  DataIntakeView: 'Form',
  SharedNotesView: 'List',
  MessageComposerView: 'Form',
  ProcessStepsView: 'Timeline',
  ReportView: 'Chart',
  ExceptionCenterView: 'List',
  RetryConsoleView: 'List',
  ScorecardView: 'Dashboard',
  CommandCenterView: 'Dashboard',
  ValueCalculatorView: 'Form',
  DocumentBuilderView: 'Form',
  ContactView: 'Detail',
  ApprovalChainView: 'Timeline',
  AIRiskExplanationView: 'Detail',
  // Added with the three new kinds. Every one of these occurs in the corpus and every
  // one of them was resolving to `Dashboard` — a count in a box for a View whose whole
  // subject is a measured series.
  SalesFunnelView: 'Chart',
  ConversionFunnelView: 'Chart',
  FunnelView: 'Chart',
  CohortView: 'Chart',
  WaterfallView: 'Chart',
  AnalyticsDashboardView: 'Chart',
  MetricStoryView: 'Chart',
  // Common product vocabulary that used to fall through to structuralFallback.
  // Keep these intents explicit so chat/workflow/report requests do not silently
  // become an undifferentiated dashboard or empty surface.
  ChatView: 'List',
  ConversationView: 'List',
  MessagingView: 'List',
  InboxView: 'List',
  FlowBuilderView: 'Form',
  WorkflowBuilderView: 'Form',
  ProcessBuilderView: 'Form',
  AutomationBuilderView: 'Form',
  AggregateReportView: 'Chart',
  AnalyticsReportView: 'Chart',
  AggregateDashboardView: 'Chart',
};

// A kind that states a presentation the entity cannot supply is worse than the kind it
// replaced: a card grid over an entity with no picture is a grid of empty frames, and a
// bar chart over an entity with nothing countable is an empty axis. So the archetype
// states the intent and the contract decides whether it can be met — archetype first,
// contract shape second — and an unmet intent degrades to the surface that shows the
// records rather than to nothing.
//
// This runs at scaffold time, so `view-registry.ts` records the kind that will actually
// be drawn. The components keep their own runtime fallbacks as a safety net, but the
// registry, the corpus audit and the rendered page all agree on one answer.
// Imported, not restated. This module decides *which surface* a View gets and
// `render-capabilities.mjs` describes what that surface draws; when the two kept
// separate copies of "what counts as an image", a type added to one silently routed a
// View to a component that would not render it.
const DATE_TYPES = new Set(['date', 'datetime', 'timestamp']);
const NUMERIC_TYPES = new Set([
  'number', 'integer', 'decimal', 'rating', 'duration', 'percent', 'autonumber',
  'currency', 'money', 'price', 'amount',
]);
// More distinct values than this is not a chart, it is a table with bars on it — the
// same ceiling `chart-view.tsx` buckets to.
const MAX_CHART_BUCKETS = 12;

const typeOf = field => String(field?.type ?? '').toLowerCase();

/**
 * The entities a View names, in both spellings, subject first.
 *
 * A View states its subject twice over and never in the same word. `industry/
 * final-app-definition.json` -- what `derive` writes, what all 416 packs carry, and the
 * file `smoke`, `capability-coverage` and `corpus-audit` all read -- says `entity`,
 * singular; `forge derive --help`'s View shape does not document `entities` at all, so a
 * payload written from the documentation never has it. `scaffold` fills the array in on
 * the way to `client/src/contract.ts`, which is why the *renderer* always sees one.
 *
 * Reading only the array is therefore the render/audit split `canonicalKindFor` below
 * already documents, one key further down: `subjectOf` answered `null` for every authored
 * View, `supportsKind` read that as "the entity cannot supply this", and Chart, Gallery
 * and Attachments degraded to `Dashboard` on contracts whose `view-registry.ts` -- the
 * table that actually decides the component -- said Gallery and Chart. Measured on two
 * unrelated evaluation products: one had `photo-admin`, `memorial-gallery` and
 * `tribute-report` all reported as `Dashboard`, the other `receipts` and
 * `spend-by-category`. The costs were `verify`'s `capabilities.undrawable` advising that
 * verbs be moved off pages that draw them perfectly well, and every `component` in a
 * `smoke` report naming the wrong surface.
 */
export function viewEntities(view) {
  return [...new Set([
    view?.entity,
    ...(Array.isArray(view?.entities) ? view.entities : []),
  ].filter(Boolean))];
}

/**
 * The contract's own body, in either of the two shapes that reach this module.
 *
 * `render-app.mjs` and `corpus-audit.mjs` pass the compiled `client/src/contract.ts`,
 * which is flat: `{views, entities, stateMachines}`. `smoke.mjs`, `capability-coverage.mjs`
 * and `surface-kind.mjs` pass `industry/final-app-definition.json`, which wraps all three
 * in `app`. Reading only the flat one is the other half of the split `viewEntities`
 * documents: with `entities` a level down, `subjectOf` found no subject on any authored
 * contract even once the View's own key was read right, so `supportsKind` still answered
 * false and Chart/Gallery/Attachments still degraded.
 *
 * Measured over the eight delivered evaluation products, against each one's own
 * `view-registry.ts` — the table the renderer actually dispatches on: 11 of 131 Views had
 * an audit kind that disagreed with the drawn one, all of them Chart, Gallery or
 * Attachments, and all 11 agree once both keys are read.
 */
function appOf(contract) {
  return contract?.app && typeof contract.app === 'object' ? contract.app : contract;
}

function subjectOf(view, contract) {
  const [name] = viewEntities(view);
  if (!name) return null;
  return (appOf(contract)?.entities ?? []).find(entity => entity.name === name) ?? null;
}

export function supportsKind(kind, view, contract) {
  if (kind !== 'Chart' && kind !== 'Gallery' && kind !== 'Attachments') return true;
  // No contract to ask means this is being resolved without one — keep the intent
  // rather than degrade on missing information.
  if (!contract) return true;
  const subject = subjectOf(view, contract);
  if (!subject) return false;
  const fields = subject.fields ?? [];
  if (kind === 'Gallery') return fields.some(field => IMAGE_TYPES.has(typeOf(field)));
  // `ATTACHMENT_TYPES`, not `FILE_TYPES`: the View already said it manages files, so a
  // field holding a locator is the file it manages. See render-capabilities.mjs.
  if (kind === 'Attachments') return fields.some(field => ATTACHMENT_TYPES.has(typeOf(field)));
  // Chart needs something to group by: a lifecycle, a small closed option set, or a
  // date. A measure is optional — counting records is always meaningful.
  //
  // Unless the View says what to group by. A `charts` block naming an `xField` the subject
  // actually declares *is* something to group by, whatever that column's type is, and this
  // precondition exists to refuse a chart with no dimension rather than to refuse a
  // dimension it did not think of.
  //
  // Found by running the pipeline rather than by reading it: a payload declaring
  // `{type: "Chart", charts: [{xField: "month", yField: "totalPerCapita"}]}` over an entity
  // whose 月份 column is honestly `text` — no lifecycle, no options, no date — scaffolded as
  // `List`. Silently, because `degrade()` is the same path a genuinely unsupported kind
  // takes. The declared trend the request asked for by name came out as a table.
  const declaredDimension = Array.isArray(view?.charts) ? view.charts[0]?.xField : null;
  if (typeof declaredDimension === 'string' && declaredDimension
    && fields.some(field => field.name === declaredDimension)) return true;
  const machine = (appOf(contract).stateMachines ?? []).find(
    candidate => candidate.entity === subject.name
      && (!view.stateField || candidate.field === view.stateField),
  );
  if (machine && (machine.states ?? []).length > 0) return true;
  if (fields.some(field => (field.options?.length ?? 0) > 1
    && (field.options?.length ?? 0) <= MAX_CHART_BUCKETS)) return true;
  return fields.some(field => DATE_TYPES.has(typeOf(field)));
}

// Where an unmet intent lands. `Dashboard` when the View has no subject entity at all —
// there is nothing for a records surface to list — and the records surface otherwise.
function degrade(view) {
  return viewEntities(view).length > 0 ? 'List' : 'Dashboard';
}

// Anything the curated table above does not name — the long tail — resolves through
// this instead of failing. Order matters: form-shaped (create/update, no columns) is
// checked before list-shaped, and a lifecycle stateField with no tabular columns reads
// as a single-record Detail rather than a List.
export function structuralFallback(view) {
  const columns = Array.isArray(view?.columns) ? view.columns : [];
  const actions = Array.isArray(view?.actions) ? view.actions : [];
  const hasColumns = columns.length > 0;
  const isMutatingOnly = actions.length > 0
    && actions.every(a => a === 'create' || a === 'update')
    && !hasColumns;
  if (isMutatingOnly) return 'Form';
  if (view?.stateField && !hasColumns) return 'Detail';
  if (hasColumns) return 'List';
  return 'Dashboard';
}

// The one function the runtime (render-app.mjs) actually calls. `view` is a flat View
// from the already-scaffolded `industry/final-app-definition.json` / `contract.ts`
// shape: {id, path, title, archetype, columns, entities, actions, stateField, regions}.
//
// `contract` is optional and is what lets the three shape-dependent kinds check their own
// precondition. Called without one — as the precompute coverage scan does, which has raw
// pack views and no compiled contract — every intent is kept, which is the right answer
// for a report about what the packs *ask for*.
export function canonicalKindFor(view, contract) {
  // Two shapes reach this function and they spell the same fact differently. A compiled
  // `client/src/contract.ts` View carries `archetype`; an `industry/final-app-definition.json`
  // View -- and every one of the 416 shipped packs, and every `derive` payload -- carries
  // `type`. Reading only `archetype` meant `capability-coverage.mjs`, the one caller that
  // passes app-definition Views, resolved *every* View through `structuralFallback` and
  // never saw a declared archetype at all.
  //
  // It does not fail loudly, which is why it survived: the fallback always answers with a
  // real kind. Measured against a delivered contract, a `KanbanBoard` with
  // `actions: ["update"]` and no columns came back `Form` (mutating-only, no columns), and
  // an `EntityDetail` with the same actions came back `Form` too -- so `verify` reported
  // `undrawable: update` on a board page that draws update perfectly well, and advised
  // moving the verb off it. A `Gallery` comes back `List` by the same route. The render
  // step disagreed with the audit about the same product because they read different keys.
  const raw = view?.archetype ?? view?.type;
  // A canonical kind named directly is an intent, not an unknown. `TYPE_MAP` grew from
  // the corpus scan, so it holds the raw pack spellings (`GalleryView`, `CatalogView`,
  // `ChartView`) and, for the original seven kinds, the bare name too --
  // `Dashboard: 'Dashboard'`, `Timeline: 'Timeline'`. `Chart`, `Gallery` and
  // `Attachments` were added later and never got that row, so an author (or a derive
  // payload) writing `archetype: "Gallery"` fell through to `structuralFallback`, which
  // sees columns and answers `List`. A catalogue asking for the picture grid by its
  // own canonical name got the table it was added to replace, and silently: the
  // degradation path is the same one a genuinely unsupported kind takes, so nothing
  // reported it. Checked against the canonical list rather than by adding three rows to
  // `TYPE_MAP`, so the eleventh kind cannot reintroduce this.
  const intended = raw && Object.prototype.hasOwnProperty.call(TYPE_MAP, raw)
    ? TYPE_MAP[raw]
    : canonicalKindNamed(raw) ?? structuralFallback(view);
  return supportsKind(intended, view, contract) ? intended : degrade(view);
}

export function isCanonicalKind(value) {
  return CANONICAL_KINDS.includes(value);
}

/**
 * 一个规范种类被直接点名的两种写法：`Attachments` 和 `AttachmentsView`。
 *
 * 上面那段注释已经把「裸名字」这一半修好了。剩下的一半是 `<Kind>View`：`TYPE_MAP` 是按语料
 * 频率整理出来的，于是 11 个种类里有 6 个碰巧收了这一行（`DetailView`、`CalendarView`、
 * `TimelineView`、`ChartView`、`GalleryView`、`MapView`，每一个都映到它自己的种类），另外 5 个
 * ——`ListView`、`FormView`、`BoardView`、`DashboardView`、`AttachmentsView`——没有人在语料里
 * 写过，所以没收。这条不对称本身就是缺陷：作者读的是 `CANONICAL_KINDS`，写 `GalleryView` 能中，
 * 写 `AttachmentsView` 就静默落到 `structuralFallback`，而它看见 columns 就回答 `List`。
 *
 * 实测代价（complex-saas-03 MPU OS，2026-09-06）：`documents` 视图声明 `AttachmentsView`、
 * `Document` 实体有一列 `file`，`view-registry.ts` 里却是 `"documents": "List"`。文件库变成普通
 * 表格，读侧没有下载单元格 —— 上传得进去，取不回来，而静态门全绿。
 *
 * 按规则判而不是再往表里加 5 行，理由和上面那段一样：第十二个种类不能把这条重新引入。
 */
export function canonicalKindNamed(value) {
  if (isCanonicalKind(value)) return value;
  const text = typeof value === 'string' ? value : '';
  const stem = text.endsWith('View') ? text.slice(0, -'View'.length) : '';
  return isCanonicalKind(stem) ? stem : null;
}

/**
 * 这个视图的意图被降级了吗,以及降成了什么。
 *
 * `canonicalKindFor` 的最后一步是 `supportsKind(...) ? intended : degrade(view)`,而
 * `degrade` 是「有实体就 List,否则 Dashboard」—— **完全静默**。一个作者写下的
 * `WizardView` / `CheckoutView` 会无声地变成一张表;`FunnelView` 在 `TYPE_MAP` 里更是
 * 直接指向 `Chart`。产品少了一个形态,而没有任何产物记下这件事发生过。
 *
 * 这个函数不改变任何渲染行为,它只是把已经发生的降级说出来 —— 与 `derive` 侧的
 * `NOCODE_STRUCTURAL_VIEW_GAP` 是同一条纪律的两端:那一道问「请求要的形态在不在」,
 * 这一道问「作者写下的形态被换掉了没有」。
 *
 * 返回 `null` 表示没有降级(包括「作者没写 archetype」这种没有意图可言的情形)。
 *
 * @returns {{view: string, intended: string, actual: string, declared: string}|null}
 */
export function kindDegradation(view, contract) {
  const raw = view?.archetype ?? view?.type;
  if (!raw) return null;
  const intended = Object.prototype.hasOwnProperty.call(TYPE_MAP, raw)
    ? TYPE_MAP[raw]
    : canonicalKindNamed(raw);
  // 作者写了一个这张表不认识的名字。它走 `structuralFallback`,而那不是降级 ——
  // 那是「没有意图可读」。真正的降级是:意图读出来了,然后被换掉。
  if (intended === null) {
    return {
      view: String(view?.id ?? ''), intended: null, actual: structuralFallback(view), declared: String(raw),
    };
  }
  const actual = supportsKind(intended, view, contract) ? intended : degrade(view);
  if (actual === intended) return null;
  return { view: String(view?.id ?? ''), intended, actual, declared: String(raw) };
}

/** 一份 payload / 契约里所有被降级的视图。 */
export function kindDegradations(views, contract) {
  return (Array.isArray(views) ? views : [])
    .map(view => kindDegradation(view, contract))
    .filter(Boolean);
}
