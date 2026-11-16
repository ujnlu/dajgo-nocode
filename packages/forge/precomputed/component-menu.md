# Forge brief

## Rules that do not change

**Yours completely.** Every page, and everything on it: composition, layout,
hierarchy, responsive behaviour, copy, tone, colour, density, and the
information architecture. The routing shell too — `App.tsx` is a working
starting point, not a frozen surface. Nothing composes a page for you.

**Not yours: business truth.** The entities, their fields, the state machines
and their transitions, the actions, and the roles with their entity
permissions. Render them any way you like; do not silently drop or invent
them. A product that shows a state field as free text and loses the
transition is not a cheaper version of the application — it is a wrong one.

**Not yours: a finished record.** A state a `terminalType` transition lands on,
and that no transition leaves, closes the record: the server refuses `update` on
it and `_canUpdate` comes back false, so no surface should draw an edit control
for one. Reads, deletes and the record's own history are unaffected. This is the
shape ERPNext calls a submitted document — an approved leave request is not a
draft with a different label — and it is computed from the transitions the
contract already declares, never from a state's name. Say so on the page: a
record whose lifecycle is over reads as one, rather than as a row whose buttons
mysteriously went missing.

**Not yours: who signs.** Whoever filed a record cannot approve it, and an
approval policy naming an `approverField` routes to the person that field holds.
Both are refused by the server and are already absent from `_transitions` and
`_actions`, so a page that draws from those two draws the right controls.

**Not yours: observable markers.** Browser QA reads these, not your source.

- `data-view-id` — on the node rendering each View. Without it the View is
  invisible to QA, which at delivery time is indistinguishable from missing.
- `data-view-target` — on every navigation destination.
- `data-business-action` — on every visible business command.
- `data-role-switcher` / `data-role-option` / `data-active-role` — on the
  persona control of a multi-role product.

`ViewRoot`, `ViewLink`, `ActionButton`, `RoleSwitcher` and `recordEntryProps`
attach these and a few more you never have to name, and the `viewProps` /
`viewTargetProps` / `actionProps` / `fieldProps` helpers spread onto your own
markup when those wrappers are the wrong shape. None of them decides a pixel.

**Not yours: field binding.** QA counts a declared field as rendered when a
visible `[data-field-name]`, `[data-column]`, `th`, `dt` or `label` carries
its name or contract label, and as *bound* only when a visible value sits
with it — `dt`→`dd`, `th`→a cell in that column, `[data-field-name]`→a nested
`[data-field-value]`. Restating the value as text in a `div` satisfies
neither. `FieldPair` and the `fieldProps` / `fieldValueProps` helpers do it by
construction; a table of `th` headers and `td` cells already does it.

**Not yours: a create and an update path.** A View that declares the `create`
or `update` action needs a real form behind its entry control, not a button that
only marks itself. QA clicks the control and waits for the form — and on a View
that lists records **the create form opens over the page**: a `Dialog`, `Sheet` or
`Drawer` from `components/ui`, never a panel inside the page that pushes the rows
down. A page whose only job is creating one record keeps its form on the route; an
update form may be an overlay or an in-row editor, but not a second form stacked
under the table: 编辑 on row one opening a form under row twenty reads as a click
that did nothing. A static gate reports both — `create/update form not in an
overlay`. A form `label` is not a marked field, so a form never
collides with the column projection above.

Routing pushes one distinct pathname per View. An in-page anchor never
changes `location.pathname` and fails every destination check.

**Not yours: looking clickable.** An element styled `cursor: pointer` that holds no
control is a promise the page cannot keep, and QA reports it as
`pointerInertControls`. A generated app shipped a 通知中心 of bordered, hover-lit
待处理提醒 cards that did nothing when clicked; every other check passed, because
the labels were nouns rather than commands. Make it a control or stop styling it as
one — and do not invent a surface that promises behaviour the product does not have.

