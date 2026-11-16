import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compactPreflightReport,
  compactWorkflowCommandResult,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

function fullReport(overrides = {}) {
  return {
    schemaVersion: 1,
    phase: 'preflight',
    status: 'ready',
    projectName: 'repro',
    template: 'web-static',
    workspace: { status: 'empty' },
    database: { status: 'not-required' },
    oauth: { status: 'ready' },
    warnings: [],
    errors: [],
    requirementInventory: [],
    commands: ['node create-vite-app.mjs selection.json app'],
    ...overrides,
  };
}

const reportPath = '/tmp/selection.json.preflight-report.json';

test('a blocked preflight surfaces its cause through the compact CLI output', () => {
  const compact = compactPreflightReport(
    fullReport({
      status: 'blocked',
      errors: ['selection.prompt is required to trace the prompt business contract.'],
      commands: [],
    }),
    { reportPath },
  );
  const printed = compactWorkflowCommandResult('preflight', compact);

  assert.equal(printed.status, 'blocked');
  assert.equal(printed.nextAction, 'stop-and-report-bootstrap-blocker');
  assert.ok(printed.blockers?.length > 0, 'blocked output must include blockers');
  assert.match(printed.blockers[0].example, /selection\.prompt is required/u);
  assert.equal(printed.reportPath, reportPath);
  assert.deepEqual(printed.allowedReads, [reportPath]);
});

test('a workspace conflict directs to a clean app root with the conflict listed', () => {
  const compact = compactPreflightReport(
    fullReport({
      status: 'blocked',
      workspace: { status: 'conflict', conflicts: ['package.json', 'src'] },
      commands: [],
    }),
    { reportPath },
  );
  const printed = compactWorkflowCommandResult('preflight', compact);

  assert.equal(printed.nextAction, 'create-clean-app-root');
  assert.ok(
    printed.blockers?.some(blocker => blocker.code === 'WORKSPACE_CONFLICT'),
    'workspace conflicts must appear as a blocker',
  );
});

test('a ready preflight keeps its scaffold command and declares no reads', () => {
  const compact = compactPreflightReport(fullReport(), { reportPath });
  const printed = compactWorkflowCommandResult('preflight', compact);

  assert.equal(printed.status, 'ready');
  assert.equal(printed.nextAction, 'run-scaffold-command');
  assert.equal(printed.commands.length, 1);
  assert.deepEqual(printed.allowedReads ?? [], []);
});
