// What each page should look like, for every page rather than for one page in four.
//
// `viewPresentation` is the only place in the whole corpus that says anything about
// an individual page. Everything else -- entities, states, actions, roles, relations
// -- is business truth, true of the product no matter how it is drawn. A delivered
// restaurant product rendered all thirty of its pages through one shared list
// component, and nothing it had been given ever said that 菜品展示 is a picture grid
// and 订单看板 is a set of status lanes.
//
// Measured over all 416 packs, `viewPresentation` is 3,394 rows, and the brief was
// reaching 987 of them -- 28%. The other 72% split into two very different halves,
// and only one of them was actually missing:
//
//   1,790 rows (53%) carry the generator's filler in the composition field --
//   `<Type> presentation aligned to its business task and data density.` -- which is
//   a sentence about nothing. They sit in 135 packs, at a median of 13 rows each,
//   and they are concentrated in exactly the views every operational pack shares:
//   Approval panel, Bulk edit, Import wizard, Global search, Record highlights,
//   AI record summary, Quick actions. The pages most likely to be drawn as one more
//   table were the pages with nothing said about them. `TYPE_COMPOSITION` below is
//   the fill: one authored sentence per view type, 88 of them, covering all 1,790.
//
//   624 rows (18%) were authored all along and the brief could not read them. The
//   rows reach a bundle pre-flattened into one string -- primaryContent, composition
//   and entryAction joined with spaces -- and the reader split that back apart on
//   `/(?<=\.)\s+/`, which does not know `。`. Every pack that writes its composition
//   in Chinese therefore parsed to fewer than three sentences and was dropped whole.
//   That was 207 of 416 packs receiving zero composition lines, every one of them
//   holding authored compositions on disk. The fix is not a better regex: the pack's
//   own `visual-recommendation.json` has `composition` as its own field, so
//   `precompute.mjs` now carries it into the bundle as its own field and nothing has
//   to be parsed back out of prose at all.
//
// What is emitted is the composition sentence keyed by the View it belongs to, and
// nothing else. The entity binding is `referenceViews` in a shape that survives
// pruning, and the entry-action sentence is the other half of the boilerplate.

// The generator's filler, matched exactly rather than fuzzily: a pack that writes
// `Print presentation aligned to its business task and data density.` said nothing,
// and a pack that writes `A paper-width column in reading order.` said something.
export const GENERATED_COMPOSITION =
  /^[\w\s]+ presentation aligned to its business task and data density\.?$/u;