**Not yours: the result rule.** Every visible business command must produce an
observable result — a persistent write, a query, a navigation, a disclosure,
or a download — bound to its declared action. A label, an active state, or a
toast is not a result. `forge verify` reads the handler: a command whose every
call is a toast, an alert or a console line fails the `inert` gate before a
browser opens. `Acender vela` shipped opening `Vela acesa com carinho` and
writing nothing — the mutation hooks below are what makes it a command.

**Not yours: the empty state.** Every `EntityList` renders a `data-empty-state`
region — a filter that matches nothing, a tenant with no rows, a first run before
any record exists all land there, and `forge verify` fails a list that has none.
What goes inside it is yours, and typing `暂无数据` is the answer that gets
shipped: it is the most-seen and least-designed screen in a new product. Draw it,
and name the one action that would fill it.

**Not yours: who gets to read it.** `usePermissions(entity).canRead` answers a
different question than `.canCreate`/`.canUpdate` — whether this role should see
the entity at all, not whether its mutation buttons render, and nothing checks it
for you. A delivered four-view back office (a booking queue, an audit log, a
content table, a capacity calendar) checked `canRead` in none of them and shipped
every operational record, every draft and disabled entry, to any visitor who
navigated there directly — only the create/edit buttons were ever hidden. Wrap a
View whose entity is not universally readable in `ReadGate` (`@/business`), once,
near `<ViewRoot>`, rather than trusting every render path inside it to check
permissions individually.

**Not yours: a progress indicator that lies.** A stepper, a progress bar, a "step
N of M" label — anything claiming a position in a sequence — has to be driven by
state that actually gates the sequence. A delivered application form declared
five steps and rendered a stepper where every item read `done` unconditionally,
while all five sections sat expanded in one scrolling form with no per-step
validation and no current-step state. A single-page form is a legitimate shape; a
single-page form wearing a progress indicator that always reads "complete" is
not — it tells the reader something false about where they are. Build the steps
for real (gate each on the one before it validating, track which one is current)
or drop the indicator and keep the numbered sections.

**Yours: the empty half of the page.** Not every product has photographs — 202
of the catalogue's 1,453 entities carry an `image` field and the rest carry
none — and a surface with nothing to photograph is not a surface with nothing to
draw. Inline SVG, a domain mark, labelled geometry, a typographic plate, an
illustration in an empty state, a chart at real size: the pack says which in
`imagery`, every reference image in the catalogue uses one, and a product of bare
tables is a choice you did not have to make. Each stays secondary to the content,
not a replacement for it: a process explainer whose real content was three words
shipped a full-viewport concentric mark as its entire first screen, a domain mark,
a watermark and a process diagram fused into one because none of the three named a
size. A mark earns the space its page's own content earns it, not the screen. The
one line decoration may not cross is data: it must never read as a record, a count
or a state, because a drawn number is a fabricated number.

**Where a photograph comes from.** The half above is the surface with nothing to
photograph. A record that declares an `image` field has something: fill it with an
https URL on images.unsplash.com or images.pexels.com, one per record, chosen for
what that record is. Browser QA tolerates those two hosts being unreachable, so a
sandbox without DNS costs the picture and not the release. Drawing the photograph
instead is what produces a menu of geometric plates.

A page bound to no entity — a welcome screen, a process explainer, anything the
mark above might otherwise have filled — gets the same option, not only the
geometry: the same https URL on the same two hosts, chosen for what the product
itself is rather than for a record, when a real photograph reads better there than
a drawn mark does. Neither is the default over the other — a divider, a chart or a
domain mark still wants to stay a mark, not become a photo hunting for a subject.

**A floor under type, not a ceiling.** Ordinary UI text — controls, table cells,
form labels, navigation, body copy — reads at 14px or larger. 12–13px is for
secondary metadata alone, never a component default, and nothing on the page goes
below 12px. `--business-font-body`/`-display`/`-utility` are the pack's actual
typeface; this is the size floor underneath whichever one is in play, not a font
choice. The same floor holds for inner padding: an ordinary table cell keeps roughly
12–16px of horizontal padding, a card more, so content never sits against its own
edge. `--business-space-inline`/`-stack`/`-region` are already compiled per pack —
reach for those before inventing a second, parallel spacing scale.

