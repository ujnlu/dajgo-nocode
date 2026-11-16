---
name: dajgo-forge
version: 0.1.0
description: Generate a complete, working business web app end-to-end from a single request — CRM, ERP, admin dashboard, booking/reservation system, inventory or asset tracker, property/vehicle management tool, internal ops tool, or even a content-only site with no login or data. Resolves the domain's own entities, state machines, roles and rules; scaffolds the database, API and routing; the agent authors every page itself. Use this skill whenever the user asks to build, create, or generate a new business or management system — even if they only describe the industry and workflow (e.g. "小区物业车辆查询系统", "进销存管理系统", a restaurant reservation app) without saying "web app" or naming this skill. Also applies when continuing or extending an app this skill already scaffolded. Not for editing a single page's styling, adding one feature to a codebase this skill did not scaffold, or unrelated general coding tasks.
---

## What this skill is

Nothing here composes a page for you. The machinery resolves what the application is
*about* — its entities, their state machines, the industry's actions, workflows, rules
and roles — and builds the plumbing underneath. Every pixel above that line is yours.

Resolve the install root first — each harness puts this Skill somewhere different:

```bash
SKILL_ROOT="${SKILL_ROOT:-$HOME/.dajgo/skills/dajgo-forge}"
[ -f "$SKILL_ROOT/forge.mjs" ] || SKILL_ROOT="$HOME/.verdent/skills/dajgo-forge"
[ -f "$SKILL_ROOT/forge.mjs" ] || SKILL_ROOT="$HOME/.codex/skills/dajgo-forge"
[ -f "$SKILL_ROOT/forge.mjs" ] || SKILL_ROOT="$HOME/.claude/skills/dajgo-forge"
[ -f "$SKILL_ROOT/forge.mjs" ] || { echo "SKILL_ROOT not found; export SKILL_ROOT=<install dir>" >&2; exit 1; }
FORGE="$SKILL_ROOT/forge.mjs"
node "$FORGE" doctor
```

**`forge X` below is shorthand for `node "$FORGE" X`. There is no `forge` on PATH.**
Every command runs in its own shell, so `$FORGE` does not survive from one to the next
— re-resolve it in each one, on the same line:

```bash
SKILL_ROOT="$HOME/.verdent/skills/dajgo-forge"; node "$SKILL_ROOT/forge.mjs" verify ./app
```

A measured run did exactly that for thirty-eight minutes, then typed the shorthand
verbatim at the last gate — `forge verify ./app` → `command not found: forge` — and
spent the rest of its context reading this file to find out why. The prose keeps the
short name because that is what the command is called; the shell needs the whole line.

`doctor` answers one question — can this install run at all — and names the fix for
anything missing. **If it reports `not-ready`, stop and report the failing checks.** Do
not build the product another way: a run that hit a missing projection mid-flow once
concluded the Skill was broken and rebuilt the app by hand, with no entities, no state
machines and no permissions.

Then:

```bash
node "$FORGE" brief ./app --prompt-stdin <<'EOF'
<the user's request, verbatim>
EOF
node "$FORGE" scaffold ./app      # database, domain API, contract, business layer, routing
                                  # shell, one empty page per View, dependencies, and the brief
                                  # --runtime remote / --database-tool for a platform database;
                                  # the default is SQLite, and it is fixed from here on
node "$FORGE" extend ./app --stdin   # when scaffold reports uncoveredByContract — before fixtures,
                                     # so the new entities are in what fixtures asks you to seed
node "$FORGE" data ./app <path>    # only when the user attached one — a file, a .zip or a
                                  # directory, anywhere on disk: profile it, write the
node "$FORGE" data ./app --apply  # mapping, then import every row — the rows never enter a
                                  # prompt, so all of them cost what three would
node "$FORGE" fixtures ./app      # the records and relationship links to write; --apply validates
                                  # one run reports every `problems` entry at once — fix all, rerun once
#   ... you author every page here — every one of them, before the next line ...
#   No comp to open and no direction to choose — design every page from the pack's own
#   compiled tokens (colour, type) and your own judgment. Hold your choices constant
#   across pages yourself; see "The design is yours" below for what scaffold hands you.
node "$FORGE" install ./app       # materialize the primitives your pages import
node "$FORGE" verify ./app --static   # ~9s static half only; the edit/typecheck loop
node "$FORGE" verify ./app        # static gates, then one browser QA pass — the only
                                  # thing in this flow that opens a browser
node "$FORGE" repair ./app        # the pass's findings, grouped by file — fix, verify, repeat
```

