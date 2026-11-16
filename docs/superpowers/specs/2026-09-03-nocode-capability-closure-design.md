# Nocode capability closure design

## Objective

Close the remaining gaps identified by the September evaluation without changing the
core generation model: one contract is compiled into the existing generic renderer and
runtime. The implementation must not add a model-authored page loop or any remote AI
request. Capabilities are included only when the compiled contract requests them.

## Scope

This change covers:

- server-issued session invalidation and contract-driven idle expiry;
- compiler enforcement for request-owned workflows, formulas, rollups, constraints, and
  authorization guards, so available runtime primitives cannot be silently left unused;
- `.xlsx` import through the existing mapping, validation, create, and read-back path;
- offline OCR import with a human review step before records are created;
- downloadable `application/pdf` documents generated from rendered record values;
- SMTP email and provider-neutral SMS delivery through the existing transactional outbox;
- outcome-aware requirement traces and release blockers for requested behavior that has
  no executable implementation;
- remaining narrow-screen table overflow caused by undeclared or empty projections.

It does not add production OAuth, handwriting recognition, generative document
understanding, or a provider-specific SMS SDK. Those are different products. OCR means
offline printed-text recognition followed by the same deterministic column mapping and
validation used by spreadsheet imports.

## Architecture

### Capability compilation

Add a deterministic capability planner that reads the normalized contract and the
request-stack facts. It emits a small capability manifest under `.manus/` and selects only
the runtime modules and packages needed by that app. The plan is produced during
`scaffold`, before dependency installation. It never calls a model.

The supported capability keys are:

- `import.xlsx`
- `import.ocr`
- `document.pdf`
- `integration.smtp`
- `integration.sms`
- `identity.idleExpiry`

An unrequested capability contributes no package, generated source import, or runtime
asset. A requested capability is a release blocker until its implementation, route, and
acceptance evidence all exist.

The planner also closes gaps in existing primitives. A request-owned derived value must
compile to a `formula` or `rollup`; an invariant must compile to a record or cross-record
constraint; a state-changing action must compile to a transaction-backed workflow; and a
restricted surface must carry a server-enforced grant. An unambiguous omission is repaired
deterministically during scaffold. An ambiguous omission blocks release with the missing
contract declaration instead of inventing business authority.

### Spreadsheet import

Use a browser-compatible `.xlsx` reader selected by the capability planner. Convert the
first worksheet into the same header/row representation accepted by `csv-import.ts`.
From that point onward, reuse the existing mapping guesses, required/type/option
validation, per-row `create` calls, and read-back receipt. Formula cells are imported by
their cached displayed value; macros and embedded objects are ignored and disclosed in
the receipt.

### Offline OCR import

Use Tesseract.js with a locale-selected offline language pack. Load the worker and model
only after a user selects an image. Recognition produces editable tabular text; no record
is written until the user reviews the extracted values and confirms the normal import
plan. Chinese contracts include `chi_sim` plus `eng`; other locales include their mapped
pack plus `eng`. Unsupported locales fall back to `eng` and state that in the result.

OCR acceptance is limited to printed text. Low-confidence cells are marked for review and
cannot be silently imported. OCR failures leave the import dialog open and do not create
partial records.

### PDF documents

Generate a real PDF byte stream from the record sheet already used for printing. The
download must have MIME type `application/pdf`, a `.pdf` filename, localized labels, and
the same visible record values as the detail view. The generator embeds a Unicode-capable
font subset needed by the current document so Chinese text is not replaced by boxes.
When the contract declares persistence, save the PDF through the existing attachment
field path and read it back; otherwise provide a verified download without creating a
record.

### SMTP and SMS

Extend `IntegrationKind` with `smtp` and `sms`. Both use environment-variable names from
the contract, never credentials stored in source. SMTP uses a standard SMTP transport.
SMS uses a provider-neutral HTTPS JSON contract consisting of endpoint, authorization
header, destination, and message fields. Both adapters retain the existing outbox
semantics: enqueue in the business transaction, send afterward, record attempts and
errors, apply exponential retry, and fall back to a visible mock when credentials are
absent. A mock is evidence of workflow execution, not evidence of external delivery.

### Session lifecycle

Store session issuance, last activity, subject entity, and subject id with each server
ticket. Resolve a ticket only when it is unexpired, within the contract's idle window,
and the backing account still exists and is active. Deactivating an account invalidates
all of its tickets immediately. Deleting the account does the same. Active-state changes
revoke the subject's tickets in the same business transaction, so no successful response
can leave an old ticket usable. Each authenticated request advances `lastActivity`.
Contracts without an idle-expiry declaration keep the current bounded evaluation TTL.

### Requirement outcomes

Extend the requirement trace from structural links to executable outcomes. Each requested
capability records its contract declaration, compiled module, route/control, static gate,
and runtime evidence kind. A page or button alone cannot satisfy an import, integration,
identity, scheduler, or document requirement. `judge --business` disqualifies requested
capabilities whose outcome chain is incomplete.

### Responsive tables

Normalize list projections before rendering: remove fields that are empty for every
loaded row, cap the desktop projection, and use the existing stacked label/value layout at
320 and 390 pixels. This is a renderer rule and adds no generation step.

## Performance and package budget

The planner is a pure local pass and must complete within one second on the maintained
corpus. Apps that request none of the optional capabilities retain the current dependency
manifest, compressed size, and scaffold path.

For an app requesting every optional capability:

- additional cold scaffold time must stay below 90 seconds and the normal cached target
  is 20–60 seconds;
- additional compressed deployment size must stay below 15 MiB when `node_modules` is
  excluded;
- OCR models and workers must be lazy-loaded and cannot delay first render;
- no capability may trigger a remote AI or LLM request.

Browser `smoke` and visual judging remain release verification, not generation or
capability compilation steps.

## Error handling and truthfulness

Every capability has three states: executable, mock/unconfigured, or blocked. The UI and
reports must preserve that distinction. No static row, status flag, uploaded attachment,
Toast, or HTTP 200 response counts as successful execution without the corresponding
observable outcome.

Unsupported files, malformed spreadsheets, low-confidence OCR, missing credentials, PDF
font failures, inactive accounts, and idle expiry all return actionable errors without
weakening authorization or creating partial business data.

## Testing

Implementation follows red-green tests for each behavior:

- the capability planner adds packages only for requested features;
- normal contracts produce byte-identical dependency manifests;
- `.xlsx` rows pass through the existing validation and read-back receipt;
- OCR stays lazy, flags low confidence, and writes nothing before confirmation;
- downloaded bytes begin with a valid PDF signature and preserve multilingual text;
- SMTP/SMS mock, success, failure, retry, and credential redaction use the outbox;
- account deactivation and idle expiry reject replayed tickets;
- account deletion, explicit sign-out, and an inactive-state transition reject every
  previously issued ticket for that subject;
- omitted request-owned workflow/formula/rollup/constraint/grant declarations are either
  repaired deterministically or block release;
- requirement traces fail a requested capability with no executable outcome;
- 320/390px tables do not overflow their viewport;
- the complete nocode suite, generated-app typecheck, build, and package build pass before
  push.

## Delivery

Commit only `no-code/dajgo-nocode`, the shared forge/runtime files directly required by
compiled nocode apps, lockfile changes produced by the supported package path, and this
specification. Do not include unrelated working-tree changes. Push the verified commit(s)
to `origin/use-no-code`.