**The first viewport is one composition, not regions checked in isolation.** A
banner, the navigation, a hero or media block, the page background and the first
row of real content either agree — on colour, on where one surface ends and the
next begins — or the seam between two of them reads as a bug even when each one
individually looks fine. Resolve that relationship on the first key page at its
working width before reusing the same composition down the rest of the product;
finding it once and copying it is cheaper than re-deciding it per page and drifting.

**A floor under contrast too.** A visible, enabled control clears a 3.0 WCAG
contrast ratio between its foreground and its effective background — a
muted-foreground token on a light surface, or the reverse in dark mode, is the
usual way this slips. Type and this both have a report-only check behind them
(`forge explain "visual-floor"`) that finds real violations without failing
`forge verify` over them yet.

**Not yours: language.** The knowledge base is largely Chinese. The product
speaks the language of the user prompt, including navigation headings and
empty states. A half-translated page is a defect, not a partial win.

**Not yours: the other four states.** The empty state above is one of five. Every
core region also has a loading, an error, a ready and a permission-denied state,
and each says what happened, keeps the business context it had, and offers a next
step this role is allowed to take. A denial is explicit and leaks nothing about the
record it is protecting — not a blank page, not a silent redirect.

**Not yours: where authority is decided.** `app.auth`, `app.roles` and `app.rules`
are the source of truth. Read, create, update, delete, transition and export are
adjudicated together by authentication, role, record scope and business rules;
front-end visibility never substitutes for one. Validation, unique constraints,
transition guards, action permissions and relation integrity hold in the contract
or they do not hold: a flow that exists only in what the page renders is the
failure this names. Every change goes through a declared action or transition and
keeps the reason when it fails.

**Not yours: what a role sees.** A role's duties and visible scope come from the
declared permissions, and hiding a button never widens them. Verify by switching:
guest, logged-in user, and each declared role in turn — navigation visibility,
record scope, field read and write, actions and transitions all follow what was
declared, and every denial comes from a real check. A default role and an
administrator role both exist with explicit access rules, every business-rule group
is present even when it is empty, and administrative entries are role-restricted.

**Not yours: public against personal.** A public catalogue is read-only by default.
Personal, booking, order, payment, application and message records are read and
changed only after login and only within owner scope, and search, detail and export
inherit the same field- and record-level permissions. This holds with no sensitive-
field tag anywhere: an unlabelled personal record is not a public one. Demo records
exist for acceptance in isolation — never presented as production fact, and never a
reason to invent a private or transactional record for a public page.

**Not yours: what a page may not show.** No decorative metric that supports no
decision and no next step. No internal entity name, field name, identifier or UUID
in front of a user. No empty card, and no placeholder with no business next step.
And not a recoloured generic SaaS dashboard — a uniform brand bar, a large hero,
a row of KPI cards and a generic list, in place of the topology this product's own
task actually has.

**Not yours: the two viewports.** Narrow is one reading order: a queue you drill
into, with the filter, the current state and the next authorized action adjacent.
Dense tables become prioritized rows or cards, secondary actions move into an
overflow menu, and the next authorized action stays visible. Wide uses the width
for task context and related objects without diluting the primary content and
action, and without large dead space. In neither does a core field or action
require horizontal scroll to reach. Walk the same critical flow twice — real mouse
and keyboard, and real touch at 390 x 844 — checking collapse order, reachable
actions, overlays, forms, back paths and horizontal overflow. A desktop layout
zoomed out is not a mobile pass.

## What the scaffold leaves you

`forge scaffold` builds the runtime and stops. It paints nothing.

- **`@/contract`** — `CONTRACT`, the business truth above as typed data:
  entities and fields, state machines with their transitions, roles with
  their entity permissions, declared actions, and the Views with their
  `archetype` and `regions`. Those two are the industry pack's reading of the
  surface — reference, not instruction. Nothing ships under an archetype name.