That is the whole flow. `cost` is a diagnostic, not a step in it — and `--input-tokens`
/ `--output-tokens` on any command record the model's own usage beside what the
command emitted, which is the half `.manus/cost-report.json` cannot see.

**When a gate names a rule, ask rather than read.** `forge explain "<the message a gate
printed>"` answers what the check looked for, why it is a rule, and what to change —
34 tool calls of a recorded run went into recovering three such answers from this
Skill's source and from `client/src/business`. Bare, it lists the topics.

**Act on `brief`'s coverage block before `scaffold`.** It measures how many of the
prompt's own business nouns the pack accounts for — `confidence` does not, since a
wrong pack matches confidently and covers none of them. Below half it reads
`INDUSTRY PACK UNDER-COVERS THIS REQUEST`; above it, `coverage`. The leftover nouns
are candidates, never decisions — most are verbs or fragments. Measured cases are in
`references/authoring-contract.md`.

Three outcomes, and the cheap one expires at `scaffold`:

- **Wrong industry** — `forge derive ./app --stdin` with the entities, their fields
  and their state machines taken from the request. It writes the pack and briefs from
  it in one step; no schema to mirror. Do this *before* scaffold, while nothing has
  been built from the wrong domain.
- **Right industry, missing pieces** — scaffold, then `forge extend ./app --stdin`.
- **False alarm** — the prompt names its domain in words no pack uses. Proceed.

**`scaffold` protects the prompt's own scope from pruning.** The mapper pruning
anchors on under-finds — it once cut 16 Views to 2 and kept two that referenced a
third it had removed, `CONTRACT_LAYER_INVALID`, no app at all — so `scaffold` anchors
one surface per prompt-named entity before pruning (`promptScopeAnchored`) and hands
back a pruned View after it where anchoring could not (`promptScopeRestored`). What
neither saved comes back as `uncoveredByContract`, and the two answers are not the
same one: if the pack has that surface under a label the anchor did not match,
`forge restore <root> <Entity...>` gives it back — it restores a View the pack
authored and never invents one. Only an entity the *pack* has no View for is
`forge extend`.

**An attachment is imported, never retyped.** Whatever the user attached is what the
product holds. `forge data` profiles it and prints at most three redacted sample rows per
file — those exist so you can write the mapping, which column is the identity and what its
values look like. `--apply` then imports *every* row straight from disk into the fixture
plan: the rows never pass through a prompt, so eighty-three of them cost exactly what
three do. Authoring them by hand in `fixtures` instead ships the samples as the data, and
`fixtures` refuses while a profiled attachment is unimported. `verify`'s data gate
compares the profile against the seed and fails on any entity holding less than its source.

**Run `forge repair` after a failing `verify`.** It reads the browser pass's output and
groups it by the file that has to change. It prescribes nothing: each problem names the
`check` that produced it, `checks` says what that check looked for, and `evidence` says
what your file contains, including the components it imports. A page whose form is real
but unmarked and a page with no form fail identically; only the evidence separates
them. Decide the fix from those two. A problem marked `new` arrived with your last
round of edits; everything unmarked survived them.

Anything under `notYours` is unreachable from any page — two roles with identical
grants render the same product by definition. `verify` names those before the browser
opens, as `contract-defects`. Do not spend a round on them.

