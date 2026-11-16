# Context and budget costs

> **Owns:** The measured evidence behind the budget rules: what a second lap, a hand-authored page, a big search or an undersized `smoke` timeout cost.
> **Read when:** `judge` reported blockers or `nocode budget` exited 1 and you weigh a second lap; or you are about to grep a run root, install or plan file.
> **Never:** Never treat a green `judge` as a grade to raise, and never buy time by cutting CRUD, lifecycle, navigation, roles or honest fixture counts.

Every number here was measured on a real run. They live in this file rather than in
SKILL.md because none of them changes the first action of a run that is going well —
they explain what a wrong turn costs, and they are worth reading when you are deciding
whether to pay for a second lap, or when a search is about to return more than the
answer is worth.

## The fifteen minutes is wall clock, not command time

The budget used to be stated over `cmd=` alone. On the eight delivered runs of one
evaluation set the commands read **1.5–5.7 minutes** while the runs took **11.9–23.7**
(median 19.0; 6 of 8 past fifteen). Both sentences were true, but the one that was
checked could not be missed by any amount of model time — so it measured the wrong
thing rather than measuring leniently.

`nocode budget <root>` prints all three figures — `cmd=`, `gap=`, `since brief` — and
names the three largest model turns by the stage each ran into. It exits 1 past the
target and costs nothing.

The benchmark harness's own clock (`bench/EXPERIMENT-LOG.md`) says the same thing from
the other side: the flow log's `totalMs` spans only the first command to the last, so
it drops the model time before the first command and after the last — measured at
**193–487 seconds per run, 6.7%–15.5% of the wall clock**.

## A `judge` that reports blockers costs a second lap

Repairing what `judge` found means `redomain` (or `extend`), a second `restore` for the
Views a rescaffold prunes again, a second seeding round — the reviewed plan is consumed
by its own apply — and then verify/preview/smoke/judge a second time.

Measured on the 59-module 宴请酒店 run: **10m17s to the first green `judge`, 11m05s after
it, 21m22s in all.** `elapsedMs` is still time to the first deliverable, because that is
what the fifteen minutes was calibrated on; `sessionMs` and `afterDelivery` are the rest
of the clock, and the verdict reads whichever is larger. A report the person who waited
cannot reconcile with their own watch is the instrument being wrong, not the run being
fine.

Two ways to not pay it:

- **Answer the warnings while the domain is still a payload.** `derive` names the
  single-entity Dashboard that `judge` will later score as empty, and the required
  fields whose column will read 「待补充」 on every row — `WARNING_PREDICTABLE_REFUSALS`,
  `NOCODE_SEED_PLACEHOLDER_FIELDS`, `degrades`. On that same run there were 10 such
  fields, answered with `options` one `redomain` too late.
- **Prefer `extend` over `redomain`** where the domain is right and only short. It adds
  in place and moves nothing.

## The two turns that dominate every run

On every run measured so far the same two are the top of `nocode budget`'s list:

| Turn | Measured | The command that shrinks it |
| --- | --- | --- |
| Authoring the payload before an accepted `derive` | 4m47s – 8m44s | `prd-payload --draft` — writes the domain and the page tree the request already states |
| The fixture review before the second `fixtures` | 3m05s – 5m19s | `fixtures --apply` without `--review`, unless the values must read as this business's own |

`prd-payload --draft` now writes `views` and `navigation` as well. Across eight measured
runs those were **126 hand-written Views and 126 nav entries, 18.6% of the payload bytes**
— and one run's first `verify` failed `surface-kind` because four requirements naming
仪表板 all bound to a list. Edit what it writes; do not re-enumerate it.

Neither shortcut is a reason to cut the product. The speedup this skill sells removes
per-page authoring and the default full browser loop — not CRUD, lifecycle, navigation,
role or failure-state semantics — and never by raising fixture counts to buy visual fill.

## Hand-authoring a page costs more than the page

The second run audited by hand — 26m47s end to end, commands 3m31s of it — spent
**11m30s, 43% of the run**, rewriting a `toc` front end the renderer had already drawn,
and shipped a second, placeholder 套餐 section below the landing page as a direct result.
The same run also hand-wrote seed records for four minutes on an unverified assumption
about reseeding; `fixtures --review` is that job, and it is already written.

`verify` counts authored pages under `capabilities.authored` on every run. A non-zero
count there is the prohibition being broken, whatever else is green.

## What each search actually returned

The rows in SKILL.md's "Two searches that cost more than the answer" are all measured.
What they cost:

| The search | What came back |
| --- | --- |
| `-g '*.json'` over the run root | **14k tokens** of `selection.json` / `prompt-resolution.json`, truncated by the harness before the answer |
| Reading `business/`, `components/structures/`, `server/manus-domain/` to learn what to call | **~7,800 lines across 25 files, ~100k tokens.** The hook signatures it opened `records.ts`, `actor.tsx` and `markers.tsx` for were printed in the brief's *What the scaffold leaves you*, which that run had already read whole |
| `nocode facts <root>` vs the file it summarises | **12,302 tokens for the whole brief, 1,572 for the one section** — measured on a real run root |
| The server half of the same mistake | **~4,000 lines.** Everything under `server/manus-domain/` is rewritten on every scaffold except **`business-rules.ts`**, and the brief's *The one server file that is yours* prints the five hooks it takes plus the `DomainField` keys — `sourceType`, `logicalType`, `nullable`. That run guessed `field.type` and `field.required` instead and paid a typecheck round of twelve `TS2339`s |
| Grepping this install for a flag or a payload key | **10k tokens, truncated, answer not in it.** The run then followed `derive --help` to `references/derive-payload.md` (which carries the decisions, not the key list), found neither the action shape nor the `set_state` step nor the legal View `type`s, and read `derive-domain.mjs` and `contract-commands.mjs` for them: **eight minutes of `rg` before the authoring turn**, plus one grep that escaped the install and died at the shell's two-minute timeout — on a run whose entire pipeline cost two minutes |
| `pnpm` / `npx tsc` / `jq` in the run root | **Four failures in a single transcript.** `pnpm` fails `ERR_PNPM_NO_IMPORTER_MANIFEST_FOUND` (the project is `<root>/generated-app`, and `scaffold` has already installed it); `jq` over `industry/final-app-definition.json` dies `Cannot iterate over null`, because jq reads a missing key as `null` and a View legitimately omits `entities` / `views` / `fields` / `filters` — 4 of 4 Views in the definition checked |
| Reading `industry/fixture-plan.json` by hand | **Two pasted attempts from one report, both dead** on `TypeError: Cannot read properties of undefined` — `p.entities.Supplier`, then `find(x => x.name === 'Supplier')`. Neither answered the question they were asked for: how many rows did the seeder write for this entity, and is it in the plan at all |

Two notes on the cheaper answers themselves:

- **`nocode facts`, not `forge facts`.** The brief's own header used to name the latter,
  which is not on PATH here and is a pack-corpus query rather than a brief one — so it
  answered `no precomputed bundle` on exactly the derived packs whose briefs are longest.
- **`nocode payload derive` touches no run root.** It is the whole payload contract, 17KB:
  every key, the field `types` list, both `roles` spellings, and the `actions` /
  `workflows` / `queries` grammar.

## An undersized shell timeout on `smoke` banks nothing

`--budget` (default 90s) is checked *before* each flow starts, not as a deadline, and the two
boundary probes plus the early-receipt bank sit outside that clock deliberately. Real wall clock
is `probes + receipts + budget + one last flow`.

Measured on a 49-entity / 11-role delivery: at defaults — `--max` untouched, `--budget`
untouched — two consecutive runs were killed by the caller's own shell timeout at **180s and
then 120s**, leaving zero flow receipts and four orphaned `.manus/smoke-video/*.webm`. The
caller had sized 180s from SKILL.md, which then said `~20s` and named `raising --max` as what
times the command out; the retry was sized *smaller* than the kill that preceded it. Receipts
past the early bank land only after `browser.close()`, so a kill is strictly worse than a wait:
**give the shell 400000ms.** `clampSmokeBudget` still caps `--budget` itself at 300000 unless
`--allow-long-smoke` records the decision.

## Why this file is not in SKILL.md

A tool result stays in the context of every turn after it, and so does every line of
SKILL.md. `verify` already applies the rule to its own output — `omitRepeatedRationale`
in `scripts/verify.mjs` says a fixed argument once per app root and points here
afterwards. SKILL.md carries the decision; this file carries the evidence for it.

## A green `judge` read as a grade to raise

Moved out of SKILL.md, which is paid every turn; the rule it illustrates stays there.

A measured 蕉庭 run reached green on both roots at minute 36 — `verify` ok twice, `smoke`
ok twice, `judge` 99 and 100 — then spent **eighteen more minutes rewriting landing-page
copy nobody had objected to**, because a score reads as a grade to raise. It is not: every
dimension `judge` reports is a threshold, and a page above one has no defect to fix. Those
eighteen minutes are filed under `afterDelivery` by `budget`, which is the whole point of
that split — they did not come out of the fifteen, and they bought nothing.

## The authoring turn `prd-payload --draft` replaces

Moved out of SKILL.md, which is paid every turn; the rule it illustrates stays there.

Measured on a 智慧医养 procurement request: the authoring turn before `derive` was **5m30s
of a 15m run**, and is now 8s of commands with no authoring at all — because the draft's
lifecycles, roles and state commands are exactly what that turn was writing by hand.
