---
name: dajgo-nocode
description: Generate and release-check a working business web app end-to-end in minutes — entities, roles, CRUD, state machines, persistent data and seed records — through one generic, pre-verified ViewRenderer. Use it when speed matters for internal ToB tools, operational consoles, and CRUD-shaped products where a uniform Retool-style UI is acceptable.
---

## What this is, in one sentence

`dajgo-forge` resolves what the app *is* (entities, state machines, roles, rules) and
leaves every page for a model to author, one file at a time, then loops browser QA
until it converges. `dajgo-nocode` keeps the first half unchanged — it scaffolds
through forge's own compiler, not a reimplementation of it — and replaces the second
half with a single, already-verified `ViewRenderer` that reads the contract and draws
the page itself. No per-View authoring step; release uses bounded browser gates rather
than an open-ended author-and-inspect loop.

```bash
SKILL_ROOT="${SKILL_ROOT:-$HOME/.dajgo/skills/dajgo-nocode}"
[ -f "$SKILL_ROOT/nocode.mjs" ] || SKILL_ROOT="$HOME/.verdent/skills/dajgo-nocode"
[ -f "$SKILL_ROOT/nocode.mjs" ] || SKILL_ROOT="$HOME/.codex/skills/dajgo-nocode"
[ -f "$SKILL_ROOT/nocode.mjs" ] || SKILL_ROOT="$HOME/.claude/skills/dajgo-nocode"
[ -f "$SKILL_ROOT/nocode.mjs" ] || { echo "SKILL_ROOT not found; export SKILL_ROOT=<install dir>" >&2; exit 1; }
NOCODE="$SKILL_ROOT/nocode.mjs"
node "$NOCODE" doctor
```

`nocode X` below is shorthand for `node "$NOCODE" X`. Every command runs in its own
shell — re-resolve `$NOCODE` on the same line each time, the same reason dajgo-forge's
own SKILL.md gives.

`doctor` checks the shared corpus, **dajgo-forge itself** (vendored inside this same
install by default), the four structure components, and the precomputed view-type
coverage report, and the browser runtime used by `smoke` and `judge`.
**If it reports `not-ready`, stop.** Do not hand-author the product
instead — that throws away the one thing this skill exists to skip.

## Frozen delivery decision

After `brief`, run `nocode delivery <root>`, author the exact-source declaration,
and save it with `--file <decision.json>` before `derive`. Both modes require it;
storage names never select a mode. **`--accept-draft` freezes `server` without that
round** — and refuses, handing back the draft, on any request naming an explicit server
exclusion or a browser-local data layer. Measured: the round costs 2m14s of model time,
94.2% of 156 real requests carry neither signal, and 154/154 frozen decisions chose
`server`. The result says `autoAccepted`; disclose that when handing the decision over. Follow [delivery decision](references/delivery-decision.md)
for source spans, independent semantic review, exclusions and existing-run migration.
No override flag may defeat an explicit server exclusion.

For validated frontend-only delivery, use `derive --frontend-manifest <file>` and
the normal delivery sequence. Follow [frontend delivery](references/frontend-delivery.md)
for supported components and checks. Its native ES modules/local state are not a
server or React/TypeScript/Vite implementation. Declare simulated identity/AI and
remaining gaps; frontend permissions are demo behavior. Structural and browser
checks do not replace frozen PRD acceptance or establish an official score.

## The flow

