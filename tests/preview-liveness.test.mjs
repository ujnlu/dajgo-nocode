import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  previewLogPath,
  previewLogTail,
  previewProcessAlive,
  previewSpawnOptions,
} from '../packages/shared/scripts/preview-server.mjs';
import {
  browserQaCacheKey,
  previewConnectionLost,
  withPreviewNavigationRecovery,
} from '../packages/shared/scripts/browser-qa-collector.mjs';
import {
  completeReleaseLifecycle,
  compactWorkflowCommandResult,
  previewInfrastructureFailure,
  runBrowserQaLifecycle,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

// Preview liveness during browser QA (SOURCES.md): a dev server that exits
// mid-collection reported only `page.goto: net::ERR_CONNECTION_REFUSED`, with
// the server's own output discarded by `stdio: 'ignore'`, no viewport evidence,
// and a handoff telling the model to repair the listed problems.

const withTempApp = async body => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'dajgo-preview-liveness-'));
  try {
    return await body(appRoot);
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
};

test('a preview writes its output to a log the parent does not hold open', () => {
  assert.deepEqual(previewSpawnOptions({ cwd: '/app', env: {}, logFd: 7 }).stdio, [
    'ignore',
    7,
    7,
  ]);
  assert.equal(previewSpawnOptions({ cwd: '/app', env: {} }).stdio, 'ignore');
});

test('the preview log tail is bounded, decoded, and absent-safe', async () => {
  await withTempApp(async appRoot => {
    assert.deepEqual(await previewLogTail(appRoot), [], 'no log yet is not a failure');
    await mkdir(path.dirname(previewLogPath(appRoot)), { recursive: true });
    const lines = Array.from({ length: 40 }, (_, index) => `line ${index}`);
    await writeFile(
      previewLogPath(appRoot),
      `${lines.join('\n')}\n\u001B[31mError: boom\u001B[0m\n${'x'.repeat(900)}\n`,
    );
    assert.deepEqual(
      await previewLogTail(appRoot, { maxLines: 4, maxChars: 50 }),
      ['line 38', 'line 39', 'Error: boom', 'x'.repeat(50)],
      'the tail is the last lines, ANSI-stripped and character-bounded',
    );
  });
});

test('preview liveness distinguishes a running process from a dead pid', () => {
  assert.equal(previewProcessAlive(process.pid), true);
  assert.equal(previewProcessAlive(0), false);
  assert.equal(
    previewProcessAlive(4242, {
      killProcess: () => {
        throw Object.assign(new Error('no such process'), { code: 'ESRCH' });
      },
    }),
    false,
  );
});

test('only connection-level navigation failures count as a lost preview', () => {
  assert.equal(previewConnectionLost('page.goto: net::ERR_CONNECTION_REFUSED at http://x/'), true);
  assert.equal(previewConnectionLost('connect ECONNREFUSED 127.0.0.1:4191'), true);
  assert.equal(previewConnectionLost('TimeoutError: locator.click timed out'), false);
  assert.equal(previewConnectionLost(''), false);
});

test('a restart window is retried, a dead server is reported once with its code', async () => {
  let attempts = 0;
  const recovered = withPreviewNavigationRecovery(
    {
      goto: async () => {
        attempts += 1;
        if (attempts < 3) throw new Error('page.goto: net::ERR_CONNECTION_REFUSED at http://x/');
        return { status: () => 200 };
      },
    },
    { delayMs: 0, sleep: async () => {} },
  );
  assert.equal((await recovered.goto('http://127.0.0.1:4191/')).status(), 200);
  assert.equal(attempts, 3, 'a dev-server restart must not end the run');

  const dead = withPreviewNavigationRecovery(
    {
      goto: async () => {
        throw new Error('page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:4191/');
      },
    },
    { delayMs: 0, sleep: async () => {} },
  );
  await assert.rejects(dead.goto('http://127.0.0.1:4191/'), error => {
    assert.match(error.message, /^PREVIEW_CONNECTION_LOST: /u);
    assert.match(error.message, /preview\.log/u);
    assert.ok(error.message.length <= 320, 'the workflow truncates a collector cause at 320 chars');
    return true;
  });

  const product = withPreviewNavigationRecovery(
    {
      goto: async () => {
        throw new Error('TimeoutError: navigation timed out');
      },
    },
    { delayMs: 0, sleep: async () => {} },
  );
  await assert.rejects(product.goto('http://127.0.0.1:4191/'), /TimeoutError/u);
});

