# Nocode Residual Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close every confirmed residual gap in semantic repair, authorization projection, idempotency, credentials, uploads, activity feeds, and exact requirement proof without adding AI work to already-provable apps.

**Architecture:** Keep the compiler and generic renderer as the fast path. Fail closed at every proof boundary, bind runtime evidence to the current contract and requirement digest, and add capability-specific shared runtime primitives rather than generated-page edits.

**Tech Stack:** Node.js ESM, TypeScript, React, tRPC, SQLite, Node test runner.

## Global Constraints

- Only nocode skill and the compiler/runtime/template code consumed by nocode apps may change.
- Apps whose requirements are already proved make no model call.
- AI input remains at most 16 KiB plus unresolved requirement text, and only related contract objects are included.
- Every AI invocation consumes one of two attempts, regardless of validation or compile outcome.
- A requirement is never `proved` from unbound, stale, or model-authored evidence.
- Existing generic `ViewRenderer` and first-render dependency path remain intact.
- Preserve unrelated working-tree changes from the concurrent evaluation-score task.

---

### Task 1: Close semantic repair and evidence accounting

**Files:**
- Modify: `no-code/dajgo-nocode/scripts/lib/semantic-proof.mjs`
- Modify: `no-code/dajgo-nocode/scripts/lib/ai-repair.mjs`
- Modify: `no-code/dajgo-nocode/scripts/lib/business-score.mjs`
- Modify: `no-code/dajgo-nocode/scripts/semantic-repair.mjs`
- Modify: `no-code/dajgo-nocode/scripts/verify.mjs`
- Modify: `no-code/dajgo-nocode/nocode.mjs`
- Test: `no-code/dajgo-nocode/tests/semantic-proof.test.mjs`
- Test: `no-code/dajgo-nocode/tests/ai-repair.test.mjs`
- Test: `no-code/dajgo-nocode/tests/business-score.test.mjs`
- Create: `no-code/dajgo-nocode/tests/semantic-repair-closure.test.mjs`

**Interfaces:**
- `semanticEvidenceIdentity(requirements, definition)` returns current contract and requirement digests.
- `semanticProofReport` accepts only matching evidence receipts and reports `repairable` as unresolved.
- `prepareSemanticRepair` applies deterministic repairs before producing an AI packet.
- AI attempt reservation is persisted before response validation and is never refunded.

- [ ] Write behavioral tests reproducing repairable-as-good, stale evidence, unrelated rule/query patches, capability mismatch, and failed-attempt budget bypass.
- [ ] Run the focused tests and confirm each fails for the audited reason.
- [ ] Apply deterministic repairs through `forge extend`, record their before/after keys, and recompute the ledger.
- [ ] Validate all nested rule/query/workflow/action references against the related set and slice rules by relation.
- [ ] Bind evidence to current digests and fail closed when runtime evidence is absent or stale.
- [ ] Count every consumed AI response toward the two-attempt maximum.
- [ ] Run the focused tests and confirm they pass.

### Task 2: Make `readFields` a final response boundary

**Files:**
- Modify: `assets/manus-web-dev/scripts/domain-plan.mjs`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts`
- Modify: `new-sKills/templates/web-db-user/client/src/business/types.ts`
- Modify: `new-sKills/templates/web-db-user/client/src/business/permissions.ts`
- Modify: relevant generic projection components only if their shared field selector does not consume readable fields
- Test: `new-sKills/tests/read-field-projection.test.mjs`

**Interfaces:**
- Server projection runs after formulas and rollups while preserving only response metadata.
- Compiled `readFields` must include runtime identity and state fields.
- Client field selection consumes the same role-specific readable field set.

- [ ] Add runtime tests for hidden stored, formula, and rollup fields across list/get/query/create.
- [ ] Confirm the tests fail because computed fields reappear.
- [ ] Move projection to the final public response boundary and validate required fields at compile time.
- [ ] Add client projection coverage and run focused tests green.

### Task 3: Complete operation idempotency

**Files:**
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/router.ts`
- Modify: `new-sKills/templates/web-db-user/client/src/business/records.ts`
- Modify: `new-sKills/tests/action-idempotency.test.mjs`

