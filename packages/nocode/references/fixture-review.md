# Fixtures: what the generator decides, and what a review pass is for

> **Owns:** What the deterministic seeder decides and what the optional `fixtures --review` pass catches: shards, `attention`, `qualityProblems`, `--reviewed`.
> **Read when:** `fixtures` reported `unresolved` / `qualityProblems`, or you have decided the seed values must read as this business's own.
> **Never:** Never halt for sign-off — review is not an approval gate; never force `initial-data` on an attachment-pinned entity or seed an unchecked `video`.

Read this before running `fixtures --review`, or when `fixtures --apply` reports
`unresolved` / `qualityProblems`. Routed from SKILL.md's progressive context routing table.

**The review pass is optional and it is not an approval gate.** `fixtures --apply` on its
own is the documented step and it writes the records. Nothing here requires a human to read
them first, and a run that halts to ask for sign-off has invented a rule this skill does not
have — reported from a real session that stopped with 「演示数据必须先人工核对后才能写入数据库」
and waited. What follows is what a review *catches* when someone chooses to run one, so that
the choice is informed; it is not a precondition for seeding.

## Fixtures: deterministic, not a model round trip

`forge fixtures` normally asks a model to author `industry/planning-response.json` —
forge's own README lists this as a known gap. `nocode fixtures --apply` generates it
instead: one record per declared state (or three, for a non-lifecycle entity), closed
options cycled in order, relation fields resolved from already-generated records of
the target entity, and every free-text value anchored in the record's own identity
plus the field's `name` — never its `label` — so it clears forge's own
`fixture-integrity.mjs` gate (`echoesLabel`, the same-value-in-two-columns check) by
construction rather than by chance.

**What this does not claim.** "Plausible for the business" is a semantic judgment a
deterministic generator cannot make. What it generates passes forge's *structural*
fixture gate; it does not pass the richer, browser-driven
`PLACEHOLDER_ENTITY_RECORD` check in `verify-generated-app.mjs`, because that check
only runs inside the browser QA pass this flow skips by default. If two relation
fields on one entity point at the same target entity, both may resolve to the same
generated record — a known, unhandled edge case; `unresolved` in the command's output
names anything it could not safely fill rather than guessing.

### Review the records before they become the product's data

The gap above is not academic, and it is not only dullness. A delivered en-US medical
laboratory rendered its patients as `临江主厅 / 商务简餐 / 亲子欢聚宴 / 金牌佛跳墙` —
Chinese banquet dishes in an English hospital record — because the value vocabulary was
authored from one 餐饮 console and matched fields by label substring. That table is now
held to two rules (Chinese values only in a `zh` product; a domain-shaped value only
behind a domain-shaped key), and the mechanical defects beside it are fixed: a `rating`
was 10/20/30 on a five-star scale, a `percent` could reach 120, and every date ran a few
days into the past, so `birthDate` was yesterday on every row.

What no table can decide is whether a value is a plausible thing for *this* business to
hold. So there is one optional model pass, over one file, once per product:

```bash
nocode fixtures ./app --review              # writes the plan, returns what to look for
#   edit industry/planning-response.json in place — values only
nocode fixtures ./app --apply --reviewed    # validates the edit, then seeds
```

**Two files, two different contracts, and only one of them checks counts.** `--split` writes
one shard per entity and merges them back **positionally**, so a shard must return exactly the
record count the plan holds — a reviewer who adds a row gets
`the reviewed shard has N record(s) and the plan has M; the merge is positional, so the count
is fixed`. Editing `industry/planning-response.json` directly has no such check: record counts
are free there, and it is the only way to change an entity's `mode` (an `empty-state`
entity gets no shard at all, so `--split` cannot be how you give it records). If both exist the
shards win, so delete `industry/fixture-review/` when you author the plan by hand.

**One case where the mode is not yours to change at all, and the sentence above is exactly
the wrong thing to read.** Once an attachment with rows has been imported, every entity no
`sources` entry maps is pinned `modeRequired: "empty-state"`, and `--apply` refuses
`initial-data` on it by name: `<E>: mode must be "empty-state" here -- a raw-data attachment
was imported for this app and no source in it maps to this entity`. That verdict is the
plan validator's, so no edit to `industry/planning-response.json` and no shard reaches it.
The rule is right -- inventing rows for those entities ships fabricated content beside a real
archive -- but a reader who has just been told the plan is where a mode is changed will try
it, and a measured run tried it twice, wrote three scripts to do it, and met eight refusals
over about forty minutes before reading the constraint off forge's source.