- **`@/business`** — the only behaviour that is not yours to reimplement.
  `useRecords` / `useRecord` / `useCreateRecord` / `useUpdateRecord` /
  `useRemoveRecord` / `useRunAction` for data, `usePermissions`,
  `useTransitions` and `useRecordActions` for what this actor may do to this
  record, `useActor` and `RoleSwitcher` for personas, and the marker
  components above. Permissions
  and transitions come from the server on every call, so a role switch
  recomputes the visible records and the available commands rather than the
  labels.

  A detail page shows the record **and its chain**. `useRelatedRecords(entity,
  record)` gives every batch of rows that points at this one — the patient's tests
  and payments, the order's lines — and `useRecordTrail` gives the way back up for
  a breadcrumb. Both read the contract's relations, which are declared one way only,
  so the downstream direction has to be computed and no page can hand-write it forty
  times. Leaving them out is what an acceptance review reads as 「跨实体任务需自行
  寻找同名记录，缺少上下文交接」 and scores as a failed core journey: every entity is
  reachable and none of them leads anywhere.

  Print a relation column through `useRelationLabels(fields).labelOf(name, value)`,
  never `record[name]` directly. That column holds two kinds of value — a form
  writes the target's id, seeding writes its identity — so printing it raw gives a
  list where the seeded rows read as names and the ones an operator just created
  read as `initial-supplier-1`. An acceptance review filed exactly that against a
  delivered console. `rowOf` gives the whole target row when the cell links to it.

  Draw a record's commands from `useRecordActions(entity, record)`, never by
  filtering `CONTRACT.actions` on `entity` yourself. The hook drops the commands
  this record cannot be the subject of — a later approval node pressed from an
  earlier one, a state move onto the state it already holds, a command whose
  literals the row already carries — and keeps the ones this *role* may not run,
  marked `allowed: false` so you can draw them disabled. The two refusals are
  different sentences: hiding a role refusal reads as a shorter product, and
  drawing a record refusal is how a delivered console let an operator skip an
  approval step the contract declared.

  The signatures, because reading them off the modules is 850 lines of source a
  run should never have to spend context on. `record` below is the whole record
  object, not its id: the domain API is optimistic-concurrency checked and reads
  `version` off it.

  ```
  useRecords(entity, {query?, fields?}) -> {data: Record[], isLoading}   query = a declared query id
  useRecord(entity, id) -> {data, isLoading, notFound}   id = record.id, or the value of its primaryField
  useDeclaredQuery(queryId) -> {data}
  useCreateRecord(entity)   -> {create(data), isPending}
  useUpdateRecord(entity)   -> {update(record, data), isPending}
  useRemoveRecord(entity)   -> {remove(record)}
  useWriteRecordBatch()     -> {write([{entity,data}, {entity,id,data,expectedVersion}, ...])}
                               One server transaction: any refused row writes nothing at all.
                               A later row points at an earlier row's new id by using
                               `$new.<index>` as that field's WHOLE value — `{entity:"SaleItem",
                               data:{sale:"$new.0", product, qty}}` hangs off write #0.
                               This is how a header plus its operator-entered line items save in
                               one submit. Do not loop `create` for that: the loop is not a
                               transaction, and half a document is worse than a refusal.
  useRunAction(entity)      -> {run(record, actionId)}          actionId = a declared action
  useTransitionRecord(ent)  -> {transition(record, to, data?)}  to = a declared target state
  useTransitions(entity, record) -> [{from, to, label, allowed}]  the steps legal from this record's state
  useRecordActions(entity, record) -> [{id, label, allowed}]     the declared commands worth drawing on it
  useRelationLabels(fields) -> {labelOf(field, value), rowOf(field, value)}   a relation column, in words
  useRelatedRecords(entity, record) -> [{entity, entityLabel, field, records, loading}]  its downstream rows
  useRecordTrail(entity, record)    -> [{entity, entityLabel, label, row}]              its upstream, for a breadcrumb
  useOutbox(limit?)         -> {messages: [{id,adapter,title,status,attempts,lastError}], outstanding, declared}
  useOutboxRetry()          -> {retry(id)}      useOutboxSweep() -> {sweep()}
  usePermissions(entity)    -> {canRead, canCreate, canUpdate, canDelete, transitions}
  useActor()                -> {role, personas, loading, switchTo(personaId)}
  useTheme()                -> {theme, toggleTheme, switchable}
  entityFields(entity) / fieldContract(entity, field) / optionLabel(entity, field, value)
  stateMachineFor(entity, field?) / viewColumns(viewId) / viewPath(viewId)
  <ViewRoot viewId> <ViewLink to> <ActionButton action onAction> <FieldPair field label>
  <ReadGate entity fallback?> — wraps a View whose entity is not universally readable; renders `fallback`
    (or a default denial) instead of `children` when `usePermissions(entity).canRead` is false
  <RoleSwitcher className triggerClassName panelClassName optionClassName> <ViewNav className linkClassName>
  viewProps / viewTargetProps / actionProps / fieldProps / fieldValueProps  — spread onto your own markup
  recordEntryProps(recordId) — spread onto the *wrapper* of the row's edit control, never onto the button
  selectedSurfaceProps(selected) — spread onto the one `Card` that should carry a shadow; see below
  ```

  `<Card>` (`@/components/ui/card`) carries no shadow by default — border and the
  surface-vs-canvas contrast already tell it apart from the page under it. Most
  packs' own `elevation` field reserves the shadow token for one active/current
  surface among several rather than handing it to every card, so `selectedSurfaceProps`
  is how a page opts one Card into it; leaving every card unmarked is correct on a
  page with nothing to single out.

  That is the whole of it. There is no `EmptyState`, `StatusBadge`, `Metric` or
  `LoadingBlock` here and no plan to add one — an empty state, a status pill and a
  KPI are compositions, and compositions are yours. A run that assumed otherwise
  wrote three pages against invented names before its first typecheck.

  **A record read has three answers, and a detail page draws all three.** `notFound`
  is the third — the id in the URL matches no record, or the route arrived without
  one. Rendering the loading branch for those is a page that loads forever, which is
  what the reader and the browser pass both see. Draw absence as a screen of its own:
  what was looked for, and the way back.

  **Who the actor is, and why a signed-in user is not automatically a `member`.**
  Three facts decide the role every permission check reads:

  ```
  MANUS_TEST_PERSONAS=1 + x-manus-test-persona -> that persona verbatim   (browser QA, RoleSwitcher)
  a signed-in user  -> resolveActorRole(user.role, declaredRoles, defaultRole, adminRole)
  no user, no OAUTH_SERVER_URL -> authorization.localDemoRole
  ```

  `resolveActorRole` returns `user.role` when the contract declares a role by
  that name, the `access: "*"` role when it is `admin`, and `defaultRole`
  otherwise. The catch is upstream: `db.ts` reads the stored role back as
  `row.role === 'admin' ? 'admin' : 'user'`, so **every non-admin user arrives
  as `user`** — a name no contract declares — and lands on `defaultRole`. A
  signed-in persona meant to be `member` is a contract change (`defaultRole`,
  or `forge extend`), never a page edit and never a role name invented in the
  database.

