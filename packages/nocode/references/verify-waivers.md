# `verify`: the waived gates, and the `capabilities` findings

> **Owns:** why `projection` / `authorship` / `photographs` sit under `notApplicableByDesign`, when a waiver is reinstated per file, what `capabilities` means.
> **Read when:** `verify` reported `capabilities` (`authored`, `undrawable`, `unsurfaced`, `unguarded`) or `notApplicableByDesign`, before accepting a waiver.
> **Never:** never accept a waiver without reading `.manus/waived-findings.json`, promote `capabilities` to `fail`, or deepen `photographs`' import following.

Read this when `verify` reports `notApplicableByDesign` or `capabilities`, and before
deciding a waiver is fine for a given product. Routed from SKILL.md's progressive
context routing table.

## Verify: three of forge's own static gates do not apply here, on purpose

`nocode verify` runs `forge verify --static` and reports everything it says, with one
exception: **`projection`, `authorship` and `photographs`** are reported separately, under
`notApplicableByDesign`, not folded into pass/fail. Both read a View's own page-file
source text for field names and markup literally present in that file.
`authorship`'s own message states the rule outright: *"A shared primitive is fine and
a shared renderer is not... share primitives and styles, do not share the page."*
That is not an edge case this flow trips by accident — one `ViewRenderer` behind every
page is the entire mechanism, and it is exactly the pattern that gate exists to catch.
There is no version of this flow that passes it without reintroducing a per-page
authoring step, which defeats the point. `notApplicableByDesign` reports the counts per
gate and one example each; forge's own rows are written whole to
`<app>/.manus/waived-findings.json` and `cat` is the way to read them. Do read them
before deciding this is fine for a given product — it is a real, named trade-off, not a
bug being hidden. They are a file rather than inline because they were 68% of `verify`'s
output on a measured product (19,113 bytes of 28,163), arriving unasked on every run of a
command a session runs three times.

**The waiver is per problem, not per gate.** Its whole argument is "every page here is
three lines of pass-through, so a gate reading page source is reading the wrong file" —
and that argument is about the files. Replace one (the ToC workflow in
`references/changing-generated-code.md` does exactly that) and forge's findings
against *that file* are reinstated into `results` and count
toward pass/fail; the rest stay waived. A finding the gate does not attribute to a file
stays waived too: this only un-waives what it can point at.

### `photographs`: waived for the reading distance, not for the shared-page rule

The third gate is here for a different reason, and it is measured rather than argued.
`photographs` asks whether any page of an entity whose records carry an image renders one,
and it follows a page's imports **one level** to find out. This skill's chain is three:
`pages/views/<id>.tsx` → `ViewRenderer` → the structure → `RecordThumb`. Run against an
app root of exactly that shape — a seeded photograph, an `<img>` at the end of the chain —
the gate returns `fail`, *"the photograph is in the data and the product never shows it"*,
about a product that shows it.

Deepening the gate's own following is not the repair: `ViewRenderer` imports every
structure, `toc-landing-view` among them, so at two levels every page of every product
clears the gate on a picture drawn by a structure it never dispatches to. That is the same
gate with its answer inverted, which is worse than the false positive.

What holds the waived half up is this repo's tests rather than a promise —
`tests/image-field-drawn.test.mjs` pins that the image branch draws a `RecordThumb`, and
nine structures render a record's photograph through it. A hand-authored page has none of
that, and is reinstated by the same per-problem rule: `photographs` names its files under
`pages` (plural, one finding per entity) and is one-directional over that set, so a
finding is reinstated only when **every** page it names is hand-authored. One pass-through
page left in the set is a page the shared renderer draws the picture in.

### `capabilities`: the one question the waived gate was the only one asking

Waiving `projection` waives its *evidence* — a View's own page-file source, which here is
three lines of pass-through. It must not waive its question, and one of the checks in it
is not about page source at all: **does every verb this contract declares reach a control
somebody can press?** A delivered product was scored `删除模板 20 分得 0 —— 无删除入口（UI
无 Delete）` with every static gate green — the roles granted delete, the server
implemented it, `EntityListView` draws the control whenever `view.actions` carries the
verb, and no View over that entity carried it.

