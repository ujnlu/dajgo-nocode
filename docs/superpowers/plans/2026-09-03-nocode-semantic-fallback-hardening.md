# Nocode Semantic Fallback and Residual Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every request-owned nocode requirement either deterministically proved, repaired by a bounded AI fallback and re-proved, or explicitly blocked, while closing the remaining generic runtime gaps from the cross-evaluation review.

**Architecture:** Keep forge compilation and the generic `ViewRenderer` as the fast path. Add a pure semantic-proof ledger and a schema-validated repair packet/response boundary; the current agent handles only `needs-ai` rows, and fresh compiler/runtime evidence is the sole route to `proved`. Add activity, upload, read projection, transaction, idempotency, and credential hardening as capability-gated shared runtime primitives rather than generated page code.

**Tech Stack:** Node.js ESM, TypeScript, React 19, tRPC, SQLite, Node `crypto`, Node test runner, existing forge compiler and nocode renderer.

## Global Constraints

- Preserve the existing generic `ViewRenderer`; do not reintroduce per-page authoring.
- Do not make an AI request for an app whose requirements are already provable.
- Send at most a 16 KiB related contract slice plus the unresolved requirement to AI.
- Permit at most two AI repair rounds per scaffold.
- AI output never counts as evidence; compile and executable tests decide `proved`.
- Do not widen roles, expose fields, or add unrelated entities during repair.
- Existing apps without a requested optional capability keep the current first-render path.
- Proof-ledger construction must complete in under one second on the maintained corpus.
- Preserve unrelated working-tree changes and stage only files owned by each task.

---

### Task 1: Semantic proof ledger and deterministic completion

**Files:**
- Create: `no-code/dajgo-nocode/scripts/lib/semantic-proof.mjs`
- Modify: `no-code/dajgo-nocode/scripts/lib/requirement-trace.mjs`
- Modify: `no-code/dajgo-nocode/scripts/generic-surface-completion.mjs`
- Modify: `no-code/dajgo-nocode/scripts/lib/business-score.mjs`
- Modify: `no-code/dajgo-nocode/scripts/verify.mjs`
- Create: `no-code/dajgo-nocode/tests/semantic-proof.test.mjs`
- Modify: `no-code/dajgo-nocode/tests/requirement-trace.test.mjs`
- Modify: `no-code/dajgo-nocode/tests/business-score.test.mjs`

**Interfaces:**
- Produces: `buildSemanticProofLedger(requirements, definition, evidence)` returning `{ schemaVersion: 1, summary, requirements }`.
- Produces: proof states `proved | repairable | needs-ai | blocked` and proof families `invariant | workflow | authorization | capability | transaction | completeness`.
- Produces: `deterministicRepairs(ledger, definition)` returning forge-compatible contract amendments plus requirement ids.
- Consumes: normalized requirements, `final-app-definition.json`, capability plan, verify gates, and runtime evidence receipts.

- [ ] **Step 1: Write failing proof-state tests**

```js
test('a structural link does not prove a zero-balance delivery gate', () => {
  const ledger = buildSemanticProofLedger([
    { id: 'r1', text: '只有余额为零且医生已批准才可交付', contractKeys: ['entity:Result', 'action:deliver'] },
  ], definitionWithoutInvariant, {});
  assert.equal(ledger.requirements[0].state, 'needs-ai');
  assert.equal(ledger.requirements[0].family, 'invariant');
});

test('an executable invariant and transactional action prove the requirement', () => {
  const ledger = buildSemanticProofLedger(requirements, definitionWithInvariant, {
    runtime: { 'r1': ['counterexample-refused', 'success-persisted', 'atomic'] },
  });
  assert.equal(ledger.requirements[0].state, 'proved');
});

test('a uniquely resolvable missing CRUD surface is repairable without AI', () => {
  const ledger = buildSemanticProofLedger(crudRequirement, oneEntityDefinition, {});
  assert.equal(ledger.requirements[0].state, 'repairable');
  assert.equal(deterministicRepairs(ledger, oneEntityDefinition).views.length, 1);
});
```

- [ ] **Step 2: Run the proof tests and verify RED**

Run: `node --test no-code/dajgo-nocode/tests/semantic-proof.test.mjs no-code/dajgo-nocode/tests/requirement-trace.test.mjs`

Expected: FAIL because `semantic-proof.mjs` and proof states do not exist.

- [ ] **Step 3: Implement the pure proof model**

