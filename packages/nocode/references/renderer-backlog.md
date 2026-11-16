# Shared-renderer backlog

> **Owns:** the ordered ledger of shared-renderer defects, open and DONE, each with the corpus rule that counts it and the browser evidence behind it.
> **Read when:** you are about to change a structure component, `ViewRenderer` or anything under `template-fragment/` — after `renderer-maintenance.md`.
> **Never:** never run this as a per-app stage, add a style phase, import from the 230-component library, or call an item fixed without reproducing the audit.

> **2026-09-07 更正**：§3 引用的 Board 地板 `min-h-[24rem]` 实为 `12rem`（`entity-view-adapters.tsx`
> 实测后主动降的）；§5d 标题「NOT for the grid」与正文「周一至周日 grid — DONE」矛盾，以正文为准，
> 表格/列表的时间控件是 `record-filter-controls.tsx` 的日期区间而不是月份 stepper；relation-label 段
> 「that hook never reads `isError`」已过时——`records.ts` 的 `useRelationLabelSources` 读 `isError`
> 与 `fetchStatus`。仍开着的只剩 §3 的 Detail/List 视口填充与 §6 的字段级 `readOnly`。

Track (c) from the "assemble first, style later" evaluation: the seven canonical-kind
components are shared by every generated app, so improving one is a one-time cost that
every product inherits. This is that backlog — maintenance of the renderer, **not** a
per-app pipeline stage. Assembly and interaction wiring already cost 19ms for 1 View and
23ms for 11 (measured); there is no time to save there, and any per-app style phase can
only add.

Every item below came from an audit run, not from imagination: one app exercising six
canonical kinds (List / Detail / Board / Calendar / Form / an empty List), screenshotted
and measured at 1440x900 and 390x844. Reproduce it the same way before claiming any of
these is fixed.

**That one app has since been replaced by all 416 of them.** `nocode corpus` scaffolds
every industry pack, renders it, and audits the compiled contract against the capability
table — see `references/corpus-sweep.md` for the run this backlog was last reconciled
against, and `scripts/corpus-audit.mjs --help` for how to reproduce it. Where an item
below now says DONE it says which corpus rule counted it and what a browser saw; where a
one-app finding turned out to be a corpus-wide class, the number is from the sweep.

## The distinction that drives the ordering

Of the four defects a real user reported from a screenshot, **three were business-logic
errors that merely looked like ugliness** and one was actually style:

| symptom | real cause | CSS could fix it |
|---|---|---|
| three 「内容筹备中」 sections filling the page | which entities have records | no |
| brand squeezed onto two lines | flex shrink | **yes** |
| CTA pointed at the wrong entity | which role's grants define the primary action | no |
| CTA landed on a guaranteed-empty list | which canonical kind is the right destination | no |

So this backlog leads with correctness. An item that looks cosmetic but is reachability
or data loss is not cosmetic.

---

## P0 — functional loss, not appearance

### 1. ~~A wide table silently drops its right-hand columns on mobile~~ — DONE

**Fixed.** The border/radius wrapper and the scroll container are two elements now, with
`overflow-x-auto` on the inner one, exactly as the fix direction proposed.

Browser evidence at 390x844, on the two widest tables in `tob/creator-campaign-management`:
the table scrolls inside its own container (`/payment-ledger` 7 columns, scrollWidth 700
in a 340px box; `/creator-management` 8 columns, 1119 in 340), the **page** does not
overflow (0px either way), and scrolling the container to its end brings the last column —
the actions column — fully inside it. That last check is the one that matters: the
original probe reported "no overflow" while the columns were being clipped, so a page-level
overflow number is not evidence for this item and a container-level one is.

The related P2s below are the other half of the same problem and are **not** fixed by
scrolling: `column-budget-exceeded` (106 findings across the corpus) is a table wider than
its viewport budget, and a reader should not have to scroll to see the point of the page.
Where the pack declared no projection the renderer now cuts one; where the pack declared a
12-column projection, that is the pack's decision and the audit reports it rather than
overriding it.

**And the audit had to be told.** For a full sweep after that fix, 80 findings across 29
packs still read `no declared projection, so all 21 fields become columns` — against a
component that had been cutting to six for days. `scripts/corpus-audit.mjs` modelled the
projection as "every field", so it was auditing the renderer from two versions earlier and
manufacturing the work queue's entire remainder. The projection is now one exported
function (`projectedColumns` in `render-capabilities.mjs`) that the audit calls and the
guard test pins to `defaultProjection`'s own `limit` by reading the number out of the
component. That closes the loop the capability table exists for: a rule may not describe a
renderer the components have moved past.

