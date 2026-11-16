# The visual pass: what it measures, and what it has already been used to fix

> **Owns:** what `nocode judge` measures (geometry, never a click), the probe/score split, the baseline `renderer-baseline.json`, and the fixes it drove.
> **Read when:** a renderer change needs its browser evidence — judge the reference app against `renderer-baseline.json`, `--record` only after reading it.
> **Never:** never trust its green for a `Board`, `Calendar`, chart or image change (the reference app is four `List` Views), or ship a record floor off it.

`forge verify --browser` is the thorough instrument. It clicks every action, every role
and every route-state, and on a 59-View app that costs minutes — eight of them on one
measured run. It answers "does this product work". It does not answer "does this product
look finished", which is a question about what a page renders standing still, and paying
interaction cost to ask it is how a 10-minute budget disappears.

`nocode judge` is the other instrument. It opens each View once per viewport, measures
the rendered page, and closes. **It never clicks anything.** Measured on the app below:
**32.9s wall for 39 page-viewport pairs** (13 Views × 3 viewports), median 699ms per
page, 39/39 measured, 0 skipped, 0 unmeasured, 39 screenshots written.

For scale, the generation it has to fit beside — same app, monotonic clock:

| stage | wall |
|---|---|
| brief | 0.6s |
| derive | 0.4s |
| scaffold | 25.6s |
| fixtures --apply | 0.5s |
| verify (static) | 19.5s |
| **total** | **44.6s** |

## The renderer's own baseline

The split below makes a *scoring* change testable — `visual-observation-list.json` is a
recorded observation and the suite replays it. Nothing was recorded for the other half:
`visual-probe.mjs` and every file under `template-fragment/structures/` decide what the page
renders, and a change there used to be answered by `tsc` and the static gates alone.

Per-product browser QA is optional here for a defensible reason — every page is a three-line
pass-through to one shared `ViewRenderer`. That same fact is why a renderer regression lands
in *every* product at once, which makes a per-renderer baseline the one browser check that is
not optional.

```bash
# The reference app, rebuildable from what ships with this skill:
nocode brief   /tmp/ref --prompt-stdin < references/renderer-reference-prompt.txt
nocode derive  /tmp/ref --stdin        < references/renderer-reference-domain.json
nocode scaffold /tmp/ref && nocode fixtures /tmp/ref --apply
nocode preview /tmp/ref                # returns the URL

# Compare this renderer to the recorded one. Exits 1 on a regression.
nocode judge /tmp/ref --url <url> --viewports desktop,tablet,mobile \
  --baseline references/renderer-baseline.json

# After a deliberate renderer change, once the new numbers have been read:
#   ... --baseline references/renderer-baseline.json --record
```

A score is compared with a tolerance of 5 and a *dimension* is not: scores move for reasons
nobody should adjudicate (one seed row more or less moves `whitespace`), while a dimension
appearing where there was none is a class of defect the renderer did not have. Only `ok`
exits zero — a missing baseline, or a run over a different set of pages, is "not checked",
and reporting that as a pass is the same false green as a browser pass returning `ok` with an
empty result list.

It lives in `references/` and not in `precomputed/`, which is where it was first written and
lasted about four minutes: `precompute` opens with `rm -rf` over that whole directory, so the
next `node --test` run — the suite exercises precompute — deleted it. `precomputed/` is
generated; a recorded baseline is an input.

The two inputs beside this file — `renderer-reference-prompt.txt` and
`renderer-reference-domain.json` — are payloads, not reading material, which is why neither
is a row in SKILL.md's routing table and why the prompt is `.txt`: that table routes a reader
to a document, and a row pointing at a file nobody reads as one makes it less useful.

**What it cannot do, said out loud:** the reference app is four `List` Views. A renderer
change that only affects a `Board`, a `Calendar`, a chart or an image field is invisible to
it, and the answer is to widen the reference domain rather than to trust the green.

The first recording, on this reference app: **app score 86**, 12 page-viewport pairs, 11.1s.
It was tested by reintroducing a real regression — removing the `sr-only` guard in
`visual-probe.mjs` — which produced 12 `new-dimension` entries, 86 → 76, exit 1.

## The split that makes it testable

The pass is two halves that never touch each other:

- `scripts/lib/visual-probe.mjs` runs **in the page** and decides nothing. It returns
  geometry, colours, text metrics and marker counts.
- `scripts/lib/visual-score.mjs` is **pure Node** over that object. Every threshold lives
  here, and it has never opened a browser.

