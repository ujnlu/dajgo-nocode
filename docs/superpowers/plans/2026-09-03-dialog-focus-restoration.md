# Dialog Focus Restoration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ensure every generated Radix dialog returns keyboard focus to the element that opened it, including controlled dialogs without a `DialogTrigger`.

**Architecture:** Compose `DialogContent`'s existing Radix autofocus events. Capture the active element immediately before Radix moves focus into the dialog. On close, let native Radix focus handling run first, then restore the connected opener in a microtask only if focus fell to `BODY`. A caller-prevented close event or an accepted nonmodal outside interaction suppresses the fallback. This keeps standard `DialogTrigger` behavior and gives controlled dialogs a generic fallback.

**Tech Stack:** React, TypeScript, `@radix-ui/react-dialog`, Node test runner.

## Global Constraints

- Do not add case names, rubric text, question-specific fields, or scoring thresholds.
- Do not change the fast generation path or add runtime dependencies.
- Preserve caller-provided `onOpenAutoFocus` and `onCloseAutoFocus` handlers.
- Preserve Radix fallback behavior when the previously focused element no longer exists.

---

### Task 1: Shared dialog focus return

**Files:**
- Create: `no-code/dajgo-nocode/tests/dialog-focus-restoration.test.mjs`
- Modify: `new-sKills/templates/web-db-user/client/src/components/ui/dialog.tsx`

**Interfaces:**
- Consumes: Radix `DialogPrimitive.Content` `onOpenAutoFocus` and `onCloseAutoFocus` events.
- Produces: `DialogContent` that restores focus to the connected opener unless a caller prevents the close-autofocus event.

- [x] **Step 1: Write the failing test**

  Add a source-contract test that requires `DialogContent` to capture `document.activeElement`, compose both caller callbacks, respect `event.defaultPrevented`, verify `isConnected`, call `event.preventDefault()`, and focus the captured element.

- [x] **Step 2: Run test to verify it fails**

  Run: `node --test no-code/dajgo-nocode/tests/dialog-focus-restoration.test.mjs`

  Expected: FAIL because the current primitive has no close-autofocus focus restoration.

- [x] **Step 3: Write minimal implementation**

  Add a ref and two composed callbacks inside `DialogContent`; pass them to `DialogPrimitive.Content` before spreading remaining props.

- [x] **Step 4: Run focused and full tests**

  Run the focused test, the full no-code test suite, the root test suite, and both build/package checks. Expected: all pass.

- [x] **Step 5: Run generated-product regression**

  Generate a representative application and verify with browser automation that opening and closing a dialog restores focus. Record whether the tested viewport overflows and rely on the full repository suites and builds for existing-flow regression coverage.

- [x] **Step 6: Review generalization evidence**

  Confirm the change is shared by all generated apps, contains no benchmark-specific vocabulary, and addresses the repeated focus-loss finding seen in at least two independent official evaluation cases.

## Verification record

- The focused test failed first because `DialogContent` had no opening or closing autofocus composition, then passed after the minimal implementation.
- Root tests: 1374 passed. Nocode tests: 1702 passed, 4 skipped, 0 failed.
- Root standalone build: 6142 files. Self-contained nocode archive built with the intentional dirty-source override and contains the updated primitive.
- Fresh cold-chain product: brief, derive, scaffold, fixtures, and preview completed in about 30 seconds before interaction checks.
- Browser check at 1280px: the image dialog focused its close button on open, returned focus to the exact `data-enlarge-image` opener on close, left no dialog mounted, and had no horizontal overflow.
- The fresh generated product production build transformed 2501 modules and completed successfully in 3.13 seconds.

## Boundary review follow-up

The initial source-contract test did not prove preservation of Radix behavior. A real
React/Radix fixture reproduced 3 failures among 10 paths: alternate opening of a standard
trigger dialog returned to the wrong button, and nonmodal outside-input interaction
lost focus both with and without a registered trigger.

- [x] Reproduce all three failures before changing the implementation.
- [x] Preserve native close autofocus; fallback only after actual focus loss.
- [x] Track accepted nonmodal outside interaction, preserving caller cancellation.
- [x] Run all 10 browser paths: controlled close/Escape, standard/alternate trigger,
  nonmodal outside click with/without trigger, nonmodal Escape, prevented outside
  interaction, custom close-focus handler, and removed opener. All passed after repair.
- [x] Re-run full suites and rebuild the distributable after this follow-up: root
  1374 passed; nocode 1702 passed / 4 skipped; standalone package build passed;
  packaged focus source-contract test passed and the packaged primitive's digest
  matches the current source. Strict typechecking of the modified Dialog and its
  type dependencies reported zero diagnostics.

Reproduction uses the generated application's existing dependencies, without adding
runtime dependencies or generation stages:

```sh
node no-code/dajgo-nocode/tests/dialog-focus-browser.mjs /path/to/generated-app
```

Open the printed loopback URL with the in-app browser. From its browser runtime, import
`no-code/dajgo-nocode/tests/dialog-focus-browser-checks.mjs` and invoke
`checkDialogFocus(tab)` on that tab. The exported check uses real input interactions,
waits for dismissal, asserts the active element, and fails if any focus destination differs.
This browser suite is not silently counted among the ordinary Node tests.