```js
export const PROOF_STATES = new Set(['proved', 'repairable', 'needs-ai', 'blocked']);

export function buildSemanticProofLedger(requirements = [], definition = {}, evidence = {}) {
  const rows = requirements.filter(row => (row.source ?? 'user') === 'user')
    .map(row => classifyRequirement(row, definition, evidence));
  return {
    schemaVersion: 1,
    summary: Object.fromEntries([...PROOF_STATES].map(state => [state,
      rows.filter(row => row.state === state).length])),
    requirements: rows,
  };
}

export function deterministicRepairs(ledger, definition) {
  return ledger.requirements
    .filter(row => row.state === 'repairable')
    .reduce((patch, row) => applyKnownRepair(patch, row, definition), emptyPatch());
}
```

Classifiers must require both declaration and evidence for business invariants, workflows,
authorization, and capabilities. Unknown prose stays `needs-ai`; it is never marked proved
from `contractKeys` alone.

- [ ] **Step 4: Wire proof states into trace, verify, and business score**

Write `.manus/semantic-proof.json` from the same requirements already used by requirement
trace. `verify` reports `needs-ai` separately from hard failures. `judge --business`
disqualifies any remaining `needs-ai` or `blocked` request-owned row.

```js
if ((semanticProof?.summary?.['needs-ai'] ?? 0) > 0) {
  add('requestSemanticRepairNeeded', 'blocker',
    `${semanticProof.summary['needs-ai']} request-owned requirement(s) need semantic repair`);
}
```

- [ ] **Step 5: Run semantic, trace, score, and surface tests and verify GREEN**

Run: `node --test no-code/dajgo-nocode/tests/semantic-proof.test.mjs no-code/dajgo-nocode/tests/requirement-trace.test.mjs no-code/dajgo-nocode/tests/business-score.test.mjs no-code/dajgo-nocode/tests/generic-surface-completion.test.mjs`

Expected: all tests pass; structural-only fixtures are not reported as proved.

- [ ] **Step 6: Commit Task 1**

```bash
git add no-code/dajgo-nocode/scripts/lib/semantic-proof.mjs no-code/dajgo-nocode/scripts/lib/requirement-trace.mjs no-code/dajgo-nocode/scripts/generic-surface-completion.mjs no-code/dajgo-nocode/scripts/lib/business-score.mjs no-code/dajgo-nocode/scripts/verify.mjs no-code/dajgo-nocode/tests/semantic-proof.test.mjs no-code/dajgo-nocode/tests/requirement-trace.test.mjs no-code/dajgo-nocode/tests/business-score.test.mjs
git commit -m "feat(nocode): Prove request-owned business semantics"
```

### Task 2: Bounded AI repair protocol

**Files:**
- Create: `no-code/dajgo-nocode/scripts/lib/ai-repair.mjs`
- Create: `no-code/dajgo-nocode/scripts/semantic-repair.mjs`
- Modify: `no-code/dajgo-nocode/scripts/commands.mjs`
- Modify: `no-code/dajgo-nocode/nocode.mjs`
- Modify: `no-code/dajgo-nocode/scripts/verify.mjs`
- Create: `no-code/dajgo-nocode/tests/ai-repair.test.mjs`
- Modify: `no-code/dajgo-nocode/tests/nocode.test.mjs`
- Modify: `no-code/dajgo-nocode/SKILL.md`

**Interfaces:**
- Produces: `buildAiRepairRequest(ledger, definition, attempts)` returning the bounded packet written to `.manus/ai-repair-request.json`.
- Produces: `validateAiRepairResponse(packet, response)` returning `{ contractPatch, hook, cases }` or a validation error.
- Adds command: `nocode repair <root> --stdin`.
- Consumes: one JSON response containing `requestIds`, `contractPatch`, optional `hook`, and executable `cases`.

- [ ] **Step 1: Write failing packet and response tests**

```js
test('the AI packet contains only contract objects related to unresolved requirements', () => {
  const packet = buildAiRepairRequest(ledger, definitionWithUnrelatedPayroll, 0);
  assert.deepEqual(packet.requirements.map(row => row.id), ['r-deliver']);
  assert.equal(JSON.stringify(packet).includes('Payroll'), false);
  assert.ok(Buffer.byteLength(JSON.stringify(packet)) <= 16 * 1024 + requirementBytes(packet));
});

test('authority widening is rejected before a repair is applied', () => {
  assert.throws(() => validateAiRepairResponse(packet, {
    requestIds: ['r-deliver'],
    contractPatch: { roles: { technician: { access: '*' } } },
    cases: [],
  }), /widens authority/u);
});

test('a third repair round is blocked without another packet', () => {
  assert.equal(buildAiRepairRequest(ledger, definition, 2).status, 'blocked');
});
```