**The route that does work is to give the entity a source.** Write the rows as one more file
under the input directory -- a dozen contracts, a department's budgets -- add its `sources`
entry to `industry/data-mapping.json`, then `nocode data <root> <the input dir>` and
`nocode data <root> --apply`. The entity is then covered, the pin lifts, and the rows arrive
by the same path as the rest of the archive rather than around it.

**Accepting the empty state is the other answer, and usually the right one.** Those pages
open on their empty state, which is the honest rendering of an entity nobody has data for --
say so in the handover rather than reaching for the shards. What is *not* an answer is the
accident: a `redomain` does not carry `.manus/tabular-data-summary.json`, so on the next
`--apply --replan` the pin is simply not computed and the generator seeds placeholder rows
for those entities. Rows that arrive that way are the generator's, not the business's, and
the review pass has to rewrite every one of them. Field names
are checked on both paths and against the contract: the generator's own bookkeeping columns
(`region` inherited from a host record, say) are not declared fields, and copying one into a
reviewed record is refused with `<E>[i] sets \`region\`, which <E> does not declare`.

**The review is the entities `attention` names, not every entity.** `--review` runs the
same quality check `--apply` ran and returns `attention: [{ entity, problems }]` — each
entity a problem names, with the problem. `--split` writes `industry/fixture-review/<Entity>.json`
for exactly those (one shard per entity, each carrying its own field metadata, reviewable
with no contract and no other shard in context); the other entities carry no named problem,
get no shard, and an absent shard merges as it stands. Measured on an 81-entity 智慧养老
console: the command ran 18 s and the review took 24 minutes, because the pass was scoped to
"every shard" and a model corrected 78 shards nothing had flagged. `--review --split --all`
writes every shard — the spelling for a request that says the values themselves are wrong
(a format the request states, industry nouns) rather than a check that caught some. With no
named problem at all, `--split` writes every shard, as before. Review the shards
concurrently (one agent per shard, or group the small ones); `--apply --reviewed` merges
them back automatically.

**Three things about a shard that a run kept re-learning by being refused.** Each shard's
`note` now states them from its own metadata, so this is background rather than a checklist
to carry:

* **`options` is a closed set, not a suggestion.** A value outside a field's declared
  `options` is refused, never repaired. That is the seeder's own guarantee — it cycles the
  list — so a column that needs a distinct value per record must not declare `options` at
  all, and the payload is where that comes off. One measured restaurant run declared
  `options` on 行政区, 地址, 门店电话, 休息日, 占用时段 and 联系手机号 so the generator would
  fill them, then authored real values over them in review and met 30 refusals in one
  reply, across three `redomain` rounds.
* **A declared field no record carries is a column that has already been dropped.** The
  generator withholds a value it has no vocabulary for; `surface-projection` then takes the
  column off every list surface rather than printing a row of dashes. Adding the key to each
  record in the shard is the only thing that puts it back — and on that same run the two
  columns this hid, 忌口与特殊需求 and 事件详情, were both named in the request outright.
* **The relation columns are stripped, but `pairing` shows what they hold.** A value a
  reviewer can see is a value a reviewer will edit, so relations are not editable here —
  but the date, the time and the head count *are*, and they have to agree with whichever
  record the plan paired this one with. `pairing[i]` sits beside `records[i]`, read-only and
  ignored by the merge. Without it one run authored 28 reservations whose 到店日期 was
  2026-08-31 against a 餐段 called 8月30日·午市, arriving 11:45 at a store that opens 17:30 —
  every column self-consistent, the relation contradicting all three.

### It also works after `--apply`, which is where it is usually wanted

`--review` before the records land reviews a plan. `--review` after they land reviews the
records the product is holding: the base is rebuilt from `industry/fixture-plan.json`, so
what comes back for correction is what is on screen rather than a fresh deterministic
guess that would throw the applied values away.

That is a repair, not a feature. `forge fixtures` answers `not-required` once every entity
is settled, and this flow used to pass that straight through — so after the `--apply` that
SKILL.md tells every run to make, `--review` wrote nothing and `--apply --reviewed` blocked
with *no readable planning-response.json … run `--review` first*, naming the command that
had just declined. A recorded run walked that circle, abandoned the reviewed path, and
hand-edited `industry/fixture-plan.json` directly for the rest of the session — which is
the one way to change these records with `reviewProblems` switched off. On a settled
product the validation now runs against the plan's own entities instead of against forge's
(empty) request, so the checks that block a bad review are the same ones either way.

Relation columns are **withheld** from the shards and re-linked on merge: a relation value
names a record in another shard by its identity string, renaming identities is most of what
a review does, and a reviewer that never sees a cross-reference cannot break one. The merge
is positional, so a shard that returns a different number of records is refused rather than
zipped against the wrong rows.

