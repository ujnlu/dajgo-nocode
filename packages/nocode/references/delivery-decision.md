# DeliveryDecision, schema version 1

> **Owns:** The DeliveryDecision file: annotating the frozen request's spans, `frontend-only` vs `server`, `--accept-draft`, and upgrading an existing run.
> **Read when:** `brief` has run and delivery authority must be selected and recorded before `derive`; or an existing run hits `DELIVERY_DECISION_REQUIRED`.
> **Never:** Never edit `forge/user-prompt.md`, fabricate evidence or touch hash files to unblock a mode — no override flag exists; the gate is not a score.

Both compiler modes require a declaration. After brief:

1. `nocode delivery <root>` prints a draft. Copy `draft` into an authored JSON file.
2. Annotate each original span and select `mode`: `frontend-only` or `server`.
3. `nocode delivery <root> --file <decision.json>` validates and saves the declaration.
4. Continue derive/scaffold. Frontend-only requires `--frontend-manifest`; server uses the domain payload.

Steps 1–3 are one model round, measured at 2m14s and 100% model time. `nocode delivery
<root> --accept-draft` replaces them with a single `server` span over the whole request,
run through the same validator, **only when the request names neither an explicit server
exclusion nor a browser-local data layer** — otherwise it refuses and hands back the
draft for step 2. The result carries `autoAccepted: true`, `spans: "whole-request"` and a
`disclose` line; `semanticReview` stays `required`, because what was skipped is the typing
and not the responsibility. Verified on one request both ways: the frozen decision, the
compiled contract and every rendered page came out byte-identical.

The saved file is `forge/delivery-decision.json`. Never edit or normalize
`forge/user-prompt.md` to make evidence match. SHA256 is over its UTF-8 bytes.
The output from `delivery` without `--file` is a draft, not a saved decision.

Fields:

- `schemaVersion`: 1.
- `requestHash`: lowercase SHA256 of the exact request bytes, produced by the draft.
- `mode`: `frontend-only` or `server`.
- `evidence`: ordered spans `{start,end,text,scope,purpose,mode}` covering every
  non-whitespace character. `start` and exclusive `end` use JavaScript UTF-16 string
  offsets. `text` must equal `request.slice(start,end)`. No omissions or overlaps.
- Each span `scope`: `current`, `future`, or `context`.
- Each span `purpose`: `delivery`, `business-authority`, `cache`, `preferences`, or `other`.
- Each span `mode`: null unless it explicitly supports one of the two modes.
  Only `delivery` and `business-authority` may carry a mode claim.

The default draft splits at newlines. Split a mixed line into exact adjacent spans
when its clauses describe different scopes or purposes. For example, a current
browser-only ledger and a future cloud migration must not share a current server
claim. Cache/preferences have null mode. They do not assert where the authoritative
business record lives. An underspecified preferences-only request cannot justify
either compiler until its delivery requirement is clarified.

At least one current span must support the selected mode. All current claims must
agree. Future claims never select current delivery. Detected explicit no-backend
constraints reject a server declaration even if the author labels them future or
context. This is deliberately conservative: ambiguous historical/quoted exclusions
remain blocked for review. There is no override flag. Do not rewrite frozen source
or fabricate evidence to unblock it.

`--accept-draft` is not one either. It does not defeat any exclusion — it is the
opposite bet, and it refuses on strictly more requests than the validator blocks:
where `DELIVERY_SERVER_EXCLUDED` fires only on an explicit no-backend phrase,
`--accept-draft` also refuses on a browser-local data layer (`localStorage`,
IndexedDB, 离线优先), which the validator deliberately treats as a review signal and
not a mode. Measured over the 156 real requests in this repo: `DELIVERY_SERVER_EXCLUDED`
fired on **none** of them, so nothing here leans on it; `--accept-draft` accepted 94.2%
and refused 9. What it skips is the annotating round, not the judgment — the 9 it
refuses are exactly the ones where a judgment exists to make.

Validation proves provenance, complete source coverage and declaration consistency.
It cannot prove the semantic truth of an author's annotation. Independent review
must compare scope and data authority against the frozen request. There is no claim
of a general natural-language authorization parser or complete detection of every
possible paraphrase of a backend prohibition. An explicit prohibition missed by the
limited lexical safety net still binds the author and reviewer.

Frontend manifests bind the request hash, decision hash and manifest hash. Existing
server output cannot be mixed into frontend output. A mode change requires a clean
run root (and a genuinely changed request if its original requirements forbid it).
This delivery gate is not a rubric or a score; application behavior, security,
backend capability, browser tests and all release thresholds remain separate.

## Upgrading an existing run

The declaration is now required for existing runs too, including `verify`,
`preview`, `fixtures`, `smoke`, `judge` and server mutation commands. A previously
successful generation is not a declaration. `DELIVERY_DECISION_REQUIRED` does not
mean the existing app or its data should be deleted or regenerated.

First preserve the run directory, the exact `forge/user-prompt.md`, authored
manifests and any application database. For a live server use a consistent database
backup (or stop writes before copying it). Browser-local user data lives in that
browser profile and origin, not in `data/seed.json`; export it through the app's
existing data controls before replacing frontend assets. Retain the original
profile/origin and backup until the upgraded app has been checked.

For an existing **server** run, run `nocode delivery <root>`, annotate and save the
draft with `nocode delivery <root> --file <decision.json>` against the unchanged
original request. If that request supports server delivery, continue `verify` or
`preview` on the existing output. Saving the decision does not require `brief`,
`derive`, `redomain`, a fresh scaffold, fixture replay or database reset. Other
source/schema changes may independently require regeneration; migrate their data
separately rather than treating this declaration step as permission to reset it.

For an existing **frontend-only** run, preserve its authored
`forge/frontend-manifest.json` as an input file. Save a validated frontend-only
decision, then run `nocode derive <root> --frontend-manifest <saved-manifest.json>`
and `nocode scaffold <root>`. This records the request, decision and manifest
bindings that older generations lack. Check the rebuilt output before serving it
at the existing origin. Scaffolding writes the declared seed file; it is not an
export or migration of records already stored in a user's browser. Do not substitute
a new sample seed for that user's exported data or clear their browser storage.

If the saved request is missing, recover its exact original contents from the run's
backup; do not synthesize a replacement to match the generated output. If it conflicts
with the desired mode, leave the old run intact and obtain an explicit revised
requirement. Use a separate clean root for an authorized mode change, with a planned
data migration. Neither deleting the declaration nor `--allow-server-stack` bypasses
validation. A changed request or declaration requires fresh review and, for frontend
output, re-derive and scaffold; do not edit hash files to make old bindings match.
