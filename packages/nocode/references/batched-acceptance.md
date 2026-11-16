# Batched acceptance evidence

> **Owns:** How `evidence --manifest` binds executable tests to repaired requirements: the closed 7-word receipt vocabulary, per-family needs, locks, rebuild.
> **Read when:** `verify` needs executable evidence for repaired requirements, and several of them share a test file.
> **Never:** Never assign a receipt the assertions did not make — the command does not read the test; never copy one receipt list onto unrelated requirements.

Use when several repaired requirements share executable tests. Validate outcomes before
assigning receipts; this command does not infer what an assertion proves.

Write a JSON array, with test paths relative to the generated app:

```json
[
  {
    "requirementId": "refund-limit",
    "testFile": "tests/payments.spec.mjs",
    "receipts": ["counterexample-refused", "success-persisted"]
  },
  {
    "requirementId": "payment-uniqueness",
    "testFile": "tests/payments.spec.mjs",
    "receipts": ["counterexample-refused", "success-persisted"]
  }
]
```

```bash
node "$NOCODE" evidence ./app --manifest ./acceptance.json
```

## The receipt vocabulary is closed

`receipts` takes these seven words and nothing else. A value outside the list is refused by
name, not dropped, because each family below demands a *set* and a receipt lost on the way
in resurfaces later as `needs-ai` on a requirement whose test ran, passed and was bound.

| Receipt | What the test has to have observed |
| --- | --- |
| `counterexample-refused` | A case the rule forbids was attempted and the server refused it. |
| `success-persisted` | A case the rule permits went through and is readable back from storage. |
| `atomic` | A multi-step write failed partway and left nothing behind — the rollback was observed, not assumed. |
| `allowed` | A role the policy names performed the operation. |
| `denied` | A role the policy excludes was refused it. |
| `masked` | A field the reader may not see came back absent or redacted for that role. |
| `projected` | Only the declared subset of fields/rows reached the reader. |

What each family asks for, from `semanticProof`:

- `invariant` — `counterexample-refused` **and** `success-persisted`. A happy path alone
  does not prove a rule; a refusal alone does not prove the rule lets the legal case
  through.
- `transaction` — `atomic`.
- `workflow` — `success-persisted`.
- `authorization` — any one of `allowed` / `denied` / `masked` / `projected`.
- `completeness` — proved by contract keys; a bound receipt is the fallback for the half of
  a request no contract key can express (delivery shape, responsiveness, visual style).

Assign what the assertions actually made. This command does not read the test.

## Where a test gets its facts, and how it leaves the database

**Under vitest the database is empty.** `database.ts` opens `:memory:` when `process.env.VITEST`
is set and `ensureLocalInitialData` returns before seeding, so a case starts from zero rows —
not from the preview's seeds. A required relation written as a seeded row's name or id
(`resident: '严子涵'`, `resident: 'initial-resident-2'`) answers `<field>: reference is
unavailable`, and it is not a permission problem however much it reads like one: the row is
not there. Measured: a run spent its last five minutes reading `allowed()` for that error.
Create every dependency inside the case first — with the role the contract grants `create`
on that entity, which is often not the role under test — then the record the case is about.
A savepoint per case still keeps cases from seeing each other's rows:

```ts
import { domainDatabase } from './database';
beforeEach(() => { domainDatabase.exec('SAVEPOINT probe'); });
afterEach(() => {
  domainDatabase.exec('ROLLBACK TO SAVEPOINT probe');
  domainDatabase.exec('RELEASE SAVEPOINT probe');
});
```

Write through `domainRepository` (`./repository`), the path tRPC itself takes: a direct
`INSERT` proves the table accepts a row, not that the rule does. `runScheduledJobs` from
`./scheduled-jobs` joins that savepoint and unwinds with it, so a daily-maintenance
requirement is provable in the same isolated case as everything else.

The server plan and the view contract are two different files, and asking one for the
other's keys answers `undefined` rather than failing:

| Fact | Where it lives |
| --- | --- |
| entities, fields, state machines, policies, actions, workflows | `domainPlan` from `./plan` |
| views, their columns and actions, navigation, roles | `CONTRACT` / `viewById` from `@/contract` — the alias resolves in `server/**` tests |

`DomainPlan` carries an index signature and vitest strips types before running, so
`domainPlan.views.find(...)` compiles and then reports `Cannot read properties of undefined
(reading 'find')` at runtime. Read views from `@/contract`.

Reading a view id back out of `CONTRACT` is a contract-shape assertion, not a runtime
observation: it earns no `success-persisted`. Only a write that came back out of storage does.

`manus_audit` has an index on `(entity, at DESC, id DESC)`, so a `.get()` with no `ORDER BY`
returns the **newest** row for that record, not the first one written — and ties inside one
millisecond break on a random UUID. A scheduled job stamps `at` from the clock the test
passed to `runScheduledJobs(now)`, while every `domainRepository` write stamps `Date.now()`:
pin `now` in the past and the `create` row wins, pin it in the future and the job's row does.
Read the rows, then look for the one you mean:

```ts
const rows = domainDatabase.prepare(
  'SELECT action, actor_id FROM manus_audit WHERE entity = ? AND record_id = ? ORDER BY at DESC, rowid DESC',
).all('Fee', id) as Array<{ action: string; actor_id: string }>;
expect(rows.some(row => row.action === '自动发起固定周期审批'
  && row.actor_id === 'system:schedule:<job id>')).toBe(true);
```

