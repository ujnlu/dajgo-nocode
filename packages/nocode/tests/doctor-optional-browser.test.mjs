import test from 'node:test';
import assert from 'node:assert/strict';
import { doctor } from '../scripts/doctor.mjs';

// `smoke` and the visual judge are now part of the release contract. A doctor that says
// ready without their runtime recreates the exact failure it is meant to prevent: the
// build starts, the release gate cannot run, and a missing observation is read as green.
test('browser runtime readiness is a counted release dependency', async () => {
  const report = await doctor({ verbose: true });
  const [passed, total] = String(report.passed).split('/').map(Number);
  assert.ok(Number.isFinite(passed) && Number.isFinite(total), 'doctor stopped reporting a count');
  assert.equal(total, report.checks.length,
    'the release dependency is not included in the denominator');
  const browser = report.checks.find(check => /browser runtime/u.test(check.check));
  assert.ok(browser, 'doctor no longer checks the runtime smoke and judge require');
  assert.ok(['pass', 'fail'].includes(browser.status));
  if (browser.status === 'fail') {
    assert.ok(browser.fix && browser.fix.length > 0, 'a failed browser check names no fix');
    assert.equal(report.status, 'not-ready');
  }
  assert.equal(report.optional, undefined, 'a release dependency is still labelled optional');
});
