# dajgo-forge

An AI-first re-extraction of `dajago-app-template`. Same offline assets, inverted
control: the machinery resolves what the application *is*, and the model authors
every page of it.

## Why it is separate

The main skill is a compiler-led pipeline — 32,725 bytes of SKILL.md and 35,984
lines of scripts that plan page families, lease batches, compile product surfaces
and gate what the model may write. It works, and its `SOURCES.md` is a record of
every failure that shaped it. This is not a replacement for it and does not modify
it; both directories share one copy of the assets.

## What it reuses, unchanged

Nothing here duplicates a component, a pack or an index. `scripts/lib/assets.mjs`
locates `assets/manus-web-dev/` and everything else projects from it:

| Asset | Count | Used for |
|---|---|---|
| Business components | 230 | the menu and the typed cards |
| Base primitives | 53 | the menu |
| Industry packs | 416 | entities, contract, fixtures, visual reference |
| Offline indexes | 13 (41MB) | entities, state machines, actions, workflows, rules, roles, relations |

It also calls the main skill's own code rather than reimplementing it:
`resolve-industry-prompt.mjs` for pack matching, `binding-shapes.mjs` and
`component-required-inputs.mjs` for prop types, `bootstrap-selection.mjs` for the
runtime scaffold, and `manus-app-workflow.mjs run-browser-qa` for the QA pass.

## The measured claim

Everything the model needs to author a product — every primitive that exists, the
entities, the state machines, the actions, the workflows, the rules and the roles —
costs a few thousand tokens, against 10.2M for the raw corpus. The numbers in this
section were measured when the brief still carried 230 business components; the
always-identical half has since gone from 4,719 to 1,745 tokens, and the levers
below are what got the rest there.

Three levers get it there, each measured on one agriculture-inspection brief:

| Lever | From | To |
|---|---|---|
| Two-tier components: menu always, typed cards on demand | 35,204 | 4,158 |
| Pack projection instead of corpus | ~10.2M | 5,494 |
| Line format instead of pretty-printed JSON | 17,543 | 8,674 |

The third is the one that costs nothing to adopt. JSON repeats `"name":`,
`"type":`, `"optional":` once per value; a line format states each key once as a
column header. Compact JSON is 11,582 — so a third of the saving is indentation
the model never reads, and the rest is key repetition. `brief.md` is what enters
context, `brief.json` stays beside it for tooling.

A capability-inverted menu was measured and rejected: 230 components carry 504
distinct capabilities, averaging 1.2 components each, so inverting the index makes
it *larger* (4,643). Names alone are 975 tokens, but only 7 of 230 components have
a name that already states every capability — `CompositeView` really does need
`region-composition, workspace-navigation, controlled-state`. The current encoding
is close to the floor for a self-sufficient inventory.

## One template, owned here

Every app is `web-db-user`, and the template lives in **`templates/web-db-user`**,
not in the shared assets. A generated app inherits its server, Drizzle schema, tRPC
wiring and client shell from it, so borrowing the other skill's copy would mean
forge's products changed shape whenever that skill's template moved. 1.3MB for
independence. `scaffold` imports `createViteApp` and passes this root rather than
shelling out to the CLI entry, which hardcodes the shared one.

`web-static` is gone. It exists upstream for a toC pack with no auth, no mutating
action, no owner field and no create or edit view. Every entity in a forge brief
arrives with a state machine, rules and workflows attached, and none of that
survives a build with nothing to persist into — a static product is a different
product, not a lighter one. `scaffold` forces the template between the selection
and the scaffold that reads it, and reports `templateForced` when it overrode.

## Offline precomputation

`node forge.mjs precompute` is a build step. It writes `precomputed/` (12MB, 417
files) and three things change:

| | before | after |
|---|---|---|
| `brief` wall clock | 3.93s | **0.47s** |
| knowledge join (13 indexes, 41MB) | ~500ms | **2ms** |
| pack matching over 416 candidates | 3,340ms | **117ms** (28.5x) |

The matching win is a **prefilter, not a replacement**. `resolveIndustryPrompt`
NFKC-normalizes every keyword of all 416 candidates on every call — ~15,000
normalizations of CJK strings per run. Normalizing them once at build time into an
inverted term index turns the runtime question into a set lookup that names the
~10 candidates worth scoring; the real matcher still does the scoring.
`tests/forge.test.mjs` asserts the winner is unchanged across eight prompts
including a nonsense one.

The token win is separate and comes from **ordering**. Two briefs for completely
unrelated products share 4,575 tokens verbatim — the component inventory and the
rules that never change. Written after the entities, that block is 51% of the
brief no prompt cache can reuse, because caches match prefixes. Precomputed and
written first, it is 51% every run after the first gets for free:

```
first run    10,425 tok      repeat run   5,850 tok
```

## Measured against the compiler-led pipeline

Both pipelines, same prompt, run for real, to the same milestone — **ready to
author the first page** — and at *verified-identical scope*: both produce 9
entities and the same 2 views (`treatment-board`, `treatment-plan-management`).

```
FORGE            10,391 tok
   always-loaded skill                    1,585   SKILL.md
   the one handoff (covers every page)    8,806   brief.md

COMPILER-LED     19,226 tok
   always-loaded skill                    8,182   SKILL.md
   planning batch brief                     331
   first batch lease (this batch only)   10,713   4 brief parts + 3 leased files
                                                  + 2 adopted component sources
```

**1.85x**, and the honest reading is narrower than it looks. This app is two views,
so it fits in one batch — the per-batch multiplication that should favour forge
never gets to bite. What the number actually measures is flat overhead: a 1,585-token
skill against an 8,182-token one, and a lease that ships 5,229 tokens of component
source the brief replaces with a 4,575-token menu covering all 230.

Two earlier versions of this number were wrong and are worth recording:

- **2.28x** compared different milestones. At "scaffolded" the compiler-led pipeline
  is *cheaper* (8,513 against 10,425) because it defers everything to leases.
- **1.84x** compared different *products*. Forge was briefing 8 entities across 22
  views while the app it scaffolded routed 2 — see the defect below.

Not measured, and not claimed: model reasoning tokens, and any batch after the
first.

## The scope defect this comparison found

Forge used to write its own entity-scoped contract to `<root>/industry/`. Running
the real pipeline showed `createViteApp` never reads it: it re-derives from the
selection and applies `promptScopePruning`, which cut this agriculture pack from 24
views to 2, anchored on the one capability a 37-character prompt actually named.

So `brief.md` described 8 entities across 22 views and the app on disk had 9 across
2. **The model would have spent the run authoring routes that were never
scaffolded** — worse than either scope being wrong on its own.

