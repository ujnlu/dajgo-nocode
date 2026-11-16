# Nocode semantic fallback and residual hardening design

## Objective

Close the recurring defects found across the non-huasheng evaluations without changing
the nocode product model: a contract is compiled into one generic renderer and runtime,
and ordinary apps stay on the deterministic fast path.

When the compiler cannot prove that a request-owned business requirement is executable,
it must produce a narrow repair packet for the current AI agent. The agent repairs only
that gap, then the compiler and runtime tests decide whether the repair is acceptable.
AI output is never evidence by itself.

This work also adds generic runtime support for the residual defect classes that do not
need AI judgement: activity feeds, server-side upload validation, field-level read
projection, atomic cross-entity side effects, credential storage, and action idempotency.

## Invariants

- Preserve the existing generic `ViewRenderer`; do not reintroduce per-page authoring.
- Do not make an AI request for an app whose requirements are already provable.
- Do not send the whole repository, generated app, attachment rows, or unrelated prompt
  text to the AI fallback. Send only the unresolved requirement and its contract slice.
- A repair may narrow authority but may not widen roles, expose fields, or add unrelated
  entities unless the unresolved requirement explicitly demands that change.
- Every AI repair is schema-validated, compiled, and exercised by a deterministic proof.
- At most two AI repair rounds are allowed for one scaffold. A remaining gap blocks
  release with its evidence instead of entering an open-ended loop.
- Existing apps without these capabilities keep the same first-render dependency path.
- Only nocode skill code and the shared compiler/runtime used by nocode apps are changed.

## Architecture

### 1. Semantic proof ledger

Extend `.manus/requirement-trace.json` into a proof ledger. Each user requirement receives
one of four states:

- `proved`: the declaration, compiled implementation, and deterministic evidence exist;
- `repairable`: the compiler knows the missing declaration and can add it without
  business judgement;
- `needs-ai`: the required behavior is clear but choosing entities, fields, authority, or
  lifecycle semantics requires judgement;
- `blocked`: the request remains ambiguous or the attempted repair failed verification.

Structural mapping is not proof. A requirement linked to `entity:Payment` and
`view:payments` remains unproved until the requested mutation, invariant, authorization,
or observable outcome has evidence.

The initial proof families are:

- record comparisons, uniqueness, cross-record totals, temporal constraints, required
  children, formulas, and rollups;
- state transitions, approval gates, action workflows, cross-entity record creation, and
  notification outbox entries;
- row, role, update-field, and read-field authorization;
- imports, OCR, PDF, SMTP, SMS, idle expiry, activity feeds, and file validation;
- transaction invariants such as paid totals, cancellation effects, zero-balance gates,
  and duplicate-action refusal.

Each proof family owns a pure detector and an evidence predicate. `judge --business`
disqualifies `needs-ai` and `blocked` rows, while `verify` prints the exact repair route.

### 2. Deterministic completion before AI

The compiler first applies changes whose meaning is unique, including:

- adding an already-granted CRUD action to the sole compatible view;
- converting a stated same-record comparison into `effect.refuse`;
- adding uniqueness or total constraints when the named fields and relation resolve once;
- wiring an action to an explicitly named transition or workflow;
- marking credential vocabulary as `sensitive`;
- selecting a built-in activity, upload, or authorization capability explicitly requested
  by the requirement.

The compiler records every deterministic change in `.manus/semantic-repairs.json` with
the requirement id, before/after contract keys, and proof expected after recompilation.
It must not infer who may approve, which monetary field is authoritative, or whether a
terminal business state can reopen.

### 3. AI fallback protocol

If deterministic completion cannot choose safely, `nocode verify` writes
`.manus/ai-repair-request.json`. The packet contains:

- the unresolved requirement id and verbatim requirement text;
- only the related entities, fields, roles, views, state machines, rules, actions, and
  workflows;
- the failed proof predicate and observed counterexample;
- the accepted repair schema and forbidden authority expansions;
- the command that validates the response.

The current agent reads that file and submits one JSON response to:

```bash
nocode repair <root> --stdin
```

The response may contain contract additions or amendments. It may request a custom
business hook only when the packet marks the requirement `requiresHook`. Contract repair
is applied through forge's existing `extend`/`redomain` compiler paths; it never patches a
generated page.

A custom hook is restricted to `server/manus-domain/business-rules.ts`. Its response must
also contain executable counterexample and success cases. `nocode repair` writes those
cases into the generated app's domain behavior suite, binds the proof to the hook's
content hash, and refuses a hook whose tests do not fail before the hook or pass after it.

After applying a response, nocode runs the affected static gates and domain tests, then
rebuilds the proof ledger. A row becomes `proved` only from that fresh evidence. A second
failed round becomes `blocked`; the skill reports it rather than asking AI again.

### 4. Built-in activity feed

Add a cursor-based audit feed to the shared SQLite provider:

- initial query returns the latest 30 visible events;
- subsequent queries accept an opaque `(at, id)` cursor and return only newer rows;
- event ids are stable and client merging deduplicates by id;
- the generic activity structure polls every 15 seconds only while visible;
- role and row scopes are applied before events leave the server;
- a failure to append an activity event cannot roll back an otherwise valid sale or
  workflow transaction, and is reported separately;
- generated metrics are derived from stored records rather than hard-coded values.

The capability is compiled only when the request declares an activity/feed/timeline
surface. Existing record history remains available and unchanged.

