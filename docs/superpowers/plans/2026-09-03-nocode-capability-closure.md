# Nocode Capability Closure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the remaining nocode runtime defects and compile real Excel, offline OCR, PDF, SMTP, and SMS capabilities only into apps that request them.

**Architecture:** Keep the existing contract compiler, generic renderer, repository, and transactional outbox. Add a pure capability planner after forge scaffold; it conditionally installs pinned packages and writes a manifest consumed by optional renderer/runtime modules. Existing apps without requested capabilities retain their current package manifest and generation path.

**Tech Stack:** Node.js ESM, TypeScript, React 19, tRPC, SQLite, `xlsx@0.18.5`, `tesseract.js@7.0.0`, locale-selected `@tesseract.js-data/*@1.0.0`, `pdf-lib@1.17.1`, `@pdf-lib/fontkit@1.1.1`, `nodemailer@9.1.1`, Node test runner.

## Global Constraints

- Do not add a model-authored page loop or any remote AI request.
- Include optional packages and runtime assets only when the compiled contract requests them.
- Apps with no optional capability keep the existing dependency manifest, compressed size, and scaffold path.
- Full-capability cold scaffold stays below 90 seconds; cached target is 20–60 seconds.
- Compressed deployment-size increase stays below 15 MiB when `node_modules` is excluded.
- OCR is offline printed-text recognition with human confirmation, not handwriting or generative document understanding.
- Only nocode skill files and shared forge/runtime files directly required by compiled nocode apps may be committed.

---

### Task 1: Session lifecycle revocation

**Files:**
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/eval-session.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/router.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts`
- Test: `new-sKills/tests/eval-session-server-issued.test.mjs`
- Create: `no-code/dajgo-nocode/tests/eval-session-lifecycle.test.mjs`

**Interfaces:**
- Produces: `resolveEvalSession(raw, { idleMs, actorActive, now })`, `revokeEvalSessionsForSubject(entity, id)`, and session entries carrying `lastActivity`, `subjectEntity`, and `subjectId`.
- Consumes: `DomainActor.subjectId`, `DomainActor.subjectEntity`, account rows returned by `domainRepository.rows`.

- [ ] **Step 1: Write failing lifecycle tests**

```js
test('deactivating a subject invalidates every issued ticket immediately', () => {
  const first = mintEvalSession(actor);
  const second = mintEvalSession(actor);
  revokeEvalSessionsForSubject('Customer', 'customer-1');
  assert.equal(resolveEvalSession(first), null);
  assert.equal(resolveEvalSession(second), null);
});

test('idle expiry rejects a replay and activity renews the idle window', () => {
  const ticket = mintEvalSession(actor, { now: 1_000 });
  assert.equal(resolveEvalSession(ticket, { idleMs: 120_000, now: 60_000 })?.id, actor.id);
  assert.equal(resolveEvalSession(ticket, { idleMs: 120_000, now: 181_000 }), null);
});
```

- [ ] **Step 2: Run the tests and verify RED**

Run: `node --test new-sKills/tests/eval-session-server-issued.test.mjs no-code/dajgo-nocode/tests/eval-session-lifecycle.test.mjs`

Expected: FAIL because subject revocation and idle-aware resolution do not exist.

- [ ] **Step 3: Implement subject revocation and idle expiry**

```ts
type SessionEntry = {
  actor: DomainActor;
  issuedAt: number;
  lastActivity: number;
  expiresAt: number;
};

