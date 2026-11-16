import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { auditBudgetExhausted } from '../packages/shared/scripts/browser-qa-collector.mjs';

const COLLECTOR = new URL('../packages/shared/scripts/browser-qa-collector.mjs', import.meta.url);

// `stages.mjs` restores the database from a snapshot after the collector subprocess
// returns -- but only if it returns. A comment on that restore names the actual failure
// this guards: "a measured run's fifteenth `verify` was killed at the four-minute shell
// limit three sentinel creates in, and those three rows ... were still sitting above the
// real ledger when the product was delivered." An external kill never reaches that
// restore; a graceful internal stop does. `plan.totalBudgetMs` is opt-in (unset by every
// existing caller) and, when set, lets the collector stop itself between audit types
// before an external timeout stops it mid-audit instead.
test('no deadline set (the default for every existing caller) never exhausts the budget', () => {
  assert.equal(auditBudgetExhausted(null), false);
  assert.equal(auditBudgetExhausted(undefined), false);
});

test('a deadline already in the past is exhausted', () => {
  assert.equal(auditBudgetExhausted(1000, 2000), true);
});

test('a deadline still ahead is not yet exhausted', () => {
  assert.equal(auditBudgetExhausted(2000, 1000), false);
});

test('the deadline itself counts as exhausted (>=, not >)', () => {
  assert.equal(auditBudgetExhausted(1000, 1000), true);
});

// Structural checks that the budget reaches every coarse audit-type dispatch, AND the
// per-View loops inside `inspectContractNavigation` and `inspectContractMutationSurfaces`
// specifically -- the first version of this fix gated only the coarse dispatch and left
// those two loops uninterrupted once started. Live-measured against the 59-View hotel
// app that motivated this fix: with only the coarse gate, a 4-second budget still ran
// ~420 seconds, because `inspectContractNavigation`'s own loop (not gated) was the
// larger share of total time. Gating both loops brought the same run down to ~7.7
// seconds. Coverage inside those loops is per-View, not per-check -- a View that starts
// still gets every check that View is owed; what stops is starting another View.
test('every coarse audit-type call after rendered-state goes through the budget wrapper', async () => {
  const source = await readFile(COLLECTOR, 'utf8');
  const collectViewportStart = source.indexOf('async function collectViewport(');
  const collectViewportEnd = source.indexOf('\nfunction viewportFailed(');
  const body = source.slice(collectViewportStart, collectViewportEnd);
  assert.match(body, /collectAuditWithBudget\('search-bindings'/u);
  assert.match(body, /collectAuditWithBudget\('result-selectors'/u);
  assert.match(body, /collectAuditWithBudget\('temporal-controls'/u);
  assert.match(body, /collectAuditWithBudget\('disclosure-controls'/u);
  assert.match(body, /collectAuditWithBudget\(\s*'contract-navigation'/u);
  assert.match(body, /collectAuditWithBudget\(\s*'contract-mutations'/u);
  assert.match(body, /collectAuditWithBudget\('contract-maps'/u);
  assert.match(body, /collectAuditWithBudget\(\s*'contract-roles'/u);
  // Not present: a plain `collectAuditSafely(` call for any of those eight labels left
  // over from before this change.
  assert.doesNotMatch(body, /collectAuditSafely\('search-bindings'/u);
});

test('skippedByBudget is reported on the evidence, not silently absorbed', async () => {
  const source = await readFile(COLLECTOR, 'utf8');
  assert.match(source, /\.\.\.\(skippedByBudget\.length > 0 \? \{ skippedByBudget \} : \{\}\)/u);
});

// The two per-View loops each take `deadline` and check it once per iteration, before
// doing any work for that View -- not mid-View, so a View that starts is fully audited
// or fully failed on its own terms, never half-checked.
test('the navigation destination loop checks the budget before each View', async () => {
  const source = await readFile(COLLECTOR, 'utf8');
  const fnStart = source.indexOf('async function inspectContractNavigation(');
  const loopStart = source.indexOf('for (const destination of expectations.navigation) {', fnStart);
  const afterLoopOpen = source.slice(loopStart, loopStart + 1400);
  assert.match(afterLoopOpen, /if \(auditBudgetExhausted\(deadline\)\) \{/u);
  assert.match(afterLoopOpen, /skippedViewsByBudget\.push\(destination\.viewId\)/u);
  assert.match(afterLoopOpen, /continue;/u);
});

test('the mutation view loop checks the budget before each View', async () => {
  const source = await readFile(COLLECTOR, 'utf8');
  const fnStart = source.indexOf('async function inspectContractMutationSurfaces(');
  const loopStart = source.indexOf('for (const expected of expectations.mutationViews) {', fnStart);
  const afterLoopOpen = source.slice(loopStart, loopStart + 1400);
  assert.match(afterLoopOpen, /if \(auditBudgetExhausted\(deadline\)\) \{/u);
  assert.match(afterLoopOpen, /skippedViewsByBudget\.push\(expected\.viewId\)/u);
  assert.match(afterLoopOpen, /continue;/u);
});

test('both per-View skip lists are threaded through to the deadline parameter and the evidence object', async () => {
  const source = await readFile(COLLECTOR, 'utf8');
  assert.match(source, /async function inspectContractNavigation\([^)]*deadline = null\)/u);
  assert.match(source, /async function inspectContractMutationSurfaces\([^)]*deadline = null\)/u);
  assert.match(source, /inspectContractNavigation\(page, targetUrl, expectations, viewportName, deadline\)/u);
  assert.match(source, /inspectContractMutationSurfaces\(page, targetUrl, expectations, domainProcedureCalls, deadline\)/u);
  assert.match(source, /skippedNavigationViewsByBudget: navigationAudit\.skippedViewsByBudget/u);
  assert.match(source, /skippedMutationViewsByBudget: mutationAudit\.skippedViewsByBudget/u);
});

test('the same deadline is shared across both viewports, not reset per viewport', async () => {
  const source = await readFile(COLLECTOR, 'utf8');
  const scopeStart = source.indexOf('export async function collectBrowserQaEvidence(');
  const desktopCallIndex = source.indexOf("viewportName: 'desktop', appRoot, expectations: expectationsFor('desktop'), deadline", scopeStart);
  const mobileCallIndex = source.indexOf("viewportName: 'mobile', appRoot, expectations: expectationsFor('mobile'), deadline", scopeStart);
  assert.notEqual(desktopCallIndex, -1, 'desktop collectViewport call does not pass deadline');
  assert.notEqual(mobileCallIndex, -1, 'mobile collectViewport call does not pass deadline');
  // Exactly one `const deadline = ...` computation inside this function between the two
  // calls, not one per call -- the whole point is mobile inherits what desktop left.
  const between = source.slice(scopeStart, mobileCallIndex);
  const deadlineAssignments = between.match(/const deadline = /gu) ?? [];
  assert.equal(deadlineAssignments.length, 1);
});