- **Field `type`, and what `EntityForm` makes of it.** `fieldContract(entity,
  field)` answers per field; the mapping is fixed, and none of it is a style
  opinion:

  ```
  options[] present (any type, a state field included) -> Select of those options, labelled by optionLabels
  relationEntity present  -> Select over relationOptions[field]; without them, a disabled Input
  boolean                 -> Checkbox
  richText|longText|textarea|markdown -> Textarea rows=4
  number|integer|decimal|float|currency|money|percent|rating|duration
                          -> Input type=number, and onChange hands you a Number
  date / datetime|timestamp / time    -> Input type=date / datetime-local / time
  email / url             -> Input type=email / url
  anything else, `phone` included     -> Input type=text
  ```

  `renderField(field)` replaces any one branch and keeps the rest. Every branch
  above already carries `data-qa-field`, which is what binds the field.

- **`client/src/pages/views/<view-id>.tsx`** — one empty page per View, each
  carrying its route, its marker and its contract facts in a comment. Replace
  the body. `forge verify` fails while any placeholder is left.

- **`server/manus-domain/business-rules.ts`** — the rule the contract cannot
  state, and the one file in that directory the compiler never rewrites (every
  other one is copied out of the provider adapter on each scaffold). It ships
  empty. `repository.ts` calls eight hooks:

  ```
  beforeCreate(input, ctx) -> values?   derive or refuse; runs after the permission check
  afterCreate(record, ctx)             side effects on other records; the row is re-read after
  beforeUpdate(input, ctx) -> values?   same, with ctx.record carrying the stored row
  afterUpdate(record, ctx)             ordinary update persisted; record is new, ctx.record is old; before transitioned-record workflows
  beforeRemove(record, ctx)            authorization passed, referential check not yet run: release the dependents a rule created for this row (delete/detach the ones that never started), or throw to refuse
  afterRemove(record, ctx)             ordinary remove succeeded; record/ctx.record are the deleted row
  These two hooks are synchronous and transactional: throw to roll back the main write and same-database effects; queue external work, never start async work. Internal workflow/action/transition writes are not covered.
  afterDelete(record, ctx)             existing deletion hook, retained after afterRemove
  beforeTransition(ctx)                ctx.to is the target state; called from BOTH doors —
                                       `transition` and a command whose workflow moves the state,
                                       plus ordinary update of the primary state field
  afterTransition(record, ctx)         the move is persisted
  ```

  Refuse with `throw new DomainRepositoryError(code, message)` — the code is the
  status (`CONFLICT` for a double booking, `FORBIDDEN`, `BAD_REQUEST`). Put here
  only what no payload can say: a refusal that reads other rows, a value derived
  from a related record, a side effect on a different one. Anything the payload
  already declares — permissions, state machines, assignment, workflow steps —
  stays declared: a rule written here is invisible to `verify`.

