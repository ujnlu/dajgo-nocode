# Full-corpus sweep: all 416 industry packs

> **Owns:** The 416-pack sweep that measured the shared renderer: before/after counts by rule, renderer-vs-contract owner of each finding, browser evidence.
> **Read when:** A renderer change (structure component, `ViewRenderer`, `template-fragment/`) needs its corpus or browser evidence.
> **Never:** Never push a `contract`-owned count down — that invents a surface the pack never declared; never brief a pack with `--pack`, use `--local-pack`.

Every generated app renders through one shared set of components, so a defect in one of
them is a defect in every product this skill will ever build — and a fix is a fix for all
of them. This is the run that measured that, end to end, over the whole pack corpus rather
than over one app.

**Result: 1890 findings → 173, and 0 of the 173 are the renderer's.** 416 packs attempted,
416 passed, 0 failed, each named exactly once.

Reproduce:

```bash
cd no-code/dajgo-nocode
node --test 'tests/*.test.mjs'                                     # the whole suite, ~5s
node nocode.mjs corpus --out /tmp/after.json --jobs 4 --scratch /tmp/nocode-corpus
```

## Coverage

| | before | after |
|---|---|---|
| packs attempted | 416 | 416 |
| passed | 416 | 416 |
| failed | 0 | 0 |
| distinct packs in manifest | 416 | 416 |
| duplicated rows | 0 | 0 |
| audience split | 218 tob / 198 toc | 218 tob / 198 toc |
| renderer fingerprint | `7f5705c30a53fbb2` | `636db6b391576dac` |
| `rendererStable` | true | true |

2861 Views and 1453 entities were compiled and audited. Each pack is briefed with
`--local-pack <audience>=<dir>`, not `--pack`: `forge scaffold` re-resolves the industry
pack from the prompt text, and measured over a quarter of the corpus, 32 packs in 104
compiled a *different* pack than the row named — ten of them the generic
`toc/professional-landing`, five crossing audience. A manifest whose rows measure other
packs is not coverage.

`rendererStable` is the other half of the claim. The run fingerprints everything a
scaffold reads before and after; two different hashes would mean half the corpus was
measured against a different product. Both runs above are stable, so both totals describe
one renderer each.

## Findings by severity and owner

| | before | after | Δ |
|---|--:|--:|--:|
| **total** | 1890 | 173 | **−1717** |
| P0 — functional loss | 550 | 84 | −466 |
| P1 — declared data not rendered | 771 | 3 | −768 |
| P2 — readability | 569 | 86 | −483 |
| owned by the **renderer** | 1807 | **0** | −1807 |
| owned by the **contract** | 83 | 173 | +90 |
| packs with zero findings | 25 | 314 | +289 |

Every finding carries an owner. `renderer` is a claim that one change to the shared
components fixes it for all 416 packs; `contract` means the pack's own scope decided it
and the renderer's honest answer is to draw what it was given. The split is the point:
making a `contract` number go down means inventing a surface the pack never declared.

The `contract` column rises because findings *moved*, not because new ones appeared: an
entity whose only surface is a submission form has nowhere for a lifecycle stepper to go,
and calling that the renderer's sends someone looking for a component fix for a page that
does not exist. See "Who owns what is left".

## By rule

| rule | sev | before | after | Δ | packs |
|---|---|--:|--:|--:|---|
| `lifecycle-unreachable` | P0 | 498 | 45 | −453 | 322 → 38 |
| `numeric-column-unaligned` | P1 | 459 | **0** | −459 | 220 → 0 |
| `board-card-underfilled` | P2 | 392 | **0** | −392 | 193 → 0 |
| `regions-dropped` | P1 | 206 | **0** | −206 | 106 → 0 |
| `column-budget-exceeded` | P2 | 106 | 35 | −71 | 69 → 22 |
| `archetype-flattened` | P1 | 77 | **0** | −77 | 65 → 0 |
| `columns-undeclared` | P2 | 71 | 51 | −20 | 48 → 36 |
| `entity-unreachable` | P0 | 33 | 33 | 0 | 18 → 18 |
| `attachment-unrendered` | P1 | 21 | 2 | −19 | 18 → 2 |
| `action-unreachable` | P0 | 19 | 6 | −13 | 13 → 4 |
| `image-unrendered` | P1 | 8 | 1 | −7 | 8 → 1 |
| `route-collision` | P0 | 0 | 0 | 0 | 0 → 0 |
| `registry-drift` | P0 | 0 | 0 | 0 | 0 → 0 |

