# The authoring contract

Read `forge/brief.json`'s `authoringContract` section first. This file is the
long form of it, for when a gate names something and the short form was not enough.

## Yours completely

Composition, layout, hierarchy, responsive behaviour, copy, tone, colour, density,
radius, and the identity of every surface. The routing shell too: `App.tsx` is a
starting point, not a frozen surface. Which primitive carries a meaning, and where
native JSX carries it better.

Information architecture is yours too. `knowledge.referenceViews` is what the
industry pack declared — 22 views for an agriculture inspection product, 21 for a
clinic. That is a reading of the industry, not a page count. Merge them, split
them, drop the ones this product does not need.

Nothing has to be used. The 53 modules under `@/components/ui` are primitives — a
table, a badge, a dialog — not surfaces: there is no kanban board, approval queue or
scheduler to reach for. Compose them with native JSX into whatever the product
needs. A page that reaches for none of them is a legitimate answer.

## The pack is a floor, not a ceiling

The industry knowledge is a supplement to the request, never a limit on it. When the
product needs an entity, a field or a View the pack does not carry:

```bash
forge extend ./app --stdin <<'EOF'
{"entities":[{"name":"TreatmentReview","label":"处置复核","primaryField":"summary",
  "fields":[{"name":"summary","label":"复核结论","type":"text","required":true},
            {"name":"plan","label":"关联计划","type":"relation","relationEntity":"TreatmentPlan"},
            {"name":"status","label":"复核状态","type":"status",
             "options":[{"value":"待复核"},{"value":"通过"}],
             "transitions":[{"from":"待复核","to":"通过","label":"复核通过"}]}]}],
 "views":[{"id":"treatment-review","type":"EntityList","title":"处置复核",
           "entity":"TreatmentReview","actions":["create","update"]}],
 "navigation":[{"label":"处置复核","view":"treatment-review"}]}
EOF
```

`entities`, `views`, `navigation` and `roles` are all optional; entity shape is what
the brief prints. What it does:

- merges into `industry/final-app-definition.json`, recompiles
  `server/manus-domain/plan.ts` and rewrites `client/src/contract.ts`
- adds the relationship rows for every relation field, so the entity is not an island
- **grants the new entity to every role with an explicit entity map**, inheriting
  from the relation parent where there is one and falling back to read-only. A role
  with an explicit map denies anything unlisted, so an entity added without grants
  compiles, routes, renders an empty list, and says nothing about why. The grants it
  applied are named in the result.
- writes a page stub per new View and **reports the routes rather than editing
  `App.tsx`** — the shell is yours by then and regenerating it would discard it
- refuses to redefine or remove anything already declared, and reports every
  validation problem at once instead of one per round trip

Records live in one entity-generic table, so adding an entity migrates nothing.

The `contract` gate reads additions and losses differently: **anything lost fails,
anything added passes.** That asymmetry is the whole point — losing a declared state
makes the product a different, wrong one; adding what the user asked for is the pack
doing its job as a floor. Do not hand-edit the contract file: the gate cannot tell
your edit from a mistake, and `extend` validates what you meant.

## Not yours: business truth

The entities, their fields, the state machines and their transitions, the actions,
and the roles with their entity permissions.

`brief.knowledge.perEntity.<Entity>.stateMachines` distinguishes two things that
look alike. A machine with `lifecycle: true` has transitions — `Planned → In field
→ Observation logged → Completed`, with `Cancelled` reachable from three of them —
and those transitions are the application. A machine with `lifecycle: false` is a
classification (a log level, a category) and only needs to be shown.

Render either one however you like. Do not silently drop a transition, invent a
state that is not declared, or turn a status field into free text.

### A transition that claims a result must produce it

Moving the status column is not the result. An edge named **Check out**, **Receive
into stock**, **Settle**, **Refund** or **Issue** claims something happened to
*other* data, and the runtime has two declarations for it. Neither was documented
here before, and the cost was measured: across 417 factory packs **not one** of
3978 transitions declared either, and two evaluations lost their whole score to
exactly this — a checkout that moved `Order.status` while Payment stayed
"confirming", Commission stayed "unconfirmed" and tax, service fee and total
stayed empty; a completed stock transfer that left all 12 inventory movements and
every balance untouched.