## Components

53 base primitives, imported from `@/components/ui/<name>`.

**These are primitives, not surfaces.** Reach for one when it carries the
meaning — `table` for a dense comparison, `badge` for a status, `chart` for a
series — and write the markup yourself when none does. Neither is a defect.

### structures

8, from `@/components/structures`, for the arithmetic an
author would get wrong rather than merely find slow. Everything else is
composition, and composition is yours.

KanbanBoard  columns-by-state,drag-between-columns,per-column-count
GanttChart  time-axis,positioned-bars,clamped-to-window
ScheduleCalendar  month-grid,records-per-day,local-time-bucketing
RecordFields  declared-fields,label-value-binding,qa-bound-by-construction
EntityForm  inputs-by-field-type,closed-option-sets,relation-pickers
LifecycleStepper  state-path,off-path-terminals,transition-controls
RecordTable  table-wide,cards-narrow,no-horizontal-scroll,same-markers-both
MapView  google-maps,markers-from-records,geocoding-places-routes	@/components/Map

```
KanbanBoard      columns=[{id,label}] items=[] columnOf=(item)=>id keyOf renderItem onMove?=(key,to)=>{}
GanttChart       tasks=[{id,label,start,end}] from? to? ticks? renderLabel? onSelect?
ScheduleCalendar records=[{id,date,label}] month? weekStartsOn? renderRecord? onSelectDay?
RecordFields     fields=[{name,label,type?}] record={} renderValue? emptyValue?
EntityForm       mode="create"|"update" fields=[{name,label,type,options?,required?}] values={} onChange onSubmit? relationOptions?
LifecycleStepper states=[] current available?=[{to,label}] onTransition?=(to)=>{}
RecordTable      columns=[{field,label,render?,numeric?}] records=[] title=(r)=>node titleField? titleLabel? onSelect? actions?=(r)=>node empty?
MapView          see @/components/Map
```