- [ ] **Step 2: Run AI repair tests and verify RED**

Run: `node --test no-code/dajgo-nocode/tests/ai-repair.test.mjs no-code/dajgo-nocode/tests/nocode.test.mjs`

Expected: FAIL because the repair protocol and command are absent.

- [ ] **Step 3: Implement packet minimization and response validation**

```js
export function buildAiRepairRequest(ledger, definition, attempts = 0) {
  const unresolved = ledger.requirements.filter(row => row.state === 'needs-ai');
  if (attempts >= 2) return { schemaVersion: 1, status: 'blocked', attempts };
  const relatedKeys = new Set(unresolved.flatMap(row => row.contractKeys ?? []));
  return {
    schemaVersion: 1,
    status: unresolved.length ? 'needs-ai' : 'ok',
    attempts,
    requirements: unresolved.map(minimalRequirement),
    contract: sliceDefinition(definition, relatedKeys),
    responseSchema: REPAIR_RESPONSE_SCHEMA,
    forbidden: ['authority-widening', 'generated-page-edit', 'unrelated-entity'],
  };
}
```

Validate all referenced ids and field names, compare role grants before/after, and reject
unknown top-level keys. Permit `hook` only when every target proof row carries
`requiresHook: true` and at least one refusal case plus one success case is present.

- [ ] **Step 4: Implement `nocode repair` application and rollback**

The command snapshots only `final-app-definition.json`, generated contract files, and
`business-rules.ts`. It applies contract changes through `forge extend`/`redomain`, writes
hook cases into the generated domain behavior suite, runs affected verification, and
restores the snapshot on any failure.

```js
const validated = validateAiRepairResponse(packet, response);
const snapshot = await snapshotRepairTargets(appRoot);
try {
  await applyContractPatch(root, appRoot, validated.contractPatch, deps);
  if (validated.hook) await applyVerifiedHook(appRoot, validated.hook, validated.cases, deps);
  return await reprove(root, appRoot, packet.requirements.map(row => row.id), deps);
} catch (error) {
  await restoreRepairTargets(snapshot);
  throw error;
}
```

- [ ] **Step 5: Update the skill flow**

Document that `verify` returning `needs-ai` is not a user decision point. The current agent
must read `.manus/ai-repair-request.json`, produce one schema-conforming response, run
`nocode repair`, and then rerun the normal release gates. It must stop after the second
failed repair.

- [ ] **Step 6: Run repair and command-contract tests and verify GREEN**

Run: `node --test no-code/dajgo-nocode/tests/ai-repair.test.mjs no-code/dajgo-nocode/tests/nocode.test.mjs no-code/dajgo-nocode/tests/skill-routing.test.mjs`

Expected: all tests pass; a no-gap app writes no repair request and invokes no repair path.

- [ ] **Step 7: Commit Task 2**

```bash
git add no-code/dajgo-nocode/scripts/lib/ai-repair.mjs no-code/dajgo-nocode/scripts/semantic-repair.mjs no-code/dajgo-nocode/scripts/commands.mjs no-code/dajgo-nocode/nocode.mjs no-code/dajgo-nocode/scripts/verify.mjs no-code/dajgo-nocode/tests/ai-repair.test.mjs no-code/dajgo-nocode/tests/nocode.test.mjs no-code/dajgo-nocode/SKILL.md
git commit -m "feat(nocode): Add bounded AI semantic repair"
```

### Task 3: Server upload validation and field-level read projection

**Files:**
- Create: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/upload-values.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/field-values.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/types.ts`
- Modify: `new-sKills/templates/web-db-user/client/src/components/structures/upload-signature.ts`
- Modify: `new-sKills/scripts/payload-help.mjs`
- Modify: `new-sKills/scripts/derive-domain.mjs`
- Create: `new-sKills/tests/server-upload-validation.test.mjs`
- Create: `new-sKills/tests/read-field-projection.test.mjs`
- Modify: `new-sKills/tests/upload-signature.test.mjs`

**Interfaces:**
- Produces: `uploadValueProblem(field, value)` for `file` and `image` values.
- Produces: `readableFieldsFor(actor, entity)` returning `true | readonly string[]`.
- Extends role entity grants with `readFields: string[]`.

- [ ] **Step 1: Write failing direct-API upload tests**

```js
test('an executable renamed to PNG is refused by server validation', () => {
  const value = dataUrl('image/png', 'photo.png', EXE_BYTES);
  assert.match(uploadValueProblem(imageField, value), /file signature|文件头/u);
});

