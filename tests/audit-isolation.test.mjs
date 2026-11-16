import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { auditFailureDetail, collectAuditSafely } from '../packages/shared/scripts/browser-qa-collector.mjs';
import { boundedDiagnosticMessage } from '../packages/shared/scripts/context-brief.mjs';

// A recorded release failed with `routeStateFailures: audit:contract-mutations:
// domainProcedureCalls is not defined` plus `unverifiedBusinessActionTargets:
// restaurant-reserve:create:提交`. Both came from one collector bug: the mutation
// audit read a recorder that lives in collectViewport's scope, threw a ReferenceError
// before it could verify anything, and the repair loop -- which may only edit
// generated files -- was handed the crash and its fallout as app problems.

const COLLECTOR = new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url);

// Column-0 `function` declarations are this module's only top-level function form.
// Whole-line comments go first: the note above a function would otherwise be read as
// part of the one before it.
const topLevelFunctionBlocks = source => {
  const code = source.replace(/^[ \t]*\/\/.*$/gmu, '');
  const starts = [...code.matchAll(/^(?:export )?(?:async )?function \w+/gmu)].map(match => match.index);
  return starts.map((start, index) => code.slice(start, starts[index + 1] ?? code.length));
};

test('every audit that reads the domain-procedure recorder is handed one', async () => {
  const source = await readFile(COLLECTOR, 'utf8');
  const readers = topLevelFunctionBlocks(source).filter(block => block.includes('domainProcedureCalls'));

  assert.ok(readers.length >= 2, 'the recorder is filled in one function and read in another');
  for (const block of readers) {
    const signature = block.slice(0, block.indexOf(') {') + 1);
    const bound = signature.includes('domainProcedureCalls') || /\bconst domainProcedureCalls\b/u.test(block);
    assert.ok(bound, `${block.slice(0, block.indexOf('('))} reads domainProcedureCalls without binding it`);
  }
});

test('a collector defect is not reported as an app defect', async () => {
  const { value, failure } = await collectAuditSafely('contract-mutations', () => {
    throw new ReferenceError('domainProcedureCalls is not defined');
  }, { failures: [] });

  assert.deepEqual(value, { failures: [] });
  assert.match(failure, /collector defect, not an app defect/u);
  assert.match(failure, /domainProcedureCalls is not defined/u, 'the defect must still be identifiable');
  assert.match(failure, /unproven, not broken/u, 'the missing evidence is not evidence of a failure');
});

// Which of the eight audits inside one viewport's pass is the expensive one is
// otherwise answerable only by reading browser-qa-collector.mjs and guessing --
// `collectViewport` reads this durationMs off both the passing and the failing
// branch to build `stepTimingsMs`, so both have to carry it.
test('collectAuditSafely times the audit whether it passes or throws', async () => {
  const passed = await collectAuditSafely('contract-roles', async () => {
    await new Promise(resolve => setTimeout(resolve, 5));
    return [];
  }, []);
  assert.ok(Number.isFinite(passed.durationMs));
  assert.ok(passed.durationMs >= 0);

  const thrown = await collectAuditSafely('contract-roles', () => {
    throw new Error('boom');
  }, []);
  assert.ok(Number.isFinite(thrown.durationMs));
  assert.ok(thrown.durationMs >= 0);
});

// Its whole point is telling the repair phase to leave the app alone, and a
// single-line diagnostic is cut at 320 characters.
test('the classification survives the diagnostic budget', () => {
  for (const label of ['contract-mutations', 'contract-navigation', 'disclosure-controls']) {
    const detail = auditFailureDetail(label, new TypeError('locator.click is not a function'));
    assert.equal(boundedDiagnosticMessage(detail), detail, `${label} was truncated`);
  }
});

// A timeout or a navigation error is the audit observing the app, and reads the same
// as it always did.
test('an observed failure keeps its plain shape', () => {
  const detail = auditFailureDetail('contract-roles', new Error('locator.waitFor: Timeout 2000ms exceeded'));

  assert.equal(detail, 'audit:contract-roles:locator.waitFor: Timeout 2000ms exceeded');
});

// One view's timeout used to end the pass. `collectAuditSafely` catches at the audit
// boundary, so a `locator.click` that timed out on view 3 of 14 filed one
// `audit:contract-navigation:locator.click: Timeout 5000ms exceeded` and views 4-14
// went unaudited. Each ~70s round then revealed one layer of defects that were all
// present on round one -- measured at eleven rounds over 100 minutes.
test('a view that cannot be audited costs that view, not the rest of the pass', async () => {
  const source = await readFile(COLLECTOR, 'utf8');
  const lines = source.split('\n');

  for (const [header, subject] of [
    ['  for (const destination of expectations.navigation) {', 'destination.viewId'],
    ['  for (const expected of expectations.mutationViews) {', 'expected.viewId'],
  ]) {
    const start = lines.indexOf(header);
    assert.notEqual(start, -1, `${header} is no longer the loop header`);

    let depth = 0;
    let end = -1;
    for (let index = start; index < lines.length; index += 1) {
      depth += (lines[index].match(/\{/gu) ?? []).length - (lines[index].match(/\}/gu) ?? []).length;
      if (depth === 0 && index > start) { end = index; break; }
    }
    assert.notEqual(end, -1, `${header} never closes`);

    const body = lines.slice(start + 1, end);
    // Bookkeeping may precede the try; driving the page may not. Everything that can
    // throw has to be inside it, or the rescue is decorative.
    const opensTry = body.findIndex(line => line.trim() === 'try {');
    const firstAwait = body.findIndex(line => line.includes('await '));
    assert.notEqual(opensTry, -1, `${header} has no per-view try`);
    assert.ok(opensTry < firstAwait, `${header} drives the page before its try opens`);
    for (const line of body.slice(0, opensTry)) {
      assert.ok(!line.includes('await '), `${header} awaits outside its try: ${line.trim()}`);
    }

    const rescue = body.slice(body.lastIndexOf('    } catch (error) {')).join('\n');
    assert.match(rescue, /could not be audited/u, `${header} swallows the error instead of reporting it`);
    // Named, so the finding stays attributable to one view -- which is what keeps the
    // incremental scope from widening to a full pass on it.
    assert.ok(rescue.includes(subject), `${header} does not name the view that failed`);
    assert.match(rescue, /auditErrorSummary\(error\)/u, `${header} pastes the raw Playwright call log`);
    // Isolation is for per-view problems. A dead browser throws the same thing for every
    // remaining view, and rescuing that once per view invents a finding against each of
    // 59 innocent files instead of reporting one ended pass.
    assert.match(rescue, /if \(passEndingError\(error\)\) throw error;/u,
      `${header} rescues a dead browser as if it were a page defect`);
  }
});

test('a dead browser is the pass ending, not a page defect', async () => {
  const { passEndingError } = await import('../packages/shared/scripts/browser-qa-collector.mjs');
  for (const message of [
    'page.goto: Target page, context or browser has been closed',
    'Browser has been closed',
    'Page crashed',
    'Protocol error (Page.navigate): Target closed',
  ]) assert.ok(passEndingError(new Error(message)), message);

  // What per-view rescue exists for keeps being rescued.
  for (const message of [
    'locator.click: Timeout 5000ms exceeded.',
    'strict mode violation: locator resolved to 2 elements',
    'net::ERR_CONNECTION_REFUSED',
  ]) assert.equal(passEndingError(new Error(message)), false, message);
});