export function revokeEvalSessionsForSubject(entity: string, id: string): void {
  for (const [ticket, entry] of sessions) {
    if (entry.actor.subjectEntity === entity && entry.actor.subjectId === id) sessions.delete(ticket);
  }
}
```

Make `router.actorFor` pass the contract idle duration and re-check subject rows. Invoke subject revocation after successful inactive-state updates and deletes.

- [ ] **Step 4: Run lifecycle and authorization tests and verify GREEN**

Run: `node --test new-sKills/tests/eval-session-server-issued.test.mjs new-sKills/tests/business-procedures-are-protected.test.mjs no-code/dajgo-nocode/tests/eval-session-lifecycle.test.mjs`

Expected: all tests pass.

### Task 2: Deterministic capability planner

**Files:**
- Create: `no-code/dajgo-nocode/scripts/lib/capability-plan.mjs`
- Modify: `no-code/dajgo-nocode/scripts/scaffold.mjs`
- Create: `no-code/dajgo-nocode/tests/capability-plan.test.mjs`

**Interfaces:**
- Produces: `capabilityPlan({ contract, requestFacts }) -> { capabilities, packages, assets }` and `applyCapabilityPlan(root, appRoot, plan, { runForge })`.
- Consumes: normalized contract integrations, imports, document actions, evaluation access, and `REQUEST_STACK.capabilityGap` facts.

- [ ] **Step 1: Write failing planner tests**

```js
assert.deepEqual(capabilityPlan({ contract: plainContract, requestFacts: [] }).packages, []);
assert.deepEqual(capabilityPlan({ contract: xlsxOcrContract, requestFacts: [] }).packages, [
  'xlsx@0.18.5', 'tesseract.js@7.0.0',
  '@tesseract.js-data/chi_sim@1.0.0', '@tesseract.js-data/eng@1.0.0',
]);
```

Verify that the plain plan writes no package or asset changes and that capability ordering is stable.

- [ ] **Step 2: Run the planner test and verify RED**

Run: `node --test no-code/dajgo-nocode/tests/capability-plan.test.mjs`

Expected: FAIL because `capability-plan.mjs` is absent.

- [ ] **Step 3: Implement and wire the planner**

```js
export function capabilityPlan({ contract, requestFacts = [] }) {
  const capabilities = detectCapabilities(contract, requestFacts);
  return {
    capabilities,
    packages: packagesFor(capabilities),
    assets: assetsFor(capabilities, contract.locale),
  };
}
```

After forge scaffold and before render completion, call `forge install --package` once with the pinned package list. Write `.manus/capability-plan.json` and report elapsed time plus package additions in scaffold output. Do not call the installer for an empty list.

- [ ] **Step 4: Run planner/scaffold tests and verify GREEN**

Run: `node --test no-code/dajgo-nocode/tests/capability-plan.test.mjs no-code/dajgo-nocode/tests/generic-surface-completion.test.mjs no-code/dajgo-nocode/tests/nocode.test.mjs`

Expected: all tests pass and the no-capability fixture records zero installer calls.

### Task 3: Excel and offline OCR imports

**Files:**
- Create: `no-code/dajgo-nocode/template-fragment/structures/xlsx-import.ts`
- Create: `no-code/dajgo-nocode/template-fragment/structures/ocr-import.ts`
- Modify: `no-code/dajgo-nocode/template-fragment/structures/record-import-dialog.tsx`
- Modify: `no-code/dajgo-nocode/scripts/render-app.mjs`
- Create: `no-code/dajgo-nocode/tests/xlsx-import.test.mjs`
- Create: `no-code/dajgo-nocode/tests/ocr-import.test.mjs`

**Interfaces:**
- Produces: `parseWorkbook(bytes) -> { headers, rows, warnings }`; `recognizeImportImage(file, options) -> { text, confidence, cells }`.
- Consumes: `planImport`, `importableRows`, and `reconcileImport` from `csv-import.ts`; compiled capability constants.

- [ ] **Step 1: Write failing pure import tests**

```js
test('xlsx rows reuse the CSV planning shape', async () => {
  const parsed = await parseWorkbook(XLSX_FIXTURE);
  assert.deepEqual(parsed.headers, ['姓名', '金额']);
  assert.deepEqual(parsed.rows[0], ['张三', 1980]);
});

test('low-confidence OCR requires review and creates no importable row', () => {
  const result = ocrReviewPlan({ text: '金额 1?80', confidence: 42 }, 70);
  assert.equal(result.confirmable, false);
});
```

- [ ] **Step 2: Run both tests and verify RED**

Run: `node --test no-code/dajgo-nocode/tests/xlsx-import.test.mjs no-code/dajgo-nocode/tests/ocr-import.test.mjs`

Expected: FAIL because both modules are absent.

- [ ] **Step 3: Implement parsers and dialog branches**

Use dynamic imports so OCR and workbook code are absent from the initial route chunk:

```ts
const XLSX = await import('xlsx');
const workbook = XLSX.read(bytes, { type: 'array', cellDates: true });
const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' });
```

```ts
const { createWorker } = await import('tesseract.js');
const worker = await createWorker(languages, 1, { langPath: compiledLanguagePath });
```

Render `.xlsx` and image inputs only when their compiled capability flags are true. OCR output enters an editable review grid and cannot call `create` until all low-confidence cells are confirmed.

- [ ] **Step 4: Run import tests and verify GREEN**

Run: `node --test no-code/dajgo-nocode/tests/csv-import.test.mjs no-code/dajgo-nocode/tests/xlsx-import.test.mjs no-code/dajgo-nocode/tests/ocr-import.test.mjs no-code/dajgo-nocode/tests/nocode.test.mjs`

Expected: all tests pass.

### Task 4: Real downloadable and persistent PDFs

**Files:**
- Create: `no-code/dajgo-nocode/template-fragment/structures/record-pdf.ts`
- Modify: `no-code/dajgo-nocode/template-fragment/structures/record-detail-dialog.tsx`
- Modify: `no-code/dajgo-nocode/template-fragment/structures/entity-detail-view.tsx`
- Modify: `no-code/dajgo-nocode/scripts/render-app.mjs`
- Create: `no-code/dajgo-nocode/tests/record-pdf.test.mjs`

**Interfaces:**
- Produces: `recordPdf({ title, fields, locale, fontBytes }) -> Promise<Uint8Array>` and `downloadRecordPdf(...)`.
- Consumes: formatted record labels/values already used by the printable detail sheet and compiled `document.pdf` capability.

- [ ] **Step 1: Write a failing PDF byte test**

```js
const bytes = await recordPdf({ title: '合同', fields: [['金额', '¥1,980']], fontBytes });
assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-');
assert.ok(bytes.length > 500);
```

Add a persistence test asserting the attachment write is followed by a server read-back when the contract requests persistence.

- [ ] **Step 2: Run the PDF test and verify RED**

Run: `node --test no-code/dajgo-nocode/tests/record-pdf.test.mjs`

Expected: FAIL because no PDF generator exists.

- [ ] **Step 3: Implement the PDF module and controls**

Use `pdf-lib` and `@pdf-lib/fontkit`, embed only the selected Unicode font subset, set the Blob type to `application/pdf`, and revoke the object URL after download. Reuse the displayed field formatter so the PDF and detail view cannot diverge.

- [ ] **Step 4: Run PDF/print tests and verify GREEN**

Run: `node --test no-code/dajgo-nocode/tests/record-pdf.test.mjs no-code/dajgo-nocode/tests/printable-record-sheet.test.mjs`

Expected: all tests pass and the legacy browser-print path remains available when PDF is not requested.

### Task 5: SMTP and SMS outbox adapters

**Files:**
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/integrations.ts`
- Modify: `new-sKills/scripts/domain-plan.mjs`
- Modify: `new-sKills/scripts/open-shell.mjs`
- Modify: `new-sKills/scripts/payload-help.mjs`
- Modify: `new-sKills/tests/outbox-retry-contract.test.mjs`
- Create: `no-code/dajgo-nocode/tests/integration-outcome.test.mjs`