The fix was not to reimplement the pruning. `scaffold` now rebuilds the brief from
`generated-app/industry/final-app-definition.json`, the file the product is compiled
from, and the brief says which scope it is holding:

```
scope: the scaffolded contract — these are the views the app actually routes

## Views to build
- treatment-board KanbanBoard {TreatmentPlan} — 处置计划  actions: create,update,approve
- treatment-plan-management EntityList {TreatmentPlan} — 处置计划管理  actions: create,update

Navigation the shell hands you (role-scoped):
- treatment-board — 处置计划 [admin/manager/operator/tenant_admin]

The pack declares 22 further views that prompt-scope pruning left out of this
product. They are not yours to re-add — the contract above is what QA counts.
```

`forge brief` before scaffold is still useful — it resolves the pack — but it marks
itself `scope: PROVISIONAL`.

## Cost accounting

Every command records what it emitted into context to `.manus/cost-report.json` —
the same ledger the compiler-led pipeline writes, so a forge run and a main-skill
run of the same prompt compare directly. A real run through `brief` + `scaffold`:

```
projected.byStage   discovery 8,674   scaffold 280      total 8,954
platform            reported: false
```

The split is deliberate. What forge puts in front of the model is deterministic and
measured here. What the model spends thinking is not visible from here, so it is
reported as unreported rather than shown as zero — pass `--input-tokens` /
`--output-tokens` on any command to fill in the second half.

## Packaging

`npm run build` → `dist/dajgo-forge.zip`, an unzip-and-run install.

```
archive            14.4 MB
unpacked           32.5 MB
  assets/          31.0 MB   26MB IndustryPacks · 4.2MB node_modules · 3MB BusinessComponents
  precomputed/      4.1 MB   414 pack bundles, gzipped (10.5MB → 2.5MB)
  templates/        1.3 MB   web-db-user, forge's own
  scripts+docs      140 KB
```

The build runs the tests and `forge precompute` first — an archive built on a stale
projection would ship a component menu that disagrees with the components beside
it.

Three things it drops and one it learned not to:

- **10 of 13 indexes.** `search-business-fragments.mjs` is the only consumer of
  `manus-{entity,action,relation,role,rule,state-flow,view,visual,workflow}-index`
  and forge never calls it; the same facts ship resharded in `precomputed/packs/`.
  `manus-knowledge-index` is named only in a comment. Saves 3.3MB.
- **Per-pack `knowledge.json`** and **`BusinessComponents/examples`** — neither is
  read by an installed flow.
- **playwright-core's `lib/vite` and `types`** — 4.3MB of trace viewer and `.d.ts`
  that headless Chromium never loads.
- **Not the scripts.** The first build shipped only the 51-module import closure and
  the installed package died on `ENOENT: verify-generated-app.mjs`: `createViteApp`
  *copies* it into the generated app's `.manus/quality/`, a runtime data dependency
  no import graph can see. All 70 ship; the closure is reported, not enforced. The
  trimming was worth 200KB against a 26MB pack directory — being wrong about it
  cost a broken install.

Verified by installing the archive to a clean directory and running it there:
`brief` (reading gzipped bundles) → `scaffold` (real Vite app with `server/db.ts`,
`drizzle.config.ts`, `client/src/App.tsx`, brief resynced to the shipped contract) →
`cost` → `cards`.

## The defect that made the whole design a lie

A scaffolded app contained **zero business components and four of the 53
primitives**. The brief advertised 230 importable from
`@/manus-business-components/<category>/<Name>` and 53 from `@/components/ui/<name>`,
and every one of those imports resolved to nothing.

`create-vite-app` prunes template modules nothing imports; the compiler-led pipeline
puts them back inside `complete-batch`, which forge had deleted along with the rest
of the batch machinery. So the only thing a model could ship that compiled was
hand-rolled JSX — a memorial page built from `<section className="hero">` and a
hand-written `<form className="search-box">`. Not a model ignoring the library. A
model that could not reach it.

The SKILL.md line *"Nothing has to be used… a page that reaches for none of the
library is a legitimate answer, not a defect"* made it worse: it rationalized the
failure instead of exposing it.

Three changes:

- **`forge install <root> [Name...]`** materializes what the product imports. Each
  business component arrives as an entry *file* whose import closure is walked, so
  its shared base and contracts arrive as individual modules — copying the
  component's own directory alone is recorded upstream as "worse than not copying
  them", and copying whole `shared` directories is forbidden. Primitives follow the
  imports of both the pages and those components.
- **A `library` gate in `forge verify`.** An import resolving to nothing **fails**.
  A product importing no business component at all **warns** — a simple product may
  be right to compose from primitives, but it must never be a silent outcome.
- **The guidance inverted.** Compose from the library first; native JSX is the
  exception for a structure nothing indexed expresses, not the starting point.

Verified on a scaffolded app: before, all four probe imports were missing; after
`forge install`, `EntityList`, `KanbanBoard`, `badge` and `table` all resolve, and
so does every import `EntityList` itself makes.

## The end-to-end run

One prompt, taken all the way: brief → scaffold → authored pages → install → verify →
a real browser.

**What it found first.** The scaffolded app **could not build at all**. The compiled
product imports `EntityForm`, `EntityList`, `KanbanBoard` and the contracts barrel
itself, and none of them existed:

```
Could not load client/src/manus-business-components/core/EntityForm
  (imported by client/src/pages/Home.tsx)
```

Every forge scaffold was dead on arrival. The earlier claim that `scaffold` produced
"a real Vite app" was checked by listing files, never by building one. `scaffold` now
runs `install` itself — the compiled product's own imports are knowable there, so it
was never the model's job.

**What the authored run produced.** Three files written against `brief.md`:
`app-chrome.tsx` (shell topology), `contract-queue-1.chrome.tsx` (the family's
presentation region, composed from `Card`, `Badge`, `Separator`), and the family's
`surfaces` appearance knobs. Verified in headless Chromium on both routes:

```
/treatment-board              data-view-id=treatment-board
/treatment-plan-management    data-view-id=treatment-plan-management
data-view-target  ×2      data-role-switcher  present
data-business-action      open-form, select-record, transition ×4
console                   clean
```

The page renders the authored lifecycle band (草拟 → 已批准 → 处置中 → 已完成 → 已拒绝)
above the compiled `KanbanBoard`, which shows real records in Draft / Approved /
In progress columns. Component-composed, not hand-rolled.

**Two gates were wrong and the run proved it.**

- `markers` grepped for a literal `data-view-id="..."`. The compiled shell writes one
  binding, `data-view-id={activeView?.id}`, that resolves per route — so the gate
  reported both Views as missing on an app whose markers a browser found seconds
  later. It now recognises a bound marker, still fails when there is no marker at
  all, and leaves the per-View question to the browser pass, which is the only stage
  that can answer it.