test('a valid PDF with a matching digest passes server validation', () => {
  const value = dataUrl('application/pdf', 'contract.pdf', PDF_BYTES, sha256(PDF_BYTES));
  assert.equal(uploadValueProblem(fileField, value), null);
});

test('a bad digest is refused before storage', () => {
  assert.match(uploadValueProblem(fileField, badDigestPdf), /digest|哈希/u);
});
```

- [ ] **Step 2: Write failing read projection tests**

```js
test('readFields removes supplier cost for a sales role on every read boundary', () => {
  const row = publicRecordForTest(record, 'OrderLine', salesActor, planWithReadFields);
  assert.equal('supplierCost' in row, false);
  assert.equal(row.salePrice, 120);
});

test('readFields never grants a field the role cannot read at entity level', () => {
  assert.throws(() => compilePlan(roleWithoutReadGrant), /readFields requires read/u);
});
```

- [ ] **Step 3: Run both test files and verify RED**

Run: `node --test new-sKills/tests/server-upload-validation.test.mjs new-sKills/tests/read-field-projection.test.mjs`

Expected: FAIL because server upload classification and `readFields` do not exist.

- [ ] **Step 4: Implement server upload parsing and validation**

```ts
export function uploadValueProblem(field: DomainField, value: unknown): string | null {
  if (!['file', 'image'].includes(field.sourceType) || value == null || value === '') return null;
  if (typeof value !== 'string') return `${field.label} requires a data URL`;
  const parsed = parseUploadDataUrl(value);
  if (!parsed) return `${field.label} has an invalid data URL`;
  if (parsed.bytes.length > MAX_UPLOAD_BYTES) return `${field.label} is too large`;
  const verdict = classifyUploadBytes(parsed.bytes.subarray(0, 16), parsed.name,
    parsed.mime, field.sourceType === 'image');
  if (!verdict.ok) return uploadVerdictMessage(field, verdict);
  if (parsed.digest && parsed.digest !== sha256(parsed.bytes)) return `${field.label} digest mismatch`;
  return null;
}
```

Call it from `fieldValueProblem` before generic string validation. Keep client and server
signature vectors synchronized with a test over real bytes.

- [ ] **Step 5: Implement `readFields` compile and runtime projection**

```ts
export function readableFieldsFor(actor: DomainActor, entity: string): true | readonly string[] {
  const policy = entityPolicyFor(actor.role, entity);
  const declared = policy && (policy as Record<string, unknown>).readFields;
  return Array.isArray(declared)
    ? declared.filter((name): name is string => typeof name === 'string' && name.length > 0)
    : true;
}
```

In `publicRecord`, remove unlisted fields before formulas, actions, exports, feeds, or
integration payloads are formed. Compile-time validation rejects unknown field names and
projects the same list into renderer-visible role metadata.

- [ ] **Step 6: Run upload, projection, repository, and contract tests and verify GREEN**

Run: `node --test new-sKills/tests/server-upload-validation.test.mjs new-sKills/tests/read-field-projection.test.mjs new-sKills/tests/upload-signature.test.mjs new-sKills/tests/field-values-enforced.test.mjs tests/persona-scoped-ownership.test.mjs`

Expected: all tests pass, including direct API counterexamples.

- [ ] **Step 7: Commit Task 3**

```bash
git add assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/upload-values.ts assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/field-values.ts assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/types.ts new-sKills/templates/web-db-user/client/src/components/structures/upload-signature.ts new-sKills/scripts/payload-help.mjs new-sKills/scripts/derive-domain.mjs new-sKills/tests/server-upload-validation.test.mjs new-sKills/tests/read-field-projection.test.mjs new-sKills/tests/upload-signature.test.mjs
git commit -m "fix(nocode): Enforce upload and read-field boundaries"
```

### Task 4: Generic cursor activity feed

**Files:**
- Create: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/activity-feed.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/router.ts`
- Create: `no-code/dajgo-nocode/template-fragment/structures/activity-feed.tsx`
- Modify: `no-code/dajgo-nocode/template-fragment/structures/record-agenda.tsx`
- Modify: `no-code/dajgo-nocode/scripts/render-app.mjs`
- Create: `new-sKills/tests/activity-feed-server.test.mjs`
- Create: `no-code/dajgo-nocode/tests/activity-feed.test.mjs`