**Interfaces:**
- Extends: `IntegrationKind` with `smtp | sms`.
- Consumes: existing `OutboxMessage`, `resolveAdapter`, `sendOutbox`, environment-name-only integration config.

- [ ] **Step 1: Write failing adapter tests**

```js
test('smtp without credentials resolves to visible mock', () => {
  assert.deepEqual(resolveAdapter(smtp), { adapter: 'mock', configured: false });
});

test('sms posts provider-neutral JSON without leaking its token', async () => {
  await adapters.sms(sms, message);
  assert.deepEqual(sent.body, { to: '+15550001', message: 'Due today' });
  assert.doesNotMatch(JSON.stringify(outboxRow), /secret-token/);
});
```

- [ ] **Step 2: Run adapter tests and verify RED**

Run: `node --test new-sKills/tests/outbox-retry-contract.test.mjs no-code/dajgo-nocode/tests/integration-outcome.test.mjs`

Expected: FAIL because `smtp` and `sms` are not adapter kinds.

- [ ] **Step 3: Implement adapters and contract projection**

SMTP resolves host, port, secure, user, password, from, and recipient from environment names and sends through a lazily imported Nodemailer transport. SMS uses built-in `fetch` with environment-resolved endpoint/token and a fixed `{to, message}` JSON body. Preserve mock fallback, attempts, retry, and outbox redaction.

- [ ] **Step 4: Run integration tests and verify GREEN**

Run: `node --test new-sKills/tests/outbox-retry-contract.test.mjs new-sKills/tests/workflow-authority-and-values.test.mjs no-code/dajgo-nocode/tests/integration-outcome.test.mjs`

Expected: all tests pass.

### Task 6: Executable requirement outcomes and contract omissions

**Files:**
- Modify: `no-code/dajgo-nocode/scripts/lib/requirement-trace.mjs`
- Modify: `no-code/dajgo-nocode/scripts/lib/business-score.mjs`
- Modify: `no-code/dajgo-nocode/scripts/capability-coverage.mjs`
- Modify: `no-code/dajgo-nocode/scripts/generic-surface-completion.mjs`
- Test: `no-code/dajgo-nocode/tests/requirement-trace.test.mjs`
- Test: `no-code/dajgo-nocode/tests/business-score.test.mjs`
- Test: `no-code/dajgo-nocode/tests/generic-surface-completion.test.mjs`

**Interfaces:**
- Extends each trace row with: `declaration`, `compiledModule`, `surface`, `staticGate`, `runtimeEvidence`, and `status`.
- Produces blocker kinds: `requestOutcomeMissing` and `businessDeclarationAmbiguous`.

- [ ] **Step 1: Write failing outcome-chain tests**

```js
assert.equal(traceRequirement(importRequirement, pageOnlyContract).status, 'blocked');
assert.equal(traceRequirement(importRequirement, executableImportContract).status, 'executable');
assert.equal(scoreBusiness(pageOnlyVerdict).delivered.status, 'disqualified');
```