**This loop is the expensive part of the whole flow** — a browser pass is ~60s and the
plan it produces is the largest thing any command emits. So fix every file in one pass
and verify once, never between edits — `verify --static` is the edit/typecheck loop,
and `static-ok` is not a pass. **There is no round budget** — while the failure
count keeps reaching new lows, `repair` keeps naming the next `verify`, however many
rounds that takes. It stops on evidence instead: `stalled` when the same failures
survive two rounds of edits, and it withholds the next step there because a third pass
at the same files will not move them; `not-converging` when three rounds pass without
the count going below its best, which still names the next step and says the edits are
opening about as much as they close. Neither is a ceiling on how many defects a run may
close, and a run that is still closing them never reports browser QA as done.

`menu` reprints the component inventory outside the brief; there is no `search` or
`cards`, because the whole of it is already in the brief. `forge doctor <app-root>`
answers a different question — whether a directory is this skill's output.

## When no pack matches at all

The resolver never fails; it degrades — `冷链仓储温控管理平台` lands on
`toc/professional-landing` with one entity and no state machines, reported as
`WARNING: NO INDUSTRY PACK MATCHED`. The answer is the same as an under-covering pack:
`forge derive`, with the entities, state machines, actions and roles taken from the
request rather than from another pack. If the product only presents content and
persists nothing, proceed.

## When something fails

Every stage reports a coded blocker rather than a stack trace —
`FORGE_PROJECTIONS_MISSING`, `WORKSPACE_CONFLICT`, `PREVIEW_SERVER_EXITED`,
`PREFLIGHT_ERROR`, `EXTEND_INVALID`, `REPAIR_PLAN_ERROR` — each naming its own fix
(the last: the diagnostic failed, not the run). Run `forge doctor` when the cause is
not obvious.

`RUN_IN_PROGRESS` means this root already holds a partial run, and forge has no
`resume`: the scaffold is derived from the contract. `forge scaffold <root> --restart`
moves the partial one aside — never deletes it — and reports any page that was already
authored, because nothing regenerates those.

`REQUIREMENT_VIEW_GAP` / `REQUIREMENT_INTERACTION_GAP` name a requirement id, and the
blocker's `recovery` quotes that requirement's text and `contractKeys` and says which
of the two is missing. Add it to the pack. **Never reword `forge/user-prompt.md` to
close one, and never hand-patch `selection.json`**: the id is a hash of the requirement
text, so rewording moves the gap to a new id instead of closing it, the next `brief`
regenerates the selection over any edit, and the reworded prompt ships a product
answering a request nobody made. Six rounds of it were recorded; none closed a gap.

## When the user attached data

`forge data <root> <file.zip|dir>` — before `fixtures`, after `scaffold`.

Do not read the attachment yourself. A run that did read it — 49 CSVs, 209,880 bytes —
reached for `unzip -p | head -n 5` because that was the only affordable move, and then
hand-authored the rest. What shipped matched that split exactly: the four employees in
the first five rows of the roster were real, the two beside them were invented, the
department every one of them was filed under is not a column in the source at all, and
a team-building line reading 「季度复盘聚餐 · 市场部 · 14 人 · ¥2,800」 sat over a file
whose real row says 「2025-05-23 · 4 人 · 944.91」. The user called it 数据在造假. No
gate disagreed, because a fabricated record and a real one are the same shape.

The stage splits it so neither half is guessed:

- `forge data <root> <attachment>` profiles it — every column with its inferred type,
  fill rate and distinct count, plus three sample rows per file. On a real attachment
  that is ~9× smaller than the files and does not grow with row count. It also names
  any non-CSV file it could not read, rather than reporting a summary of nothing.
- You write `industry/data-mapping.json`: column → field. Tens of lines. Every column
  must appear — map it to `null` to record that it is deliberately not imported.
  `identityColumns` says what makes a row unique (an item name is not, across months),
  `valueMap` translates the file's vocabulary into the contract's (是/否 → 已验收/待验收),
  `constants` supplies a field the file does not carry.
- `forge data <root> --apply` reads every row and writes them into the fixture plan the
  server seeds from. **None of them passes through your context.** It refuses first if
  the mapping would produce a plan the fixture gate rejects — a repeated identity, a
  declared state the data never carries — and writes nothing when it refuses.