**Interfaces:**
- Produces: `activityFeed({ actor, entity?, cursor?, limit? }) -> { events, nextCursor }`.
- Produces: opaque cursor helpers `encodeActivityCursor({ at, id })` and `decodeActivityCursor(cursor)`.
- Produces: `useActivityFeed` with initial limit 30 and 15-second visible polling.

- [ ] **Step 1: Write failing server feed tests**

```js
test('initial activity feed returns the latest 30 visible events', () => {
  seedAudit(45);
  const page = activityFeed({ actor: operator, limit: 30 });
  assert.equal(page.events.length, 30);
  assert.ok(page.events.every((event, index, rows) => index === 0 ||
    rows[index - 1].at >= event.at));
});

test('cursor returns only newer rows and row scope is enforced', () => {
  const page = activityFeed({ actor: branchUser, cursor: cursorAt20 });
  assert.ok(page.events.every(event => event.at > at20));
  assert.ok(page.events.every(event => event.tenantId !== 'other-tenant'));
});
```

- [ ] **Step 2: Write failing client merge and polling tests**

```js
test('incremental feed deduplicates stable event ids', () => {
  assert.deepEqual(mergeActivityEvents([{ id: 'a' }], [{ id: 'a' }, { id: 'b' }])
    .map(row => row.id), ['b', 'a']);
});

test('polling interval is fifteen seconds and pauses while hidden', () => {
  assert.equal(ACTIVITY_POLL_MS, 15_000);
  assert.equal(shouldPollActivity({ visible: false, online: true }), false);
});
```

- [ ] **Step 3: Run activity tests and verify RED**

Run: `node --test new-sKills/tests/activity-feed-server.test.mjs no-code/dajgo-nocode/tests/activity-feed.test.mjs`

Expected: FAIL because cursor feed and client structure do not exist.

- [ ] **Step 4: Implement cursor query and scoped event projection**

Use `(at, audit rowid)` ordering so equal timestamps cannot skip events. Resolve each audit
row through the same entity and row authority checks used by record reads. Return a stable
event id and no raw audit detail outside the actor's `readFields` projection.

```ts
export function encodeActivityCursor(value: { at: number; id: number }): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}
```

- [ ] **Step 5: Implement capability-gated renderer feed**

The activity component requests 30 rows once, stores `nextCursor`, and polls incrementally
every 15 seconds only while `document.visibilityState === 'visible'`. Merge by event id and
announce failures without clearing the existing feed.

- [ ] **Step 6: Run server, client, renderer, and authorization tests and verify GREEN**

Run: `node --test new-sKills/tests/activity-feed-server.test.mjs no-code/dajgo-nocode/tests/activity-feed.test.mjs no-code/dajgo-nocode/tests/nocode.test.mjs tests/persona-scoped-ownership.test.mjs`

Expected: all tests pass; non-activity contracts do not import or render the feed.

- [ ] **Step 7: Commit Task 4**

```bash
git add assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/activity-feed.ts assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/router.ts no-code/dajgo-nocode/template-fragment/structures/activity-feed.tsx no-code/dajgo-nocode/template-fragment/structures/record-agenda.tsx no-code/dajgo-nocode/scripts/render-app.mjs new-sKills/tests/activity-feed-server.test.mjs no-code/dajgo-nocode/tests/activity-feed.test.mjs
git commit -m "feat(nocode): Add scoped incremental activity feeds"
```

### Task 5: Atomic hooks and action idempotency

**Files:**
- Create: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/action-idempotency.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/router.ts`
- Modify: `no-code/dajgo-nocode/template-fragment/structures/action-utils.ts`
- Create: `new-sKills/tests/atomic-business-hooks.test.mjs`
- Create: `new-sKills/tests/action-idempotency.test.mjs`
- Modify: `no-code/dajgo-nocode/tests/nocode.test.mjs`

**Interfaces:**
- Produces: nested-safe `inTransaction(work)` shared by create, transition, and action paths.
- Produces: `runIdempotentAction(key, fingerprint, work)` returning a stored successful result on exact replay.
- Extends action input with optional `idempotencyKey: string`.

- [ ] **Step 1: Write failing atomic rollback tests**

```js
test('afterCreate failure rolls back parent, related rows, audit, and outbox', () => {
  businessRules.afterCreate = () => { throw new DomainRepositoryError('CONFLICT', 'slot taken'); };
  assert.throws(() => repository.create('Booking', input, actor), /slot taken/u);
  assert.equal(countRows('Booking'), 0);
  assert.equal(countAudit('Booking'), 0);
  assert.equal(countOutbox(), 0);
});

