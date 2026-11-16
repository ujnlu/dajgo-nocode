# Release gates

Release is outcome-based. Exactly four business-result gates can block:

| Gate | What must be true |
| --- | --- |
| Runtime readiness | The Vite app builds, starts with one `dev` command without external credentials, and has no fatal runtime or console error. |
| Core business flow | The primary user journey reaches a real terminal business result on every active viewport; each viewport records at least one complete primary task flow with 2+ real interaction steps and a typed semantic terminal whose observed state differs from its baseline. |
| Authority and security | Authorization, owner/team/tenant scope, legal transitions, persistence, and authoritative data behavior hold; denied Actions fail at the server or authoritative data layer and leave records unchanged; no stale cross-scope detail survives a role/tenant switch. |
| Explicit requirements | Every explicitly requested business capability produces its required result; every visible capability is classified `verified`, `demo-ready`, `configured` (named missing capabilities + `demo-safe` fallback), or `pending` — and `pending` blocks. |

Numeric scores are recorded diagnostics. No score threshold independently blocks or authorizes release, and scoring can never hide a defect: a written review naming any defect must copy it into `failures` or the relevant gate's `issues`.

A defect found during review is assigned to one of the four outcomes; there is no separate taste gate. When multiple apps are generated together, each app passes its gates independently; `verify-generated-app-set.mjs <app-root...>` may diagnose exact product-page reuse without making a stylistic choice mandatory.

## Objective defect categories (blocking)

Each observed defect blocks through its outcome gate until fixed and re-proven:

- Build/startup failure, console errors, client-only permission checks, inaccessible protected routes, fake controls, unresolved horizontal overflow, or missing functional evidence for an active viewport.
- A create/edit/delete control that only closes a surface or reports success without changing the authoritative query; missing reload persistence proof.
- A core data route showing only a bare “暂无数据”/“No data” message without contract-valid initial data or an explanatory, authorized recovery path.
- A chart lacking finite observable points, turning invalid bindings into zero, or disagreeing with its authoritative table.
- A create/update form missing writable contract fields, a declared update Action without a reachable edit entry, a monthly report defaulting to a fixture period instead of the current runtime month, a missing declared annual rollup, or a tab panel containing another page shell.
- Fake search (a guaranteed no-match query leaves the declared result region unchanged) or a fake selector (a tab, category/status filter, segmented control, or date strip that only changes its selected styling); the external bound result fingerprint must change.
- A stale detail record retained after a tenant, account, persona, role, or owner-scope switch until selection rebinds to an authorized record or safe empty state.
- An unresolved business-component adoption decision: pending candidates, reuse/adapt evidence that does not import and render the component on a product page, a directly mapped API card not adopted, a manifest below the verifier-derived minimum, or a replacement lacking a concrete contract mismatch and product-page evidence. “Faster/easier to hand-code” is not a valid rationale.
- Objective rendered visual defects: text below the typography floor, blocking overflow, hidden or unreachable primary navigation/actions, broken hierarchy, shared palette drift, raw controls replacing contracted primitives, media escaping card bounds, overlapping/clipped/duplicated navigation, a mobile product name or navigation that hard-wraps into accidental lines (when mobile is active). Composition taste, novelty, and brand intensity remain advisory.

For a persistent app, a local provider manifest carries user local-only provenance and proves only local runtime installation; it cannot satisfy platform database readiness without a tool-derived platform target and successful provisioning evidence.

## Viewports

Desktop evidence is always required. Mobile `390 × 844` joins the active set when the prompt requests it or the product inherently requires it; otherwise it may be deferred only by recording `scopeStatus: "user-deferred"` plus a concrete `scopeReason` on the viewport. Every completion check honors that same predicate; an unexplained or malformed incomplete viewport remains blocking, and desktop can never be deferred.

## Browser evidence requirements