Then `forge fixtures` for whatever the attachment does not cover, and only that.

## The handoff

`scaffold` writes `forge/brief.md` — not `brief`, because pruning inside `scaffold` can
cut a pack from 24 views to 2 and a brief rendered beforehand describes routes the app
does not have. (`brief` writes `forge/brief.json`, the same facts for tooling, and a
decision summary; the markdown appears once, at `scaffold`.)

Read it **once**, whole. It carries the authoring contract, the entities with their
state machines, the industry's own rules, roles and visual facts, the component
inventory, what `scaffold` left on disk, and the five rules QA holds you to — every
page and everything on it is yours, and **everything about writing one is there rather
than here**, which is why this file does not restate it. Its first ~1.9k tokens are
byte-identical for every product, so a second run in the same session pays only the
remainder.

## What belongs here instead

Five things, because four are commands rather than authoring and one is answered
differently by every harness:

**The page files already exist.** `scaffold` wrote one
`client/src/pages/views/<view-id>.tsx` per View — a 20-30 line stub whose comment block
is the pack's reading of that surface. Read the stub before the first write to it: a
harness that requires a read before an overwrite rejects the write otherwise, and three
pages were re-emitted in full for a guard a 30-line read satisfies.

**Imports are materialized on demand.** Write the import, then run
`forge install ./app`. `forge verify` fails on an import that resolves to nothing. A
runtime package the pages need — `xlsx` for an export, `qrcode` for a code — is
`forge install ./app --package xlsx`, not raw `pnpm add`: the app pins a pnpm version
corepack will not switch to, and a run that installed from above the app left a
lockfile beside the project.
There is no business-component library to look for: 230 shipped once and 149 were a
label on a shared frame, the names that sounded structural being the emptiest
(`GanttView` rendered no chart).

**Business truth is a floor, not a ceiling.** The entities, their fields, the state
machines and their transitions, the actions, the roles and their entity permissions
are not yours to drop — but when the request needs one the pack does not carry,
`forge extend <root> --stdin` adds it — an entity, a field, a View, or an `action`,
`query` or `workflow` the product needs and the pack never declared: it rewrites the
contract, recompiles the domain API and `@/contract`, grants the new entity to the roles that could reach its relation
parent, and stubs each new View. Records are stored entity-generically, so nothing
migrates. **What it does not do is route them**: `extend` and `restore` both hand the
lines back as `addTheseRoutes` for you to add to `client/src/App.tsx`, because the
shell is yours — a View nobody can open fails the `routes` gate. The `contract` gate
reads it the same way — **anything lost fails, anything added passes.** Never
hand-edit `industry/final-app-definition.json`;
`references/authoring-contract.md` carries the payload shape.

**The pack carries more than the brief prints.** `## Industry knowledge` is capped, and
views, rules, workflows, relations and actions arrive joined per entity rather than
whole. `forge facts ./app` reads the rest without spending the brief on it: bare it
returns the section catalogue, `--section <name>` (prefix, comma-separated) and
`--search <term>` return rows, `--index all` reaches the other eight indexes. Ask when a
page needs a fact the brief summarized away — the catalogue is the cheap question, the
rows are the expensive one. Reworking a page later is the other case, and
`references/design-pass.md` names the sections worth re-reading before you re-derive them.

**The design is yours.** There is no comp to open, no direction to choose, and no
`forge design` command — every page's visual design is authored from your own judgment,
informed by two things `scaffold` hands you. First, the pack's `visualSystem` — colour
tokens and type roles — is already compiled into `client/src/business-theme.css` before
you write a line; that half is not a decision, it is a constraint you inherit. Second,
`scaffold`'s own `design` block carries whatever survives from this pack's former
reference image (retired along with the comp-drawing stage): a `shell` reading
(`rail`/`topBar`/`ambiguous`), `composition` prose describing how that
reference was laid out — both loose, non-binding
inspiration, departing from them for a pack that carries them is not a defect — and a
`fillTarget` density number, which is **not** loose: the browser pass measures the View
this product opens on against it and fails the product under 60% of it. A pack authored
from scratch by `forge derive` has none of this block and is designed purely from the
contract and your own judgment, with no fill floor to clear either.

