# Nocode Evaluation Gates Design

## Goal

Raise `dajgo-nocode`'s evaluation floor by turning the failures observed in Data Center
into release-blocking evidence, without treating optional pack-supplement capabilities as
request requirements.

## Scope

The change covers four areas:

1. Request-owned capability gaps are disqualifying in the static business judge.
2. Browser smoke checks D0 identity integrity and cross-context persistence.
3. Visual judge includes the rubric's 320px viewport in the standard sweep.
4. `SKILL.md` and `doctor` state one completion contract: static verification, smoke,
   business judge, and visual judge must all be runnable and green.

## Architecture

Static, runtime, and visual evidence remain separate. `business-score.mjs` consumes the
existing `verify` capability report and blocks only gaps carrying request provenance or a
hand-authored authorization failure. `smoke.mjs` owns browser behaviors that cannot be
proven from source: changing client storage must not elevate the active role, and a record
written in one browser context must be observable in a fresh context with the correct
scope. `visual-judge.mjs` owns viewport coverage and adds a named 320px profile.

No new requirement-text keyword parser is introduced. Request ownership comes from the
existing brief provenance, and runtime checks use the same server-issued evaluation
credentials and business markers as the existing smoke runner.

## Release Rules

- `unbuilt` is always request-owned and disqualifying.
- `unguarded` is disqualifying because it represents missing route/read enforcement.
- `unsurfaced` and `undrawable` are disqualifying only when their finding explicitly
  carries `provenance: "prompt"`; pack-supplement findings remain report-only.
- A passcode build must reject a forged legacy persona value and preserve the server-
  issued active role.
- A successful mutation must be visible from a fresh browser context; inability to prove
  this is blocking, not a pass.
- Standard visual coverage is 320, 390, 768, and 1440 CSS pixels, plus desktop 200% zoom.
- Completion requires `verify`, `smoke`, `judge --business`, and `judge --url` to pass.
- Browser runtime is therefore a counted `doctor` dependency for the documented release
  path.

## Error Handling

Runtime probe setup failures are returned as named blocked/fail findings. They may not be
silently skipped. Products without passcode credentials keep the legacy demo-persona path,
but the report states that the hardened role-tamper probe was not applicable. Persistence
checks reuse an already successful smoke mutation and avoid creating extra business data.

## Testing

Each behavior is introduced with a focused failing test before implementation. The final
verification runs all `dajgo-nocode` tests and its build, then inspects the diff for scope
and accidental artifacts.