Add fixtures for deterministic formula/rollup/workflow/grant completion and an ambiguous business rule that must block instead of being invented.

- [ ] **Step 2: Run trace and score tests and verify RED**

Run: `node --test no-code/dajgo-nocode/tests/requirement-trace.test.mjs no-code/dajgo-nocode/tests/business-score.test.mjs no-code/dajgo-nocode/tests/generic-surface-completion.test.mjs`

Expected: FAIL because structural presence currently satisfies the trace.

- [ ] **Step 3: Implement outcome chains and omission policy**

Map imports, integrations, identity, schedules, documents, workflows, formulas, rollups, constraints, and grants to their required executable evidence. Deterministically complete only declarations whose entity, fields, operation, and role are unique; return a blocker carrying the missing contract fragment for ambiguous requirements.

- [ ] **Step 4: Run score/coverage tests and verify GREEN**

Run: `node --test no-code/dajgo-nocode/tests/requirement-trace.test.mjs no-code/dajgo-nocode/tests/business-score.test.mjs no-code/dajgo-nocode/tests/request-stack.test.mjs no-code/dajgo-nocode/tests/generic-surface-completion.test.mjs`

Expected: all tests pass.

### Task 7: Narrow-screen projection closure

**Files:**
- Modify: `no-code/dajgo-nocode/template-fragment/structures/record-table.tsx`
- Modify: `no-code/dajgo-nocode/template-fragment/structures/entity-list-view.tsx`
- Modify: `no-code/dajgo-nocode/scripts/visual-judge.mjs`
- Test: `no-code/dajgo-nocode/tests/narrow-empty-columns.test.mjs`
- Test: `no-code/dajgo-nocode/tests/stacked-rows-below-md.test.mjs`

**Interfaces:**
- Produces: `visibleProjection(fields, rows, maxDesktopColumns)` and keeps the existing stacked-row DOM markers.

- [ ] **Step 1: Add failing 320/390px projection tests**

```js
assert.deepEqual(visibleProjection(fields, rows, 8).map(field => field.name),
  ['name', 'status', 'amount']);
assert.doesNotMatch(renderedClasses, /overflow-x-auto(?![^\n]*lg:)/u);
```

- [ ] **Step 2: Run responsive tests and verify RED**

Run: `node --test no-code/dajgo-nocode/tests/narrow-empty-columns.test.mjs no-code/dajgo-nocode/tests/stacked-rows-below-md.test.mjs`

Expected: at least the undeclared-projection fixture fails.

- [ ] **Step 3: Normalize projection before desktop/mobile rendering**

Remove all-empty optional fields, preserve primary/status/business-measure fields, cap only the desktop table projection, and keep the full record available in detail view. Horizontal overflow is allowed only at `lg` and above.

- [ ] **Step 4: Run responsive tests and verify GREEN**

Run: `node --test no-code/dajgo-nocode/tests/narrow-empty-columns.test.mjs no-code/dajgo-nocode/tests/stacked-rows-below-md.test.mjs no-code/dajgo-nocode/tests/visual-judge.test.mjs`

Expected: all tests pass.

### Task 8: Full verification, package budget, commit, and push

**Files:**
- Modify: `no-code/dajgo-nocode/SKILL.md`
- Modify: `no-code/dajgo-nocode/references/renderer-backlog.md`
- Test: all touched test suites and build output

**Interfaces:**
- Consumes every prior task; produces the verified branch pushed to `origin/use-no-code`.

- [ ] **Step 1: Update documentation from measured behavior**

Document conditional capability keys, offline OCR boundary, environment variables, PDF persistence behavior, session invalidation, and measured compressed-size/scaffold-time deltas. Remove resolved items from the renderer backlog.

- [ ] **Step 2: Run full verification**

Run:

```bash
cd no-code/dajgo-nocode
npm test
node build.mjs --allow-dirty-forge
```

Expected: zero failed tests; package build exits 0 and reports an archive under the 15 MiB incremental capability budget.

- [ ] **Step 3: Inspect the final diff and staged scope**

Run:

```bash
git diff --check
git status --short
git diff --stat
```

Expected: no whitespace errors and only nocode/shared-runtime files justified by this plan are staged.

- [ ] **Step 4: Commit using the repository convention**

```bash
git commit -m "feat(nocode): Compile requested runtime capabilities" \
  -m "Close the remaining evaluation gaps with conditional Excel, offline OCR, PDF, messaging, session lifecycle, and executable outcome checks. Keep unrequested apps on the existing compiler path."
```

- [ ] **Step 5: Push and verify the remote ref**

Run:

```bash
git push origin use-no-code
git rev-parse HEAD
git ls-remote origin refs/heads/use-no-code
```

Expected: local HEAD and the remote branch hash are identical.