- `typecheck` blocked on a pristine scaffold. Three errors come from the compiler's
  own output — `Home.tsx` passes `{id,label}[]` where `KanbanBoard` declares
  `readonly KanbanColumn[]`, and the scaffolded chrome stub exports only a default
  while `index.ts` types the module as `{ surfaces?: … }`. Vite builds anyway because
  esbuild does not typecheck. Errors in authored files now block; errors in compiled
  output are reported as upstream, because a gate that can never pass is not a gate.

**Two defects the screenshot shows, both upstream, neither fixed here.**

- Relation fields render their raw fixture identity — `关联观察 demo-pestobservation-1`,
  `负责人 demo-reference-1` — instead of the referenced record's label. This run never
  authored a planning response, so the scaffold's own placeholder identities shipped.
- The Kanban column headers are English (`Draft`, `Approved`, `In progress`) inside an
  otherwise Chinese product: the contract's state values arrive untranslated and
  nothing localizes them at the surface.

## The preview lifecycle

`run-browser-qa` picks a free port, spawns the dev server with `PORT=<n>`, then
waits on `<n>`. The template's server does not agree to that: on collision it
shifts and says so on stdout — `Port 4190 is busy, using port 4191 instead` — while
the parent goes on watching the abandoned port. If something foreign answers there,
`waitForPort` succeeds against the wrong server and the run dies with
`PREVIEW_TARGET_UNSERVICEABLE` naming a URL this app never served. Reaping does not
help: it only kills the preview recorded for *this* app root, and the squatter is
usually another.

The shift is opt-in now. A named `PORT` is the port someone pointed a browser at, so
the template's server waits it out and then exits with `PORT_IN_USE` rather than
serving one port over — where a stale generated app usually answers, with the same
shell and the same collector, until it exits. Forge sets `MANUS_PORT_MAY_SHIFT=1`
for its own preview, because it is the starter that reads the bound URL back out of
the log instead of assuming it.

So forge owns its preview. The port is not decided, it is **read** — start the
server, watch its log until it announces the URL it actually bound, verify that URL
serves this app's shell, and hand it to `collect-browser-qa <appRoot> <url>`, which
takes an explicit target for exactly this reason. The preview is stopped by process
group in a `finally`, because a detached one outlives an interrupted run and becomes
the next run's squatter. A shift is reported as `shiftedFromRequestedPort` rather
than absorbed.

Verified under a real collision — 4310 was already held by another process:

```
preview: { url: "http://127.0.0.1:4311" }
browserQa: ran, 6/6 primaryTaskFlows passed
  mutation-create-persisted-treatment-board   passed   (record created, reloaded, confirmed)
  mutation-update-form-treatment-board        passed
```

## What browser QA then found

Three defect classes, and the attribution matters:

**Mine, fixed.** `fields` overrides on both surfaces broke them — the `EntityList`
rendered none of the six columns the override named
(`did not render declared field planname…`). And a card titled `审批规则` collided
with the declared label of `submit_TreatmentPlan_approval_policy`, so it was read as
that command and failed as inert. Renamed to `谁可以批准`; both cleared.

**Upstream, not fixed.** `role-update-action-mismatch` for all four roles on
`treatment-board`, `state-transition:treatment-board:missing-control`, and an inert
`Rejected` column header. Removing every one of my overrides from that surface
leaves them **byte-identical**, so they are the compiled `KanbanBoard` binding, not
this run. Same root cause as the pre-existing typecheck error: the compiler passes
`{id,label}[]` where the component declares `readonly KanbanColumn[]`, so the
columns render and their per-column actions do not.

## Forge owns its preview

`run-browser-qa` decides a port, spawns the dev server with it, and waits on that
port. The template's server does not agree: on collision it shifts and says so —
`Port 4190 is busy, using port 4191 instead` — while the parent goes on watching
4190. If something foreign answers there, `waitForPort` succeeds against the wrong
server and the run dies with `PREVIEW_TARGET_UNSERVICEABLE` naming a URL this app
never served. Reaping does not help: it kills the preview recorded for *this* app
root, and the squatter is usually another one.

The shift survives only as an opt-in (`MANUS_PORT_MAY_SHIFT=1`, which forge sets for
its own preview): a `PORT` named by anyone who does not read the log back — a
platform proxy, a hand-typed `PORT=4399 pnpm dev` — now exits with `PORT_IN_USE`
instead of serving one port over.

So forge does not decide the port, it **reads** it. `scripts/preview.mjs` starts the
server, watches its log until it announces the URL it actually bound, probes that
URL for this app's client shell, and hands it to `collect-browser-qa <root> <url>` —
which takes an explicit target for exactly this reason. The preview is stopped by
process group in a `finally`, because a detached survivor is what squats the next
run.

Verified under a real collision: with the requested port already held by a foreign
process, forge bound 4311, read it from the log, and browser QA ran.

## What browser QA then found

```
verdict: ok        typecheck warn · build pass · markers pass · library pass
primaryTaskFlows   6 / 6 passed
consoleErrors      none
```

The passing flows are real: `mutation-create-persisted-treatment-board` created a
record, reloaded it, and found it still there.

Three findings were mine and are fixed:

- Six `routeStateFailures: treatment-plan-management did not render declared field
  <planname|observation|method|owner|scheduleddate|status>`. The `fields` override in
  the family's `surfaces` — meant to reorder columns — dropped every one of them.
  Removed.
- `inertActionFailures: 审批规则` — a card heading whose text is a declared action
  label on this contract (处置计划审批规则), so it read as a business command with no
  result. `data-business-utility` alone did not clear it; the text had to stop
  colliding. Renamed to 谁可以批准.

Six remain, and they are not this run's. Stripping every authored override from
`treatment-board` reproduces them identically:

```
identityFailures    role-update-action-mismatch:{admin,manager,operator,tenant_admin}
                    :view=treatment-board:expected=true:actual=false
routeStateFailures  state-transition:treatment-board:missing-control
inertActionFailures Rejected            (an empty Kanban column header)
```

All on the `KanbanBoard` view, and the same component is the one `tsc` complains
about — the compiler passes `{id,label}[]` where `KanbanBoard` declares
`readonly KanbanColumn[]`. One upstream binding bug plausibly explains the type
error, the missing update control, the missing transition control and the inert
column header together. Not fixed here: it is the other skill's compiler.

## The run that gave up, and why it was right to