So `nocode verify` answers it from three facts this skill already owns: the contract, the
canonical kind each View becomes (`archetype-map.mjs`), and which controls that component
draws (`KIND_CAPABILITIES[kind].mutations`, read out of the components and held by its own
test). Two findings, under `capabilities`:

* **`undrawable`** — a View declares a verb the component it renders as has no control for.
  `FormView` is a submission surface and draws create alone; `CalendarView` /
  `TimelineView` / `ChartView` draw none of the three. 444 of the corpus's 4,951 Views
  declare one — a count taken before `Dashboard` and `Board` gained their deletes below,
  so it is an upper bound now rather than a current figure.

  `DashboardView` was on that list and is not any more, which is the shape of the right
  answer when this fires: a real hotel console routed five entities — 酒店门店, 运营参数
  开关, 单据与水牌样式, 预订与账户策略, 厂商对接 — whose *only* View resolved to
  `Dashboard`. Their roles granted `delete`, the server implemented it, and the product
  had no delete control for any of them anywhere. The finding was correct and the fix was
  the control, not a narrower report: each preview row now carries one, behind the same
  native confirm the table uses.

  `BoardView` came off it next, on the same evidence read the same way. A 63-View 宴请酒店
  console routed 宴会订单管理, 服务任务, 销售机会管理 and 线索管理 to `Board`; all four
  declared `delete`, their roles granted it, the server implemented it, and no other View
  over 宴会订单 or 服务任务 existed to move the verb to. So the card carries one, last in
  its action row and behind the same confirm. The card's action row also stopped gating
  every control on `canUpdate` in the move: a role granted `delete` and not `update` would
  otherwise have had the new control drawn and then hidden by its neighbour's condition.

  Read an `undrawable` entry the same way — if the verb is
  reachable on another View over the same entity, move it or drop it; if that View is the
  entity's only surface, the component is what is missing something.
* **`unsurfaced`** — the roles grant a verb on an entity this product *does* maintain
  (some View over it declares a write verb) and no View declares that verb. An entity no
  surface writes at all is not reported: a reference table the API can edit and the UI
  deliberately does not is a product decision, and 307 of the corpus's entities are that.

* **`unguarded`** — a hand-authored page that refuses neither the visit nor the read, so
  nothing on it stops a role the contract denies. Both authorization gates live above the
  page: route access is `viewReachableBy → RouteDenied` inside `ViewRenderer`, entity read
  access is `<ReadGate entity>` inside each structure. A page rewritten as bespoke JSX
  goes through neither and loses both at once. The server still refuses the data; the page
  stops refusing the visit — and the page is the half an evaluation scores.

  What counts as reinstating them is a **canonical control-flow shape**, not a vocabulary,
  and only inside the body of the function the page file `export default`s — resolved at
  module scope, so a `const Page` declared inside a helper is a different binding and not
  the page. Write the route guard as an `if` whose test is exactly `!viewReachableBy(...)`
  and whose consequent returns from the page itself — a `return` inside a callback or a
  helper declared in that branch returns somewhere else, or to nobody. Write the read guard
  as a returned `<ReadGate entity=…>` — `return <ReadGate …>` or `return (<ReadGate …>` —
  or as the same `if` over `canRead`. Both belong at the top level of the page body,
  because both have to hold on every render: a guard nested inside another `if` runs only
  when that one does, and `if (ready) return <ReadGate …>;` above a `return <Hero />;`
  leaves the page a branch that walks past its own gate. Returning `null` on the way is
  fine, and so is a refusal of the page's own — one that returns on its own branch, read
  the same way the guard itself is. Comments and the bodies of strings, templates and
  regular expressions are blanked first, and the consequent of an `if` that folds to a
  constant false goes with them, so a page cannot pass by naming the guard it no longer
  runs.

  Deliberately narrow, and it fails towards reporting. Five shapes look like guards and
  are not, so none of them counts: `if (viewReachableBy(id))` refuses the actors who are
  *allowed* in; `if (ready && !viewReachableBy(id))` hides the refusal behind a value this
  cannot read, so the page renders unrefused whenever `ready` is false — refuse first and
  wait for your data after; a guard or a gate the page reaches only sometimes, whether the
  condition is spelled `&&` or spelled as nesting, covers only the renders that reach it; a
  refusal whose branch returns from something other than the page —
  `if (!viewReachableBy(id)) { items.map(x => { return <No />; }); }` refuses nobody, and
  neither does a `function deny()` declared beside it that nothing calls; and a
  `return <ReadGate …>` inside a helper the page never calls guards nothing, which is also
  why an uncalled or conditional `return <ViewRenderer …>` no longer waives forge's
  findings on the file. A `<ReadGate>` reached through a ternary or a `&&`, a test the fold
  cannot parse, and an export shape it cannot resolve are all gaps it reports rather than
  guards it claims. `viewReachableBy(...) === false` is the one
  alternative spelling accepted, because it is the same condition written out. Write it the
  plain way and it counts. `RouteDenied` is not looked for at all — it is local to
  `ViewRenderer.tsx` and not exported, so a page cannot import it and its denial component
  is the author's to write.