Browser evidence at 1440x900 and 390x844, on `tob/it-operations` — the pack with the most
of those findings after `logistics-shipping`, whose fixtures are blocked (see below):
`/asset-catalog` renders **6 of Asset's 14 declared fields** (资产名称 / 资产编号 / 分类 /
品牌 / 型号 / 状态), the table measures 1118px with **0px page overflow**, and the record
that row opens carries **all 14 declared values** — the cut loses nothing, it moves it.
`/ops-log` and `/alert-notifications` are 6 of 12 on the same numbers. At 390px the page
still does not scroll sideways and the table container does.

### 1a. The original finding

`EntityListView` wraps its table in `overflow-hidden rounded-lg border`. At 390px a
six-column table renders three columns and **clips the rest, with no way to scroll to
them** — including the entire actions column, so edit / delete / custom commands are
unreachable on a phone. The audit's own overflow probe reported "no overflow" precisely
because the content is hidden rather than overflowing, which is worth remembering: a
clipping container makes an overflow check pass by making the problem invisible.

Fix direction: the border/radius wrapper and the scroll container have to be different
elements — `overflow-x-auto` on the inner one. Prior art in the repo: `static-product-ui`
requires wide content to "scroll inside its own overflow-x: auto container". A card
layout below `sm:` is the other legitimate answer and is a bigger change.

Verify: at 390px, every declared column and every action button must be reachable.

### 2. ~~`EntityDetailView` shows no lifecycle when the View does not declare `stateField`~~ — DONE, and it was never only Detail

**Fixed, and the fix moved twice.** Detail now asks the contract (`lifecycleOf(entity,
view.stateField)`) instead of trusting a per-View field that is usually empty. But the
corpus then showed the item had named the smallest instance of its own defect: the
stepper only existed on Detail at all, so **every** entity routed to a table, a schedule
or a gantt and never to a detail page had a lifecycle that nothing in the shipped product
could drive. Measured across 416 packs: 498 `lifecycle-unreachable` findings, the single
largest rule in the sweep.

It is now one component — `template-fragment/structures/record-detail-dialog.tsx` — used
by the table row, the calendar entry, the gantt bar and the dashboard card alike, carrying
the stepper, the entity's declared commands and one `canUpdate` check between them. Both
schedule primitives had offered the hook since they were written
(`ScheduleCalendar.renderRecord/onSelectDay`, `GanttChart.onSelect`); the adapters passed
neither.

Browser evidence (`tob/bank-branch-operations`, two calendar surfaces): every entry opens
a distinct record, the stepper shows where each stands (Booked / Checked in / Served / No
show), a non-terminal record offers exactly its available transitions, and driving one
writes — `initial-customerappointment-2: Checked in -> Served`, read back from the server.
A terminal record correctly offers none.

**And then it moved a third time, because 74 findings were still left.** They were one
pack idiom: a `CompositeView` named for a single entity — `production-order-board` in
`tob/apparel-garment-production` — which names no entities of its own, therefore resolves
to `Dashboard`, and is that entity's *only* surface. `ProductionOrder` there has a derived
five-state machine with six transitions, and all three Views that carry it are Dashboards:
six EntityLists in the same app, none of them over the production order. A dashboard card's
preview row already drew the record; it now opens it, in the same dialog.

This one is split by audience, and that is the point of `AUDIENCE_CAPABILITIES`. A ToC
Dashboard renders `ToCLandingView`, which deliberately does **not** gain it: a stepper on
a landing page publishes 待审核/已转化 to the public and hands the visitor the button that
advances their own lead. The 31 ToC landing-plus-form packs therefore keep the finding, and
`scripts/corpus-audit.mjs` attributes it to `contract` — the fix is a back office the pack
does not have, not a change to a shared component.

Browser evidence (`tob/apparel-garment-production`, 16/16): eight preview rows on
`/production-order-board` each open their own record; the five `ProductionOrder` records
carry a stepper and the three `FactoryLine` records — an entity with no machine — correctly
do not; a non-terminal record offers exactly its available transitions; driving one writes,
read back from the server twice (`initial-productionorder-1: Planned -> Cutting`, then
`Cutting -> Sewing`); the edit entry still sits beside the row rather than under it; and the
row is a 230x44 touch target at 390px with no page overflow.

**Where it landed: 498 → 45 across the corpus, none of them the renderer's.** 35 of the 45
are an entity whose only surfaces are a submission form and a consumer landing page — the
shape above, where the fix is a back office the pack does not have. The other 10 are
entities on no View at all, which is `entity-unreachable` counted twice.

### 2a. The original finding

Measured: a `Task` entity with a real three-state machine (待处理 → 进行中 → 已完成) and
declared transitions renders a detail page with **no stepper and no transition control** —
only 编辑. The cause is `const machine = view.stateField ? … : null`: a derived or pack
View routinely leaves `stateField` unset, and the component treats that as "no lifecycle"
instead of asking the contract.

`BoardView` already gets this right in the same file tree —
`CONTRACT.stateMachines.find(c => c.entity === entity && c.lifecycle && (!view.stateField
|| c.field === view.stateField))` — so the fix is to make Detail consistent with Board.
This is the same shape as the custom-actions bug already fixed: trusting a per-View field
that is often empty instead of the entity-level truth.