A recorded run reported: *"Forge 的离线索引缺失，无法完成脚手架；我将保留需求，改用
Verdent 托管全栈方案继续实现"* — forge's offline indexes are missing, so it kept the
requirements and rebuilt the product another way. The result was a hand-rolled
`src/App.tsx`: `<section className="hero">`, a hand-written `<form className=
"search-box">`, no entities, no state machines, no permissions, no components.

The diagnosis was correct and the failure was this skill's, twice:

- **The package drops 10 of 13 indexes on purpose** — their content ships resharded
  into `precomputed/packs`. But `resolve-domain` and `knowledge-brief` still fall
  back to reading them when a bundle is missing. That fallback exists for an unbuilt
  checkout; in a package it reads files that were deliberately left out. So a missing
  `precomputed/` produced `Index not found: …/manus-entity-index.jsonl[.gz]`, which
  reads exactly like "this skill's offline indexes are missing."
- **`SKILL.md` interpolated `$SKILL_ROOT` and never set it.** The compiler-led skill
  resolves it across four install locations in five lines; this one assumed it.
  Unset, every command became `node /forge.mjs`.

Three changes:

- **`forge doctor`** is now the first command in the flow. It checks the shared
  corpus, the precomputed projections, the three shipped indexes, the component
  library, the packs and the template, and names the fix for each failure.
- **The fallback states its real cause.** `FORGE_PROJECTIONS_MISSING` says the
  bundle is absent *and* that the index fallback cannot work in a package, instead
  of naming one missing file.
- **Both say what not to do.** "Do not work around this by building the product by
  hand. A hand-rolled app has none of the entities, state machines, permissions or
  components this skill exists to apply." An agent that hits an unexplained error
  mid-flow will rationally switch to something that works; the fix is a check it can
  run *before* the first command, and an instruction for when it fails.

`SKILL.md` now opens with the four-location `SKILL_ROOT` resolution and
`node "$FORGE" doctor`.

## Telling a forge app from a hand-built one

`forge doctor <app-root>` answers it, because the same hand-built app was twice read
as this skill's output:

```
$ forge doctor ./some-app
verdict: not-forge-built
  FAIL router:              react-router-dom is present; forge apps use wouter
  FAIL domain runtime:      server/manus-domain (tRPC domain API)
  FAIL contract:            industry/final-app-definition.json
  FAIL client layout:       client/src (a flat src/ is not this template)
  FAIL business components: client/src/manus-business-components
```

**`lucide-react` is not the tell.** It is shadcn/ui's icon library, it ships in
`templates/web-db-user`, and 19 of the 53 base components import it — an icon import
proves nothing either way. The frame around it does: forge apps route with `wouter`,
resolve `@/` to `client/src`, and carry `server/manus-domain` plus
`industry/final-app-definition.json`. A file importing `react-router-dom` from
`../types` in a flat `src/` was built by something else.

## Can an authored page use an arbitrary business component?

Yes, and proving it surfaced two more defects in the same family as the first three.
The run followed the flow the Skill prescribes — `forge search "approval chain"` →
`forge cards ApprovalChainView` → write the import → `forge install` → gates — and
`install` picked the component out of the import and copied it with its
`enterprise/shared` closure.

**The card was not self-sufficient.** `chains` types as
`readonly { …; steps: readonly ApprovalChainStep[] }[]` and the card stopped there.
`ApprovalChainStep` is declared four lines above in the component's own file, which
this Skill tells the model not to open on the grounds that `componentApi` is
complete. It was not. Cards now inline the types their bindings name, following
references transitively and printing nothing else.

**`requiredInputs` did not follow `extends`.** The card said `required: ['chains']`.
A page passed `chains` and the browser threw `Cannot read properties of undefined
(reading 'status')` from inside the component: `ApprovalChainViewProps extends
EnterpriseServiceBaseProps<…>`, whose `state`, `labels` and `permissions` are all
non-optional. The binding-shape half of the card already merged an interface with
its base through `buildTypePool`; the required-input half never got the same
treatment. It does now:

```
ApprovalChainView   required: ['chains', 'labels', 'permissions', 'state']
EntityList          required: ['fields', 'labels', 'permissions', 'records', 'state']
```

That is the third recurrence of one failure: a card that names a binding it does not
fully describe — first untyped, then one name with two incompatible shapes, now a
type that stops at the inheritance boundary.

**Then the gates did their job.** With the four props passed, `tsc` failed on the
authored file — `BusinessPermissions` also needs `canCreate`, `canUpdate`,
`canDelete` — and blocked, while the compiled output's own errors stayed warnings.
Completed, the component renders: three approval steps with their actor labels and
`current` / `pending` badges, beside the primitive-composed lifecycle band and above
the compiled `KanbanBoard`.

```
verdict: ok   typecheck warn · build pass · markers pass · library pass (business=2, primitives=5)
```

## doctor said ready and brief died anyway

A memorial prompt, run in the field:

```
forge doctor  → ready, 9 / 9 pass
forge brief   → FORGE_PROJECTIONS_MISSING: no precomputed pack bundle for
                tob/digital-memorial-operations
```

The run reported the contradiction and stopped — correctly, and only because the
Skill now forbids hand-building. Both halves were this skill's fault.

**precompute derived coverage from the wrong set.** It listed packs from the
entity/view indexes; the matcher chooses from the industry index. Two of 416 packs
were in the second set and not the first — `tob/digital-memorial-operations` and
`toc/digital-memorial-portal`, both rewritten upstream without their derived indexes
being rebuilt. Their own `app-definition.json` had five entities and eight views the
whole time. Coverage is now taken from the selectable set, and a pack the indexes do
not cover is built from its own definition (`derivedFrom: "app-definition"`, and the
manifest reports `packsDerivedFromDefinition` so a growing number is visible).

**doctor sampled instead of checking.** It read one hardcoded bundle,
`tob__agriculture-inspection.json`, found it, and reported ready. A readiness check
whose sample happens to pass is worse than none: it turns a clear failure into a
contradiction, and a contradiction is what makes a run give up. It now enumerates
every selectable pack:

```
FAIL precomputed — 1 selectable pack(s) have no bundle, so a prompt resolving to
                   one of them cannot be briefed: tob/digital-memorial-operations
```

That is the fifth recurrence of one shape: **a stage assumed a precondition instead
of checking it.** Missing components, missing dependencies, an assumed `SKILL_ROOT`,
an unreachable index fallback, and now a sampled coverage check.

## When a prompt matches no pack at all

The bundle-coverage fix answered "the pack exists but has no bundle". It does not
answer "no pack fits the request", and that case is worse because it is silent:

```
'asdfghjkl qwerty zxcvbn'  → toc/professional-landing  1 entity  status: generic-fallback
'冷链仓储温控管理平台'        → toc/professional-landing  1 entity
'律师事务所官网'             → toc/professional-landing  1 entity
```