**What nothing else in this flow will catch: your own consistency.** With no shared comp
anchoring every page, holding one composition, one type pairing, one frame treatment and
one command shape across the whole product is entirely on you — decide it early, once,
and reuse it literally (the same classes, the same shared components) rather than
re-deciding per View. The browser pass measures four of those decisions on every rendered
page and fails the product when one page disagrees with the majority of the others
(`forge explain "house style"`) — that catches drift, not the underlying choice, and it
is a different question from `fillTarget` above: a product can agree with itself
perfectly and still be uniformly thinner than this industry's own material runs, which is
what `fillTarget` is checked against instead (`forge explain "design carries to every
page"`).

**`references/authoring-contract.md` is the long form** when a gate names a rule you
cannot place — the six structures and what each solves, the two markers QA locates a
form and a record entry by, the measured coverage cases.

## One template

Every app is `web-db-user` — Vite client, server, SQLite, tRPC domain API. There is no
static template: every entity arrives with a state machine and rules attached, and none
of that survives a build with nothing to persist into. `scaffold` forces it and reports `templateForced` when it overrode.

## Two viewports, paid for once

`forge verify` collects desktop first. If desktop fails, mobile is not collected on that
round — the run has to come back anyway — and the result says
`viewports: desktop only`. On the round desktop comes back clean, mobile is collected in
the same invocation. **So `passed` always means both viewports, and there is no flag to
forget.**

This defers mobile; it does not drop it. Over one measured run mobile found 8 things
desktop never reported — undersized touch targets, four views with no reachable
navigation behind the mobile drawer, the collapsed nav's leaf count. What it removes is
re-collecting those 8 on each of the nine consecutive rounds whose desktop was failing,
during which the run ignored them and worked desktop-first anyway.

## Verification

`verify` runs the cheap gates first — typecheck, build, markers, imports, contract,
inventory, routes, and a check that fails while any View still holds the scaffold's
`data-forge-placeholder` — and refuses the browser pass while any fails: a browser run
over a product that does not compile spends the expensive stage rediscovering what
`tsc` already said. Fix the static failures, rerun once.

**A browser is opened by `forge verify` and by nothing else.** Not Playwright, not a
browser MCP, not a preview you started yourself, not one route "just to look". This is
not about tooling preference: `verify` owns the preview server, seeds the test persona,
collects desktop before mobile, writes the evidence `repair` reads, and refuses to
collect at all while a page is unwritten. A browser driven around it has none of that —
it reports that a route renders nothing, which is what an unwritten page does, and the
repair round that follows is spent on pages nobody wrote yet. **To look at the product,
open the pictures it already took:** every pass screenshots both viewports and reports
them as `browserQa.screenshots` — that is what a `view_image` is for, and it costs no
browser.

**Finish every page, then verify.** All of them, not the one being looked at. Until the
last `data-forge-placeholder` is gone there is no product to observe, and
`--force-browser` does not apply: it covers a static failure you have judged irrelevant
to what the browser would show, never pages that do not exist. `verify` reports this as
`PAGES_UNWRITTEN` with the Views still holding the marker.

It owns the preview server and reports the port it bound as `preview.url` — never
start a second one. `forge explain` answers that and the `projection` gate from the
message either printed.

## Boundaries

Every step this Skill needs is a `forge` subcommand. It delegates internally to the
compiler-led pipeline, but **its commands are not yours to run**: a recorded run
picked `manus-app-workflow.mjs plan-ui` out of a scaffold result and died on
`PAGE_FAMILY_PLAN_INVALID`, a gate belonging to a flow forge does not use.

Do not read the industry packs or the indexes directly — 41MB, about 10.2M tokens,
and every projection you need is a command above. Do not re-run `brief` or `scaffold`
after they succeed.

