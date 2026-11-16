# dajgo-nocode

A fast path over `dajgo-forge`: same contract compiler, no per-page authoring step,
no browser QA by default. Built to answer one request — generate a working app in a
few minutes, not the tens of minutes forge's (author every page → browser QA →
unbounded repair loop) can take.

## Why it is separate, and why it still depends on forge

It is not a replacement for `dajgo-forge` and does not modify it. What it does *not*
do is reimplement `forge scaffold`. That compiler — prompt-scope pruning, view-action
defaults, the client-contract projection — is the one part of forge's own README
that reads mostly as a list of bugs found and fixed in production runs, not a spec to
copy. Re-deriving it for speed's sake risks reintroducing exactly those bugs, for a
piece of the pipeline that was never the slow part. So `dajgo-nocode` shells out to
`forge scaffold` the same way an operator would, and takes over only from the point
where forge would otherwise leave a `data-forge-placeholder` stub per View — see
`scripts/render-app.mjs`.

**But the install is one skill, not two.** An early version of this package required
dajgo-forge installed as a *second*, separate skill beside it, which some install
targets cannot do — one skill only. `build.mjs` now vendors a full copy of forge into
`vendor/dajgo-forge/` inside this skill's own archive (the same move forge itself makes
with `assets/manus-web-dev`, rather than requiring the corpus installed separately) —
assembled from forge's **sources**, through the same `package-tree.mjs` forge's own build
calls. It used to copy forge's `dist/` instead, which made this archive a function of when
forge was last packaged rather than of what forge's sources say; the detour is gone, and
what it provided by accident — a snapshot somebody took deliberately — is now an explicit
check: an uncommitted change under `packages/forge/` or `packages/shared/` stops the build by name
(`--allow-dirty-forge` to override), because several sessions write to this repo at once
and packaging the live tree can otherwise freeze somebody's half-written state. `dajgo-nocode.zip` is ~10MB self-contained instead of ~40KB
plus a separate forge install; `node build.mjs --no-vendor` still builds the smaller,
non-self-contained version for anyone who would rather share one forge install across
several tools. Verified by unzipping *only* `dajgo-nocode.zip` into an empty
directory — nothing else present — and running `doctor` and a full
`brief → scaffold` through it.

## The measured claim

Two numbers, both from a real run, not a projection:

- **View-type coverage.** The pack corpus's `archetype`/raw view `type` vocabulary is
  open-ended — a full scan of all 416 packs' nested view trees found 152 distinct raw
  type strings (`EntityList`, `KanbanBoard`, `SLAMonitorView`, `TerritoryBoardView`,
  dozens more, most at single-digit frequency). `scripts/archetype-map.mjs`'s curated
  table names 76 of them by hand and covers **94.7% of all view instances by volume**;
  the remaining 5.3% resolve through a structural fallback that never returns
  "unclassified." Measured by `scripts/precompute.mjs`, asserted in
  `tests/nocode.test.mjs`, and re-checked on every `nocode precompute` — not sampled,
  because forge's own `doctor` was once wrong for exactly that reason.
- **End-to-end, on a real prompt.** `小型农业巡检系统，管理田块、巡检任务和病虫害观察处置` through
  `brief → scaffold → fixtures --apply → verify → preview`: 7 Views classified
  (`List` ×4, `Calendar` ×1, `Board` ×2), a clean `tsc --noEmit`, a clean `vite build`,
  5 entities seeded with zero unresolved fields, every applicable static gate passing,
  and a real dev server serving the real shell — all in seconds once dependencies were
  already cached, not counting `pnpm install`'s own one-time cost.

## What ships and what does not

Ships: the CLI (`doctor`, `brief`, `scaffold`, `fixtures`, `verify`, `preview`,
`precompute`), the generic ToB renderer and its four new structure components, one
ToC landing composition (audience is read from the compiled contract and baked in at
scaffold time — see `references/generated-shell.md` "ToC: one landing composition,
not yet a gallery"),
the deterministic fixture generator, and the view-type coverage report.

Does not ship yet: a template *gallery* matched by industry vertical and visual
style. What ships instead is one real, browser-verified landing composition applied
by audience alone (`toc` → hero + CTA + content teasers, `tob` → the stat grid) —
a genuine structural difference, not a restyle, but not yet the curated-per-vertical
library the original plan described.

## Three gates that will never pass here, on purpose

`forge verify`'s `projection` and `authorship` gates both assume a View's fields and
markup are literal text in that View's own page file. `dajgo-nocode` composes every
View through one shared `ViewRenderer` instead, and `authorship`'s own message names
that pattern directly as the thing it exists to reject. `photographs` joins them for a
different reason: it follows a page's imports one level to find an `<img>`, and here the
picture is three away (`page → ViewRenderer → structure → RecordThumb`), so it fails a
product that renders it. `nocode verify` reports all three
under `notApplicableByDesign` rather than silently excluding them or failing on them —
see `scripts/verify.mjs` and `references/verify-waivers.md` for the full reasoning and
for when to reach for `dajgo-forge` instead.