**Same record** — `sideEffects` on the transition, stamped by the server:

```json
{"from":["Open"],"to":"Checked out","label":"Check out",
 "sideEffects":{"closedAt":"{{ $now }}","closedBy":"$user.id"}}
```

**Other records** — a `record_transitioned` workflow. Its `create_record` and
`update_record` steps run **in the same transaction** as the state change: if a
step fails, the transition and its audit entry roll back together, so there is no
half-settled order. `field` defaults to the entity's state field; `from` and `to`
are optional and accept a value or an array.

```json
{"trigger":{"type":"record_transitioned","entity":"Order","to":"Checked out"},
 "steps":[{"type":"update_record","entity":"Payment","via":"order",
           "values":{"status":"Confirmed","paidAt":"{{ $now }}"}}]}
```

`via` names the relation field linking the two records, and **which side it lives on
decides the direction** — the runtime does not want that declared twice. `via` on the
target pointing back at the trigger writes every row hanging off this record (an
order's payments); `via` on the trigger pointing at the target writes the one row it
points to (a supplier's balance). Omit `entity` to write the trigger's own row. Writes
go through the acting operator's permissions, not a system account, so a step the role
may not perform refuses and rolls the whole transition back. Fan-out is capped at 100.

Reach for these whenever the edge's own name promises a payment, a stock move, a
posting, a refund, an issuance or an archive. An edge that only reclassifies —
Start, Pause, Resume, Reject, Send back — correctly declares nothing.

**A ceiling column is not a ceiling.** A numeric field named `storeLimit`,
`employeeLimit`, `creditLimit`, `annualQuota`, `headcountCap` promises to refuse
something, and declaring the column refuses nothing. One delivery carried
`Merchant.storeLimit = 10`; the 8th through 11th store each returned `200`, and the
readback showed 11. Judged D0, and D0 multiplies the score. Declare the aggregate that
reads the column — it runs inside the write's transaction, so a refusal stores nothing:

```json
{"kind":"rule",
 "definition":{"type":"validation","entity":"Store",
   "effect":{"total":{"via":"merchant","aggregate":"count"},
             "refuse":"> parent.storeLimit",
             "message":"This merchant has reached its store limit."}}}
```

`effect` sits **inside** `definition` and `kind` is `"rule"`; the reader skips anything
shaped otherwise, so a rule written one level out is silently no rule at all. Name
`field` with `aggregate: "sum"` to bound a total instead of a row count
(`OrderLine.amount` against `parent.creditLimit`); `count` needs no `field`. `via` is
the child's relation field pointing at the parent; `refuse` compares against a column on
that parent — or a bare number — with `>`, `>=`, `<` or `<=`. Two shapes are *not* this:
a bound on one row's own value (`Berth.maxLoa` limits one vessel, not the fleet) is a
plain validation on the child, and a sales `quota` is a target meant to be exceeded —
refusing past it inverts the feature. Pick deliberately, but do not leave the column
unread.

`rules` carries three kinds under one key because they drive the same authoring
decision — what the surface must refuse:

- `approval` — who may approve, how many approvals, which state it lands in
- `assignment` — what gets set on create
- `sharing` — the tenant or owner scope that decides which records a persona sees

A role switch that changes only the label fails. It must recompute authorized
navigation, the visible records, and the available actions.

## Not yours: observable markers

The browser pass reads the DOM, not your source. These are its API.

| Marker | Where | What breaks without it |
|---|---|---|
| `data-view-id` | the node rendering each View | the View is invisible to QA — indistinguishable from missing |
| `data-view-target` | every navigation destination | destination checks fail |
| `data-business-action` | every visible business command | the command cannot be traced to its action |
| `data-role-switcher`, `data-role-option`, `data-active-role`, `data-selected-role` | the persona control | role projection cannot be verified |
| `data-field-name` + `data-field-value` | a declared field and its value | the field reads as declared but never rendered |

`ViewRoot`, `ViewLink`, `ActionButton`, `FieldPair`, `RoleSwitcher` and `ViewNav`
from `@/business` attach these; the `viewProps` / `viewTargetProps` / `actionProps`
/ `fieldProps` helpers spread onto your own markup instead. A field counts as
*bound* only when a visible value sits with its label — `dt`→`dd`, `th`→a cell in
that column, `[data-field-name]`→a nested `[data-field-value]`. Restating the value
as text in a `div` satisfies neither half.

Navigation pushes a distinct pathname per View. `setLocation('/' + viewId)`, not
`href="#viewId"` — an in-page anchor never changes `location.pathname`, and every
destination check reads exactly that.

## Not yours: the column and form projections

Three of the browser pass's categories are decided by the contract and the page file,
and `forge verify`'s `projection` gate reports them before a browser opens. Each is
`forge explain`-able by the message it prints.

**An `EntityList` renders exactly the columns its View declares.** They are in
`@/contract` under the View, as `columns`. There is no column *limit* and no
discretion: the pass fails a column it did not expect — `has unexpected visible
fields:月份,在职人数,...` — as loudly as one that is missing, and `序号` / `操作` /
`选择` and their English equivalents are the only headings it treats as chrome. To
foreground fewer, add an entry to `industry/surface-projection.json` with its own
reason; it may narrow the declared set and may not invent a field.

**A mutation form projects every field the entity declares that the server does not
own** — everything except `autonumber`, `createdTime`, `updatedTime`, `createdBy`,
`updatedBy`, `formula`, a field marked `readOnly`, and one an `EntityForm` View
supplies through `initialValues`. A field the form omits cannot be filled, so the
submit is incomplete and the command reports as unverified on a page that looked
finished: `missing update fields:month,beverageTotal,...`.

**A `create` action needs an entry point the pass can click** — a
`data-business-action="create"` control, a create-mode `EntityForm`, or a button whose
text reads as one. Otherwise, `missing create entry`.

**Both mutation paths are click-then-look.** The pass finds the entry control, clicks
it, and waits up to two seconds for a visible
`[data-view="EntityForm"][data-mode="create"]` / `[data-mode="update"]` holding a
visible input and a visible submit. Update entries are found as `[data-action="select"]`,
`[data-business-action="update"] button` or a `[data-update-entry-picker="true"] select`
— `recordEntryProps(recordId)` on the row's wrapper attaches the first.

What fails: an entry control that opens nothing (`missing create form` / `missing
update form`), a form still hidden after two seconds, and a form whose submit or first
input is not visible.

**On a View that lists records, the create form opens over the page.** Not under the
table, not between the header and the rows — a `Dialog`, a `Sheet` or a `Drawer`, all
three already in `components/ui`, and all three giving their content `role="dialog"`,
which is what the check reads. Keep `data-view="EntityForm"` and `data-mode="create"`
on the form inside the overlay and keep the entry control opening it; the click-then-look
probe is unchanged, so nothing about passing gets harder.

Two checks enforce it and they catch different halves. `page-projection` reads the page
source before the browser opens: a list View whose file renders a create- or update-mode
form and holds no overlay component at all is `create form not in an overlay` /
`update form not in an overlay`. The browser pass clicks the entry, and if the form that
appears has no `role="dialog"` ancestor while the View is showing records, that is
`create-form-not-in-an-overlay` / `update-form-not-in-an-overlay`.

Both halves, because for a long time only create was read — and the update half is the
worse one. `编辑` on the first row opening a form below the last row is a click that
reads as doing nothing, with the record being edited off the screen the fields are being
typed into. An editor *in* the row — fields replacing that one row's cells — is the other
correct answer and trips neither check.

The reason is not a check. It is the same report arriving over and over, in these words:
新建要弹出组件，非得给我塞到当前页面里. Left to taste, the cheapest thing to write is
`{showForm && <EntityForm mode="create"/>}` under the table, so that is what keeps
shipping — eight blank fields wedged between the header and the records the reader came
for. A page whose only job is creating one record has no list to cover and keeps its
form on the route.

An update form has the same problem and one more option: an overlay, or an editor in
the row itself. What it may not be is a second form stacked under the table. A delivered
contract-management page put its edit form and its create form in one column below the
records, so changing one meant scrolling past both.

**A create form pinned open above the list it writes into fails too**
(`create-form-pinned-over-its-own-list`). A View that renders records and *also* opens
with a blank create form is a reading surface that opens as data entry. This is the
counterweight to `missing create entry`, and it exists because that check was strictly
easier to pass by deleting the dialog than by fixing it: a run that met a flaky mobile
probe three rounds running answered it by pinning the form open on six pages, and every
gate agreed.

## Format by the declared type, never by the column name

`entityFields(entity)` carries a `type` for every field. That is the authority for how
its value renders. `formatFieldValue(value, { type })` and `recordValueFormatter(fields)`
from `@/components/structures` do it for you.

A delivered ledger rendered 发生日期 as `¥NaN` on every row, real records included,
because the page decided which columns were money by matching the column *name*:

```ts
if (/amount|budget|expense|price|subtotal|total/i.test(column)) return formatCurrency(value)
```

`expenseDate` contains `expense`. Thirteen static gates and a two-viewport browser pass
all agreed the page was correct. `renders-a-non-value` now fails on `NaN`,
`Invalid Date`, `[object Object]` and a bare `undefined` in any visible cell, tile or
field value — but the rule is the fix, not the check: a name-matching heuristic is a
second and worse source of truth for something the contract never left in doubt.

**A value that will not parse renders as itself.** A formatter that returns `¥NaN` for
an unparseable input has turned a data problem into a rendering lie.

A measured run shipped all three defects on all twelve of its pages and learned of them
49 minutes in, from a 60-second browser pass over an app that had already typechecked
and built. Fixing them cost the last 30 minutes of the run, and it had not converged.

## Not yours: the preview server

`forge verify` starts the app itself, reads back the URL the server actually bound, and
reports it as `preview.url` — with `shiftedFromRequestedPort` naming the port it asked
for when that one was taken. Open the URL it reports.

Do not start a second server. A recorded run put `PORT=4310 pnpm dev` beside a preview
already listening on 4312 and spent seven minutes and fifteen tool calls on `lsof`,
`ps`, tab reloads and `browser_eval` against a port nothing was bound to. The app also
pins a pnpm version corepack will not switch to, so a dev server started by hand is the
wrong pnpm as well as the wrong port.

## Not yours: the result rule

Every visible business command must produce an observable business result — a
persistent write, a query, a navigation, a disclosure, or a download — bound to its
declared action. A label, an active state, a toast, or a test string is not a
result.

## Not yours: language

`domain.generationLocale` records the language, currency, and time zone resolved
from the user's prompt. The knowledge base is largely Chinese; the product speaks
the prompt's language. Copy that arrives Chinese inside an English product is a
defect, including navigation group headings and empty-state text.

## When the pack is wrong, and what to do

Two failures, one answer. The resolver reports `generic-fallback` when nothing matched
— caught by `weakMatch`, and always was. It reports `confidence: high` when a pack
matched *confidently and wrongly*, which is the one the coverage measurement below
exists for.

Either way: **wrong industry** — `forge derive <root> --stdin`, with the entities,
their fields and their state machines taken from the request. It writes the pack and
briefs from it in one step; no schema to mirror. Do it *before* `scaffold`, while
nothing has been built from the wrong domain. **Right industry, missing pieces** —
scaffold, then `forge extend`. **False alarm** (the prompt names its domain in words
no pack uses) — proceed.

Copying another pack's business content is how a product ends up describing an
industry nobody asked for.

## Does the pack cover the request?

`forge reconcile` and `brief`'s `coverage` field measure one thing: how many of the
prompt's own business nouns the resolved domain accounts for. Confidence does not
measure that, and confidence is what a wrong match reports.

Measured on six prompts, pack against prompt:

| prompt | pack | covered | uncovered |
|---|---|---|---|
| 健身房私教课程排期和会员卡管理 | `toc/toc-fitness` (1 entity) | **0** | 课程 排期 会员 |
| 殡葬用品电商仓储与配送 | `tob/retail-product-catalog` | **0** | 仓储 配送 |
| 血液透析中心排班和耗材管理 | `toc/professional-landing` | **0** | 血液 中心 排班 |
| 光伏电站运维工单和发电量报表 | `tob/solar-farm-operations` | 13 | 站运 报表 |
| 农业巡检…田块…病虫害观察…处置计划 | `tob/agriculture-inspection` | 25 | 审批 |
| 数字纪念馆…逝者…照片…记忆…蜡烛 | `toc/digital-memorial-portal` | 12 | 数字 搜索 上传 |

The first three matched a pack that describes a different product. Two of them report
`confidence: high` and no warning. The separation is not marginal — 0% against 80%+ —
so the threshold sits at half, with the whole gap as margin.

The nouns come from the prompt's two- and three-character runs, filtered against a
dictionary built from the corpus itself: the entity labels, field labels, view titles
and role labels of all 416 packs, ~16.7k terms. Without that filter an 80-character
prompt yields ~108 grams of which ~92 are fragments (做一, 个数, 字纪, 馆网), and a
candidate list that is 90% noise is one nobody reads.

## The six structures

`@/components/structures`. The bar for a file here is that an author composing from
`@/components/ui` plus JSX would get it *wrong*, not merely spend longer.

| | why it is a file rather than advice |
|---|---|
| `KanbanBoard` | native drag-and-drop has three silent failures: `dragover` must call `preventDefault()` or `drop` never fires, the payload must travel through `dataTransfer` rather than a closure, and `dragleave` fires when the pointer crosses a *child* boundary so the drop target needs its own enter/leave counter |
| `GanttChart` | bars positioned by date and clamped to the window; a single-day task in a single-day range divides by zero, and one task reaching outside the window rescales every other bar to invisibility |
| `ScheduleCalendar` | a month starts on an arbitrary weekday and needs leading and trailing days to square off; bucketing must key on local Y-M-D, because `toISOString()` shifts a 09:00 record in UTC+8 onto the previous day |
| `EntityForm` | inputs dispatched by field type — a closed option set renders its own options and only those, a boolean is a checkbox, a relation needs the other entity's records — plus the `data-view="EntityForm"` / `data-mode` pair and the visible `button[type="submit"]` that QA locates a form by |
| `RecordFields` | the `dt`/`dd` plus `data-field-name`/`data-field-value` pairing that makes a field count as *bound*; restating the value as text in a `div` satisfies neither half |
| `LifecycleStepper` | a lifecycle is not a line — `Cancelled` is reachable from three states and reaches none — so the declared option order is not a progress bar, and every legal transition needs a visible control |

The last three exist because the browser pass kept reporting the same three findings
against pages that looked finished: `missing create form`, `did not bind declared
field <x>`, and `state-transition:<view>:missing-control`. A rule in a document did
not stop them recurring; a component that satisfies the rule by construction does.

Two markers are easy to get wrong by hand and worth naming:

- QA finds a form as `[data-view="EntityForm"][data-mode="create"|"update"]` holding a
  visible input and a visible `button[type="submit"]`. A correct, working, visible
  form without that pair fails identically to no form at all.
- QA finds the control that opens a record as `[data-action="select"]` or as a button
  *inside* `[data-business-action="update"]`. `ActionButton` puts the attribute on the
  button itself, so wrap it — `recordEntryProps(record.id)` from `@/business` spreads
  onto the wrapper.

None of the six takes `permissions`, `state`, `fields` or `actions` as authority.
Those come from `@/business`, which reads them from the server; a component that also
had an opinion would be the second source of truth the 230 were removed to avoid.