### 5. Server-side upload validation

Move the upload signature table to a runtime-neutral module consumed by both client and
server. On every `file` or `image` write, the server validates:

- data URL grammar and decoded-size limit;
- declared MIME, filename extension, and magic bytes where the format has a signature;
- image allowlist for image fields;
- the supplied SHA-256 digest, or computes and stores one when absent.

Unknown unsigned text formats remain valid for ordinary file fields, matching the current
client policy. A direct tRPC write receives the same refusal as the form and leaves the
record unchanged.

### 6. Field-level read projection

Extend role entity grants with `readFields`, parallel to `updateFields`. Compilation checks
that every name exists and that required identity/state fields remain available to the
runtime. Server `publicRecord` removes fields outside the actor's projection before list,
get, query, audit-feed, export, PDF, or integration payloads are formed.

`sensitive` continues to mean no ordinary read-back. `restricted` remains masking for
report-only roles. `readFields` is the explicit business rule for values such as supplier
costs that some editing roles may use and other editing roles must not see. Renderer
projections consume the same compiled role view so the UI does not promise blank columns.

### 7. Atomic side effects and idempotency

Run `afterCreate` and `afterTransition` inside the same SQLite transaction as their parent
write. Nested repository operations reuse the active transaction rather than opening a
second `BEGIN IMMEDIATE`. Any thrown business refusal rolls back the row, audit entry,
related records, and queued notifications together.

Add an action execution table keyed by actor, entity, record, action, expected version,
and optional client idempotency key. A successful replay returns the stored result without
repeating transitions, related records, audit events, or outbox entries. A conflicting
reuse of the same key is refused. Terminal transitions still reject an independent second
attempt through the existing state machine.

### 8. Credential and session hardening

Product-created account passcodes are stored with Node's built-in `scrypt`, a random salt,
and constant-time comparison. A newly generated or submitted initial passcode may be
returned once in the create command's explicit credential envelope; it is never returned
by list/get/query, audit detail, export, seed data, or later updates.

Production authentication uses the existing HttpOnly, SameSite cookie path. The
server-issued evaluation ticket remains available for local evaluation and iframe
fallback, but is short-lived, origin-bound where an origin is available, revoked on
logout/inactivity/account state changes, and never accepted as a client-authored role.
The existing immediate subject-session revocation remains authoritative.

## Data flow

```text
request
  -> deterministic domain compilation
  -> semantic proof ledger
       -> proved: continue
       -> repairable: compiler amends, then proves again
       -> needs-ai: minimal repair packet -> current AI agent -> validated repair
  -> affected compile/tests
  -> semantic proof ledger
       -> all proved: normal verify/smoke/judge release gates
       -> unresolved after two rounds: blocked report
```

## Performance budget

- Proof-ledger construction: under one second on the maintained corpus.
- No-AI apps: no extra model call and no more than one additional local proof pass.
- AI fallback packet: at most 16 KiB excluding the verbatim unresolved requirement.
- AI fallback: one targeted call normally, hard maximum two calls per scaffold.
- Activity polling affects runtime only and stops while the page is hidden.
- Upload hashing affects the upload request only; it does not add scaffold time.
- `scrypt` affects account creation and sign-in only; it does not add a dependency.
- Optional client/runtime structures remain capability-gated and lazy where applicable.

## Error handling and truthfulness

- A compiler repair conflict leaves the previous contract unchanged.
- A malformed or authority-widening AI response is refused before touching the app.
- Failed repair tests restore the pre-repair contract and hook.
- A server upload refusal, duplicate action, invalid credential, or side-effect failure
  returns a specific error without partial data.
- Mock integrations remain labelled mock; an outbox attempt is not external-delivery proof.
- The final report distinguishes `proved`, `blocked`, and unrequested behavior. It never
  converts absence of evidence into a pass.

## Testing

Implementation follows red-green tests for each independently reviewable behavior:

- structural requirement links without execution evidence become `needs-ai`;
- unambiguous gaps are repaired locally without creating an AI packet;
- ambiguous gaps produce a minimal, deterministic packet with no unrelated contract data;
- malformed, over-broad, and repeatedly failing AI repairs are refused;
- a valid repair fails its counterexample before application and passes after application;
- activity feed initial limit, cursor order, deduplication, visibility polling, and role
  filtering work against real SQLite rows;
- direct API uploads cannot bypass MIME, extension, signature, size, and digest checks;
- `readFields` protects list, get, query, feed, export, PDF, and integration paths;
- create and transition side effects roll back atomically on failure;
- repeated actions do not duplicate rows, audit events, approvals, or outbox messages;
- passcodes are not stored or returned in plaintext and inactive subjects cannot replay
  previously issued sessions;
- normal apps trigger no AI packet and retain the existing capability/dependency plan;
- the complete nocode suite, shared runtime suite, generated-app typecheck/build, and
  package build pass before push.

## Delivery sequence

The implementation is split into independently testable commits:

1. semantic proof states, deterministic completion, and AI repair packet/protocol;
2. server upload validation and field-level read projection;
3. activity feed runtime and renderer structure;
4. atomic hooks and generic action idempotency;
5. credential/session hardening;
6. skill instructions, performance measurements, full verification, and push.

Only files explicitly staged for each commit are included. The unrelated working-tree
changes present before this design are preserved and excluded.
