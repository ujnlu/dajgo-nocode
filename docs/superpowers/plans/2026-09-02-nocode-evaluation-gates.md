# Nocode Evaluation Gates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the nocode release path fail closed on request-owned capability gaps, D0 identity/persistence defects, and missing 320px evidence.

**Architecture:** Preserve the existing static/business/browser separation. Add pure helpers around each new decision so the policy can be tested without launching a browser, then wire those helpers into the existing runners.

**Tech Stack:** Node.js ESM, `node:test`, Playwright-compatible Chromium, Markdown Skill instructions.

## Global Constraints

- Do not parse the request again; use existing provenance.
- Do not fail pack-supplement capabilities merely because they are unused.
- D0 probes must fail closed when they run and cannot establish their invariant.
- Standard viewports are 320, 390, 768, and 1440 CSS pixels.
- All production behavior follows a witnessed red-green test cycle.

---

### Task 1: Request-Owned Capability Gate

**Files:**
- Modify: `no-code/dajgo-nocode/tests/business-score.test.mjs`
- Modify: `no-code/dajgo-nocode/scripts/lib/business-score.mjs`

**Interfaces:**
- Consumes: `verdict.capabilities.{unbuilt,unguarded,unsurfaced,undrawable}`.
- Produces: `requestCapabilityMissing` and `authorizationGuardMissing` disqualifying findings.

- [x] Add tests proving request-owned gaps disqualify and pack-supplement gaps remain unscored.
- [x] Run `node --test tests/business-score.test.mjs`; expect the new assertions to fail.
- [x] Implement capability findings and include them in `DISQUALIFYING`.
- [x] Run the focused test; expect all tests to pass.

### Task 2: D0 Browser Probes

**Files:**
- Modify: `no-code/dajgo-nocode/tests/smoke-flows.test.mjs`
- Modify: `no-code/dajgo-nocode/scripts/smoke.mjs`

**Interfaces:**
- Consumes: evaluation credentials, existing persona storage key, successful mutation results.
- Produces: named `role-tamper` and `cross-context-persistence` smoke results.

- [x] Add pure-policy tests for required probes and their blocking status.
- [x] Run the focused smoke tests; expect missing exports/behaviors to fail.
- [x] Implement a forged-persona probe that verifies the active role is not elevated.
- [x] Implement a fresh-context readback probe using an existing successful mutation.
- [x] Wire both results into smoke status and coverage output.
- [x] Run focused smoke tests; expect all tests to pass.

### Task 3: 320px Visual Coverage

**Files:**
- Modify: `no-code/dajgo-nocode/tests/visual-judge.test.mjs`
- Modify: `no-code/dajgo-nocode/scripts/visual-judge.mjs`
- Modify: `no-code/dajgo-nocode/SKILL.md`

**Interfaces:**
- Consumes: the judge's viewport-name list.
- Produces: `compactMobile` at 320x844 in the default and documented release sweep.

- [x] Add a test asserting the 320px profile and default coverage.
- [x] Run the focused visual test; expect it to fail.
- [x] Export/add the compact viewport and include it in the default release command.
- [x] Run the focused visual test; expect it to pass.

### Task 4: One Release Contract

**Files:**
- Modify: `no-code/dajgo-nocode/tests/doctor-optional-browser.test.mjs`
- Modify: `no-code/dajgo-nocode/tests/skill-routing.test.mjs`
- Modify: `no-code/dajgo-nocode/scripts/doctor.mjs`
- Modify: `no-code/dajgo-nocode/SKILL.md`

**Interfaces:**
- Consumes: browser runtime resolution and the four release commands.
- Produces: counted browser readiness and an unambiguous handoff rule.

- [x] Change tests to require browser readiness and the four-command completion contract.
- [x] Run focused tests; expect the old optional-browser and finish-line behavior to fail.
- [x] Count browser runtime in `doctor` and update its remediation text.
- [x] Rewrite the Skill flow, routing guidance, and completion wording consistently.
- [x] Run focused tests; expect them to pass.

### Task 5: Traceability And Artifact Identity

- [x] Write `.manus/requirement-trace.json` from existing requirement provenance and contract keys.
- [x] Keep both business judges distinct in the run ledger and require both for delivery.
- [x] Record generator/checker identity, commit/dirty digest, or installed content-tree hash in every release report.
- [x] Put a full content-tree SHA-256 in the packaged skill identity.

### Task 6: Full Verification

**Files:**
- Verify all modified files above.

**Interfaces:**
- Consumes: all task outputs.
- Produces: a green package test/build result and reviewable diff.

- [x] Run `npm test` in `no-code/dajgo-nocode`; expect zero failures.
- [x] Run `npm run build` in `no-code/dajgo-nocode`; expect exit code zero.
- [x] Inspect `git diff --check` and `git status --short`; expect no whitespace errors or unrelated files.
- [x] Re-read this plan and confirm every release rule has code or documentation evidence.
