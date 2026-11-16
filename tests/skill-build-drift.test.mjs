import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  BUILD_DRIFT_ADVICE,
  compactWorkflowCommandResult,
  generatingSkillBuild,
  stampSkillBuild,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

async function appGeneratedBy(record) {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-drift-'));
  await mkdir(path.join(root, '.manus'), { recursive: true });
  if (record) {
    await writeFile(path.join(root, '.manus/skill-build.json'), JSON.stringify(record));
  }
  return root;
}

test('the build that scaffolded the app is readable from the app', async () => {
  const root = await appGeneratedBy({
    schemaVersion: 1,
    name: 'dajago-app-template',
    version: '1.64.0',
    build: '53d836ef2182',
  });

  assert.equal(generatingSkillBuild(root), '1.64.0+53d836ef2182');
  assert.equal(generatingSkillBuild(await appGeneratedBy(null)), null);
  assert.equal(generatingSkillBuild(undefined), null);
});

// Recorded run: type errors landed in client/src/views/families/* — scaffold output the
// model does not own — after the package was upgraded mid-project. Repairing those
// files is the wrong move; the failure has to say which build wrote them.
test('a failure on an app from another build carries the drift notice', async () => {
  const root = await appGeneratedBy({ version: '1.64.0', build: 'aaaaaaaaaaaa' });
  const result = compactWorkflowCommandResult(
    'complete-release',
    { status: 'failed', errors: [{ code: 'TS2339', category: 'typecheck', message: 'x' }] },
    root,
  );

  assert.equal(result.generatedBySkillBuild, '1.64.0+aaaaaaaaaaaa');
  assert.equal(result.buildDrift, BUILD_DRIFT_ADVICE);
  assert.match(result.buildDrift, /regenerate the app/iu);
});

test('a passing result stays silent about builds', async () => {
  const root = await appGeneratedBy({ version: '1.64.0', build: 'aaaaaaaaaaaa' });

  assert.equal(stampSkillBuild({ status: 'passed' }, root).buildDrift, undefined);
  assert.equal(stampSkillBuild({ status: 'passed' }, root).skillBuild, undefined);
});

test('an app with no recorded build is not accused of drift', async () => {
  const root = await appGeneratedBy(null);
  const result = stampSkillBuild({ status: 'failed' }, root);

  assert.equal(result.buildDrift, undefined);
  assert.equal(result.generatedBySkillBuild, undefined);
  assert.ok(result.skillBuild);
});