// One sentence per view type, for the types whose composition the generator filled
// in. These are weaker than a pack's own line -- `Use a courtroom-by-time schedule
// with collision and Adjourned emphasis` knows something about courts that no table
// can -- but they are a shape, and the alternative on these 1,790 rows is silence.
// Written against `BusinessComponents/registry/catalog.json`, which already carries
// each type's description, `useWhen` and `avoidWhen`; what is added here is the
// composition those imply, in the same voice as the authored rows next to them.
//
// None of these types ships as a component. The menu is 7 structures and 53
// primitives, so every one of these pages is built by hand -- which is precisely why
// naming its shape is worth the ~13 lines it costs the packs that need it and the 0
// it costs the 281 packs that already say this themselves.
export const TYPE_COMPOSITION = {
  CompositeView: 'Several regions in one workspace, each keeping its own heading, records and actions rather than melting into a single list.',
  RecordHighlightsView: 'A short strip of the record\'s decisive facts, sized to be read before the detail beneath it.',
  GlobalSearchView: 'One query field over ranked cross-entity results, each row naming the entity it came from.',
  QuickActionBarView: 'A compact row of the record\'s authorized commands, attached to the record rather than floating over the page.',
  QuickActionsView: 'A small grid of authorized commands, each labelled as a command rather than as a noun.',
  AIRecordSummaryView: 'A draft summary set beside the record it summarizes, with the accept and discard controls visible rather than implied.',
  ApprovalPanelView: 'The request and its evidence side by side, approve and reject where the eye lands last, and prior decisions in a trail beneath.',
  BulkEditView: 'Before and after columns for every selected record, with the changed fields carrying the only emphasis.',
  ImportWizardView: 'Source columns mapped to declared fields in two facing columns, with unmapped rows pinned above the confirm step.',
  AgentPanel: 'A conversational side panel carrying tool progress and its retry controls; never the primary column.',
  ProcessTimelineView: 'Events on one vertical spine ordered by their own timestamps, with the current step emphasized.',
  DataQualityView: 'An issue queue that puts the current value and the suggested value on the same row.',
  LogView: 'A chronological ledger with actor, source and timestamp held clearly apart from the editable work.',
  ChartView: 'One question per chart with its axis and unit stated, and the rows behind it reachable beneath.',
  InventoryView: 'Stock rows ordered by what needs replenishing, with on-hand against threshold on every row.',
  MilestoneTrackerView: 'Milestones on a dated track, overdue ones pinned and the next one due emphasized.',
  WorkloadView: 'Assignee rows with load against capacity as a bar, over-capacity rows first.',
  DependencyMapView: 'Declared nodes and edges as a map, with the same edges listed accessibly beside it.',
  AnnouncementView: 'Published notices newest first, each carrying its own acknowledgement control.',
  ContactView: 'Structured contact rows grouped by the organisation or team they belong to.',
  ServiceConsoleView: 'A triage queue feeding one active case workspace, the queue never lost while the case is open.',
  ExceptionCenterView: 'Failures grouped by reason, each carrying its own retry target rather than one generic error banner.',
  RetryConsoleView: 'Attempt rows with their outcome and the single retry control the attempt allows.',
  LeaderboardView: 'A ranked list where rank, entry and score read across one line.',
  SharedNotesView: 'Notes as a shared notebook with author and revision visible on every entry.',
  MessageComposerView: 'A draft pane with the suggestion preview above the editable body and the send control after it.',
  FileManagerView: 'File rows carrying type, size and owner, with the upload entry above the list.',
  ForecastTrendView: 'Forecast and actual on one time axis, with the gap between them as the emphasized reading.',
  NotificationView: 'A dated inbox with unread pinned above read, each row acting on itself.',
  DocumentBuilderView: 'A section outline beside a live document preview, sections assembled in reading order.',
  PrintView: 'A paper-width column in reading order, with screen chrome absent from the printed range.',
  ApprovalChainView: 'The chain as ordered steps carrying actor and decision, with the pending step emphasized.',
  DecisionTableView: 'Inputs as columns and outcomes as rows, so the rule that fired reads across one line.',
  AIRiskExplanationView: 'An advisory panel beside the record, its reasoning visibly separate from the decision controls.',
  QRCodeView: 'The code at scannable size with its destination written beside it in text.',
  CustomerJourneyView: 'Touchpoints on one chronological stream, channel and outcome carried on each.',
  BookingGridView: 'Resources against time slots, with free slots the only cells that invite a click.',
  WizardView: 'One step on screen at a time, with completed and remaining steps visible above it.',
  SplitView: 'Two panes held side by side on wide screens, collapsing to the focused pane on narrow ones.',
  DetailView: 'A record summary at the top with its authorized actions, related content beneath it.',
  ResourceAllocationView: 'A resource-by-period matrix with allocated against target inside each cell.',
  CustomerTimelineView: 'One customer\'s events in time order, each carrying the control that opens it.',
  ActivityLogView: 'Activity newest first with actor and object on every line, and nothing editable.',
  RelatedListView: 'Related records under the relation\'s own name, each row naming both ends of it.',
  ConversionFunnelView: 'Stages as descending bands with count and drop-off read between them.',
  IncidentTimelineView: 'Incident events in time order, with severity carried on the event rather than in a legend.',
  ResolutionChecklistView: 'Required items above optional ones, each with its own completion control.',
  ServiceAppointmentView: 'Current schedule and proposed schedule on one card, so the change is readable without arithmetic.',
  CountdownView: 'The remaining time as the largest element, with the deadline it counts to named beneath.',
  BookingView: 'Available slots as the primary choice, with the confirmation summary beside them.',
  ProgressView: 'Completion against the declared target as one bar, with the remaining steps named beneath it.',
  ShiftPlannerView: 'People against days as a roster, with unfilled shifts as the emphasized cells.',
  ReportView: 'Findings first and the measures that support them beneath, as one review artifact rather than a live console.',
  TreeView: 'Parent and child levels with expand controls, and the current node\'s path always visible.',
  CommentsView: 'A thread beside the record it discusses, author and time on each entry, composer at the end.',
  TeamMembersView: 'A directory of people carrying role and contact, opening to one profile.',
  ChecklistView: 'Required items first, with completion state on the row rather than in a summary.',
  InvoiceView: 'Line items above totals as one document, with the totals aligned in a column and payment state beside them.',
  SalesFunnelView: 'Opportunities in declared stage columns, with amount visible on every card.',
  QuoteDocumentView: 'Quote lines above the total, configuration beside them, and export at the end.',
  AnalyticsDashboardView: 'A compact metric grid where each tile names its measure and its period.',
  GoalProgressView: 'Current against target for each goal, with the shortfall as the emphasized number.',
  StatsGridView: 'A small grid of KPI cards carrying measure, value and trend, and nothing else.',
  FunnelView: 'Stages as descending bands with throughput and drop-off read between them.',
  RichTextView: 'One reading column at text measure, with headings carrying the structure.',
  SocialFeedView: 'Posts newest first with their media, reactions and composer entry attached.',
  EmailView: 'Messages in time order, each with its own actions and its quoted history collapsed.',
  ProfileView: 'Identity at the top and structured field groups beneath, sensitive fields grouped rather than scattered.',
  SettingsView: 'Sections down one column, each setting\'s current value beside its control.',
  PermissionView: 'A role-by-entity matrix where the cell is the permission itself, not a link to it.',
  DispatchBoardView: 'Jobs against agents as a board, with unassigned jobs held in one visible column.',
  RoutePlannerView: 'Stops in their given order as a numbered manifest, with the map beside it rather than instead of it.',
  WorkflowConfigView: 'Transitions as a table of from-state, to-state and who may make them.',
  CohortView: 'Cohorts as rows and periods as columns, retention read across a row.',
  MeetingNotesView: 'Minutes on one side and the action items drafted from them on the other.',
  RelationshipGraphView: 'Declared nodes and edges as a graph, with the same edges listed accessibly beside it.',
  DocumentToObjectView: 'The proposed schema beside the document it came from, field by field, before anything is applied.',
  SandboxedEmbedView: 'The embed framed and named with its source stated, opening outward rather than inline.',
  ResourceScheduleWorkbenchView: 'Resources against time with capacity and conflicts drawn on the grid itself.',
  MatrixView: 'Two declared dimensions as axes, with the judgement carried in the cell.',
  ScorecardView: 'Measures against their targets one per row, with off-target rows emphasized.',
  DataIntakeView: 'A guided intake in declared field order, one group per step, submit after the last field.',
  ContractRenewalView: 'Renewal milestones on a dated track, with the authorized renewal action at the current one.',
  SignatureView: 'Signature requests as rows carrying signer and state, the request control on each.',
  AuditTrailView: 'Immutable events in time order with actor and change on every line, and nothing editable.',
  MediaPlayerView: 'The player at its true aspect ratio with chapters beside it and metadata beneath.',
  SurveyView: 'Questions in one column at reading width, one response control per question.',
  QueryControlView: 'Filter controls as a labelled toolbar directly above the results they narrow.',

  // The types the table did not have, which are the types every product is mostly made
  // of. `TYPE_COMPOSITION` was written against the business-component catalog, and the
  // core types are not in it: `EntityList` is 868 Views across the 416 packs, more than
  // any other type by a factor of two, and it had no sentence here at all. Measured,
  // 1,452 of the catalogue's 4,846 Views carry no `viewPresentation` row -- 292 of them
  // `EntityList`, 69 `EntityForm` -- so on those pages the brief said nothing and the
  // author drew the only thing prose leaves you: one more table.
  //
  // Deliberately weaker than a pack's own line, which always wins: what they carry is
  // the shape of the page and where the emphasis goes, which is what separates eight
  // pages of a product from eight renderings of a list.
  EntityList: 'Records as rows in the declared column order, with the field the next decision turns on carrying the emphasis and the entry control above them, not inside them.',
  EntityForm: 'Declared fields in one column in contract order, grouped by what the person is deciding, with the submit control after the last field.',
  EntityDetail: 'The record\'s identity and current state at the top with its authorized actions, related content grouped beneath rather than tabbed away.',
  Dashboard: 'The few measures this role acts on first, then the work waiting on them -- each tile naming its measure and opening the records behind it.',
  KanbanBoard: 'One column per declared state in transition order, each card carrying the fields the next decision needs and each column its own count.',
  PageSection: 'One idea per section at reading width, its heading carrying the structure rather than a card frame around everything.',
  CalendarView: 'A date grid as the primary surface with records placed on the days they belong to, and the current day emphasized.',
  GalleryView: 'Images at their own aspect ratio in a quiet grid, caption and actions attached to each rather than floating over it.',
  Timeline: 'Events on one vertical spine in their own time order, with the current point emphasized.',
  CatalogView: 'Items as a browsable grid with the one attribute the choice turns on visible on every card.',
  MapView: 'Placed records on a map with the same records listed beside it, selection shared between the two.',
  ComparisonView: 'Options as columns and attributes as rows, so one attribute reads across every option.',
  FeatureComparisonView: 'Options as columns and attributes as rows, so one attribute reads across every option.',
  BentoGridView: 'Tiles of deliberately unequal size, the largest carrying the one thing the page is about.',
  WorkflowView: 'The declared steps in order with their transitions named, and the current step emphasized.',
  ObjectManagerView: 'Declared objects down one side and the selected object\'s fields beside them, the selection never lost.',
  TabContainerView: 'One task per tab, each tab naming its own work rather than splitting one page in three.',
  GanttView: 'Bars on a dated track with their dependencies drawn, and the same rows listed accessibly beneath.',
  RiskRadarView: 'Risks placed by likelihood against impact, with the same risks listed beside the plot.',
  PricingView: 'Plans side by side at equal width, with the difference between them carrying the only emphasis.',
  CartView: 'Line items with their quantities above the total, the total and the checkout command last.',
  AppStudioView: 'The configuration surface beside a live preview of what it configures.',
};