test('instrument failures are told apart from product findings', () => {
  assert.equal(
    previewInfrastructureFailure([
      'BROWSER_QA_COLLECTOR_FAILED: PREVIEW_CONNECTION_LOST: http://127.0.0.1:4191 stopped accepting connections',
    ]),
    true,
  );
  assert.equal(previewInfrastructureFailure(['BROWSER_RUNTIME_UNAVAILABLE: no Chromium']), true);
  assert.equal(previewInfrastructureFailure(['desktop.consoleErrors: TypeError x']), false);
  assert.equal(previewInfrastructureFailure(undefined), false);
});

test('a preview that dies mid-QA hands back its own cause, not a repair order', async () => {
  await withTempApp(async appRoot => {
    const result = await runBrowserQaLifecycle(appRoot, {
      startPreview: async () => ({ previewUrl: 'http://127.0.0.1:4191', pid: 4242 }),
      stopPreview: () => true,
      isPreviewAlive: () => false,
      readPreviewLog: async () => ['DEV_SERVER_UNHANDLED_REJECTION: TypeError: db is undefined'],
      collect: async () => ({
        status: 'failed',
        observationStatus: 'failed',
        problems: ['BROWSER_QA_COLLECTOR_FAILED: PREVIEW_CONNECTION_LOST: http://127.0.0.1:4191'],
      }),
    });
    assert.equal(result.previewFailure, true);
    assert.ok(result.problems.some(problem => problem.includes('preview process: exited')));
    assert.ok(
      result.problems.some(problem => problem.includes('DEV_SERVER_UNHANDLED_REJECTION')),
      'the crash the dev server printed is the actionable cause',
    );

    const released = await completeReleaseLifecycle(appRoot, {
      finalize: async () => ({ status: 'browser-qa-required' }),
      runBrowserQa: async () => result,
    });
    assert.match(released.retryCommand, /complete-release/u);
    assert.doesNotMatch(released.instruction, /Repair only the listed problems/u);
    assert.match(released.instruction, /the preview server, not the app under test/u);
    const compact = compactWorkflowCommandResult('complete-release', released);
    assert.ok(compact.problems.some(problem => problem.includes('DEV_SERVER_UNHANDLED_REJECTION')));
  });
});

test('a startup failure keeps its coded cause instead of crashing the lifecycle', async () => {
  await withTempApp(async appRoot => {
    const result = await runBrowserQaLifecycle(appRoot, {
      startPreview: async () => {
        throw new Error('PREVIEW_SERVER_EXITED: code 1, signal none Preview log tail: Error: EADDRINUSE');
      },
      stopPreview: () => true,
      readPreviewLog: async () => [],
      collect: async () => assert.fail('collection cannot run without a preview'),
    });
    assert.equal(result.status, 'failed');
    assert.equal(result.previewFailure, true);
    assert.ok(result.problems[0].includes('PREVIEW_SERVER_EXITED'));
    assert.match(result.instruction, /preview log lines above/u);

    await assert.rejects(
      runBrowserQaLifecycle(appRoot, {
        startPreview: async () => {
          throw new Error('some unrelated programming error');
        },
        stopPreview: () => true,
        collect: async () => ({ status: 'passed' }),
      }),
      /some unrelated programming error/u,
      'real bugs still crash loudly',
    );
  });
});

test('a cached instrument failure never replaces a fresh preview run', async () => {
  await withTempApp(async appRoot => {
    const plan = { operationMode: 'create', desktop: {}, mobile: {} };
    await writeFile(path.join(appRoot, 'browser-qa-plan.json'), JSON.stringify(plan));
    await mkdir(path.join(appRoot, '.manus'), { recursive: true });
    const cacheKey = await browserQaCacheKey({
      appRoot,
      targetUrl: 'http://127.0.0.1:4191',
      plan,
    });
    await writeFile(path.join(appRoot, '.manus/browser-qa-cache.json'), JSON.stringify(cacheKey));

    const runFor = async problems => {
      await writeFile(
        path.join(appRoot, '.manus/browser-observation.json'),
        JSON.stringify({ status: 'failed', problems }),
      );
      let collected = false;
      const result = await completeReleaseLifecycle(appRoot, {
        finalize: async () => ({ status: 'browser-qa-required' }),
        runBrowserQa: async () => {
          collected = true;
          return { status: 'failed', problems: ['desktop.consoleErrors: TypeError x'] };
        },
      });
      return { collected, result };
    };

    const product = await runFor(['desktop.consoleErrors: TypeError x']);
    assert.equal(product.collected, false, 'unchanged product evidence is still replayed');
    assert.match(product.result.instruction, /do not restart preview/u);

    const instrument = await runFor([
      'BROWSER_QA_COLLECTOR_FAILED: PREVIEW_CONNECTION_LOST: http://127.0.0.1:4191',
    ]);
    assert.equal(
      instrument.collected,
      true,
      'replaying a dead preview as evidence left the run with no way to reach a live one',
    );
  });
});