```bash
node "$NOCODE" brief ./app --prompt-stdin <<'EOF'
<the user's request, verbatim>
EOF
                                  # Read its coverage block before scaffolding. If it says
                                  # INDUSTRY PACK UNDER-COVERS THIS REQUEST or reports an
                                  # `attachment`, take that row of "Branches" below *first* —
                                  # `scaffold` refuses outright on the former. An `attachment`
                                  # block now carries the file's own `columns`: those are the
                                  # fields the payload has to declare, and this is the only
                                  # stage where declaring them is free.
                                  # REQUEST_STACK.capabilityGap is a truthfulness and acceptance
                                  # checklist, not a routing signal. Continue this fast path;
                                  # do not present a status/static row/boolean/toast as proof
                                  # that an integration, scheduler, parser or identity ran.
                                  # If it says TWO_PRODUCTS / AUDIENCE_CONFLICT, **split now**:
                                  # one root per audience, each briefed with only its own half
                                  # of the request, before any payload is authored. `derive`
                                  # refuses a payload whose `audience` disagrees with a request
                                  # naming both — and it refuses *after* the authoring turn.
                                  # Two roots are not two datasets: `preview <a> --data-dir <d>`
                                  # then `preview <b> --data-dir <d> --no-seed`.
                                  # Both markers need the request to name two products
                                  # (`toB:` / `toC:`). A public face plus a signed-in back
                                  # office is one product — its signal is PUBLIC_SURFACE_GAP.
node "$NOCODE" delivery ./app --accept-draft   # or author the draft and save with --file
node "$NOCODE" scaffold ./app     # forge scaffold (db, tRPC API, contract.ts), then render
                                  # every View generically, then forge install. No page is
                                  # left for you to author. --database-tool / --runtime pass
                                  # straight through (both default "auto").
node "$NOCODE" preview ./app      # the URL, the moment code exists — ahead of `fixtures` and
                                  # `verify` on purpose: it reads nothing they write. Returns
                                  # `browser.url` (with evaluation accounts: `signIn.url`, the
                                  # sign-in page, first account and passcode filled in) and does
                                  # not open it. Open it **in the host app first**: call the
                                  # host's `open_in_browser` tool with that URL; only if that is
                                  # absent or fails, `nocode open ./app`. Your next message to
                                  # the user is that URL with the `staticGates` and `records`
                                  # notes, before any other command: no gate has read it, it
                                  # holds no rows yet; never make the user click.
node "$NOCODE" fixtures ./app --apply   # deterministic seed records, no model round trip.
                                  # This line is the whole seeding step. **Do not stop and ask
                                  # the user to approve seed data**: there is no such gate, and
                                  # a run that waits for one never finishes. It replays into the
                                  # live database — the server above shows the rows unrestarted.
node "$NOCODE" verify ./app       # static gates only — compilation (typecheck, build, markers,
                                  # routes, contract, inventory), data (fixtures, seeding,
                                  # product-tests, critical-path-tests,
                                  # delivery-secrets), copy (locale,
                                  # interface-copy, visual-theme)
                                  # and authorization (navigation-access, surface-kind,
                                  # row-visibility, relation-access, click-targets). Seconds,
                                  # no browser. The gate list is what `verify` prints, not what
                                  # this line lists. Every failing gate states its own cause and
                                  # its own fix, per role and per entity. Read those entries
                                  # rather than reasoning about the gate name.
node "$NOCODE" smoke ./app --url <url>   # 400000ms shell. Presses a ranked handful (default 3,
                                  # ~60s) of the flows this contract
                                  # declares and asserts each one *changed something* — the
                                  # one defect family no static gate can see: a control that
                                  # is declared, drawn, granted, pressed, returns 200 and moves
                                  # nothing. It deletes a real record and replays the seeds
                                  # itself (`seedReplay.restored`). It also opens a route **signed out**
                                  # and blocks the run if a door-declaring build renders
                                  # records or controls to a stranger — a returned `blocker`.
                                  # It also replaces a server-issued low-role ticket with a
                                  # forged high-role persona and reads successful writes from
                                  # a fresh browser context. Either D0 failure blocks release.
node "$NOCODE" handover ./app     # writes the handover file — URL, every account and passcode,
                                  # the disclosures (`autoAccepted`, mock integrations, unproved
                                  # rows). Hand *that file* over, not a paragraph you typed: a
                                  # measured run wrote none and its reviewer scored 「评测账号
                                  # 不可发现」 against a product whose accounts were all in plan.ts.
```