**Nor this Skill's own `scripts/`.** A rule is not documentation to be recovered from
the code enforcing it — `forge explain` states it. If `explain` does not carry the one
you need, report that: it is a gap in the Skill, not a reason to open the enforcer.

**Nor the runtime modules the scaffold wrote.** `@/business`, `@/contract`,
`components/structures` and `components/ui` are ~850 lines per app whose whole public
surface — every hook, every marker helper, with signatures — is in `forge/brief.md`
under *What the scaffold leaves you*. A recorded run read `records.ts`, `markers.tsx`,
`actor.tsx`, `RoleSwitcher.tsx`, `types.ts` and a structure in full, twice, for facts
the brief already carried. Open one only when a gate names it.

**Never confirm that a symbol exists before you write it** — and a one-line grep is
that rule, not the way around it. Not an icon name, not a `recharts` export, not a
`wouter` type, not a hook the brief has printed the signature of. `verify --static`
typechecks every page in ~9s and names every import that resolves to nothing *at
once*; a grep answers one and costs a round-trip. One run confirmed them anyway, a
symbol per call: 390 shell calls, 85 of them `lucide-react` icon names, `usePermissions`
eight times, and seven pages authored in an hour. Write the imports you mean, finish
every page, then `install` and `verify --static` once.

**Never grep a file that has no lines**, either: `lucide-react.d.ts` is 1.9MB of
exports on one, so any match but `rg -o` returns all of it.

**Do not call a todo-list tool for this flow, in any form — not even once, and not**
**even a short, well-kept list.** Every `forge` command's own output already is the
plan: `next` says what runs after it, `verify`'s `rounds.failureCurve` says whether
repair is converging, and `repair`'s `problems` is the worklist for this round. A
recorded run called one anyway 102 times over an 85-minute session with only 4
distinct plans among them — 73 of those calls resubmitted a byte-identical "everything
done" list, interleaved with commands that did nothing at all (`bash true`, `echo go`,
a heredoc that read `noop`), and the last five minutes before the transcript was
pasted held twenty-one tool calls and zero file edits. None of it moved the product
forward — `forge` already answers "what's left" for free, on every command it runs
anyway. A second, calmer run shows the discipline is not the fix: three calls, real
state changes between them, no spam — and it still opened the first one a minute
after the session started, before a single `forge` command had run. The six items it
wrote (house style, shell, photos, the core views, the remaining views, verify-and-fix)
were a paraphrase of what `scaffold`'s own brief and `repair`'s own `problems` already
track, kept in a second place nothing here reads back and that can quietly drift from
the first. Do not open one at all — not to plan before the first command, not to track
progress between rounds.

**Nor a subagent, for any part of it.** The flow is one continuous session reading its
own prior context — `forge/brief.md`'s own words: "its first ~1.9k tokens are
byte-identical for every product, so a second run in the same session pays only the
remainder." A step handed to a fresh subagent starts without that context and either
re-derives it (the brief, the contract) or works from a
restatement of it, paying again for what the session already holds.

`generated-app/industry/` is the same rule: twenty-eight files the flow above needs
none of, kept for post-mortems. Two recorded runs went there anyway, and both had a
command:

- the plan for a few entities → `forge fixtures <root> --entity A,B`, not a hand-written
  `jq` against `fixture-plan.json`. One run's query died on jq's precedence and was
  rerun twice unchanged before being stopped as an error loop.
- one requirement behind a blocker → `jq '.requirements[] | select(.id=="<id>")'
  selection.json`. The run that `cat`-ed the whole preflight report spent ~4k tokens on
  every requirement in full to read the `contractKeys` of one.

A command that fails twice with the *same* error needs a differently shaped argument,
not a renamed one: if the second attempt only renamed something, the third must
restructure.

Typecheck failures in `_core`, `components/ui`, `components/structures`, `business`,
`lib` or the generated `contract.ts` are warnings, not blockers: they are forge's
defects, not the run's. Everything else under `client/src` is yours and blocks.