Verify: a detail page over an entity with declared transitions must render them, on a
View that declares no `stateField`.

---

## P1 — the product reads as unfinished

### 0. ~~Five of the seven structures render no image at all~~ — DONE, with one gap left

**Fixed.** `record-image.tsx` now carries `imageFieldOf(entity)` (contract lookup, no
hook) and `<RecordThumb>` (one record's own photo, hidden on error). Wired into the list
(a 40px leading column, deliberately *outside* the declared `columns` projection so it
cannot be mistaken for one of them by QA), the detail page (a 750×256 hero above the
fields) and the Kanban card (a 96px cover). Verified in a browser with an entity that
declares an `image` field — the blind spot named below — all three loading for real
(`naturalWidth > 0`, not placeholders), no console errors.

**The gap that remains is upstream of rendering.** On that same verification app,
`nocode fixtures` returned `not-required` — forge's own scaffold had already seeded
`Room` as `initial-data`, so the deterministic generator, and with it the whole tagged
photo library, never ran. The images only appeared because the seed plan was patched by
hand. So: photographs now have somewhere to go, and on a forge-pre-seeded entity there
is still nothing to put there. Whoever owns `fixtures.mjs` / `photo-library.mjs` should
decide whether the generator should fill an `image` field that forge already seeded
without one.

### Original finding

Found by a concurrent session, not by this audit — and the miss is worth recording,
because it says how to reproduce this audit properly. The app built for it declared
`text` / `longText` / `currency` / `date` / `status` fields and **no `image` field**, so
six canonical kinds were measured across two viewports without a single picture in play.
The audit could not have found this: there was nothing to render.

Current state (`grep -c '<img'` across this directory):

```
toc-landing-view.tsx      3   ← added since, by the ToC work
dashboard-view.tsx        0
entity-list-view.tsx      0
entity-detail-view.tsx    0
entity-view-adapters.tsx  0
empty-state.tsx           0
sidebar-nav.tsx           0
```

This is the largest single reason a ToC landing page reads as empty, and it is the one
thing a better fixture generator could never have fixed — a seeded photograph had nowhere
to go. `EntityListView` (an image column), `EntityDetailView` (the record's own image) and
the Kanban card are the remaining places worth one.

**When re-running the audit, declare an `image` field.** Also worth adding to the audit
payload for the same reason: a `relation` field (the picker and its resolved display), and
an entity with two state machines (which `stateField` the Detail picks).

### 3. Every view leaves most of the viewport empty — Board half DONE, the rest open

Board: three columns of one card each occupy ~180px of a 900px viewport, then ~700px of
nothing. Detail and the list pages are the same shape. forge's own design pass measures
this as `fillTarget` and fails a product under 60% of its industry's density — a gate this
flow skips, which is exactly why it needs to be a standing item here rather than a
discovered-at-QA one.

Not a call for decoration. The honest levers: let a Board column grow to the available
height, give Detail its record list and body a shared min-height, and stop centering a
short page's content against a full-height background.

**The Board lever is in, as a floor rather than as growth.** `BoardView` passes
`columnClassName="min-h-[24rem]"` — the prop `kanban-board.tsx` already declared, so no
forge primitive was touched — and its loading skeleton uses the same number, or the board
would resize the moment records landed. A floor is not "grow to the available height": it
makes a column a place work sits (and a drop target you do not have to aim at) whatever is
in it, and it does not chase the viewport. Detail and the list pages are untouched and
this item stays open for them.

### 4. ~~Kanban cards carry only the primary field~~ — DONE

**Fixed.** `summaryFieldsFor` picks the primary field plus up to three more by declared
type, exactly as the fix direction below proposed. The corpus rule that counts it is
`board-card-underfilled`: 392 findings before, 0 after. Browser-verified on
`tob/creator-campaign-management`'s outreach board — 15 label/value pairs across the
cards, 触达渠道 / 下次触达 / 负责人.

### 4a. The original finding

A card reads `任务1号` and nothing else — no owner, no due date, no status colour. Every
one of those is already in the contract and already fetched. A board whose cards cannot be
told apart except by name is not a board.

Fix direction: primary field plus up to two more, chosen by declared type (a date field, a
person-ish field, a status) rather than by position.

### 5. ~~No loading state anywhere~~ — DONE

**Fixed.** `loading-state.tsx` carries `LoadingRows`/`LoadingLines` over the template's
own `@/components/ui/skeleton`, and the capability table records which kinds render one —
a kind that claims `loadingState` and has no `Loading*` in its source fails
`tests/nocode.test.mjs`.

**And then finished.** "Anywhere" was still three kinds short: Board, Calendar and Timeline
carried `loadingState: false`, which the table recorded honestly and nothing acted on. All
three drew their *empty* state for the length of the request — `records` is `[]` until it
lands — so a board that was loading said 「还没有…」, which is the opposite of the truth.
Each now draws its own shape while it waits: lifecycle columns with card skeletons in them,
six weeks of day cells, label-plus-track rows. The guard is two assertions rather than one,
because all three live in `entity-view-adapters.tsx` and a single `LoadingLines` import
would satisfy the capability marker for all of them — the loading branches are counted, and
every inline `{… .length === 0 && <EmptyState/>}` in the renderer is required to open with
`!isPending &&`.

### 5b. The fourth state — half DONE, and the other half is named

**Fixed on the collection surfaces.** `load-failure.tsx` draws a request that failed as
what it is, with a retry that re-runs the query, and `EntityListView` reads `isError` /
`refetch` off whichever hook it used. Before it, every surface read `data ?? []`, so a
failed request arrived as an empty array and took the *empty* branch: the product told a
reader there were no plans when what actually happened was that nothing loaded. Reported
against a delivered pt-BR pricing page — 「查询失败会通过 data ?? [] 进入普通空状态，使
系统故障看起来像『没有套餐』」.

**Also fixed, on the whole of the home page.** `dashboard-summary.tsx`'s four panels read
through one `usePanelRecords(entity)` now, and `dashboard-view.tsx`'s `EntityCard` reads
`isError`/`refetch` off its own query. Two orderings are what the change actually is, and
both are asserted in `tests/dashboard-denied-and-failed.test.mjs` rather than left to
reading: the failure branch sits **before** the branch that returns `null` on an empty
result (`TrendCard`, `RecentUpdates`) and **before** the empty state (`EntityCard`) —
behind either of them a failed read is an empty array, so the card silently vanishes or
says 「这里没有记录」 and the fix is worth nothing while every assertion still passes.

**Still swallowing errors:** `entity-detail-view.tsx` (both the record list and the
related-records panels) and the three adapters in `entity-view-adapters.tsx` that got
their loading states in item 5. Each is the same two lines — read `isError`/`refetch`
from the hook, draw `<LoadFailure onRetry>` instead of the empty branch — and each needs
its own decision about the compact form, which is why they are named here rather than
swept.

`LoadFailure` deliberately does **not** carry `data-empty-state`: browser QA skips a
View's declared-field checks when it can see an empty state, so a product whose every
query fails would otherwise pass its field coverage by rendering nothing at all.

### 5c. The *fifth* state, which was never named at all — DONE on the home page

A denied read is not the fourth state's sibling by accident: it arrives in exactly the
same shape. `repository.list` filters row by row through `allowed(actor, entity, 'read')`
and answers **200 with `[]`**, so nothing in the response tells a denied role apart from
an empty entity — and `data ?? []` collapsed both into the same `0`. The client already
holds the only thing that can tell them apart, and had held it since `ReadGate` was
written: `usePermissions(entity).canRead`.

Reported against a delivered hotel operations console whose default `hotel-admin` role
could read `PlatformAnalyticsView` and `BanquetOrder` but not `ReservationOrder` or
`CustomerProfile`: 「无权限数据在汇总层被显示为 0；详细卡片则直接消失。这会让管理者误以为
『没有预约、没有客户』，而真实情况是『无权查看』」. Both halves are the same defect —
between the tile that printed `0` and the card that returned `null`, the product never
once said 无权查看.

The band now says it, once, in the tile: `data-read-denied={entity}` and a sentence, the
same marker `ReadGate` uses so the browser pass reads it as permission rather than as an
empty result. `TrendCard`, `RecentUpdates` and `EntityCard` stay silent for a denied
entity deliberately — a chart of records nobody may read is nothing, and four cards
repeating one denial is noise.

One trap, and it is the reason the guard is pinned as a whole expression in the test:
`usePermissions` is **denied-by-default while the actor query is in flight**, so
`denied: !permissions.canRead` on its own prints 无权查看 for a frame at every load, for
a role the server is about to grant. The guard is `!loading && !permissions.canRead`, and
`loading` also counts toward `isPending` so the panel shows its skeleton instead.

**Not swept:** the same question is open wherever else a surface reads an entity its View
does not own — the related-records panels in `entity-detail-view.tsx` are the next ones.

### 5d. The page had no time model at all — DONE for the scope, NOT for the grid

Every panel summed *every* record it could read. A hotel operations PRD asked its home page
for 返回本月, 1–12 月切换, a 周一至周日 grid and 「所有 KPI、异常和订单数据共享同一月份范围」;
the delivered page had none of it, and the acceptance review scored the home page **13/40**
with that as its P0. The figures were not wrong — nothing claimed 「本月营收」 — they were
*unqualified*, which is worse on a page somebody runs a business off: a total with no window
cannot be compared to last month, to a target, or to itself yesterday.

`month-window.ts` (arithmetic, no React — importable by `node --test`) and `month-scope.tsx`
(the context, the provider and `MonthStepper`) now carry it. `DashboardView` wraps the page
in one scope, `usePanelRecords` applies it once so the tiles, the trend, the updates panel
and every entity card cannot disagree, and `CalendarView`'s month stopped being derived-only:
its `useMemo` rule is now `openingMonth`, shared, with a cursor and 上一月 / 下一月 / 返回本月
over it. No pack in the corpus had a way to reach next month before this.

**One refusal, and it is the load-bearing part.** Only an entity that *declares a date field*
is scoped — the same hard gate `bucketsFor` already applies to the trend, for the same reason:
a row's `createdAt` is a write timestamp, not a business date. A 菜品 catalogue has no month,
and scoping it by when somebody last edited the menu would empty it in every month nobody
did. Those panels render unscoped and the tile *says* 全部. A page where some panels are a
month and others are all-time is honest; one where they silently differ is not.

**Three things the browser gate caught that no static check could**, all of them introduced by
the first cut of this change and all of them fixed:

* **A `disabled` control takes the whole page out of the audit.** 返回本月 was rendered
  `disabled` on the current month, `CONTROL_BASE` carries `disabled:pointer-events-none`, and
  Playwright's `locator.click()` waits for actionability — 5s timeout, and
  `delivery-schedule / visit-schedule / sales-dashboard could not be audited`. Absent, not
  disabled. The arrows never disappear, so the way back is always one click.
* **Two empty months are the same facts.** `inspectTemporalControls` diffs the facts on the
  surface, and a generic 「没有匹配的记录」 is identical in January and February — so the
  control was reported as changing nothing, and a *reader* stepping through months had exactly
  the same problem. The scoped empty state now uses `reason='filtered'` and names the month.
* **The freshness stamps were being read as the page's current period.** The collector reads
  the period from `[data-temporal-period], [data-current-period], time, [aria-current="date"]`,
  and once the tile's 「更新于 …」 became a `<time>` (item 5c's own fix) it was the only match —
  a stamp that of course does not change when the month does. The caption now declares
  `data-temporal-period`, which is what it already was.

**The 周一至周日 grid — DONE.** `month-grid.tsx` draws the scoped month as a month:
`MonthGridBand` sits between the figures and the trend, so a home page reads 「how much →
which days → the shape over time」. The PRD stated this most literally of all — its home
module's own output is `一, 二, 三, 四, 五, 六, 日`, the seven weekday headings — and the page
it describes is a month of operations rather than a dashboard with a date filter on it.

It reads **every** scopable entity the View draws, not just its subject, and that is the
point: 宴会订单 on the 12th, 服务任务 on the 12th and 预订订单 on the 14th are one day's work
and one week's shape, where a grid over one entity is a schedule. `useRecordsAcross`
(`business/records.ts`, `trpc.useQueries`) is what makes it legal — a hook cannot be called
once per element of a list whose length changes, which is why every other panel here reads
`entities[0]` and stops. It costs **no extra network**: those entities are already being read
by the tiles and the cards, so react-query dedupes on the query key and tRPC batches what is
left. Measured on the 宴喜楼 product, before and after the band: 1 tRPC request and 17KB in
both, first-screen ready 1936ms vs 2010ms with the two samples' ranges overlapping.

`WEEKDAY_LABELS` and `CALENDAR_MIN_WIDTH` moved to `month-scope.tsx` in the same change.
`CalendarView` had the only copy, and two copies are two chances for one product to disagree
with itself about what Monday is called — which is the whole reason they are passed to the
primitive explicitly (forge's `schedule-calendar.tsx` hardcodes a Chinese weekday row).

**Also not done, deliberately:** the collector's fact vocabulary includes `data-result-item`
and nothing in this renderer has ever used it. Putting it on a stat tile would make a
`result-did-not-change` finding disappear without changing what a reader sees, which is the
shape this repo already has a name for — a gate satisfied by decorating the product rather
than by fixing it.

### 5a. The original finding

Every component branches on `isPending` only to suppress the empty state. Between
navigation and the first record the page is blank — indistinguishable from an empty result
or a broken route. `@/components/ui/skeleton` ships in the template and nothing imports it.

---

## P2 — polish

### 6. `EntityForm` renders a server-owned field as an editable input

The audit's form showed 归属用户 / ownerId as an ordinary text box. The contract marks such
fields `readOnly`, and `toFormFields` in all three call sites drops that flag on the floor.

### 7. ~~Long CJK labels are not budgeted for~~ — half DONE, and the other half is the pack's

`任务说明与备注信息` as a column header pushes a six-column table past any reasonable width.
Related to P0-1 but distinct: the column set itself may need a per-kind cap, and the
`columns` a pack declares is not always a good table.

**The cap exists now** — six columns, longtext dropped first — and the corpus audit
measures width in *display* columns, counting a CJK label as the two it occupies
(`displayWidth`, tested). After the last sweep no undeclared projection exceeds the 96
display-column budget in any of the 416 packs.

What is left is the second sentence, and it is not the renderer's: 35 findings across 22
packs are tables where **the pack declared the projection** and the projection is too wide.
Narrowing one would mean dropping a column a pack named and browser QA checks for. The
answer there is a narrower `columns` list in the pack, or `nocode extend`.

### 8. One sub-44px control remains — the dialog close control is DONE

The desktop form has one interactive element under the 44px touch floor. Everything else
across six views and two viewports is clean.

Newly measured: **the gantt bar is a 24px-tall `<button>`** (`h-6` on its track, the bar
`inset-y-0` inside it, in `templates/web-db-user/.../gantt-chart.tsx`). That is forge's
primitive, not this skill's renderer, and `INTERACTIVE_CONTROL_SELECTOR` in browser QA
collects `button` without excluding disabled ones — so it has been an undersized touch
target on every Timeline surface since the primitive was written, whether or not anything
passed `onSelect`. Wiring `onSelect` (item 2 above) does not create the defect and does
not fix it; the height belongs to whoever owns the primitive. The calendar entry, which
this skill does own, is a 44px target — measured 36x44 at 390px.

**A third, in the same category, measured while verifying the dashboard dialog: the close
affordance in `client/src/components/ui/dialog.tsx` was 15x15.** It had no width or height
of its own — its only child was a `size-4` icon — so every dialog in every generated app,
including the record dialog this sweep put on five kinds, carried one undersized control
while it was open. Browser QA did not report it because the collector measures a standing
page and the closed dialog is unmounted. The database template now gives the button a real
44x44 minimum while leaving the icon at 16px; `dialog-close-touch-target.test.mjs` pins the
shared source that every nocode database app vendors.

---

## P1 — a missing canonical kind, and the library that does not supply it

### 9. ~~There is no `Chart` kind~~ — DONE, all three shapes now have a home

**Fixed.** Ten canonical kinds, not seven: `Chart`, `Gallery` and `Attachments` were
added, `archetype-map.mjs` routes the raw types listed below to them, and the corpus
sweep shows them actually reached — `Chart` 0 -> 19 Views, `Gallery` 0 -> 62,
`Attachments` 0 -> 9. `archetype-flattened` (an explicit archetype the kind cannot
express) went 77 -> 0.

Two things worth keeping from how it was built. A chart is drawn **above** the list, not
instead of it, so routing an analytical View here cannot cost the product an action, a
grant or a lifecycle — browser-verified on `tob/it-incident-operations`: a real recharts
surface with 16 plotted marks above a table of 8 records, chart first in document order.
And `Gallery`/`Attachments` are `EntityListView` in another layout rather than new
components, because every permission gate and every mutation is the same question
whatever shape the records are drawn in.

### 9a. The original finding

Seven canonical kinds cover List / Form / Detail / Board / Calendar / Timeline /
Dashboard. Nothing renders a chart, so every analytical View in the corpus — and the
corpus has plenty — normalizes to `Dashboard` and comes out as a count in a card.
`@/components/ui/chart.tsx` is already in the template and `recharts ^2.15.2` is already
in its `package.json`: an eighth kind costs no new dependency, and `archetype-map.mjs`
already sees the raw types that should route to it (`ChartView` 78, `ForecastTrendView`
15, `ConversionFunnelView` 5, `DrilldownChartView`, `WaterfallView`, … all currently
mapped to `Dashboard`).

Same for two more shapes with no home: a **gallery** (`GalleryView` 54 occurrences,
`CatalogView` 31) and **attachments** (`FileManagerView` 11, `AttachmentGalleryView`).
Both currently fall to `List`.

### Why the 230-component library is not the answer to any of this

Asked directly — *would the bundled business components shorten generation time or
improve the visuals?* — so it was measured rather than argued from forge's own README
(whose judgment was formed in a different setting: a model picking components freely,
not a fixed seven-kind renderer).

```
components (230)      median 102 substantive lines; 44 of 242 files under 40
core/StatsGridView     91 lines → one Card + span/strong          5 className
core/GalleryView       87 lines → figure + figcaption in a shared frame
                                                                  1 className
shared/ (the frame layer, where design would live if anywhere)
                       ALL of it                                  4 className
by comparison: this skill's 7 structures                         79 className
```

The 102-line median is mostly TypeScript interfaces and prop plumbing, not markup. The
library is a set of **binding adapters** — it solves "how do I hand contract data to a
component" — and that problem is already solved here by `@/business` hooks, more
directly: these components read `useRecords` / `usePermissions` themselves instead of
requiring a caller to assemble the `fields` / `labels` / `permissions` / `state` quartet
correctly. Every defect forge recorded in that layer was that quartet being assembled
wrong.

- **Time**: no. Assembly is 19–23ms; there is nothing to shorten. Materializing each
  adopted component's import closure (10 shared modules plus `contracts/`) is net new
  work at scaffold.
- **Visuals**: no. The visual substance is not in the 230, and it is not in the shared
  frame either — 4 classNames across the whole layer. It is not in that library at all.

**What is worth taking from it is the taxonomy, not the code.** The directory names are
a list of presentation shapes 416 real industry packs actually asked for, and comparing
that list against the seven kinds is what produced item 9 above. Read
`BusinessComponents/*/` as a gap report; do not import from it.

## What is deliberately not here

**Per-app model-authored styling.** That is the loop this skill exists to skip; adding it
back as a "style phase" returns generation to tens of minutes and re-earns every defect
class the per-page authoring path is documented to produce. If a product genuinely needs
bespoke per-page design, the answer is `dajgo-forge`, not a phase bolted onto this one.

**Per-industry visual templates.** Worth building, but it is a gallery of compositions
keyed by vertical — a different project from making the seven shared components good, and
it does not substitute for any item above. A stat grid with a beautiful palette still
shows three columns of one card each.

---

## 行选择复选框的命中区,判据数第三次了 (2026-09-10,四趟评测 24 份)

`design-system.ts` 的 `CHECKBOX_TOUCH` 是一次刻意的取舍:把 `before:absolute
before:-inset-[15px]` 挂在 `relative` 的 checkbox 上,**视觉框留在 16px、命中区扩到 46px**,
理由是 `<label>` 包裹会打断 `table.tsx` 的选择器。指针确实打得中 —— 伪元素接得到 pointer
events 并把 target 归给父节点。

**判据数的不是那个。** 它三次逐字写「实际命中区为 16×16px」,并且带 `defect_key`:

| 题 | 模型 | 判词 |
|---|---|---|
| `light-web-hard-b-only-02` | gpt-5.6-sol | 桌面「本页全选/记录选择」控件实际命中区为 16×16px |
| `frappe-light-b-only-01` | 两个模型都 | 表格行选择复选框 16×16px,低于 44px |
| `internal-admin-system-base` | glm-5.3-flash | 复选框 16×16、内联数值按钮高 20px |

三次都把 D8.5 压在 0.5,`accessibility.desktop-table-hit-targets-small`。也就是说那个探针读
的是元素自己的 `getBoundingClientRect()`,而 `::before` 不进这个矩形 —— 上一轮的缓解措施对这
道门是不可见的,而它已经被计了三次分。

两条路,都要先能量再改:

- **把矩形做实。** checkbox 元素本身撑到 `size-11`、边框透明,视觉上那个 20px 方框改由伪元素
  画。这样 `getBoundingClientRect()` 答的 44 是真的。代价是 Radix 的 indicator(勾)要跟着重
  定位,而勾画错比命中区小得多的问题更显眼。
- **只把视觉框抬到 `size-5`。** 一行改动,零风险,但 20 < 44,这道门照旧是 0.5 —— 换不到分,
  只换掉「16」这个数字。

**没有量之前不动。** 这两条的差别只有在 1440 的真实渲染里量 `getBoundingClientRect()` 才看得
出来,而这份 backlog 的规矩是「Read the screenshot next to the number」。同一条证据里那个
「内联数值按钮高 20px」不是渲染器的:它出自 `internal-admin-system-base` 手写的页面,
`template-fragment/` 里没有 `h-5` 的按钮(实测 `rg 'h-5\b|h-\[20px\]|py-0\.5'` 只回 4 处,
全是 `min-h-11` 的容器和 `leading-5` 的文字)。

---

## From the `light-web-b-plus-c-03` acceptance review (2026-09-02)

A delivered digital-memorial portal for a Brazilian municipal cemetery, scored 0.489. Six
of its findings were fixed in the source the same day (the market/currency table, the
locale refusal, the QR `data=` check, upload signature validation, legend wrapping, the
lifecycle vocabulary). What is left is here, split by whether the renderer is the thing
that can answer it.

### Answered on 2026-09-02, same day

**1. A console rail lists the public pages beside the console pages.** Scored under
Product Logic & IA (0.50): 「公共导航拆成大量实体 CRUD 页面，管理侧栏又混入公共入口」.

The split already exists and is used for the wrong half of the problem. `render-app.mjs`
computes `consoleViews` — navigation entries whose `roles` exclude the default role — and
spends it deciding *which routes wear the console shell* (`consolePaths`, `dualShell`).
Inside that shell, `<SidebarNav />` takes no props and reads the whole contract navigation,
filtered only by what the current role may see. An operator may read the public pages, so
they are all in the rail.

Role visibility is the wrong question here: it is right for permissions and wrong for
grouping. The rail should carry `consoleViews` and one way back to the site; the public
header should carry the rest. The change is a scope prop on `SidebarNav` plus the
generator passing it — two files, both with pinned navigation assertions, which is why it
is written down rather than done in the same pass as the six above.

**2. A relation renders as its internal id.** Scored under Content & Data Credibility in
this review (「内部关联标识」) and in the sibling `complex-saas-01` review with the value
quoted: 「新建供应商付款在列表中显示 initial-supplier-1 而非 Baghdad Central Lab 标签」.

`field-render.tsx` resolves relation labels through `useRecordsAcross` and indexes on both
references a relation is known to hold, so the ordinary path is covered. Two ways it can
still print an id: the target's display field is empty on that row (the index skips it),
and the query itself failed — that hook is one of the surfaces that never reads `isError`,
so a failed lookup is indistinguishable from "no labels found" and every relation on the
page falls back to its raw reference. The second is the same defect as the collection
surfaces fixed in `collection-load-failure-wired.test.mjs`, one layer down.

Needs a scaffolded reproduction to tell the two apart, which is the only reason it is not
fixed here.

Both are done. **1** became `ViewNav`'s `plane` prop, filtered on the same
`reachableByDefaultRole` predicate `audienceGroups` already titles with, and passed by the
generator only where it emits two shells — `console-rail-one-plane.test.mjs`. **2** became
`useRelationLabelSources`, which reports whether each target's answer has *arrived*, so
`field-render.tsx` stops printing the stored reference during the window before a name
lands — `relation-display-name.test.mjs`.

### Answered on 2026-09-03

**3. `entity-detail-view.tsx` drew a failed query as an empty one.** It now reads the
query's `isError` and `refetch`, removes the empty record picker on failure, and renders
the shared retryable `LoadFailure` before the missing-record or selection branches.
`collection-load-failure-wired.test.mjs` has no remaining exemption.

**4. Controlled dialogs lost their opener after close (cross-Skill evidence).** This
finding is **not** from the 0.489 review above. The image lightbox, reminder dialog and
modal path were inspected in `light-web-b-plus-c-03`, `frappe-light-c-only-02` and
`complex-saas-01` respectively in
[`staticskill-verdent-gpt-5.6-sol-high`](https://dev-eval.verdent.ai/runs/b3e6e146-e16c-4148-80b8-5e1cce6c68ec).
That Run used `static-product-ui`, `deploy-skill` and `db-skill`, not `dajgo-nocode`;
its scores must not be used as a nocode baseline. Its repeated focus-return finding
motivated a transferable primitive check, not a claim of nocode score improvement.
`DialogContent` now
captures the active element before Radix
moves focus inside, then lets Radix restore its registered trigger first. A microtask
restores the connected opener only if focus actually fell to `BODY`, the caller did
not prevent `onCloseAutoFocus`, and no accepted nonmodal outside interaction chose a
different destination. This is a primitive-level rule rather than a page exception, so
record details, imports, forms and future controlled dialogs inherit it. A fresh cold-chain
product reproduced the no-`DialogTrigger` lightbox path and returned focus to the exact
thumbnail button after close; `dialog-focus-restoration.test.mjs` pins the source
composition only. The browser check covers the controlled image dialog at 1280px,
not every dialog variant. A subsequent real React/Radix fixture found three regressions
in the initial unconditional restoration: alternate opening of a registered-trigger
dialog, and outside-input clicks with/without a nonmodal trigger. These now pass alongside
seven positive/control paths in `tests/dialog-focus-browser-checks.mjs`. That browser
suite is separate from the Node source-contract test and uses no benchmark cases.
No official score delta has been measured for this change.

**5. Long record PDFs silently dropped fields or overlapped wrapped values (local
engineering reproduction).** A real 100-field PDF contained only the first 30 fields;
a separate three-field sample placed later fields on top of the first wrapped value.
`record-pdf.ts` now shares measured wrapping and pagination between embedded-text and
browser-canvas output. Canvas pages remain fixed-size, without squeezing the whole
record into one image. Standard-font advances match actual unkerned PDF drawing;
control-character cleanup precedes measurement. `record-pdf.test.mjs` covers layout
contracts, while `record-pdf-integration.mjs`, `record-pdf-browser.mjs` and
`record-pdf-verify.py` provide real-file checks. The 100-field sample now has all fields
over four pages; the long-note sample no longer overlaps. These are local engineering
results, not official evaluation scores. Capability gating and model-call count are
unchanged; default canvas output remains raster, not searchable text.

### Not the renderer's to answer

These were scored against the delivered product and are real, and a generator that
answered them for *every* product would be wrong. They belong to the authoring turn, not to
the shared renderer.

- **Homepage content blocks, social sharing, bulk album upload** (D1). A share affordance
  is a product decision: most ToB consoles must not have one.
- **Real visit counting** (D4). A page-view counter is a feature with storage, a write path
  and a privacy posture. The half that *is* generic — a failed load saying so and offering
  a retry — is now wired (see above).
- **"Reframe the public experience away from a generic CRUD shell"** (D7, zero weight).
  This is the request the renderer exists to serve and cannot serve generically; it is what
  `visual-foundation.md` and the landing patterns are for.