test('afterTransition failure leaves the record in its previous state', () => {
  businessRules.afterTransition = () => { throw new Error('related write failed'); };
  assert.throws(() => repository.transition('Sale', id, 'Cancelled', 1, actor));
  assert.equal(readState(id), 'Paid');
});
```

- [ ] **Step 2: Write failing idempotency tests**

```js
test('an exact action replay returns one result and writes one audit event', () => {
  const first = repository.runAction('Sale', id, 'cancel', 1, actor, 'key-1');
  const second = repository.runAction('Sale', id, 'cancel', 1, actor, 'key-1');
  assert.deepEqual(second, first);
  assert.equal(countActionAudit(id, 'cancel'), 1);
});

test('reusing a key for a different action is refused', () => {
  assert.throws(() => repository.runAction('Sale', id, 'approve', 1, actor, 'key-1'),
    /idempotency key conflict/u);
});
```

- [ ] **Step 3: Run transaction and idempotency tests and verify RED**

Run: `node --test new-sKills/tests/atomic-business-hooks.test.mjs new-sKills/tests/action-idempotency.test.mjs`

Expected: FAIL because hooks run after commit and action executions are not persisted.

- [ ] **Step 4: Make transactions nested-safe and move hooks inside**

```ts
let transactionDepth = 0;
export function inTransaction<T>(work: () => T): T {
  if (transactionDepth > 0) return work();
  domainDatabase.exec('BEGIN IMMEDIATE');
  transactionDepth += 1;
  try {
    const value = work();
    domainDatabase.exec('COMMIT');
    return value;
  } catch (error) {
    domainDatabase.exec('ROLLBACK');
    throw error;
  } finally {
    transactionDepth -= 1;
  }
}
```

Wrap the full create and transition mutations, including after hooks, audit, related writes,
session revocation, and outbox enqueue.

- [ ] **Step 5: Implement persisted action idempotency**

Store key, actor, entity, record, action, expected version, fingerprint, serialized success
result, and timestamp. Insert the pending key inside the action transaction; on conflict,
return the stored result only when the fingerprint matches and status is successful.

- [ ] **Step 6: Send one stable key per client action invocation**

Create the UUID before calling the mutation so transport retries reuse the same input.
Generate a new key only for a distinct user invocation.

- [ ] **Step 7: Run transaction, workflow, outbox, and action tests and verify GREEN**

Run: `node --test new-sKills/tests/atomic-business-hooks.test.mjs new-sKills/tests/action-idempotency.test.mjs new-sKills/tests/workflow-authority-and-values.test.mjs new-sKills/tests/outbox-retry-contract.test.mjs no-code/dajgo-nocode/tests/nocode.test.mjs`

Expected: all tests pass; repeated cancel/approve/notify/create-related calls have one effect.

- [ ] **Step 8: Commit Task 5**

```bash
git add assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/action-idempotency.ts assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/router.ts no-code/dajgo-nocode/template-fragment/structures/action-utils.ts new-sKills/tests/atomic-business-hooks.test.mjs new-sKills/tests/action-idempotency.test.mjs no-code/dajgo-nocode/tests/nocode.test.mjs
git commit -m "fix(nocode): Make business actions atomic and idempotent"
```

### Task 6: Credential storage and evaluation-session hardening

**Files:**
- Create: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/credentials.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/eval-session.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/router.ts`
- Modify: `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/types.ts`
- Modify: `no-code/dajgo-nocode/template-fragment/structures/eval-sign-in.tsx`
- Create: `new-sKills/tests/credential-storage.test.mjs`
- Modify: `tests/eval-session-server-issued.test.mjs`
- Modify: `tests/eval-session-lifecycle.test.mjs`