- Passing evidence comes from `manus-playwright-collector` with readable screenshot artifacts for every active viewport. Receipt issuance recomputes every artifact digest; missing, replaced, stale, undersized, duplicated, or app-root-escaping artifacts block release. Never replace collector output with hand-authored empty blocker arrays.
- For each active viewport, evidence must include empty blocker inventories for: hidden critical controls, visible controls under an `inert` ancestor, fake search bindings, duplicate semantic sections, chart binding failures, form projection failures, identity contradictions, inert action-like text, nested page hierarchy failures, period-scope failures, unnamed interactive controls, undersized touch targets, unverified rendered business actions, unverified route-scoped business-action targets, and route-state failures.
- For each active viewport, the receipt must list every verifier-reported View id in `verifiedNavigationViewIds`, its observed non-hash URL in `verifiedRoutePathsByView`, and every verifier-reported business-action label and route-scoped target in `verifiedBusinessActionLabels` / `verifiedBusinessActionTargets`. Route paths must be distinct. The collector derives Action evidence from passing flows and contract-derived mutation checks; a plan cannot declare verified values directly. Copying the expected inventory without performing the interactions is false evidence.
- Navigation ids and paths are collector-issued from the final contract and observed clicks; QA-plan copies are ignored. A View needs the exact contract-derived domain signature plus distinct rendered business facts. Contract map Views require an attested ready provider plus observed pan, zoom, and marker selection. Multi-role contracts require an enabled in-viewport switcher whose options change the active role and visible product projection.

## Structured quality gates (evidence categories)

`qualityGates` must contain `data-integrity`, `route-architecture`, `industry-fit`, `audience-copy`, `core-flow-completeness`, `runtime-readiness`, and `visual-execution`; every gate needs `status: "passed"`, `issues: []`, and concrete evidence. These are the mechanical evidence categories feeding the four outcome gates — respectively: field/aggregate consistency, distinct URLs and page identities, industry-appropriate imagery and taxonomy, audience-facing copy without implementation jargon, the complete primary journey including recovery/after-sales where applicable, a single `dev` command, and a completed rendered visual review. Missing or generic evidence blocks release.

## Media

Browser observations must record the source, rendered width, role, and record identity for hero, product, property, listing, and content images. Hero media below 1200 px, other listed media below 600 px, local placeholder SVGs named as product/property/listing/hero assets, or one image reused across heterogeneous records blocks release through its outcome gate. Fix the actual assets and rerun browser QA; do not adjust scores or omit the image evidence.

## Visual review record

`visualReview` is mandatory for release and build-bound through collector artifacts. Its route/component coverage skeleton is generated during visual implementation; do not defer discovering an empty review plan until publish. Collect evidence for the active viewports first, then complete the seeded review before receipt issuance. It records a 0–15 diagnostic score, strategy, reference decision, every verified route's page job and composition, every used component family's styled states/viewports/selectors, at least two rejected generic patterns, and `unresolvedIssues: []` — any named unresolved issue blocks regardless of score. Review the complete scrollable route, not only its initial viewport; a below-the-fold surface that renders without the selected theme, lets media escape its card bounds, or collapses labels into raw text is an objective defect. Reference fidelity is not judged; the reference image is a candidate (`adopt`/`adapt`/`ignore` with a concrete reason), and visual recommendations, reference-image fidelity, visual-adoption metadata, and cross-app similarity remain advisory. If the user explicitly rejects the appearance, the previous visual review is stale regardless of its recorded score; treat that feedback as an unresolved visual issue and repeat the presentation-system pass before delivery.

The diagnostic score still exists to force a concrete judgment of rendered hierarchy, industry identity, typography, responsive topology, media treatment, and cross-route cohesion — record it honestly; it informs repair priority, not release authority.

## Release lifecycle

A preview URL is not a deliverable until the release receipt passes. Use the single `complete-release` lifecycle; it sequences finalize, browser QA for the active viewports, receipt issuance, and release, and reuses successful build/browser evidence only while it remains bound to the unchanged generated source. Release may return `passed` only after all four outcome gates pass with no failure, console error, fake control, or horizontal overflow remaining. Hand-written or stale observations/receipts never release. Run `deliver` immediately before the final response and use only its machine-derived claims; code volume, page counts, endpoint counts, and intended architecture are not completion evidence.

## Improvement delta gate

When an existing application is improved, require `operationMode: "improve"`, an `optimizationLayer` of `surface`, `system`, or `architecture`, a numeric baseline score, root-cause evidence, expected task benefit, affected flows, and protected business invariants. The candidate score must not fall below the baseline, with zero new P0/P1 findings and no business-invariant or critical-flow regression. This relative no-regression comparison is intentionally retained even though absolute scores are diagnostics: it compares the same product against itself. Business invariants and critical task results are the hard baseline; existing presentation is not.

## Failure attribution

Record findings with a reproducible observation and the source surface that must change. After any gate failure, first decide whether the failure belongs to generated implementation or reusable Skill guidance/validation. Fix reusable ambiguity or false-pass behavior in the Skill source with a regression test, regenerate or revise the affected app, rerun build plus final verification, and repeat the affected browser passes before re-issuing the receipt.
