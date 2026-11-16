# SaaS runtime follow-up verification — 2026-09-03

This increment adds declarative geographic views, selects PDF dependencies from declared documents, uses permitted relation labels in default PDFs, restores expired sessions through the correct login channel, and adds restricted daily database maintenance with durable execution records. Existing product business-rules files remain protected; optional post-write hook types support older declarations.

## Source and generated verification

The exact worktree candidate passed 33 map/document/renderer checks, 20 session checks, 3 PDF relation checks, and 14 actual-SQLite scheduler checks. Six additional SQLite transaction tests confirm candidate handling and post-write rollback. Scheduler tests require the TypeScript loader used by the generated runtime; an initial plain-Node invocation failed on extensionless TypeScript imports, and that failed log is preserved.

Fresh generated 05 and 15 apps pass type checking and production builds with their original product-rule and industry-input hashes unchanged. Generated 26 passes type checking, production build and 17 product tests. The first integration round exposed two missing optional hook properties in older product-rule types; the second round resolves this in the provider with type assertions. Identical emitted JavaScript proves that this compatibility change does not alter callbacks or transaction behavior. Dependency verification used isolated links to existing installed packages, not a clean dependency installation.

## Runtime and browser evidence

- Map: six point records render; device/status filters, search, group visibility and clicking a rendered point to open its detail were verified in the native browser. No basemap, satellite or terrain configuration is supplied. Lines/polygons, camera transformations and large-volume WebGL performance are not fully verified.
- Timesheets: seven unique daily values survive reload; negative/excess daily totals are rejected; unsaved period changes are protected; submitted periods are read-only. Signing persists signer/time and exactly the configured company, client and participating subcontractor recipients; the unrelated subcontractor is excluded. Simulated sending leaves the outbox empty. Editing the current synthetic account invalidates its session and now displays a localized expiry message, then returns to the original page after login. Independent regressions cover OAuth recovery and retained PIN locks.
- Garage: confirming the synthetic 2.67 top-up once changes the expected balance from 36.18 to 38.85 and closes the related service/temporary stay. The actual browser-generated default PDF is one A4 page with correct visible card, shift, operator and amount labels; the original UUID-only output is retained as failure evidence. This does not verify physical printing or all specialized ticket formats.
- Scheduled archive: stable 26 has no expired documents, so real startup records a zero-effect execution while all 100 business rows and 100 audit rows remain identical. An isolated production-mode database with a real-clock expired record archives exactly one record automatically; a new process does not repeat it. Both validation databases use startup scheduling, not a manual scheduler invocation.

## Maintenance contract boundary

Jobs are optional, declarative system maintenance. They accept explicit enum-state/date-time updates, validated date predicates, local timezone deadlines and unique job identifiers. The engine rejects callbacks and identity, relation, uniqueness, formula/rollup and declared invariant scopes. A system clock expression is the only permitted derived timestamp assignment. Records, audit and daily execution records commit together; failed writes roll back. Invalid dates remain untouched; missed current-day deadlines catch up once, without replaying previous days.

This restricted maintenance is not equivalent to an ordinary repository update and does not infer arbitrary product-hook invariants. No task runs when a product declares no jobs. Production deployment, official scoring and complete acceptance of the five product PRDs are outside the verified result recorded here.

Detailed logs, immutable before-images, input hashes, database comparisons and independent reviews are retained in temp/saas-batch-b/integration/post-merge and the corresponding case evidence directories. Generated apps, data, product-specific rules and test scratch files are excluded from the source commit.

## Merge verification

The worktree merges main-workspace commit `9ec3245b`. The sole text conflict was in the repository: its final bytes match the main workspace's independently verified compatibility patch while preserving its synchronous hook checks, `afterRemove` behavior and all other runtime changes. The combined source passes 93 focused tests, including actual SQLite hook rollback, lazy/async hook rejection, scheduled maintenance, session recovery and map/document renderer checks.

Fresh applications 05 and 15 generated again from the merged source both pass type checking and production builds. Their protected rule and industry input hashes remain unchanged, and all 341 source files included in the generation snapshot are unchanged during verification. Main-workspace dirty-file before-images are recorded for the final fast-forward preservation check.

## Full-suite follow-up

A later main-workspace full run exposed nine failures omitted by the focused selection. They were reproduced before changes. Geographic views now use shared failure/retry, loading and empty-state components; a failed request does not report zero records, retries its actual entity or declared query, and recreates its map host after recovery while retaining search. Map and session-expiry copy covers all 12 supported languages, including the lazy map fallback, and input radius follows the shared token.

The existing capability guards now include the map component and its composed record dialog. Installed-package tests resolve the projection through the shared path resolver. The import/PDF capability test now generates enabled/disabled modules, checks emitted capability constants, preserves enabled module bytes and executes every disabled stub, including PDF/A, instead of depending on the previous location of plan-loading code. Existing completeness, locale, failure-state and capability assertions remain intact.

The repaired worktree full run has 2,005 tests: 1,993 pass, two fail in the parent task's in-progress autonumber fixture work, and ten skip without optional runtime dependencies. The two new map behavior tests were separately executed with installed TypeScript and both pass, so eight pre-existing optional-runtime skips remain unverified in this run. All original nine failures are resolved. Regenerating application 05 with the repaired renderer passes type checking and production build. The final main-workspace combined run is recorded separately by the parent task after applying its fixture and export increments.

Enabling the optional TypeScript runtime in the main-workspace run exposed four report-boundary tests whose React substitute lacked the map's new module-level lazy declaration. The harness now accepts lazy declarations and Suspense, but explicitly fails if a report renders the unrelated map. With the runtime enabled, all seven report-boundary checks pass, retaining the translation, PDF-label and unchanged-business-data assertions.
