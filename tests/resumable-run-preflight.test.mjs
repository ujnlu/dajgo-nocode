import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { preflightManusApp, compactPreflightReport } from '../packages/shared/scripts/manus-app-workflow.mjs';

async function workspace(build) {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-resume-'));
  const appRoot = path.join(root, 'generated-app');
  await mkdir(appRoot, { recursive: true });
  const configPath = path.join(root, 'manus-app.json');
  await writeFile(
    configPath,
    JSON.stringify({ template: 'web-db-user', projectName: 'demo', database: 'sqlite' }),
  );
  await build(appRoot);
  return { appRoot, configPath };
}

// Somebody else's project in the root: still a conflict, still "use a fresh root".
test('a foreign occupied root stays a WORKSPACE_CONFLICT', async () => {
  const { appRoot, configPath } = await workspace(async root => {
    await mkdir(path.join(root, 'node_modules'), { recursive: true });
    await writeFile(path.join(root, 'package.json'), '{}');
  });
  const compact = compactPreflightReport(await preflightManusApp({ configPath, appRoot }));
  assert.equal(compact.nextAction, 'create-clean-app-root');
  assert.ok(compact.blockers.some(b => b.code === 'WORKSPACE_CONFLICT'));
  assert.ok(!compact.blockers.some(b => b.code === 'RUN_IN_PROGRESS'));
  assert.deepEqual(compact.commands, []);
});

// The same root plus this toolchain's own receipts: an interrupted run, not a conflict.
test('an interrupted run of this toolchain hands back a resume command', async () => {
  const { appRoot, configPath } = await workspace(async root => {
    await mkdir(path.join(root, 'node_modules'), { recursive: true });
    await writeFile(path.join(root, 'package.json'), '{}');
    await mkdir(path.join(root, '.manus'), { recursive: true });
    await writeFile(path.join(root, '.manus/ui-plan-receipt.json'), '{}');
    await mkdir(path.join(root, 'industry'), { recursive: true });
    await writeFile(path.join(root, 'industry/page-family-plan.json'), '{}');
  });
  const compact = compactPreflightReport(await preflightManusApp({ configPath, appRoot }));
  assert.equal(compact.nextAction, 'resume-leased-batch');
  assert.ok(compact.blockers.some(b => b.code === 'RUN_IN_PROGRESS'));
  assert.ok(!compact.blockers.some(b => b.code === 'WORKSPACE_CONFLICT'));
  // The handoff is only useful if it carries the exact command that continues the run.
  assert.match(compact.resumeCommand, /next-batch/);
  assert.ok(compact.resumeCommand.includes(JSON.stringify(appRoot)));
  assert.deepEqual(compact.commands, [compact.resumeCommand]);
});

test('an empty root still scaffolds', async () => {
  const { appRoot, configPath } = await workspace(async () => {});
  const compact = compactPreflightReport(await preflightManusApp({ configPath, appRoot }));
  assert.notEqual(compact.nextAction, 'resume-leased-batch');
  assert.notEqual(compact.nextAction, 'create-clean-app-root');
});