**Interfaces:**
- Produces: `hashPasscode(passcode) -> scrypt$<salt>$<digest>` and `verifyPasscode(passcode, stored)`.
- Produces: one-time create response `_issuedCredentials: [{ field, value }]`.
- Extends evaluation tickets with issued origin when available and cookie transport metadata.

- [ ] **Step 1: Write failing credential tests**

```js
test('a created account stores no plaintext passcode and returns it only once', () => {
  const created = repository.create('Customer', { email: 'a@example.test', password: 'Start-9!' }, coach);
  assert.equal(created._issuedCredentials[0].value, 'Start-9!');
  assert.match(rawStored('Customer', created.id).password, /^scrypt\$/u);
  assert.equal('password' in repository.get('Customer', created.id, coach), false);
});

test('sign-in verifies scrypt and rejects a wrong passcode', () => {
  assert.equal(resolveAccountSignIn(plan, 'a@example.test', 'Start-9!', rowsOf)?.role, 'customer');
  assert.equal(resolveAccountSignIn(plan, 'a@example.test', 'wrong', rowsOf), null);
});
```

- [ ] **Step 2: Write failing cookie/origin ticket tests**

```js
test('a ticket minted for one origin is refused by another origin', () => {
  const ticket = mintEvalSession(actor, { origin: 'https://app.example' });
  assert.equal(resolveEvalSession(ticket, { origin: 'https://evil.example' }), null);
});

test('production cookie attributes are HttpOnly, SameSite and Secure', () => {
  assert.match(sessionCookie(ticket, secureRequest), /HttpOnly/u);
  assert.match(sessionCookie(ticket, secureRequest), /SameSite=Lax/u);
  assert.match(sessionCookie(ticket, secureRequest), /Secure/u);
});
```

- [ ] **Step 3: Run credential/session tests and verify RED**

Run: `node --test new-sKills/tests/credential-storage.test.mjs tests/eval-session-server-issued.test.mjs tests/eval-session-lifecycle.test.mjs`

Expected: FAIL because product passcodes are plaintext and evaluation tickets are not origin-bound cookies.

- [ ] **Step 4: Implement built-in scrypt hashing and constant-time verification**

```ts
export function hashPasscode(passcode: string): string {
  const salt = randomBytes(16);
  const digest = scryptSync(passcode, salt, 32);
  return `scrypt$${salt.toString('base64url')}$${digest.toString('base64url')}`;
}

export function verifyPasscode(passcode: string, stored: string): boolean {
  const [kind, encodedSalt, encodedDigest] = stored.split('$');
  if (kind !== 'scrypt' || !encodedSalt || !encodedDigest) return false;
  const expected = Buffer.from(encodedDigest, 'base64url');
  const actual = scryptSync(passcode, Buffer.from(encodedSalt, 'base64url'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
```

Hash password-like sensitive fields for account subject entities before storage. Keep the
submitted clear value only in the immediate create response envelope and exclude it from
audit details.

- [ ] **Step 5: Implement secure cookie transport with evaluation compatibility**

Use the existing cookie helper for production responses. Accept the server-issued header
ticket only for local evaluation/iframe fallback, preserve idle/account revocation, bind it
to request origin when available, and never accept a role string as a ticket.

- [ ] **Step 6: Run credential, session, authorization, and sign-in tests and verify GREEN**

Run: `node --test new-sKills/tests/credential-storage.test.mjs tests/eval-session-server-issued.test.mjs tests/eval-session-lifecycle.test.mjs new-sKills/tests/business-procedures-are-protected.test.mjs new-sKills/tests/eval-door-is-synthesized.test.mjs`

Expected: all tests pass; plaintext is absent from raw rows, reads, audits, and exports.

- [ ] **Step 7: Commit Task 6**

```bash
git add assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/credentials.ts assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/eval-session.ts assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/router.ts assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/types.ts no-code/dajgo-nocode/template-fragment/structures/eval-sign-in.tsx new-sKills/tests/credential-storage.test.mjs tests/eval-session-server-issued.test.mjs tests/eval-session-lifecycle.test.mjs
git commit -m "fix(nocode): Harden credentials and session transport"
```

### Task 7: Exact requirement completeness and release integration

**Files:**
- Modify: `no-code/dajgo-nocode/scripts/lib/semantic-proof.mjs`
- Modify: `no-code/dajgo-nocode/scripts/lib/requirement-trace.mjs`
- Modify: `no-code/dajgo-nocode/scripts/smoke.mjs`
- Modify: `no-code/dajgo-nocode/scripts/verify.mjs`
- Modify: `no-code/dajgo-nocode/SKILL.md`
- Modify: `no-code/dajgo-nocode/references/renderer-backlog.md`
- Create: `no-code/dajgo-nocode/tests/exact-requirement-completeness.test.mjs`
- Create: `no-code/dajgo-nocode/tests/semantic-repair-budget.test.mjs`