// Bundles written before `precompute` carried `composition` as its own field, and the
// raw index rows the no-bundle fallback reads, both arrive as one flattened string.
// Split on both terminators -- the ASCII-only split is what dropped every Chinese
// pack -- and take the middle. A two-part row is `<primaryContent> <composition>。
// <entryAction>。` with no separator between the first two, which is exactly the
// shape that cannot be recovered from prose; it is why the field is carried instead.
function compositionFromText(text) {
  const sentences = String(text ?? '')
    .split(/(?<=[.。])\s+/u)
    .map(sentence => sentence.trim())
    .filter(Boolean);
  if (sentences.length < 3) return null;
  return {
    lead: sentences[0],
    composition: sentences.slice(1, -1).join(' '),
  };
}

// A composition that is the page's own name is a composition that says nothing:
// `逝者管理: 逝者管理` was three of the eight lines a delivered memorial back-office
// was written from, and its list pages came out as three renderings of one table under
// three names. Eight rows in the catalogue are in that shape. Treated exactly as the
// generator's filler is, because it carries exactly as much.
function saysNothing(composition, title) {
  if (!composition) return true;
  // No title to compare against is not an echo. It is asked twice per row -- once with
  // the name the page has now, once with the name the pack wrote the line beside -- and
  // on a localized product only the second one catches `Falecidos: 逝者管理`.
  if (!title) return false;
  return composition === title || title.includes(composition);
}