**Read the `shape` line the command returns before writing a script over the file.** The
records live under `fixtures.entities` in `industry/planning-response.json` and at the top
level in `industry/fixture-plan.json` — same entries, two nestings — and a run that guessed
paid eight `node -e` round trips, each TypeError read as a fact about the data rather than
about the accessor.

`--review` returns the plan path and a checklist of what is **left** after the generator
has done what a contract can decide: a format stated only in the request (`PMP` + date +
serial), industry nouns for a domain this vocabulary has no key for, a photograph's
subject, a locale with no table, and coherence *across* a record (the fields are chosen
one at a time).

A photograph's subject is decided in two steps before the review ever sees it. The entity
picks a pool (`photo-library.mjs` `PHOTO_TAGS`: 菜品 → food, 客房 → rooms), and then each
record's own name refines it (`RECORD_PHOTO_TAGS`: 清蒸东星斑 → seafood, 金牌佛跳墙 → soup,
冰镇酸梅汤 → a drink, `Grilled Salmon` → seafood). The record match reads the head of the
compound — 蟹粉狮子头 is a meatball, not a crab — and never repeats a photograph within one
entity. A name that says nothing (招牌一号) falls back to the entity pool, which is what the
review is still for. A `GalleryView` lays these out as a waterfall (CSS columns, each
picture at its own ratio); a list View that turns into cards keeps the level 4:3 grid.

### A `video` value is a locator somebody can press play on

The generator seeds no `video` field, deliberately: unlike a photograph, where a portrait
is a portrait, a video is a specific work and there is no neutral one to reach for. So the
value is written here or nowhere — and "written here" is where a delivered memorial got
`youtube.com/watch?v=dQw4w9WgXcQ`, which renders as an embed saying 「此视频不能观看」 on the
one page whose purpose is playing it. The reviewer reached for the URL every model reaches
for, and nothing downstream could tell it apart from a real one: it is well-formed, it is
on the right host, and `verify` has no network.

Two answers are acceptable and one is not. A locator you have reason to believe is public
and embeddable is fine. **Leaving the field empty is also fine** — the renderer draws no
player for an empty value, and a demo with no video is honest in a way a dead player is
not. What is not acceptable is a plausible URL nobody checked, because the failure is
invisible until somebody opens the page.

The checklist is deliberately short, and keeping it short is the discipline: language,
industry, date direction, numeric range and the shape of an identity were all on it once
and are all decided in `scripts/value-vocabulary.mjs` and `scripts/fixtures.mjs` now. A
review pass is where a defect goes when the generator *cannot* decide it — not where it
goes when nobody has fixed it yet.

**Read `qualityProblems` before reviewing the shards, and read two entries in particular.**
`valueForField` withholds a value for a text field whose label matches no vocabulary key,
and per field that is the honest answer — a fabricated value prints a column heading inside
its own column. Per *record* it can go further than that, and two checks say when:

* **`every field but the identity is absent`** — every non-identity, non-state field on
  this entity resolved to nothing, so each record carries a name and a state and asserts
  nothing else. Measured on a 38-entity 宴请酒店 console: `Tenant` declared ten fields and
  seeded `{name, status}` on every row. This is the entity to write values for first; the
  labels are in the shard.
* **`a record is identical to one on another entity`** — the consequence of the above, two
  entities later. It names the refusal `--apply` would raise verbatim
  (`FIXTURE_PLAN_INVALID: heterogeneous entities reuse the same tuple: <A>, <B>`), because
  it is the same rule: forge's `validateFixturePlan` keys every record of every entity by
  its whole tuple. That rule is the one cross-entity check in the validator, every check on
  this side was per entity, and so the one defect that actually blocked that run was the one
  the review pass said nothing about — the reviewer corrected 38 shards and *then* met it.

`--apply --reviewed` applies the file **as written**, without regenerating it — a plain
`--apply` re-plans first and would silently overwrite the review. Before anything is
written it checks the edit against the contract: no entity dropped or invented, no field
a record's entity does not declare, no missing required field, no repeated identity, no
state outside the declared lifecycle, no relation pointing at a record nothing is called,
and types that parse. A violation blocks with the list. Relationship *coverage* is
re-derived rather than reviewed — renaming an identity is most of what a review does, and
maintaining that cross-reference by hand is bookkeeping, not judgment.

Skip the pass and the product still ships: the records are structurally valid and
identity-anchored. They just read as generated, which for a demo someone is meant to
believe is a real cost.