Classified by canonical kind, the remainder is `(entity) 87 / List 75 / Chart 11` — which
is the difference between "86 P2 findings" and "86 P2 findings, all of them on a table".

## What changed in the renderer

Ten canonical kinds now, not seven, and the three new ones are why `archetype-flattened`
is zero: 77 Views across 65 packs declared an analytical, catalog or file-library
archetype and were rendered as a table.

| # | change | rule it moved |
|---|---|---|
| 1 | `Chart`, `Gallery`, `Attachments` — explicit archetype first, contract shape second, and never a kind the contract cannot feed | `archetype-flattened` 77 → 0 |
| 2 | `RecordDetailDialog` extracted from the table, so a Calendar entry, a Gantt bar, a card and a dashboard row all open the same record — with the lifecycle stepper and the entity's declared commands on it | `lifecycle-unreachable` 498 → 45, `action-unreachable` 19 → 6 |
| 3 | `NUMERIC_CELL_CLASS` — right alignment *and* `tabular-nums`, because right-aligned proportional figures are still ragged one digit in | `numeric-column-unaligned` 459 → 0 |
| 4 | `summaryFieldsFor` — a board card carries the state, the date, the owner and the amount, chosen by declared type rather than by position | `board-card-underfilled` 392 → 0 |
| 5 | `ToCLandingView` reads `view.regions` and titles its sections from them | `regions-dropped` 206 → 0 |
| 6 | `FieldValue` — a `file` or `url` field is an anchor wherever it renders, never its own signed URL printed as body text | `attachment-unrendered` 21 → 2 |
| 7 | `RecordThumb` on the table, the card, the board cover and the dashboard row | `image-unrendered` 8 → 1 |
| 8 | `defaultProjection` — six columns when the View declares none, paragraph fields dropped first; a declared projection is honoured exactly | `column-budget-exceeded` 106 → 35 |

Two of these are audience-split rather than universal. A `Dashboard` renders through
`DashboardView` on a back office and `ToCLandingView` on a consumer product, and the
capability table describes both (`AUDIENCE_CAPABILITIES.toc`). The ToB dashboard row opens
a record with a stepper on it; the landing page deliberately does not, because a stepper
there publishes 待审核/已转化 to the public and hands whoever submitted the lead the button
that advances it.

## The rule the audit itself had to follow

`scripts/render-capabilities.mjs` declares, once, what each kind's component actually
draws. Thirteen rules ask it whether the surface an entity is reachable through renders
that entity's lifecycle, its commands, its photograph, its money column as money.
`tests/nocode.test.mjs` greps each component for the marker every claimed capability
leaves behind, so the table cannot claim something the component does not do.

It drifted anyway, in the direction the guard does not cover — a capability the component
had and the table did not. 80 findings across 29 packs read `no declared projection, so
all 21 fields become columns` against a component that had been cutting to six for days:
the audit was describing a renderer two versions old and manufacturing the entire
remainder of its own work queue. The projection is now one exported function the audit
calls (`projectedColumns`), and the guard test reads `defaultProjection`'s `limit` out of
the component and fails if the two numbers differ.

## Who owns what is left

**173 findings across 102 packs. None is renderer-owned.**

- **`entity-unreachable` (33, P0, 18 packs).** A readable entity that no View surfaces —
  `tob/ai-credits-saas-operations` 视频模板 and 品牌库, `tob/airport-ground-handling`
  延误代码. The pack declares the entity and gives the product no page for it. Only the
  pack can add one.
- **`lifecycle-unreachable` (45, P0, 38 packs; 42 of them ToC).** 35 are an entity whose
  only surfaces are a submission form and a consumer landing page — the shape 31 ToC lead
  packs share, where the visitor submits and somebody else's back office works the lead.
  The remaining 10 are entities on no View at all, i.e. `entity-unreachable` again.
- **`action-unreachable` (6, P0, 4 packs).** Same two shapes.
- **`columns-undeclared` (51, P2, 36 packs).** The pack named no `columns`, so *which*
  six of twenty-one fields the table shows was decided by a fallback rather than by the
  pack. The table is readable either way and the record carries the rest; a pack that
  cares declares `columns` and is honoured exactly.
- **`column-budget-exceeded` (35, P2, 22 packs).** Tables where the pack **did** declare
  the projection and it is wider than the viewport budget. Narrowing one means dropping a
  column a pack named and browser QA checks for. Concentrated in the ToC storefronts —
  `toc/toc-barbershop-booking-site`, `toc/toc-beauty`, `toc/toc-cinema-ticketing`,
  `toc/toc-course`, `toc/toc-food-gift-storefront`, `toc/toc-home-furniture-lookbook`,
  2 each — which share a pack template that declares the same wide projection.