**`warn`, never `fail`**, and that is measured rather than timid: 953 of the 1,144
maintained entities across the 416 shipped packs are missing a verb their own roles grant
(932 of them `delete`). A gate that blocks four products in five is a gate everybody
learns to bypass. Read the entries — each names the Views that could carry the verb, and
what to do instead when the omission was deliberate.

### The two-tier version, measured and not built

An external review proposed splitting this into `required` (a verb the request or PRD
explicitly asks for — block) and `inferred` (a verb an industry prior suggested — warn),
on the reasoning that a build reporting success while a核心 capability is absent is the
most dangerous outcome this flow can produce. The reasoning is right, and the corpus
number above does not settle it: 953/1,144 describes the **authored packs**, not what
`derive` and `prd-payload` actually compile.

So it was measured on the products instead. Ten past run roots carry both
`forge/user-prompt.md` and their compiled contract — the same order as the ten-request set
that demoted `REQUEST_GAP` to a report. For each, every entity's `unsurfaced` verbs were
crossed with every verb word the request names (删除/删掉/移除/作废/delete/remove and the
create/update families), matched **as loosely as possible** — the verb anywhere in the
prompt, with no requirement that it appear near the entity — so the result is an upper
bound on how often any stricter rule could fire.

    prompt  entities  verbs named             unsurfaced  gate fires
      1387         8  delete,create,update             0           0
       275        13  create                          0           0
      3934        13  delete,create,update             0           0
       160         4  —                               0           0
      2739         3  delete,create,update            0           0
       204         4  —                               0           0
        66        13  —                               1           0
    436935        38  delete,create,update            0           0
    436935        38  delete,create,update            0           0
        58         9  —                               4           0

**The gate fires on 0 of 10, and its true-positive count is also 0.** Eight of the ten
products have no unsurfaced verb at all; the two that do were generated from 66- and
58-character requests that name no verb, so the `required` tier is empty exactly where the
`inferred` tier has something to say. The instrument is live — it reports 1 and 4 on those
two — so this is a measurement, not a check that ran on nothing.

The reading: the delivered defect this whole gate was built from (`删除模板 20 分得 0 ——
无删除入口`) had three root causes, and all three were fixed at the source rather than
gated against. A `required` tier would be safe to add and would currently catch nothing.
It is not built, and this is the record of why — rerun the crossing before revisiting, on
run roots newer than these.

## What a missed `unbuilt` looked like

Moved out of SKILL.md, which is paid every turn; the rule it illustrates stays there.

Measured on a 养老院 request naming 住户档案 first: `Resident` came out of `scaffold` with a
table, a tRPC router and **no View**, and the only line any report gave it grouped it with
`AuditLog` under "a pack supplement the request never asked for is allowed to stay unused".
That sentence is true of `AuditLog` and false of the entity the request opened with, and
nothing downstream distinguishes them — which is why `unbuilt` is read before the other
three rather than with them.