Whether the job ran at all is the return value — `{ completed, failed, skipped }`, with the
reason in `failed[].error`. An audit query alone cannot tell «it never ran» from «I read the
wrong row».

## Writing to a `file` or `image` column from a test

The server checks an upload value in five places and a test fixture usually satisfies four
of them, which is why the first acceptance run against an entity carrying an attachment
tends to fail on `<label> 缺少 SHA-256 哈希` / `is missing a SHA-256 digest` rather than on
anything the test is about. `uploadValueProblem` in the adapter's `upload-values.ts` wants,
in order: bytes under the size limit, a recognized file signature, a `name=` whose extension
matches that signature, a `mime` that matches it too, and a **real** `sha256=` of these exact
bytes — a constant hex only turns `missingDigest` into `digestMismatch`, because the server
rehashes and compares.

So a storable data URL carries three things beyond the bytes:

```js
import { createHash } from 'node:crypto';

const upload = (bytes, name, mime) => `data:${mime};name=${encodeURIComponent(name)}`
  + `;sha256=${createHash('sha256').update(bytes).digest('hex')}`
  + `;base64,${bytes.toString('base64')}`;

const resume = upload(Buffer.from('候选人简历占位内容', 'utf8'), '简历.txt', 'text/plain');
```

A `file` column with no recognized binary signature is read as text, and only these
extension/MIME pairs are accepted: `txt`, `md`, `csv`, `json`, `xml`, `kml`, `ofx`, `qif`.
`image` columns additionally accept a bare `https:` URL (no credentials in it); a `file`
column accepts one only where the field declares `validation.remoteOrigins`.

Replace requirement IDs with the current coverage file's user-owned IDs. Every row is
validated before any test executes. Each distinct file runs once, sequentially; the
command writes explicit requirement bindings atomically only after all tests succeed.
`testsRun` and `requirementsBound` report the two different counts.

For one requirement, retain the existing form:

```bash
node "$NOCODE" evidence ./app --requirement refund-limit \
  --test tests/payments.spec.mjs --receipts counterexample-refused,success-persisted
```

Do not repeat this command for every requirement sharing the same file; use a manifest.
Do not copy one receipt list to unrelated requirements just because a large suite passed.
Use small requirement-specific files when the shared test does not assert each outcome.

## Failure and concurrency

- Unknown or duplicate requirements, invalid test paths and empty receipts fail before
  execution. Tests resolved outside the generated app are rejected, including symlinks.
- Before rerunning, revoke earlier receipts for the selected requirements and any other
  requirements bound to the same files. Failure, timeout or a killed runner must not
  leave the previous green result standing. Unrelated evidence remains.
- A failing suite, a suite with no passing tests, or a test/contract changed during
  execution cannot publish new evidence. Evidence binds exact test and contract digests;
  it does not certify an external service, printer or complete UI flow unless tested.
- Smoke and evidence take one cross-process lock per preview data directory, including
  apps explicitly sharing another app's default data directory. A waiting command has a
  bounded timeout. A dead owner is reported as a stale lock; confirm its test has stopped
  before removing the named lock. Ordinary failures release it automatically.
- Directly invoked tests and fixture/rebuild commands do not acquire this lock. Run them
  sequentially with acceptance, or use isolated databases. The lock is not database
  isolation and does not serialize human users.

## Rebuild and translation

Rebuild preserves input fixtures from `tests`, `server/tests`, `client/tests` and `e2e`,
and every `*.test.*` / `*.spec.*` file anywhere in the app -- a requirement-owned suite is
written beside its subject, so one at `server/` root survives a `redomain` too. It excludes
dependencies, hidden/runtime files and test outputs; it never overwrites differing fresh
files or follows symlinks. Recovery is marked `validation: required`, not passed. Review
conflicts and rerun acceptance.

Write the suite for the runner the generated app declares: `evidence` executes a vitest app
through vitest and everything else through `node --test`, so the assertions that pass under
`pnpm test` are the ones that publish receipts. An app that declares vitest without
installing it is named as that, rather than failing as a bare command error.

Declared `translations[locale].views[viewId]` is also the navigation-label fallback.
Use `navigation[viewId]` for a distinct navigation label and `navigationGroups[group]`
for a group label. Report translations use stable keys, for example:

```json
{
  "reports": {
    "financial-summary": {
      "label": "Financial summary",
      "columns": { "income": "Income" },
      "snapshots": { "supplierBalance": "Supplier balance" }
    }
  }
}
```

Use the report's actual column and snapshot keys. Table and PDF share these labels;
missing translations retain source text instead of inventing a translation.

## Evidence behind this change

A laboratory delivery executed 17 evidence commands while only three test files were
referenced, rebuilt six times, and had an acceptance/smoke data collision. Its internal
100-point structural score was mistaken for full acceptance. Regression tests now cover
batch deduplication, real failing/skip-only tests, stale receipt revocation, lock sharing,
rebuild recovery and locale boundaries. Total future generation time and official score
improvement still require a controlled fresh build; command deduplication alone does not
prove a 15-minute delivery.