That is the whole flow. Eight commands, no per-page authoring step, and **no `judge` in it**
— both judge modes are reports with a row under Branches. `verify` defaults to static gates
and reports the URL from `preview` as what to actually look at — `smoke`, the one bounded
browser gate above, is part of the release path.

**Release is complete when `verify` and `smoke` are green.** Give `smoke` **400000ms** of shell:
`--budget` gates flow starts, not the run's end — raising `--max` is not what times it out.
`judge --business` and `judge --url` are reports, not gates — self-scored, and **not on this
line**: a green `smoke` is the hand-over point, and a `judge` run after it is the second lap
`budget` files under `afterDelivery`.
**Every check is time-boxed and a box exceeded is a result, not a retry:**
`smoke` 400000ms, `verify` 180s. Record what it did not reach and take the next step; a run that
re-runs a check to make it green has stopped delivering.
Read `scoreScope`, `acceptance` and `flowCoverage`; structural scores and sampled
checks are neither full PRD acceptance nor official benchmark scores.
Do not hand over a product when one was skipped, blocked, disqualified, or could not run.
The gates cover compilation/contract and sampled D0/mutations. After they pass, stop repeating unchanged gates; `budget`
records later work under `afterDelivery`. Fix known defects upstream with `extend`,
`render` or reviewed fixtures, then revalidate the affected behavior. See
[context and budget costs](references/context-costs.md).

**After `smoke` is green and `handover` is written, not before:** if `verify.semanticProof.status`
is `needs-repair`, run `nocode repair <root>`, read only the packet it writes, and follow
[semantic repair rounds](references/semantic-repair.md) — the two AI rounds, what a malformed
answer spends instead, and the executable evidence that closes them. The ledger never blocks
the hand-over; `progressed: false` is the branch's exit, not a reason to try harder: a product
ships with unproved rows disclosed. Measured: a run read this paragraph as the step after
`verify`, spent the next eight minutes on a hook and its tests, and at minute 28 had still
not run `smoke` once.

## Branches

Not part of the main line. A row is live only when its trigger has actually fired, and
each command's `--help` carries its own flags, costs and failure modes — read that
instead of asking here.