The resolver never fails; it degrades. Forge ignored `status` entirely and built a
brief from a landing-page pack for a cold-chain operations system — no state
machines, no workflows, no permissions, and not a word about it.

**It cannot be decided automatically.** For `律师事务所官网` the fallback is correct.
The audience scores are `undefined` on a fallback, so there is no signal that
separates a brochure request from an operations one; only the reader of the prompt
knows. So forge reports and names the recovery rather than guessing:

```
WARNING: NO INDUSTRY PACK MATCHED — this brief is a generic fallback
weakMatch: { pack: toc/professional-landing, entityCount: 1, lifecycleCount: 0,
             decide: "If the product only presents content, this is fine. If it has
                      to persist and progress business records, ... author a local
                      pack from the request instead." }
recovery: pack-authoring-required — 3 files, 2 schemas, and the retry command
```

The recovery is executable, not just described: `--local-pack <toc|tob>=<dir>` feeds
an authored pack through the same join. Proven end to end by writing one for the
cold-chain prompt — its state machine reaches the brief with transitions intact:

```
### ColdZone — 温区
lifecycle status: normal | warning | excursion
  normal -> warning (触发预警)
  warning -> excursion (升级为异常)
  excursion -> normal (恢复正常) [completed]
```

## The run that walked into the other pipeline

```
$ node "$SKILL_ROOT/assets/manus-web-dev/scripts/manus-app-workflow.mjs" next-batch .../generated-app
{"status":"failed","code":"PAGE_FAMILY_PLAN_INVALID",
 "errors":["PAGE_FAMILY_PLAN_INVALID: large apps require 6-10 page families"]}
```

Forge never asks anyone to run `next-batch`. The run got there because `scaffold`
returned the upstream handoff verbatim — including
`afterAuthoringCommand: node .../manus-app-workflow.mjs plan-ui` — and following it
leads to `next-batch` and to a gate belonging to a flow forge does not use.

**Emitting another pipeline's commands is how a run ends up in another pipeline.**
The fixture step it was pointing at is real; the vocabulary had to be this one's.

- `forge fixtures <root>` prints what to write: the template, each entity's declared
  states, the field definitions, and the rules.
- `forge fixtures <root> --apply` validates before applying and runs `plan-ui`
  internally. It rejects exactly what shipped in the screenshots — a
  `demo-treatmentplan-1` identity, a status outside its field's declared options, a
  declared state with no record:
  ```
  blocked FIXTURES_INVALID
    - TreatmentPlan: planName="demo-treatmentplan-1" is a placeholder, not a record of this business
    - TreatmentPlan.status="NotAState" is outside its declared options (Draft|Approved|In progress|Done|Rejected)
    - TreatmentPlan: no record in state "Approved"
  ```
- `scaffold` returns `nextStep: { run: "forge fixtures <root>" }` and no foreign
  command. A test strips comments from the return block and asserts none reappears.

Two more fixes came out of the same run:

**`REQUIREMENT_VIEW_GAP` now offers the recovery.** The memorial prompt blocked on
"explicit PRD leaf needs a reachable view:* mapping" and stopped there. When every
blocker is a requirement gap, the pack simply cannot express what was asked for —
the same situation as a prompt that matched no pack, and it now gets the same
`pack-authoring-required` handoff.

**`scaffold` installs dependencies.** Nothing did, so `verify`'s typecheck and build
failed on a missing toolchain — after the model had written every page, the most
expensive moment to discover a missing precondition. pnpm first (the template has a
lockfile and `npm install` fails it with ERESOLVE), npm with `--legacy-peer-deps` as
the fallback, `--skip-install` to opt out, and the result is reported rather than
thrown so an offline machine still gets a scaffolded app and a named reason.

## COMPONENT_MATERIALIZATION_MISSING: sonner

```
$ manus-app-workflow.mjs complete-batch .../generated-app
COMPONENT_MATERIALIZATION_MISSING: sonner (no .../assets/manus-web-dev/templates/
web-db-user/client/src/components/ui/sonner … if this is a standard primitive,
the installed Skill is incomplete — reinstall it into a clean directory)
```

The path is `assets/manus-web-dev/templates/`, which **this package deliberately does
not ship** — forge's template lives in the skill's own `templates/` directory. So the
error's advice is wrong here: reinstalling changes nothing. The run was in the wrong
pipeline, reached by the same leaked-command path fixed above.

Checked rather than assumed, because every end-to-end run in this README had been
done in the repo, where that directory exists:

- Only `nextMaterializedViewBatch`, `completeMaterializedViewBatch` and
  `finalizeManusApp` resolve `WORKFLOW_ASSET_ROOT/templates` — `next-batch`,
  `complete-batch`, `finalize`. Forge delegates none of them; it uses `preflight`,
  `plan-ui` and `collect-browser-qa`.
- The whole flow was then re-run **from the unzipped package**, which has no shared
  templates directory: `brief → scaffold` (deps installed by pnpm) `→ fixtures →
  fixtures --apply → verify: ok`.
- A test pins the boundary in both directions: it asserts those three functions are
  the only consumers of the shared templates, so a new one would fail the build, and
  that `stages.mjs` delegates none of the three.

`forge doctor <app-root>` now recognises the situation instead of leaving the reader
with misleading advice:

```
wrongPipeline: This app has been driven through the compiler-led pipeline
               (next-batch), which forge does not use.
note:          … that advice does not apply … Reinstalling changes nothing.
instead:       forge fixtures <root> → author → forge install <root> → forge verify <root>
```

`.manus/ui-plan-receipt.json` is deliberately not a marker — forge's own
`fixtures --apply` runs `plan-ui` and writes it.

## The reach the author actually had

The Skill's first sentence was "nothing here composes a page for you", and it was
half true. `forge scaffold` delegated to `createViteApp`, which builds the runtime
*and* compiles a product surface: a `client/src/pages/Home.tsx` the plan marks
`authoring: 'compiled'` ("the shell stays frozen"), a `client/src/views/families/`
tree, a `client/src/runtime/` contract projection, and a page-family machine that
decides which records, which actions and which permissions each View renders.

`stages.mjs` then wrote the boundary down as a regex:

```js
// Files the model is responsible for. Everything else in `client/src` is compiled
// output it did not write and cannot edit.
const AUTHORED = /client\/src\/views\/families\/(app-chrome\.tsx|[a-z0-9-]+\.(chrome\.tsx|ts))$/u;
```