**Interfaces:**
- State transitions and business actions both require a client operation id.
- A pending client operation id remains stable across retries until a definitive response.

- [ ] Add failing transition replay and ambiguous retry tests.
- [ ] Route transitions through the persistent idempotency ledger and persist client operation ids until settled.
- [ ] Run focused action, transition, approval, related-record, audit, and outbox tests green.

### Task 4: Finish credential and upload boundaries

**Files:**
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/router.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/upload-values.ts`
- Modify: shared create receipt UI
- Test: `new-sKills/tests/account-sign-in.test.mjs`
- Test: `new-sKills/tests/production-session-cookie.test.mjs`
- Test: `new-sKills/tests/server-upload-validation.test.mjs`

**Interfaces:**
- Successful legacy sign-in upgrades the stored passcode hash inside the account write path.
- Initial passcodes appear in one explicit, non-cached create receipt and nowhere else.
- Sign-in attempts are bounded per identifier and origin.
- Upload parsing converts malformed metadata into validation errors and enforces declared metadata for signed formats.

- [ ] Add failing migration, one-time receipt, rate-limit, malformed filename, and missing metadata tests.
- [ ] Implement minimal server/runtime/UI changes.
- [ ] Run credential, session, upload, repository, and generated-app tests green.

### Task 5: Make activity feeds scoped, deletion-safe, and indexed

**Files:**
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/database.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/router.ts`
- Modify: `no-code/dajgo-nocode/template-fragment/structures/activity-feed.tsx`
- Modify: `no-code/dajgo-nocode/template-fragment/view-renderer/ViewRenderer.tsx`
- Test: `no-code/dajgo-nocode/tests/activity-feed.test.mjs`
- Create: `new-sKills/tests/activity-feed-runtime.test.mjs`

**Interfaces:**
- Activity scope is explicit as global or an entity set; it is not inferred from a title regex.
- Audit rows carry the authorization snapshot needed to show an authorized deletion without exposing deleted data.
- Cursor queries use indexed keyset batches rather than unbounded OFFSET scans under a write transaction.

- [ ] Add failing multi-entity, hard-delete, role-scope, and query-plan tests.
- [ ] Add audit indexes and deletion-safe scope metadata, then replace OFFSET scanning with keyset batches.
- [ ] Render only explicitly compiled activity-capable views and run focused tests green.

### Task 6: Generalize exact requirement proof and skill guidance

**Files:**
- Modify: `no-code/dajgo-nocode/scripts/lib/semantic-proof.mjs`
- Modify: `no-code/dajgo-nocode/SKILL.md`
- Test: `no-code/dajgo-nocode/tests/semantic-proof.test.mjs`
- Test: `no-code/dajgo-nocode/tests/nocode.test.mjs`

**Interfaces:**
- Named fields, filters, actions, capabilities, and outcomes require exact matching contract evidence.
- Ambiguous matching becomes `needs-ai`; absence never becomes `proved`.
- Skill instructions require reading proof rows, applying deterministic repair first, and producing bound runtime evidence before release.

- [ ] Add failing non-price field, non-region filter, named action, OCR-vs-SMTP, and absent-evidence tests.
- [ ] Replace special-case completeness checks with normalized exact-reference matching and capability-specific proof.
- [ ] Update the skill instructions narrowly and validate its frontmatter and observable workflow tests.

### Task 7: Full verification and scope audit

**Files:**
- No new production files.

- [ ] Run every focused regression test from Tasks 1-6.
- [ ] Run the complete nocode and shared runtime test suites.
- [ ] Build the packaged skill and record archive size and checksum.
- [ ] Run `git diff --check` and inspect every changed file against the seven audited gaps.
- [ ] Confirm concurrent-task files were not staged or overwritten.
- [ ] Report any remaining unproved edge honestly; do not claim complete while one exists.