function titleOf(row, view, lead) {
  if (view?.title) return String(view.title).trim();
  if (lead) return lead.split(' content')[0].trim();
  return String(row.view ?? row.label ?? '').trim();
}

// `views` is the pack's own view list, which is what turns a viewId into the title a
// page is actually called and into the type the table is keyed on.
export function viewCompositions(rows, views = []) {
  const byId = new Map();
  for (const view of views) {
    const id = view?.id ?? view?.viewId;
    if (id) byId.set(String(id), view);
  }

  const order = [];
  const byComposition = new Map();
  // A title is what the line is keyed on, so a title said twice is a line the reader
  // cannot resolve. 73 packs declare both a `QuickActionBarView` and a
  // `QuickActionsView` and call them both `Quick actions`; two different sentences
  // under one page name read as a contradiction rather than as two pages. The pack's
  // own order decides which one is the page, and `referenceViews` still lists both.
  const named = new Set();
  for (const row of rows) {
    if (String(row?.section ?? '') !== 'viewPresentation') continue;
    const view = byId.get(String(row.view ?? row.label ?? ''));
    const parsed = row.composition == null ? compositionFromText(row.text) : null;
    const authored = String(row.composition ?? parsed?.composition ?? '').trim();
    const title = titleOf(row, view, parsed?.lead);
    const composition = authored
      && !GENERATED_COMPOSITION.test(authored)
      && !saysNothing(authored, title)
      && !saysNothing(authored, String(view?.sourceTitle ?? '').trim())
      ? authored
      : TYPE_COMPOSITION[view?.type ?? view?.viewType] ?? null;
    if (!title || !composition || named.has(title)) continue;
    named.add(title);
    // Three of the six rows on the measured pack are the same sentence -- every dense
    // operational list gets it. Said once with the Views it covers rather than three
    // times.
    const existing = byComposition.get(composition);
    if (existing) {
      existing.titles.push(title);
      continue;
    }
    const entry = { titles: [title], composition };
    byComposition.set(composition, entry);
    order.push(entry);
  }

  // The Views the pack wrote no `viewPresentation` row for at all, which the loop above
  // cannot reach because it iterates rows. 1,452 of the catalogue's 4,846 Views are in
  // that shape -- 30%, spread over 176 of the 416 packs -- and `TYPE_COMPOSITION`
  // already held a sentence for 965 of them: the fill was written and never ran on the
  // pages that needed it most.
  //
  // This is the half of the "only the dashboard looks designed" report that is
  // measurable. The dashboard is the one page the pack always writes a real composition
  // for, and it is also the page the pack's `visual-reference.webp` renders, so it
  // arrives with two instructions and every other page with none. Appended after the
  // authored lines rather than merged in pack order, so a pack that says nothing new
  // renders byte-identically to before: 239 of the 416 pay nothing, the median pack
  // pays 0 tokens, p90 is 411 and the worst is 852.
  for (const view of views) {
    const title = String(view?.title ?? '').trim();
    if (!title || named.has(title)) continue;
    const composition = TYPE_COMPOSITION[view?.type ?? view?.viewType] ?? null;
    if (!composition) continue;
    named.add(title);
    const existing = byComposition.get(composition);
    if (existing) {
      existing.titles.push(title);
      continue;
    }
    const entry = { titles: [title], composition };
    byComposition.set(composition, entry);
    order.push(entry);
  }

  // `、` was the obvious separator and it is the wrong one: 23 View titles in the
  // catalogue contain it -- `积分余额、消耗压力与生成队列` is one page, not three -- so a
  // merged line became unreadable exactly where the titles were most descriptive.
  // No title in the corpus contains ` | `.
  return order.map(entry => ({
    section: 'viewPresentation',
    text: `${entry.titles.join(' | ')}: ${entry.composition}`,
  }));
}