Any list of records with more than two or three columns is `RecordTable`, not a
hand-written `<table>`. It is the dense comparison at `md` and up and one card per
record below it, with the same `data-record-id` / `data-field-value` markers in
both — so a field check cannot pass on desktop and fail at 390px. A hand-rolled
wide table is the finding an acceptance review keeps filing against delivered
products: 「移动端应将合同与资产宽表改为关键字段卡片或冻结操作列，减少横向滚动」.
Pass `columns` in the order the contract names them (`viewColumns(viewId)`); the
card draws every one of them as its own line. It used to keep the first three,
which a review filed in the word that matters: 「the 390px patient table
**silently** removes core name/date/doctor columns」. Order is a fact the contract
carries, priority is not, and the column a renderer guesses away is the one
people came to read.

Omit the callback (`onMove`, `onTransition`, `onSelectDay`) and the surface renders
read-only, which is the honest rendering of a board whose moves this actor may not
make. None of them takes `permissions`, `state` or `actions` — those come from
`@/business`, which reads them from the server.

They take data and render structure. None takes `permissions`, `state`,
`fields` or `actions` — those come from `@/business`, which reads them from
the server. Pass `onMove` / `onSelect` / `onSelectDay` only when this actor may
act; omitted, the surface renders read-only, which is the honest rendering of
a board whose moves they cannot make.

**Write the import, then run `forge install ./app`.** The scaffolded app ships
with only what its runtime imports; install copies each primitive the product
reaches for. `forge verify` fails on an import that resolves to nothing.

**Write it — do not go and confirm it first.** Not an icon name, not a
`recharts` export, not a hook signature from the list above. One
`forge verify ./app --static` typechecks every page in ~9s and names every
import that resolves to nothing, all of them together; a `grep` answers one
and costs a whole round-trip. A symbol you are unsure of is cheaper written
than checked. Finish the page.

### base primitives
accordion  expand-collapse,grouped-content
alert  inline-status,error-guidance
alert-dialog  destructive-confirmation,focus-management
aspect-ratio  responsive-media,stable-layout
avatar  person-identity,fallback-initials
badge  status,classification
breadcrumb  hierarchy,location-context
button  command,submit,navigation-trigger
button-group  related-actions,segmented-actions
calendar  date-selection,date-range
card  content-grouping,summary
carousel  sequential-media,gallery
chart  bar-chart,line-chart,pie-chart,data-tooltip
checkbox  boolean-input,multi-select
collapsible  expand-collapse,progressive-disclosure
command  command-palette,search-actions,keyboard-navigation
context-menu  contextual-actions,pointer-menu
dialog  modal,focus-management,form-container
drawer  mobile-panel,bottom-sheet,focus-management
dropdown-menu  overflow-actions,menu-navigation
empty  empty-state,next-action
field  field-layout,help-text,validation-message
form  validation,field-state,accessible-errors
hover-card  preview,supplemental-context
input  text-input,number-input,search-input
input-group  input-affix,compound-input
input-otp  one-time-code,segmented-code-entry
item  list-item,metadata,item-actions
kbd  keyboard-shortcut,key-hint
label  accessible-label,control-association
menubar  application-menu,keyboard-navigation
navigation-menu  site-navigation,nested-navigation
pagination  page-navigation,result-window
popover  anchored-overlay,contextual-controls
progress  completion-progress,bounded-status
radio-group  single-select,visible-options
resizable  split-pane,user-resize
scroll-area  bounded-scroll,overflow
select  single-select,controlled-options
separator  section-divider,visual-grouping
sheet  side-panel,focus-management,detail-panel
sidebar  workspace-navigation,responsive-collapse
skeleton  loading-placeholder,layout-stability
slider  range-input,continuous-value
sonner  toast,transient-feedback
spinner  indeterminate-progress,busy-state
switch  immediate-toggle,boolean-setting
table  dense-comparison,sorting,record-actions
tabs  peer-sections,local-navigation
textarea  multiline-input,long-text
toggle  pressed-state,mode-toggle
toggle-group  segmented-choice,multi-toggle
tooltip  hover-help,accessible-description