So a recorded observation is a fixture, and a scoring change is a unit test rather than a
browser run. `tests/fixtures/visual-observation-list.json` is one real page recorded off
a live app; the suite replays it.

## Two measurements borrowed from static-product-ui (2026-09-07)

Both come from that skill's `static-ui-quality-core.mjs`, thresholds unchanged, scope
narrowed to what the judge already measures. Neither disqualifies, and neither fires on
the reference app — `tests/authored-page-audit.test.mjs` and the baseline below hold that.

- **`access`** (its rules 8, 9, 10, 13): a control with no accessible name (`minor`), a
  control at `tabindex="-1"` outside a roving composite (`minor`), an `<a href="#">` or
  `javascript:` link (`major`), and a tablist / menu / listbox no tab stop enters
  (`minor`). The name is read generously — `placeholder` and `title` count — because the
  defect is the icon-only button with nothing at all, not the search box.
- **`legibility` — CJK near-vertical cells** (its rule 15): a `td`/`th` holding three or
  more CJK glyphs, narrower than 3.2em, over three or more lines at 1.6 glyphs per line or
  fewer. `major`. This is the half of `renderer-backlog.md` §7 the pack was left to answer,
  now measured instead of assumed.

The three source rules the same skill applies statically (`div onClick` without
role/tabIndex/keyboard, exposed 「演示数据」/"mock data" copy, dead links) went to
`nocode guard-pages` as `sourceAudit`, not to `verify`: the shared renderer is calibrated
clean on them, and a hand-authored page is the only place they can fire.

## What the numbers cost in false positives

Nothing in `visual-score.mjs` is trusted because it sounded right. The suite holds it to
three things:

1. **Negative controls.** The recorded real page must score 100 with zero findings, at
   1440 and at 390. A threshold tightened until it fires on a good page fails here first.
2. **Mutation tests.** 13 mutations, one per dimension, each taking the clean observation
   and breaking exactly one property. Each asserts the dimension it must produce *and*
   that it produces no others. A further test asserts the mutation table covers every
   dimension the scorer can emit, exactly once — so a new dimension without a mutation
   test fails the suite rather than shipping unmeasured.
3. **Named false-positive guards**, each one a real false positive this pass produced
   against a live app before it was a test:

   | guard | the false positive it came from |
   |---|---|
   | `a page measured mid-load is unmeasured, not empty` | `clinic-list` desktop scored deadTail 1.00 + `emptyState` off a 30KB flat screenshot. It was a loading skeleton. Now `aria-busy` marks the page unmeasured, and `settle()` waits it out — the same page then measured deadTail 0.42, score 100, 150KB of real content. |
   | `a cell holding a picture is a filled cell` | Self-inflicted: the renderer fix below replaced a URL with a thumbnail, and the probe's fill counter read only `textContent`, so it called the repaired column blank. The counter now mirrors the browser-QA collector's own `carriesValue`. |
   | `an image still decoding is not a broken image` | `complete === false` mid-flight is indistinguishable from a 404 to a naive probe. |
   | `a Dashboard with no records is not an empty state` | — |
   | `"Dashboard" does not contain a "board"` | substring matching on view type |
   | `an empty page drawn on purpose is not judged for its layout` | — |
   | `a full-height sidebar column cannot pass for a full page` | ink-grid coverage counting the nav rail |
   | `a URL is only a finding where the page is not already a link` | — |
   | `an observation from before the raw-value probe scores as silence, not as a defect` | older fixtures must replay clean, not as defects |
   | `an unmeasured page neither lifts nor sinks the app score` | a skeleton had been voting on repetition |

The last one was found by a test that "failed wrong": it expected 90 and read 80. The
test was right and the scorer was not — a second desktop entry made two identical
skeleton signatures look like a product that repeats itself. Skeletons no longer vote.

## Renderer changes this pass has already driven

Both were measured live against the same running app at the same seed, with the arms
verified to actually differ before either number was believed.

### 1. A declared image column printed its URL (`record-table.tsx`)

`record-detail-dialog` and `entity-detail-view` both render an `image` field as a
thumbnail. The table did not, so a `门店照片` column arrived as
`https://images.unsplash.com/photo-1560…` truncated inside a text cell.

Same app, same 6-record seed, only this file swapped:

| | app score | `rawValue` findings | `portrait` / `photo` / `cover` columns | `<th>` count |
|---|---|---|---|---|
| before | 90 | 9 | 6/6 cells printing a raw URL, 0 images | 7 |
| after | **92** | **0** | 6/6 cells carrying a real `<img>`, **0 blank, 0 `—`** | 6 |

The blank-column question was asked directly rather than assumed: after the change the
three media columns report `withImg=6 blank=0 rawUrl=0 dash=0`, and the images resolve to
real bitmaps (`natural 800×533`, box 56×40) once given the decode wait the judge's own
`settle()` already performs. **This did not trade a URL for an empty column.**
`whitespace` (10) and `hierarchy` (3) are unchanged across the arms — no collateral.
`tsc --noEmit` exits 0.

The `<th>` count dropping 7 → 6 is the second half of the same change: the leading
thumbnail column exists for an image field the declared projection does *not* carry, and
once the declared column renders its own thumbnail the row was showing the same
photograph twice. Decided in `RecordTable` rather than in `imageFieldOf`, because
`entity-list-view` also reads a non-null image field to route media-heavy tables to the
card layout, and nulling it at the source would silently change which surface those
views render as.

Corpus blast radius: 159 of 1453 entities, across **135 of 416 packs (32%)**.

### 2. A board rendered records no record-level check could see (`entity-view-adapters.tsx`)

`BoardView`'s card wrapper was the one collection surface without `data-record-id` —
`record-table.tsx` puts it on the `<tr>`, `record-cards.tsx` on the card.

Live A/B, one attribute removed and restored, arms confirmed by grep (0 vs 6 in the DOM):

| | `appointment-board` | `shift-board` | judge score |
|---|---|---|---|
| before | 0 records visible | 0 records visible | 100 |
| after | **6** | **6** | 100 |

**The judge score does not move, and that is the honest result**: both arms draw the same
pixels. What moves is every check that asks "does this page show records" — this repo's
browser QA and this pass's own `records` metric alike were reading a six-card board as an
empty one, and passing by being blind. It is a QA-marker parity fix, not a visual one.

## Open: the fixture record count is the biggest lever, and it is not converged

At the default 3 records, every list page on desktop has **63% of the first screen
empty** — the screenshot reads as a demo that failed to load, and the judge calls it a
blocker on 11 pages. Sweeping the count (real generator output, truncated per entity, DB
row count checked as the arm check before each run):

| records/entity | score | blockers | whitespace findings | coverage |
|---|---|---|---|---|
| 3 | 85 | 11 | 17 | 39/39 |
| 4 | 83 | 7 | 19 | 39/39 |
| 5 | 92 | 0 | 17 | **35/39 — not comparable** |
| 6 | 92 | 0 | 10 | 39/39 |
| 8 | 98 | 0 | 2 | 39/39 |

**Not shipped.** The sweep is non-monotonic — N=4 scores *below* N=3 — and the N=5 arm
measured four fewer pages than the others, so its number is over a different page set.
Something other than record count is moving between arms and has not been identified. A
one-line floor in `recordCountFor` would be easy and is not yet earned.

Two things a floor would have to answer first, both visible in the screenshots and
invisible to the judge, which measures geometry and not meaning:

- **The identity vocabulary is 4–6 deep** (zh: 7 families of 4, 7 of 5, 4 of 6). Past it,
  `identityValue` deliberately returns undefined rather than cycling, and records fall
  back to a counter. At 6, `中山北路店 / 和平路旗舰店 / 滨江路店 / 解放大道店` is followed
  by `门店5号 / 门店6号`.
- **Generic field values scale with the count too.** Every row of `擅长方向` reads
  `医生N号·擅长方向` — the `valueForField` fallback. Structurally valid, visibly not data,
  and a floor multiplies it.

A higher floor buys first-screen fill and spends content credibility. The judge only
prices one side of that trade, so it does not get to decide it alone.

## Reproducing

```
nocode preview <root>                       # returns the URL
nocode judge <root> --url <url> \
  --viewports desktop,tablet,mobile \
  --shots /tmp/shots                        # writes .manus/visual-judge.json
```

Needs `playwright-core` and a Chromium; both resolve the same way
`assets/manus-web-dev/scripts/browser-runtime.mjs` resolves them, including the
`DAJGO_PLAYWRIGHT_CORE` override so a checkout can point at a shared install.

Read the screenshot next to the number. Every finding on the app above was checked
against its own picture at 1440 before it was believed, and one of them (`blankColumn` on
a repaired column) was wrong.
