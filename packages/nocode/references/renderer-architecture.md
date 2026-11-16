# What `scaffold` writes instead of pages

> **Owns:** which of the ten canonical kinds an archetype maps to, what each kind draws (`render-capabilities.mjs`), and how a contract key reaches a page.
> **Read when:** `preview` is open and something the contract declares — a verb, a command, `summaryFields`, `density` — does not reach a page.
> **Never:** never add a capability without its marker, add a kind the contract cannot feed, or re-derive `density`/`emphasis` from the schema.

Read this when something is missing from what the generated pages draw, or before adding
a canonical layout kind. It is the mechanism behind the flow, not a step in it.
Routed from SKILL.md's progressive context routing table.

## What replaces per-page authoring

`forge scaffold` normally writes one `client/src/pages/views/<id>.tsx` stub per View,
each carrying `data-forge-placeholder` until a model fills it in. `nocode scaffold`
runs `forge scaffold` unmodified, then:

1. Reads the compiled `client/src/contract.ts` and normalizes each View's open-ended
   `archetype` string (`EntityList`, `KanbanBoard`, `SLAMonitorView`,
   `TerritoryBoardView`, 150+ more across the pack corpus) into one of ten canonical
   layout kinds — `List`, `Form`, `Detail`, `Board`, `Calendar`, `Timeline`,
   `Dashboard`, `Chart`, `Gallery`, `Attachments` — via `scripts/archetype-map.mjs`. A
   curated table covers the head of the corpus by name (94.7% of all view instances,
   measured); anything else falls through a structural rule
   (`columns`/`stateField`/`actions` shape) that always resolves to one of the ten.
   Nothing is ever left unclassified.

   The last three exist because the corpus asked for them and got a table instead: 77
   Views across 65 packs declared an analytical, catalog or file-library archetype that
   the seven flattened away (`archetype-flattened` in `references/corpus-sweep.md`).
   The rule for adding one is in that report — **explicit archetype first, contract
   shape second**, and never a kind the contract cannot feed.
2. Writes a generic `ViewRenderer` (`template-fragment/view-renderer/`) plus the
   structure components — `EntityListView`, `EntityDetailView`, `DashboardView`,
   `ChartView`, `CatalogView`/`FileLibraryView`, the shared `RecordDetailDialog` — and
   adapters over dajgo-forge's own already-shipped `KanbanBoard`/`ScheduleCalendar`/
   `GanttChart`/`EntityForm`. All of them compose from the same `@/business` hooks and
   `@/components/ui` primitives an authored page would use — nothing here is a second
   source of truth for what a role may do.

   What each kind actually draws is declared once in `scripts/render-capabilities.mjs`
   and asserted against the components by `tests/nocode.test.mjs`. Add a capability
   there only together with the marker that makes it true, because the corpus audit
   reads that table to decide whether an entity's lifecycle, commands, photograph or
   money column are reachable at all.
3. Regenerates every `client/src/pages/views/<id>.tsx` as a three-line pass-through to
   `ViewRenderer` (forge's own `routes` gate requires the file to exist; there is
   nothing view-specific left to put in it) and regenerates `client/src/App.tsx` to
   route through them.

`forge install` runs again afterward, because the four new components import
primitives (`Table`, `Dialog`, `Card`) the original placeholder stubs never did.

## Every declared entity, relation and command — not just create/update

A generic renderer that only wires up "create" and "update" buttons would silently
drop whatever else the prompt asked for the moment it named a workflow, a custom
command, or a delete action — the mold would still be one mold, but a materially
*incomplete* one. Three things are specifically checked, not assumed:

- **Entities and relations**: every entity forge's own scaffold covers gets a routed
  View (forge's `routes`/`coverage` gates already enforce this — inherited for free,
  not something dajgo-nocode re-derives). Relation fields render as a real picker in
  `EntityForm` (resolved against the target entity's own records) and as their
  resolved value everywhere else, the same as an authored page would.
- **Declared custom and workflow-bound actions**: `view.actions` only ever carries
  `'create'`/`'update'`/`'delete'` — forge's own `view-actions.mjs` states this
  outright, it is the CRUD-verb vocabulary and nothing else. A workflow-bound command
  (`{id, label, entity, type:'run_workflow', workflowId}` in `CONTRACT.actions`)
  belongs to the *entity*, not to any one View's `actions` list, and a hand-authored
  forge page is expected to notice it and add a button independently — exactly the
  per-page authoring work this skill exists to skip, so `EntityListView`,
  `EntityDetailView` and `BoardView` now do that noticing themselves
  (`scripts/../template-fragment/structures/action-utils.ts`): every
  `CONTRACT.actions` entry for the entity being shown gets a real button, wired to
  `useRunAction`. Verified with a headless browser against a real scaffolded app — a
  `record_command` workflow action, clicked on the list, the detail, and the board
  page, each producing a real `manusDomain.action` request with no console errors.
- **`delete`**: previously unhandled anywhere in the template — a role granted
  `delete` and a View declaring it had no control for it at all. `EntityListView` and
  `EntityDetailView` now render it (behind a native confirm, since it is destructive)
  whenever `view.actions.includes('delete')` and the role's grant allow it.

Not yet covered: `CalendarView`/`TimelineView`/`FormView` don't render custom actions
of their own — a genuine remaining gap, scoped down because every entity that
resolves to Calendar/Timeline/Form also gets its own List/Detail/Board View from
forge's "one view per entity" default, so the command is reachable from *some* page
even when not from that one.

## What the pack already decided, and where it was being dropped

Two rounds of the same failure, both closed by carrying a declaration the corpus had
already written rather than by adding a component.

**`summaryFields` — what a preview row says besides the record's name.** The contract
projection in `open-shell.mjs` is a hand-rebuilt allowlist, and a key nobody adds there
reaches `industry/final-app-definition.json` intact and `client/src/contract.ts` not at
all — the same trap `metrics` and `charts` each fell into once. 2,936 corpus Views
declare `summaryFields` (9,988 field names, 218 packs) and none of it reached a page, so
every board card, calendar agenda row, card-grid summary and dashboard preview row ranked
its own three fields by declared type instead.

The reachable subset is smaller than that number and the gap matters: 2,121 of the 2,936
are `--enterprise--` capability showcases, which no pack navigates and `droppedShowcases`
removes from every product. Of the 815 that survive, **803 are regions of a
`CompositeView`** — `children[].inline` — and 2 are top-level Views. So the key is
projected in both places, and the region branch is the one that carries it: a first cut
that projected only the View passed every static gate and delivered 2 of 815. 233 of the
catalogue's 239 composed Views are named by their pack's own navigation, so those 803
ship.

`DashboardView`'s preview row drew the record's name and nothing else for as long as the
component existed — the same defect `board-card-underfilled` measured on the Kanban card
(392 findings, 193 packs) sitting unmeasured on the surface beside it, because the audit
rule only ever asked `Board`. It now asks both, and `Dashboard` carries
`cardSecondaryFields`. A region's own declaration beats the View's on that card, because
「未处理队列」 and 「历史订单」 are two readings of one entity and can name different fields.

Verified end to end rather than by unit test, which is the only thing that can catch an
allowlist: `tob/agriculture-inspection` scaffolded, `typecheck` and `build` green, and a
browser on 「巡检任务 SLA」 reading `plot` and `tenant` — the names that region declares —
while the entity cards beside it, which declare none, still rank `status`/`plannedDate`/
`inspector`.

**`density` and `emphasis` — read by three components, written by nothing.**
`ViewComposition` has carried both since it existed. `COMPOSITION` is `{}` until somebody
runs `nocode compose`, and `PRESENTATION` only ever set `grouping`/`media` from two
prose patterns, so both keys were `undefined` on every page of every product.

Neither is re-derived from the schema — that was built, measured against all 1,086
`entityPresentation` entries, contradicted the catalogue on 568, and deleted. Both are
read from what the pack already states:

- `density` from `visualSystem.density`/`.spacing`, by the same two keyword sets
  `assets/manus-web-dev/scripts/compile-theme.mjs` uses to pick the spacing scale. All 417
  packs classify — 353 compact, 57 spacious, 7 matching neither — so the theme had been
  reading this sentence the whole time and the components never saw it. It lands in a new
  `PRODUCT_COMPOSITION`, the weakest of the three sources, since it describes a whole
  catalogue entry. A/B on one delivered table: 6px cell padding and 57px rows against 8px
  and 61px with the key removed.
- `emphasis` from `viewPresentation[].role`, which was already read (`frontDoorView` picks
  the `primary` one) and then used as a key into the empty table. **`primary` only.**
  `supporting` (541) and `contextual` (1,619) are 63% of declared roles and `quiet` narrows
  the page to `PAGE_QUIET` as well as shrinking its title; reading "supports another page"
  as "should be narrow" is a layout guess wearing a hierarchy fact's clothes.