That is not a comment; the typecheck gate enforced it — errors inside the regex
blocked, errors outside it warned. So the author's reach was one chrome file per
family plus a `surfaces` map of appearance knobs, and the end-to-end run in this
README is what that produces: three files, and a lifecycle band rendered *above* a
compiled `KanbanBoard`. Its `fields` knob — the one lever it had — dropped all six
declared columns when it was used, and six of its QA failures reproduced
byte-identically with every authored override stripped out.

**The runtime half is kept and the surface half is deleted.** `openShell` runs
between `createViteApp` and the first read of the client. It removes `Home.tsx`,
`Home.test.tsx`, `views/`, `runtime/` and `ComponentShowcase.tsx`, and writes:

| | what it is |
|---|---|
| `client/src/contract.ts` | entities, state machines with transitions, roles with entity permissions, actions, Views with `path` / `archetype` / `regions` |
| `client/src/business/` | `usePermissions`, `useTransitions`, the record hooks, and `ViewRoot` / `ViewLink` / `ActionButton` / `FieldPair` / `RoleSwitcher` / `ViewNav` |
| `client/src/App.tsx` | one route per View, and unstyled navigation |
| `client/src/pages/views/<id>.tsx` | one empty page per View, carrying its markers and its contract facts |

The catalog is still passed to the compiler even though its output is thrown away.
Withholding it is the obvious saving and is not survivable: `resolveCatalogClosure`
throws `Unknown business component: <name>` for every component the compiler
selected, so an empty catalog fails the scaffold rather than shrinking it.

`AUTHORED` inverted into `isAuthoredPath`: everything under `client/src` is the
author's except `_core`, `components/ui`, `business`, `lib`, `hooks`, `contexts` and
the generated `contract.ts`. A pristine scaffold used to fail `tsc` with three
errors from the compiler's own output. It now passes with none, verified on a real
scaffolded app with its dependencies installed.

### The 230 business components are gone

They shared one props contract — `fields`, `labels`, `permissions`, `state` — and
every recorded defect in the layer was one shape: a card naming a binding it did not
fully describe, first untyped, then one name with two incompatible shapes, then a
type that stopped at the inheritance boundary. That contract is now `@/business`,
where the same facts come from the server rather than from a prop the page has to
assemble correctly. `forge search` and `forge cards` went with them; 53 primitives
with their capabilities cost ~550 tokens and fit in the brief whole.

The always-identical half of the brief went from **4,719 to 1,745 tokens**. That
saving is real and it is not the point: what it buys is that the layer whose bugs
the author could not reach no longer exists.

Honestly stated: nothing replaces `KanbanBoard`, `GanttView`, `CalendarView`,
`MapView` or `PivotTable`. A product that wants one now builds it from primitives,
and that work — and its variance — moved from the library to the model.

### Four defects the browser found, all in the new layer

Static gates pass on an app that is still wrong, so this was run through headless
Chromium on both viewports before being called done.

- **A bare role id switches nothing.** `resolveTestPersona` splits the persona header
  on `:` and returns null when either half is missing; a null persona falls through
  to the local demo actor. `switchTo('operator')` therefore changed the records on
  screen and not the identity, silently. It writes `persona-<role>:<role>` now.
- **`utils.invalidate()` did not refetch the actor query.** Observed directly: after
  a switch exactly one request went out, and it was `list`. `data-active-role` held
  the previous persona indefinitely. The actor query is refetched explicitly.
- **`aria-pressed` is invisible to QA.** It reads `data-selected-role` on the
  switcher, or a `select`'s value, or `aria-selected` / `data-state="checked"` on the
  option. Correct ARIA and a failing gate are not the same predicate.
- **`visibleViewIds` is not "the views this role can see".** It returns the views an
  explicit visibility *rule* grants — additive, and empty in the ordinary case.
  `ViewNav` filtered by it and rendered nothing, which QA read as every route being
  unreachable. It reads `CONTRACT.navigation[].roles` instead, where an empty list
  means everyone.

The first three were each a plausible-looking control that worked when clicked by
hand. None would have been found by a static gate, and two of them were found only
after a wrong theory about the same symptom.

## The pack was a ceiling, and it was never supposed to be

Four defects, one shape: the offline industry knowledge was being enforced as a limit
on the product instead of supplied as a floor under it.

Every pack ships an `authorityGuard` that disagrees, in as many words:

> If the explicit user prompt requests business changes, the generation AI **may
> update** entities, fields, relationships, statuses, transitions, workflows,
> authentication, owner scope, role permissions, and Action authority together.

The knowledge said "supplement". The execution said "limit". These four close the gap.

### The prompt was not participating in its own domain model

`entityNamedByPrompt` was `prompt.includes(label)` and nothing else, which is the
wrong direction for the half of the corpus that is Chinese: pack labels are compound
nouns and prompts use the plain word. `逝者纪念档案` is not a substring of a prompt
saying 逝者; `纪念照片` is not one of a prompt saying 照片.

Measured on a memorial prompt that names all five of its entities in plain words —
逝者、照片、记忆、评论、蜡烛、献花 — **all five came back `pack-supplement`.** Not one
`prompt`. And provenance is what the entire scope decision runs on: a supplement may
be pruned, a prompt-named entity may not, and the supplement budget shrinks as
prompt-named entities grow. Reading `prompt` as `pack-supplement` everywhere meant
the user's own words had no influence on which entities the product ended up with.

Labels are now also broken into the CJK runs a prompt would actually use, filtered
two ways: a fixed list of grams generic enough to appear in any prompt of any industry
(`管理`, `系统`, `平台`), and a per-pack discriminative filter — a gram carried by more
than half the pack's own entities picks none of them out. `销售` is in four of five
CRM entity labels and proves nothing; `线索` is in one and proves that one.

```
逝者纪念档案 → prompt      纪念照片 → prompt      追忆记忆 → prompt
蜡烛与鲜花   → prompt      悼念留言 → pack-supplement
```

Four of five. The fifth is honest: the prompt says 评论 and the label is 悼念留言 —
pure synonym, no character overlap, and not something a gram index can bridge.

`keywords` was **removed** from the terms in the same change, though it looks like it
should help. The offline pass fills it differently per pack: `[name, label]` on the
memorial packs, and on the agriculture pack every field label and every related entity
name as well, so `CropCycle` carries `田块` because it has a plot field. Matching on
that made every entity referencing FieldPlot "named by the prompt" the moment the
prompt said 田块, and the brief then told the model the user had asked for a 传感器读数
they never mentioned. Provenance is a claim about the user's words. Relation closeness
is a real signal with a real home, in `rankSupplements`.

### The integrity gate failed additions