- **`image-unrendered` (1) / `attachment-unrendered` (2), P1.** `toc/ai-credits-saas-portal`
  品牌库 image, `toc/neon-trim-video-trimmer-landing-portal` and
  `toc/signflow-document-signing-portal` file fields — all on entities whose only surface
  is a visitor's submission form.

Worst remaining packs: `toc/community-resource-marketplace-portal` (10, all P0),
`toc/ai-credits-saas-portal` (9), `toc/booking-platform-admin-portal` (8),
`tob/crm-sales-pipeline` (7), `tob/booking-platform-admin-operations` (4),
`toc/startup-launch-portal` (4).

## Browser evidence

Static inspection cannot prove a control is reachable, so every claim above that says
"a reader can now do X" was measured in Chromium against a running app. **69 checks across
6 apps and 2 viewports, all passing.**

| app | kinds exercised | checks | what was proved |
|---|---|--:|---|
| `tob/creator-campaign-management` | Gallery, Attachments, List, Board | 14 | card grid renders images; a file column is a download; a board card carries four fields |
| — at 390x844 | List | 6 | the table scrolls inside its container, the page does not, the actions column reaches the viewport |
| `tob/it-incident-operations` | Chart ×2 routes, Timeline, List | 13 | the chart draws over declared numerics; a gantt bar opens its record; the stepper is on it |
| `tob/bank-branch-operations` | Calendar ×2, List | 11 | two real mutations from a calendar entry (`Booked → Checked in`, `Planned → Open`); a declared command 柜员班次审批规则 runs; 36x44 mobile target |
| `tob/apparel-garment-production` | Dashboard | 16 | dashboard rows open distinct records; two real state transitions; 230x44 mobile target; 0px overflow |
| `tob/it-operations` | List ×3 | 9 | 6 of 14 columns projected, 1118px table, 0px page overflow, and **all 14 values in the record the row opens** |

The mutations are checked against `manusDomain.list` before and after the click, not
against the DOM: a stepper that repaints without persisting would pass a DOM check.

## Caveats on the before/after

- **The two runs use slightly different rulers.** The baseline predates the audience split
  (a no-op there — the baseline has no `AUDIENCE_CAPABILITIES`), the entity-level ownership
  rule, and the widened attachment test (`file` vs `file-or-locator`). The attachment
  difference makes the **before** count understated, so the real improvement on that rule
  is larger than 21 → 2. Only the after-run's owner split is authoritative.
- **`columns-undeclared` changed owner and meaning.** It reported a renderer defect
  ("all 21 fields become columns"); it now reports a contract fact ("the renderer chose 6
  of 21 for you"). Its severity and threshold are unchanged, which is why the counts are
  still comparable.
- **The regions fix is latent on ToC.** `ToCLandingView` honours `view.regions`, and 0 of
  the 198 ToC packs currently declare inline children on a landing page — so the 206
  `regions-dropped` findings that went to zero are all ToB. The ToC path is tested, not
  yet exercised by a shipped pack.

## Defects found outside this skill

Reported, not fixed here — they belong to dajgo-forge or to the packs:

- **Pack identity drifts under `--pack`.** 32 of 104 sampled packs compiled a different
  pack than requested. `--local-pack` is the workaround and the corpus driver uses it.
- **The localization gate refuses locales no prompt can produce** (`en-CA`, `da-DK`,
  `sv-SE`, `nl-NL`, `en-AU`) — 15 refusals in 104, 7 of them this. Also a consequence of
  pack drift: pinning the pack settles it.
- **`ui/dialog.tsx`'s close button is 15x15**, a forge primitive, well under the 44px touch
  floor. Browser QA never reports it because a closed dialog is unmounted.
- **The gantt bar is a 24px `<button>`** (`h-6`) in forge's `gantt-chart.tsx` — an
  undersized target on every Timeline surface since the primitive was written.
- **`nocode fixtures --apply` blocks on relation coverage** when one side of a declared
  relation generates no records (`tob/logistics-shipping`: Shipment→Vehicle,
  Shipment→Warehouse, Vehicle→Warehouse). The app scaffolds and renders; it cannot be
  seeded, so it cannot be browser-verified. This is why the projection evidence above is
  from `tob/it-operations` and not from the pack with the most such findings.
