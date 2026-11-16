import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { previewRootServiceable } from '../packages/shared/scripts/preview-server.mjs';
import {
  completeReleaseLifecycle,
  compactWorkflowCommandResult,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

// Preview target identity (SOURCES.md): a reachable port answered by a stale
// or foreign server produced 404/role cascade noise that read like product
// defects, a failed complete-release shipped "errors": [] with no cause, and
// its retryCommand pointed at a cleaned-up preview URL.

test('a serviceable preview root must carry this stack\'s client shell', () => {
  assert.equal(previewRootServiceable({ status: 200, body: '<div id="root"></div>' }), true);
  assert.equal(
    previewRootServiceable({ status: 200, body: '<script src="/@vite/client"></script>' }),
    true,
  );
  assert.equal(previewRootServiceable({ status: 200, body: '<main data-view-id="x"/>' }), true);
  assert.equal(
    previewRootServiceable({ status: 404, body: '<pre>Not Found</pre>' }),
    false,
    'an Express default 404 is a foreign or broken server',
  );
  assert.equal(
    previewRootServiceable({ status: 200, body: '<h1>Some other service</h1>' }),
    false,
    'a foreign 200 page is not this app',
  );
  assert.equal(previewRootServiceable({ status: null, body: '' }), false);
});

test('a failed browser stage resumes through complete-release, never a dead preview URL', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'dajgo-release-handoff-'));
  try {
    const result = await completeReleaseLifecycle(appRoot, {
      finalize: async () => ({ status: 'browser-qa-required' }),
      runBrowserQa: async () => ({
        status: 'failed',
        observationStatus: 'failed',
        observationPath: path.join(appRoot, '.manus/browser-observation.json'),
        problems: ['desktop.serverErrors: 404 / -- Not Found'],
        retryCommand: 'node collector collect-browser-qa app http://127.0.0.1:4183',
      }),
    });
    assert.equal(result.status, 'failed');
    assert.doesNotMatch(result.retryCommand, /collect-browser-qa/u);
    assert.doesNotMatch(result.retryCommand, /SKILL_ROOT/u);
    assert.match(result.retryCommand, /complete-release/u);
    assert.ok(result.retryCommand.startsWith(JSON.stringify(process.execPath)));
    assert.match(result.instruction, /Do not run collect-browser-qa directly/u);

    const compact = compactWorkflowCommandResult('complete-release', result);
    assert.deepEqual(compact.problems, ['desktop.serverErrors: 404 / -- Not Found']);
    assert.ok(compact.observationPath);
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});