`contractGate` failed on any digest mismatch, and `truthDifferences` — the function
that says *what* broke — only ever detected removals. So an addition failed the gate
with `business truth changed (… added)` and no further detail. An entity the prompt
named and the pack lacked could not be built.

It now fails on loss and passes on addition, naming what was added. The loss half is
unchanged and still earns its place: a real app had three state machines cut from six
transitions to one, every option set halved and a role deleted, with `markers`,
`library`, `coverage` and `build` all passing.

### The supplement budget punished a detailed prompt

`Math.min(SUPPLEMENT_CEILING - named.length, …)` deducted what the prompt named from
the ceiling, so naming ten entities bought `8 - 10 → 0` supplements: describing the
product more precisely got you *fewer* of the pack's own dependencies. A detailed
prompt now gets a flat small budget on top of everything it named, and whatever the
pack holds beyond that is reported as `boundedScope` with the way to get it, rather
than dropped in silence.

### `forge extend`

The command that makes the pack a floor. It takes
`{entities?, views?, navigation?, roles?}` on stdin, validates the whole payload in
one pass, merges additively, recompiles `server/manus-domain/plan.ts`, the conformance
module, `industry/domain-contract.json` and `client/src/contract.ts`, and writes a
page stub per new View.

It is cheap because **the storage layer never had the constraint**: records live in
one generic `manus_records(entity, data, …)` table, not a table per entity, so adding
an entity migrates nothing. The only thing that ever said no was `domainPlan.entities`
— a JSON literal in a generated TS module — and a gate guarding the file it compiles
from.

Two things it refuses to do. It will not redefine or remove anything declared: that
direction is a defect and `contractGate` still fails it. And it will not rewrite
`App.tsx`, which is authored by the time anyone runs this — it reports the routes to
add instead.

One thing it will not leave implicit: **a role with an explicit `entities` map denies
anything not listed.** An entity added without grants compiles, routes, renders an
empty list for every role that is not `access: '*'`, and says nothing about why. New
entities inherit the grants of their relation parent — a child of something a role can
already reach is almost always reachable on the same terms — falling back to read-only
where there is no parent, and the source of every grant is reported.

Proven end to end on a scaffolded agriculture app by adding `WeatherAlert`, an entity
that pack has never carried:

```
forge extend        → WeatherAlert + weather-alert-board, grants inherited from FieldPlot
tsc --noEmit        → clean          vite build → clean
POST create         → "WeatherAlert.plot is required"     (the recompiled plan enforces it)
POST create (full)  → created, v1
POST transition     → 生效中 → 已解除
POST transition     → "Invalid state transition"          (已解除 → 已过期 is not declared)
contract gate       → pass, added: { entities: ["WeatherAlert"] }
coverage gate       → fail, weather-alert-board still holds the scaffold placeholder
```

The state machine of an entity the industry pack never had is enforced by the server
one command after it was described.

## Confidence was the wrong signal

`健身房私教课程排期和会员卡管理` resolves to `toc/toc-fitness` with
`confidence: high`, no warning, and **one entity** in the pack — `Fitness goal
request`. A B2B scheduling and membership system, briefed from a toC landing-page
pack, and the brief reads complete. Probed four prompts and one failed this way
silently; a second (`殡葬用品电商仓储与配送` → `retail-product-catalog`) lost its
industry and kept `confidence: high` too.

The `weakMatch` block catches the *unconfident* wrong match and always did. This is
the other one, and the fix is not a better confidence score. It is a different
question: **how many of the prompt's own business nouns does the resolved domain
account for?**

| prompt | pack | covered | uncovered |
|---|---|---|---|
| 健身房私教课程排期和会员卡管理 | `toc/toc-fitness` | **0** | 课程 排期 会员 |
| 殡葬用品电商仓储与配送 | `tob/retail-product-catalog` | **0** | 仓储 配送 |
| 血液透析中心排班和耗材管理 | `toc/professional-landing` | **0** | 血液 中心 排班 |
| 光伏电站运维工单和发电量报表 | `tob/solar-farm-operations` | 13 | 站运 报表 |
| 农业巡检…田块…病虫害观察 | `tob/agriculture-inspection` | 25 | 审批 |
| 数字纪念馆…逝者…照片…记忆 | `toc/digital-memorial-portal` | 12 | 数字 搜索 上传 |

0% against 80%+. The threshold sits at half with the whole gap as margin. `brief`
reports it as `coverage` and raises `INDUSTRY PACK UNDER-COVERS THIS REQUEST`; the
three outcomes are `derive` (wrong industry), `extend` (missing pieces) and proceed
(the prompt names its domain in words no pack uses).

The nouns are filtered through a dictionary built from the corpus itself — the entity
labels, field labels, view titles and role labels of all 416 packs, ~16.7k grams.
Without it an 80-character prompt yields ~108 grams of which ~92 are fragments (做一,
个数, 字纪, 馆网), and a candidate list that is 90% noise is one nobody reads.

### The measurement moved to where it can still change something

`forge reconcile` used to require a scaffolded contract, so it fired *after* the
database and the domain API had been built from the entity set it was checking. It
now falls back to the brief's own entities and reports `scope: brief` or
`scope: scaffolded-contract`, and names the right recovery for where the run actually
is — before scaffold, a wrong pack is still cheap to replace.

Proven end to end on the fitness prompt: `brief` warns at 0% coverage, `reconcile`
confirms pre-scaffold, `derive` authors the real domain from the request (3 entities,
2 lifecycles, 2 roles, all `prompt` provenance), and `reconcile` re-run goes from 0
covered to 5, leaving one verb fragment.

### `repair` can count rounds, and that is all it can do

Forge cannot make the edits, so it cannot drive the loop. What it can do is refuse to
let a run believe it is converging when it is not: each `repair` records the
observation's failure fingerprint, keyed on the browser pass's mtime rather than on
the failures themselves — a stall produces a *new* observation with the *same*
fingerprint, and deduping on the fingerprint would swallow exactly that case. Two
unchanged rounds returns `stalled`, stops offering a next step, and says that a third
pass at the same files will not move them.

What it deliberately does *not* count is rounds against a budget. A cap fires on a run
that is working: a sixth round closing four failures is a loop finishing, and stopping
it there ships the defects the seventh would have fixed — and reads, to the run, as a
rule it must obey rather than a measurement it could argue with. So the only other stop
is `not-converging`: three rounds in which the failure count never went below its best,
which is churn (one closed, one opened) that the fingerprint check cannot see. It still
names the next step; it says the count has flatlined, not that the run is out of turns.

## Advertised and absent, closed at the root

Five recordings of one defect:

- a brief advertised 230 business components and a scaffold contained **zero**, so
  every recommended import failed and the only shippable answer was hand-rolled JSX
