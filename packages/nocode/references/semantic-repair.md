# Semantic repair rounds

> **Owns:** how the two AI repair rounds are spent, what counts as evidence, and what ends the branch — `progressed: false`; release is `verify` + `smoke`.
> **Read when:** `verify` reported `semanticProof.status: needs-repair` and you are about to spend an AI repair round.
> **Never:** never count the AI response as evidence, widen a role to make a test pass, or run `verify --browser` as the step that closes a repair round.

Active only when `verify.semanticProof.status` is `needs-repair`. An app whose proof ledger
is already green does not enter this branch and pays no AI round, so nothing here is read on
a run that never fails a semantic proof.

## The one packet to read

Run `nocode repair <root>` and read only the packet it writes. Before building that packet
the command applies every uniquely deterministic repair through `nocode extend`, re-renders,
and re-proves the contract; those repairs do not spend an AI round. The remaining packet
contains the unresolved user requirements and at most 16 KiB of related contract; answer it
once with `nocode repair <root> --stdin`.

## What the two rounds are spent by

A second round is allowed only when fresh compile/runtime evidence still cannot prove the
rows; a third is blocked.

Those two rounds are spent by *answers*. A response the validator refuses for its shape --
an unknown key, a hook offered for a requirement whose packet row says `requiresHook: false`
-- spends a separate, wider budget instead, names what to correct, and leaves the packet in
step, so the fixed response goes straight back in.

## What is not evidence

Never count the AI response as evidence, and never widen a role to make a test pass.

Declarative contract repairs compile through `extend`. A hook response is left for the
current agent to implement, with one refusal test and one success test, instead of being
injected into server source as untrusted text.

## A round that moves nothing is the exit

`repair` answers with `progress: { progressed, stalledRounds }`. **`progressed: false` ends the
branch.** It is not a signal to find a more expensive way to prove the same rows: `semanticProof`
is a report, release is `verify` and `smoke` green, and `verify` prints this ledger without
failing on it — so a product ships with its unproved rows named in the handover.

Measured on a 49-entity / 11-role eldercare delivery (2026-09-07). The product was releasable at
`verify ok`, eleven minutes in. The twenty minutes spent after that on this ledger went:
`needs-ai 13` → five `repair` calls, four refused on shape → the fifth compiled a
`confirm-payment` whose `set_state` targeted a state `Payment.status` declared no transition to →
`verify` turned red on `contract-defects` → `extend` refused to amend an existing field's
transitions → a forced `redomain`, which moves the app aside, kills the running `preview` and
replays the fixtures → then two `smoke` runs killed by an undersized shell timeout. The ledger
came out `needs-ai 13`, `progressed: false`, `stalledRounds: 2`. Nothing in it was a defect a
reader would have seen on the page.

Two of the three mechanisms behind that lap are now closed upstream — `compactContract` keeps
`options` and `transitions` in the packet's contract slice, so the model can see which edges
exist, and `applySemanticRepair` runs forge's own `unreachableCommandTargets` over the merged
contract *before* `extend`, on the shape budget rather than an AI round. The third is this
paragraph: the stall itself was reported with a `next` line pointing at `verify --browser`.

## Closing the round

After either kind of repair, write one requirement-owned executable `*.test.*` / `*.spec.*`
file inside the generated app. Batch shared tests with
`nocode evidence <root> --manifest <json>`; for one row use
`--requirement <id> --test <file> --receipts <comma-list>`. Follow
[batched acceptance](batched-acceptance.md) for explicit receipts, failure revocation and
database-write isolation. Then rerun the release sequence SKILL.md names -- `verify`,
`smoke` -- not `verify --browser`. The two `judge` commands are reports rather than gates
(both self-scored; one measured 98.5 came back 2.2 from an external judge), so a repair
round does not close on them either.

That distinction is this file's own to make, because the repair branch is where a run is
told what to do next and nothing else says it. `verify --browser` is **not** on the release
list. It costs ~6.5 minutes a pass, and a measured run that read this line as the closing
step spent 26 of its 30 command-minutes on four of them while never once running `smoke`,
`judge --business` or `judge --url` -- the gate the repair it had just finished is actually
graded by, plus the two reports that would have told it where it stood. Its own semantic ledger was already `proved 17/17, needs-ai 0` at the
first of those four.

The loop is unwinnable as well as expensive, which is why leaving it is the instruction
rather than a preference. `verify --browser` blocks on findings the contract cannot reach:
a `formProjection` demand for the rollup columns the renderer deliberately omits from a
form (declaring `readOnly` moves them from `missing` to `unexpected`, and the same run
watched that count go 18 -> 47 -> 16), a body face that is `Geist Mono` on `ChartView` and
`Geist` everywhere else, a card radius that is 6 on `Gallery` and 8 elsewhere, a
`CalendarView` period toggle that does not move. Those live in the shared renderer; see
[renderer maintenance](renderer-maintenance.md) if one of them is genuinely the work.
Reach for `verify --browser` when a *specific* interaction has to be proven and the release
gates cannot see it -- never as the thing that closes a repair round.