**Interfaces:**
- Produces completeness evidence for exact requested fields, filters, CRUD verbs, state effects, and transaction prices.
- Produces a final release summary with counts for `proved`, deterministic repairs, AI repairs, and blocked rows.

- [ ] **Step 1: Write failing exact-completeness tests**

```js
test('a named transaction price is not satisfied by catalog price', () => {
  const row = proveRequirement('销售行必须保存本次成交价', definitionWithCatalogPriceOnly, {});
  assert.equal(row.state, 'needs-ai');
});

test('area filters require stored/filterable area evidence', () => {
  const row = proveRequirement('支持市内和市外筛选', definitionWithoutAreaField, {});
  assert.notEqual(row.state, 'proved');
});

test('complete CRUD requires every explicitly requested verb', () => {
  const row = proveRequirement('报价支持新增、编辑、删除和查询', quoteReadCreateOnly, {});
  assert.deepEqual(row.missing, ['update', 'delete']);
});
```

- [ ] **Step 2: Run completeness tests and verify RED**

Run: `node --test no-code/dajgo-nocode/tests/exact-requirement-completeness.test.mjs`

Expected: FAIL because the current trace treats related structural keys as sufficient.

- [ ] **Step 3: Add narrow deterministic completeness predicates**

Recognize only explicit, high-confidence requirement shapes: named field persistence,
listed CRUD verbs, named filters, state preconditions, aggregate conservation, and
transaction-specific values. Unknown wording routes to AI instead of receiving a guess.

- [ ] **Step 4: Add smoke evidence receipts and repair budget accounting**

Each relevant smoke assertion writes `{ requirementId, proof, counterexample, outcome }`.
Record local proof time and AI repair attempt count in `nocode-flow.log`; fail budget tests
if a no-gap app produces an AI packet or if proof construction exceeds one second.

- [ ] **Step 5: Run focused completeness and budget tests and verify GREEN**

Run: `node --test no-code/dajgo-nocode/tests/exact-requirement-completeness.test.mjs no-code/dajgo-nocode/tests/semantic-repair-budget.test.mjs no-code/dajgo-nocode/tests/smoke-flows.test.mjs no-code/dajgo-nocode/tests/requirement-trace.test.mjs`

Expected: all tests pass; exact fields/verbs/filters cannot be substituted by adjacent features.

- [ ] **Step 6: Run full verification**

Run: `npm test --prefix no-code/dajgo-nocode`

Expected: zero failing nocode tests.

Run: `node --test new-sKills/tests/*.test.mjs tests/*.test.mjs`

Expected: zero failing shared compiler/runtime tests.

Run: `npm run build --prefix no-code/dajgo-nocode`

Expected: exit 0 and a complete packaged nocode skill.

Run a representative generated app through `nocode verify`, `smoke`, `judge --business`,
and responsive `judge --url`; require all four release gates to pass.

- [ ] **Step 7: Verify diff scope and performance evidence**

Run: `git diff --check && git status --short && git diff --stat origin/use-no-code...HEAD`

Expected: no whitespace errors; only nocode and directly shared compiler/runtime files from
this plan are included. Confirm no-AI proof time below one second and no additional AI packet.

- [ ] **Step 8: Commit Task 7**

```bash
git add no-code/dajgo-nocode/scripts/lib/semantic-proof.mjs no-code/dajgo-nocode/scripts/lib/requirement-trace.mjs no-code/dajgo-nocode/scripts/smoke.mjs no-code/dajgo-nocode/scripts/verify.mjs no-code/dajgo-nocode/SKILL.md no-code/dajgo-nocode/references/renderer-backlog.md no-code/dajgo-nocode/tests/exact-requirement-completeness.test.mjs no-code/dajgo-nocode/tests/semantic-repair-budget.test.mjs
git commit -m "fix(nocode): Gate release on exact request outcomes"
```

- [ ] **Step 9: Push the verified branch**

```bash
git push origin use-no-code
```

Expected: `origin/use-no-code` advances to the verified Task 7 commit without including
the unrelated pre-existing working-tree changes.