// The seven components forge actually ships, and the View types that are them.
//
// A pack names its Views in the 230-component vocabulary of `BusinessComponents`;
// forge's menu is 7 structures and 53 primitives and none of those 230. Measured over the
// 416: `pack.json`'s `recommendedComponents` holds 153 distinct names, 3 of which forge
// ships, 88 of which have a composition sentence above, and 62 of which have neither --
// `EntityList` on 294 packs, `CalendarView` on 75, `EntityDetail` on 95. The author was
// left to notice on their own that the pack's `CalendarView` and the menu's
// `ScheduleCalendar` are the same page.
//
// This is that mapping, and only where the structure really renders the type: the
// arithmetic an author would get wrong -- columns by state, a time axis, a month grid,
// label-value binding, inputs by field type, a state path -- rather than a resemblance.
// Everything not in here is composed from primitives, which is the default and is said
// once rather than per View.
export const SHIPPED_STRUCTURE = {
  KanbanBoard: ['KanbanBoard', 'TaskTriageView', 'DispatchBoardView', 'SalesFunnelView'],
  ScheduleCalendar: ['CalendarView', 'EventScheduleView', 'ShiftSchedulerView', 'ShiftPlannerView',
    'BookingGridView', 'ServiceAppointmentView'],
  GanttChart: ['GanttView', 'MilestoneTrackerView'],
  RecordFields: ['EntityDetail', 'DetailView', 'ProfileView'],
  EntityForm: ['EntityForm', 'DataIntakeView'],
  LifecycleStepper: ['WorkflowView', 'ApprovalChainView'],
  MapView: ['MapView', 'ResourceMapView', 'RoutePlannerView'],
};

const BY_TYPE = new Map(Object.entries(SHIPPED_STRUCTURE)
  .flatMap(([structure, types]) => types.map(type => [type, structure])));

// One row per structure the pack's own Views call for, naming the pages. A pack whose
// Views reach none of the seven gets nothing, which is the honest answer: every page is
// composed by hand.
export function shippedStructures(views = []) {
  const byStructure = new Map();
  for (const view of views) {
    const structure = BY_TYPE.get(String(view?.type ?? view?.viewType ?? ''));
    if (!structure) continue;
    const title = String(view.title ?? view.id ?? '').trim();
    if (!title) continue;
    const seen = byStructure.get(structure) ?? [];
    if (!seen.includes(title)) seen.push(title);
    byStructure.set(structure, seen);
  }
  return [...byStructure].map(([structure, titles]) => `${structure}: ${titles.join(' | ')}`);
}