- `complete-batch` died on `COMPONENT_MATERIALIZATION_MISSING: sonner`
- the template's README *and* `references/maps-integration.md` both told an author to
  import `MapView` from `client/src/components/Map.tsx`, which `create-vite-app` had
  pruned out of every generated app
- restoring that one file reproduced the defect one layer down:
  `Cannot find module '@/hooks/usePersistFn'`
- measured across the shipped docs: **six of ten** documented `client/src` paths did
  not exist in a generated app

Same shape every time. What the Skill *promises* and what `scaffold` *leaves on disk*
are produced by different code with no shared truth, and nothing compared them. Each
was found by a model that tried an import and failed — the most expensive moment
available, and the one where the honest reading ("this library is unreachable") looks
exactly like the dishonest one ("I should write this by hand").

`scripts/inventory-integrity.mjs` compares them, at `scaffold`, before a page is
authored. Two classes of promise, because they are kept differently:

| | how the promise is kept | what is checked |
|---|---|---|
| materialized | `@/components/ui/<name>` arrives when something imports it | the template can produce all 53 |
| on disk | `@/contract`, `@/business`, `@/components/structures`, `@/components/Map` | present in the app, **and their import closure with them** |
| documented | anything the shipped README and `references/*.md` name | present in the app |

The third row is read from the prose rather than declared, because a declared list
would drift the way the prose drifted from the disk. Its exception list is three
entries and each carries its reason — `pages/Home.tsx` is the compiled shell
`openShell` deletes, `pages/FeatureName.tsx` is a placeholder name in a sentence. An
exception list without reasons is where defects go to hide.

It found three on its first run that nobody had reported: `AIChatBox`,
`DashboardLayout` and `DashboardLayoutSkeleton`, named in the README exactly as
`Map.tsx` was and absent exactly as it was. All four are copied now, with
`client/src/hooks` behind them.

The gate is also the regression test. Deleting `Map.tsx` from a scaffolded app fails
it by name, and it says whose defect it is — *"forge's, not the run's, and it is not
repaired by writing the surface by hand"* — because the recorded recovery from an
unreachable library was to build the surface by hand and call it done.

## Status

Built, tested, and run end to end:

- `forge brief` — pack resolution, entity extraction with `prompt` /
  `pack-supplement` provenance, relation-ranked supplements for sparse prompts,
  per-entity knowledge join, primitive menu, authoring contract, self-measurement
- `forge menu` — the primitive inventory
- `forge scaffold` — contract projection, forced `web-db-user`, bootstrap,
  preflight, a real Vite app on disk with `server/`, `drizzle/` and the tRPC domain
  API, and then `openShell`: the compiled surface deleted and `contract.ts`, the
  business layer, the routing shell and one empty page per View written in its
  place. Stops at `planning-required` for fixture authoring.
- `forge verify` — the five static gates and the browser pass, both run here against
  a real scaffolded app: `tsc` clean, `vite build` clean, markers, imports and
  coverage passing, and headless Chromium driving both viewports
- `forge cost` — the two-part ledger
- `forge extend` — additive contract changes, recompiled into the domain API
- `forge reconcile` / `forge derive` / `forge repair` — coverage, authored domains,
  and the grouped repair plan with round tracking
- `forge` inventory gate — every advertised import checked against the scaffold
- 88 tests in `tests/forge.test.mjs`

## Known gaps

- **Fixture authoring is a model round trip.** The pack declares each entity's
  states; somebody has to write records plausible for the business. A recorded run
  that filled them deterministically produced `蜡烛-state-3` — a value outside its
  own field's closed option set, printed as a card's label.
- **The repair loop is reported, not driven.** `forge repair` groups the browser
  pass's findings by the file that has to change and tracks rounds — two unchanged
  rounds returns `stalled` and stops offering a next step, and three rounds without
  the failure count reaching a new low returns `not-converging`. Rounds themselves are
  unbudgeted. It cannot make the edits, so it cannot iterate; what it can do is refuse
  to let a run believe it is converging when it is not — and refuse to stop one that is.
- **Seven structures, and the bar for an eighth is high.** `KanbanBoard`,
  `GanttChart`, `ScheduleCalendar`, `EntityForm`, `RecordFields`, `LifecycleStepper`
  and `MapView` ship in `@/components/structures` (and `@/components/Map`). The
  measurement that put them there also says what an eighth has to clear: of the 230
  business components, 149 were a label on a shared frame and the survivors averaged
  five tags of their own, so "an author would find this slow" is not enough — it has
  to be something they would get *wrong*.
- **The packaged skill runs; the packaged skill has not authored a product.**
  `brief → reconcile → scaffold` runs end to end from a clean unzip of
  `dist/dajgo-forge.zip`, and a scaffolded app typechecks, builds and passes the
  inventory gate. What has never happened in one pass is the whole of it —
  `fixtures --apply`, a model authoring every page, `verify`, `repair` — with a model
  in the loop rather than pages written here by hand.
- **No resume.** An interrupted run restarts. The main skill's `RUN_IN_PROGRESS`
  lease has no equivalent here.
- **No existing-app mode.** New apps only.
- **Model-side tokens are still unmeasured.** The ledger is wired and the artifact
  half is real, but nothing here has run a model through both pipelines.
- **Two packs the matcher misses.** `冷链仓储温控管理平台` resolves to
  `toc/professional-landing` rather than `tob/cold-chain-warehouse-operations`: the
  prompt hits one of that pack's `requiredKeywords` (冷链) and `minHits` is 2, even
  though the pack's own entity labels contain 仓储 and 温控. `幼儿园招生管理` misses
  `tob/childcare-enrollment-operations` outright — that pack's vocabulary is 托育 /
  入园 and contains neither word. Both are pack keyword-coverage gaps upstream, not
  prefilter artifacts: the full matcher gives the same answer. Left unchanged rather
  than papered over, because changing selection scoring is the other skill's call.
- **Short prompts can block preflight, upstream.** `建一个保险理赔工单系统，要审批流和角色权限`
  fails with `PREFLIGHT_ERROR: Persistent apps require at least one accepted
  requirement` — `extractExplicitRequirements` finds no enumerated clauses in it.
  The compiler-led pipeline fails identically on the same prompt
  (`BOOTSTRAP_PREFLIGHT_BLOCKED`), so this is upstream, not a forge regression.
  Forge reports the blocker instead of crashing on preflight's non-zero exit.
- **Fixture authoring never ran.** The planning response is a model round trip this
  run skipped, which is why relation fields print `demo-*` identities.
- **`precomputed/` is a build artifact.** 12MB, regenerate with `forge precompute`
  after any change to the shared indexes or the component library.