| Trigger | Command | Where the judgement is |
| --- | --- | --- |
| `brief` printed `INDUSTRY PACK UNDER-COVERS THIS REQUEST` — the domain has to be authored from the request | `nocode payload derive` for the keys, then **`nocode payload-lint ./app --payload domain.json`** (the root is what turns the semantic half on — without it only the shape is checked), then `derive ./app --stdin < domain.json` | [derive payload](references/derive-payload.md), by section. **Run the lint before `derive`, every time.** It answers on the payload what `derive`, `fixtures --apply` and `smoke` would otherwise answer one stage apart, and each of those answers costs a `redomain`: a seeded-identity column no generator writes (`fixtures --apply` blocks on `seed-coverage-zero`), an `evalAccess` subject id the seeder never produces (only `smoke` says so, three stages later), a state machine with no stated polarity, a payload with no `image` field at all. Measured on one HR delivery: three `redomain` laps, 5m15s, every one of them decidable here |
| `brief` printed `REQUEST_STACK.capabilityGap` — the request needs executable integration, scheduling, native parsing, dynamic identity or operation-level verification | Continue the nocode flow; use the list as acceptance cases and disclose anything still record-only | A status field, static row, boolean or success toast is not evidence that the runtime behavior happened. And a literal requirement is not approximated: an embed is not a link, a multi-file upload is not a single picker, a collapse is not a fixed rail, persistence is not in-memory state — declare the real capability (see [derive payload](references/derive-payload.md)'s index) or disclose the gap |
| `brief` printed `STATED_RULES` with a `workflow` kind on a 通知/提醒 sentence, or the request carries a notification table (触发 \| 收件人 \| 渠道) | After `scaffold`: `nocode extend <root> --stdin` with `workflows` — `record_transitioned` → `create_record` with `recipients`, one per row of that table — plus an `inbox` List View; then `verify` | `nocode payload extend --key workflows`. Measured on an HR delivery: six notification rows, none declared, the largest single D1 loss. Mail / SMS stay record-only — say so in the handover |
| …and the request is a PRD stating its domain in `\| 字段 \| 类型 \|` tables | `prd-payload <prd> --out domain.json --name "<product>"` | `--help`; do not transcribe the tables by hand |
| …and the request is prose, so `prd-payload` refused it | `prd-payload <prd> --draft --out draft.json`, then `derive --stdin < draft.json` | `--help`. It writes `views`, `navigation`, the lifecycles stated in **any** section, the roles a prose 角色 list states, one command per state move and an `image` field where the photo library holds pictures of that label — edit them, do not re-enumerate them |
| `brief` reported an `attachment` — a zip, csv or spreadsheet came with the request | **`nocode payload columns <root>`** writes the `entities` block from the profile `brief` just wrote — one entity per file, one field per column that holds a value, named from the corpus's 3,423 field labels. Edit it, then `derive`, then `data ./app <file>` and `data ./app --apply` | `--help`. **The rows never enter your context, and neither does the transcription.** `brief` opens the file and prints its real column names; a column the payload misses is a `redomain`, not an edit. Never transcribe an attachment by hand — a measured 24-file run hand-named five files and let nineteen fall back to `column01…column17`, which `derive` then reported as eighteen bucket entities. `emptyColumns` want no field at all; map them to `null`. Where a ledger's rows repeat, `primaryFieldRepeats` is the answer and a `constants` key is not — it holds the same value on every row of that file |
| `scaffold` has run and the *domain itself* was wrong (a field's type, a Dashboard needing several entities, a non-unique `primaryField`) | `redomain ./app --stdin < domain.json` | `--help`, including what it does to an authored seed plan. **It moves the app aside, so a running `preview` is stopped and has to be started again** — its working directory follows the archive and it would go on serving the previous domain's database under the new pages. **Run `fixtures --apply` again right after it**: an entity whose records the carry could not keep is back to `pending`, and a `preview` started before that seeds it empty |
| The domain is right and only lacks a capability — a missing view, a missing verb | `nocode extend ./app --stdin`, then **`verify`** — never `scaffold` | `--help`. It re-renders itself, so the View is already routed. The addition is not in the local pack, so a later `--restart` or `redomain` drops it — read the `persistence` line it returns |
| `fixtures` reported `unresolved` / `qualityProblems`, or the values have to read as this business's own | `fixtures ./app --review` → correct the files → `--apply --reviewed` | [fixture review](references/fixture-review.md) |
| `verify` reported `capabilities.unguarded` or `capabilities.authored` — a page somebody wrote by hand is in `pages/views/` | `nocode guard-pages ./app`, read it, then `--apply`; then `verify` | `--help`. It moves the page's own component under a guarded one rather than editing its JSX, and hands the result back to the check that reported it. It also prints `sourceAudit` over those same pages — report-only: a `<div onClick>` with no role/tabIndex/keyboard path, an `href="#"` / `javascript:` link, copy that says 「演示数据」/"mock data" to the reader. The shared renderer is calibrated clean on all three; a hand-authored page is the only place they fire, so read them there and fix them there |
| The person asked how the product scores; or `verify` reported `capabilities.authored` > 0 / the renderer changed since its last green `judge --url` | `judge ./app --business`, then `judge ./app --url <url>` (default `desktop,mobile`, ~60s — the smallest set reaching every disqualifying finding) against a running `preview` | `--help`. Self-scored reports, not stages: one measured `judge --url` 98.5 came back 2.2 externally; `judge --business` needs receipts this flow does not produce. `judge --url` exits 1 on a `disqualifying` finding (404, `undefined` on screen, a throw, sideways scroll at 390px). 5 products, 0 product defects; `smoke` already opens every page it presses, so a blank page or 404 surfaces there. Two report-only dimensions arrived 2026-09-07 and never disqualify: `access` (a control with no name, `tabindex="-1"` outside a roving widget, an `href="#"`, a tablist no tab stop enters) and, under `legibility`, a CJK table cell stacked near-vertically |

`derive` must run **before** `scaffold` — forge refuses it afterwards, which is what
`redomain` exists for.

## Industry-corpus decision order

The 416 packs are executable offline priors, not prose to paste into another model
turn. For an undeclared page shape the pipeline applies **explicit declaration →
feasible industry prior → structural fallback → List/Dashboard**. A prior is admitted
only when the current entity can supply it; explicit `type` / `archetype`, permissions
and rules are never overwritten. This improves visual differentiation without adding
a generation turn and without guessing business authority. Loading all 416 precomputed
shards and matching 155 entities is measured at under one second.

**The budget is the wall clock: `brief` to a product this flow can hand over — `verify` and
`smoke` green — inside fifteen minutes.** Model turns are in it, not just
commands. Every command that takes a run root appends a line to
`<root>/forge/nocode-flow.log`, and **`nocode budget <root>`** reads it: `cmd=` is this
pipeline, and `since brief` is elapsed wall time. `commandMs` is the union of command
intervals; `rawCommandMs` preserves their sum. Time outside commands includes reads,
edits, browser work, waiting and model activity; do not call it measured thinking time.
The budget names the three largest uncovered intervals and exits 1 past the target. Read the total
first when answering a report that generation was slow, then the split.

**A stage that keeps failing expensively stops being run.** Once `verify` has failed three
times in one run and those failures alone burned over five minutes, the fourth refuses with
`NOCODE_REPAIR_LOOP` and does not run: a fourth reading of the same findings costs minutes
and changes nothing. Deliver the part that stands and **report the rest as findings** —
which ones, why they will not move; some have no product-side remedy at all. `--again` runs
it once more and does not lift the gate. The threshold is cost, not count: eight failures of
0.2s each is convergence and is never gated. Every `nocode flow` line also says `OVER the
15m00s budget` past the target, and names any stage that failed more than once.

Batch contract gaps before rebuilding; use `extend` for additions and `render` for
renderer-only updates. Review recovered test/rule conflicts and revalidate after
`redomain`. Shared corpus maintenance is not a routine per-app delivery lap.

The two expensive turns have commands: `prd-payload --draft` before `derive`, and plain
`fixtures --apply` unless values need a human review. See [context and budget
costs](references/context-costs.md). **Neither is a reason to cut the product.** Speed
comes from removing page authoring and the browser loop, never CRUD,
lifecycle, navigation, roles, failure states, or honest fixture counts.

**Do not hand-author page files. `scaffold` already rendered every View, and a page you
write is a page this flow's whole premise says should not exist.** When a generated page
is wrong the repair is upstream: `nocode extend` for a missing view or verb, the View's
`kind` for the wrong shape, the landing plan for a `toc` front door, `fixtures --review`
for values that read as generic. `verify` counts authored pages under
`capabilities.authored` — a non-zero count is this rule being broken, whatever else is
green. What that costs is in [context and budget costs](references/context-costs.md).

## Progressive context routing

Read each reference once when its decision becomes active. Do not front-load
conditional guidance: nothing in the table below is needed until its own step of the
flow. Two things are read before the first command and are not in the table — the flow
block above, and "When to reach for dajgo-forge instead" at the end of this file.

**Every reference opens with three lines — `Owns`, `Read when`, `Never`.** Read those
first. If `Read when` does not describe the stage you are at, or `Never` names the thing
you were about to do, stop there: the three lines are the answer, and the rest of the
file is paid on every later turn.

**A row is active when its stage has run, not when the request mentions its subject.**
A PRD specifying 登录/注册 and a dashboard makes the sign-in and shell rows *look* live at
minute one; both are decisions taken after `scaffold`, on a product that already routes
`/sign-in` and already drew a shell. A measured run read both before authoring its
payload, used neither, and paid for them in every turn after. So each row below leads
with its stage: if that stage has not run, the row is not active, however exactly the
request matches the words after it.

| Active decision | Read |
| --- | --- |
| `brief` has run — select and record delivery authority | [delivery decision](references/delivery-decision.md) |
| `brief` has run and `delivery` validated frontend-only delivery | [frontend delivery](references/frontend-delivery.md) |
| `verify` reported `semanticProof.status: needs-repair` — you are about to spend an AI repair round | [semantic repair rounds](references/semantic-repair.md) |
| `verify` needs executable evidence for repaired requirements | [batched acceptance](references/batched-acceptance.md) |
| `scaffold` has already run — on a session that is not this one — and the app has to change rather than be built | `nocode summary <root>` (every command leaves it at `forge/app-summary.md`), then [changing generated code](references/changing-generated-code.md) |
| `doctor` reports `not-ready`, or forge / the pack corpus resolve to the wrong install | [install and doctor](references/install-and-doctor.md) |
| `brief` printed `INDUSTRY PACK UNDER-COVERS THIS REQUEST` — you are about to author a `derive` payload | `nocode payload derive` for the keys, then [derive payload](references/derive-payload.md) **by section, never whole**: its TL;DR and 「First: is the payload already written?」 before the first `derive`; afterwards only the section a `derive` / `payload-lint` code names in its 「展开写法见」 line, which its 「Read by code」 index maps. The file is 13,000 words |
| `derive` **refused** — any `block`-level gate, of which there are many more than the two you have seen most. That finding's own `fix` names its release flag and the one section to read | [derive payload](references/derive-payload.md) — the flag records a *decision*; it is not there to quiet the gate |
| You are about to change derive defaults, view-kind inference, authorization defaults, fixture floors or the delivery budget | [416-pack consensus](references/industry-corpus-consensus.md) |
| `brief` reported `attachment`, or the request handed over a zip / csv / spreadsheet | [attachment data](references/attachment-data.md) |
| `fixtures` reported `unresolved` / `qualityProblems`, or you have decided the seed values must read as this business's own | [fixture review](references/fixture-review.md) |
| `verify` reported `capabilities` (including `authored`), or you need to know why `projection` / `authorship` / `photographs` are waived | [verify waivers](references/verify-waivers.md) |
| `judge` reported blockers, or `nocode budget` exited 1 — you are deciding whether to pay a second lap | [context and budget costs](references/context-costs.md) |
| …and you are about to grep a run root, this install, or a plan file for an answer | [context and budget costs](references/context-costs.md) |
| `preview` is open and layout — density, emphasis, grouping, media — is wrong for a `role × canonicalKind` pair | [visual foundation](references/visual-foundation.md) |
| `preview` is open and the navigation shell, a ToB dashboard's header band or a `toc` landing page is wrong on screen | [generated shell](references/generated-shell.md) |
| `preview` is open and something the contract declares does not reach a page | [renderer architecture](references/renderer-architecture.md) |
| `preview` is open and the data assistant (the chat panel for roles with a write grant) is missing, shown to the wrong role, or its model settings / confirmation card is wrong on screen | [generated shell](references/generated-shell.md) |
| `scaffold` has run and you want to change the sign-in door it already routed — not to build one | [sign-in](references/sign-in.md) |
| …and that door has to be 飞书 / Lark / 企业微信 rather than Manus OAuth, or the app ships where OAuth is not | [sign-in](references/sign-in.md) |
| You are about to edit a file in the generated app, or author a page by hand | [changing generated code](references/changing-generated-code.md) |
| You are about to write a refusal into `business-rules.ts` — the one server file the compiler never rewrites, and the one nothing else measures | [changing generated code](references/changing-generated-code.md) 的「手写的拒绝要自己带一条测试」。`verify` 的 `critical-path-tests` 门要一份产品自己的测试驱动过那些 `throw`，因为编译器生成的两份探针只测契约声明过的东西 |
| You are about to change a structure component, `ViewRenderer`, or anything under `template-fragment/` | [renderer maintenance](references/renderer-maintenance.md) plus [renderer backlog](references/renderer-backlog.md) |
| That renderer change needs its corpus or browser evidence | [corpus sweep](references/corpus-sweep.md), [visual judge log](references/visual-judge-log.md) |
| 需要中文的全流程综述（阶段划分、耗时、开发边界） | [prompt 到 app 流程](references/prompt-to-app-flow.md) |

`references/` is documentation for this skill and is packaged with it; nothing in the
generated app reads it.

## Two searches that cost more than the answer

A tool result stays in the context of every turn after it, so an oversized one is paid
again by every remaining turn — the reason `brief` caps its own term list and `verify`
collapses an unchanged gate set. Each row below is a search that was actually run,
returned more than the harness would keep, and did not contain the answer. The measured
sizes are in [context and budget costs](references/context-costs.md).

| Do not | Because | Ask this instead |
| --- | --- | --- |
| grep the run root for what the contract says | `-g '*.json'` hits `selection.json`, `prompt-resolution.json` and `forge/brief.json`, which embed the request and every resolved requirement | **`forge/brief.md`** — written by `scaffold` for exactly this question. Read it once, whole |
| open `business/`, `components/structures/` or `server/manus-domain/` to learn what to call | Their own headers say not to, and the hook signatures are already in the brief's *What the scaffold leaves you* | `nocode facts <root>` for the sections and their costs, `--section "<name>"` for one |
| grep this install for how a flag works or what a payload key is called | The install is large and the answer is not in it in that form | `nocode <command> --help`, and **`nocode payload derive`** for the payload contract — the spine, one row per key, the whole document on disk; `--key <a,b>` pulls rows by their index name. A row is a section of the contract, not a field of the payload: the payload's own fields (`name`, `locale`, `entities`, …) are declared in the `shape` row, and `--key name` prints `shape` |
| run `pnpm`, `npx tsc` or `jq` in the run root | The run root is not a package (the project is `<root>/generated-app`, already installed), and `jq` dies `Cannot iterate over null` on a View that legitimately omits `entities` / `views` / `fields` / `filters` | **`nocode verify <root>` is the typecheck.** For the contract, `forge/brief.md`, whole, once |
| read `industry/fixture-plan.json` by hand | `entities` is an **array** of `{entity, identityField, stateField, mode, records}` — not a map, and the key is `entity`, not `name` | `nocode summary <root>` — rows per entity, what is still `pending`, and what the contract declares that the plan has no entry for |

The last one is the case that renders an empty page with every static gate green. For the
seed *values* rather than the counts, `nocode fixtures <root> --review --split` writes one
reviewable shard per entity with that entity's field metadata beside them.

## Prohibitions

The long form of each is in the reference its row above names. These four hold on every
run, whether or not that file has been read:

- **`doctor` says `not-ready` → stop.** Do not hand-author the product instead — that
  throws away the one thing this skill exists to skip.
- **Do not cap the fields a `derive` payload declares.** A dropped field is gone from the
  schema, the API, every form and every column, and every static gate still passes:
  they measure the product against the payload, not against the request.
- **Do not edit `components/structures/*`, `App.tsx`, `pages/views/*` or
  `view-registry.ts`.** `scaffold` rewrites them on every run, so an edit there is
  reverted rather than kept — `pages/views` is `rm -rf`'d outright.
- **Do not hand-author a sign-in page.** `EvalSignIn` ships with every scaffold and
  knows the one thing a hand-written page cannot: that binding a persona through
  storage does not work, and that the switch which "fixes" it turns role enforcement
  off. Redesign it through its props or `useSignInGate()`.
- **Do not drive a browser by hand to check the product.** `smoke` is the release path
  and opens every page it presses; `judge --url` is the report. If the host's
  `open_in_browser` fails, do not retry it, do not reach for a playwright / MCP browser
  tool, and never search the filesystem for a screenshot — go straight to `smoke`.
  Measured: a 68-minute run spent 11.5 minutes hand-driving a browser, two of them in a
  `find /` for a screenshot, and never ran `smoke` once.

## What this depends on

This skill owns no pack corpus, no component library, no compiler. It shells out to
`forge scaffold` for everything up through `client/src/contract.ts`. **The install is
self-contained** — `build.mjs` vendors dajgo-forge into `vendor/dajgo-forge/`, assembled
from its sources by the same function forge's own build uses, so there is one skill to
install, not two and no stale middle step. `doctor` fails loudly and names the fix when
nothing resolves; the resolution order, the overrides, and why the compiler is not
re-derived here are in [install and doctor](references/install-and-doctor.md).

## Reading `verify`'s output

`nocode verify` runs `forge verify --static` and reports everything it says, with one
exception: **`projection`, `authorship` and `photographs`** are reported separately under
`notApplicableByDesign`, not folded into pass/fail. All three read a page's own source, and
every page here is three lines of pass-through to one shared renderer — there is no version
of this flow that passes them. They are reinstated per problem for a hand-authored page.
forge's own rows are written whole to `<app>/.manus/waived-findings.json`; `cat` is the way
to read them. Why each one cannot pass is in [verify waivers](references/verify-waivers.md).

`verify` also reports **`capabilities`** — `undrawable`, `unsurfaced`, `unguarded`,
`unbuilt` — which is the one question the waived gate was the only one asking: does every
verb this contract declares reach a control somebody can press? `verify` reports the raw
entries; `judge --business` disqualifies `unbuilt`, `unguarded`, and any `unsurfaced` or
`undrawable` entry whose provenance is `prompt`. Pack-supplement omissions remain
report-only. Read the entries.

**Read `unbuilt` before the other three.** They are the corpus's normal state (953 of 1,144
maintained entities are missing a verb their roles grant) and it is not: an entity the
*request itself* named, with a table, a tRPC router and no page. Answer it with `nocode
extend`, or by writing to it from a page that already exists — nothing else in the run asks
this question after `scaffold`.

`verify` also reports **`signIn`**, in one of two modes, and **both have to be said when
handing the product over.** `demo-persona` is a role chooser that checks no password.
`passcode` is what **every ToB build** gets — synthesized from the contract unless the
payload's `evalAccess` names its own identifiers, and refused only by `evalAccess: false`.
The server checks both and mints the session itself, so a role written into browser
storage binds nothing, and nobody who has not signed in holds any permission — which is
why that block also prints `accounts` and `passcode`. ToC keeps `demo-persona`. Hand those over with the URL, or the product reads
as empty. Neither mode is authentication: real identity is Manus OAuth (or 飞书 — see the
routing table) and [sign-in](references/sign-in.md) is the way in.

The waiver is per problem, not per gate: a named trade-off, not a bug being hidden.

## When to reach for dajgo-forge instead

- The product needs bespoke, differentiated page design — a brand site, a landing
  page, anything where "every page looks like the same shared renderer" (which is
  literally true here) is the wrong answer.
- The user wants the confidence a real browser QA pass gives before calling it done.
  `smoke` presses a ranked handful of the contract's own flows — about 24s each, so its
  default 90s budget is a handful and its 300s ceiling is about twelve — and is the right
  first answer to 「点了没反应」; it is a sample, and it says how many flows it did not
  reach. When every flow, every role and every route-state has to be exercised, that is
  `verify --browser` or forge.
- The request needs a structural view this skill's ten canonical kinds cannot express
  (a genuinely novel layout, not a relabeling of List/Board/Calendar/Timeline/Detail/
  Dashboard/Form/Chart/Gallery/Attachments).
`nocode verify --browser` opts into the full `forge verify`, including the browser
pass, when that confidence is worth the extra minutes on an otherwise-fast product.

## Known gaps

- **No resume.** Same as forge: an interrupted run restarts.
