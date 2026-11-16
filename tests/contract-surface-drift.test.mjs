import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  codedWorkflowGateFailure,
  completeReleaseLifecycle,
  contractSurfaceDrift,
  contractSurfaceDriftReport,
  recordContractSurfaceBaseline,
} from '../packages/shared/scripts/manus-app-workflow.mjs';

// complete-batch freezes the contract surface by hash while a batch is leased, and
// repair runs after the last batch — so nothing checked it during repair. A recorded
// run chased `audit:contract-mutations:domainProcedureCalls is not defined`, a defect
// no generated file could fix, into `app-contract.ts`: it widened restaurant-home's
// navigation roles, and the next release reported three role-navigation-mismatch
// failures the app had never had, on top of the diagnostic it was trying to clear.

const CONTRACT = 'client/src/runtime/app-contract.ts';
const SHELL = 'client/src/pages/Home.tsx';

const withApp = async (body, { protectedFiles = [CONTRACT, SHELL] } = {}) => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'dajgo-contract-surface-'));
  try {
    await mkdir(path.join(appRoot, 'client/src/runtime'), { recursive: true });
    await mkdir(path.join(appRoot, 'client/src/pages'), { recursive: true });
    await mkdir(path.join(appRoot, '.manus'), { recursive: true });
    await writeFile(path.join(appRoot, CONTRACT), 'export const appContractData = { roles: ["admin"] };\n');
    await writeFile(path.join(appRoot, SHELL), 'export default function Home() { return null; }\n');
    await writeFile(
      path.join(appRoot, '.manus/current-implementation-brief.json'),
      JSON.stringify({
        visualRefinementContract: { required: true, protectedFiles: protectedFiles.map(file => ({ path: file })) },
      }),
    );
    await recordContractSurfaceBaseline({ appRoot });
    return await body(appRoot);
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
};

test('an untouched contract surface reports nothing', async () => {
  await withApp(async appRoot => {
    assert.deepEqual(await contractSurfaceDrift({ appRoot }), []);
    assert.equal(contractSurfaceDriftReport(await contractSurfaceDrift({ appRoot })), null);
  });
});

test('a repair-phase edit is named, with the copy that restores it', async () => {
  await withApp(async appRoot => {
    await writeFile(path.join(appRoot, CONTRACT), 'export const appContractData = { roles: ["admin","visitor"] };\n');
    const drifted = await contractSurfaceDrift({ appRoot });

    assert.equal(drifted.length, 1);
    assert.equal(drifted[0].path, CONTRACT);
    // The recorded copy is the pre-edit content, so restoring is a copy back.
    const baseline = await readFile(path.join(appRoot, drifted[0].baselinePath), 'utf8');
    assert.match(baseline, /roles: \["admin"\]/u);

    const report = contractSurfaceDriftReport(drifted);
    assert.match(report, /^CONTRACT_SURFACE_EDITED:/u);
    assert.match(report, new RegExp(drifted[0].baselinePath.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'));
    assert.match(report, /compiled from the contract/u, 'the model must learn why the file is not repairable');
  });
});

// A path the last batch was leased to write stays the model's to own.
test('a file the batch owned is not frozen behind it', async () => {
  await withApp(async appRoot => {
    await writeFile(path.join(appRoot, SHELL), 'export default function Home() { return <main />; }\n');

    assert.deepEqual(await contractSurfaceDrift({ appRoot }), []);
  }, { protectedFiles: [CONTRACT] });
});

test('the release refuses before it measures anything', async () => {
  await withApp(async appRoot => {
    await writeFile(path.join(appRoot, CONTRACT), 'export const appContractData = { roles: [] };\n');
    const ran = [];
    const operations = {
      finalize: async () => { ran.push('finalize'); return { status: 'browser-qa-required' }; },
      runBrowserQa: async () => { ran.push('browser-qa'); return { status: 'passed' }; },
    };

    await assert.rejects(
      () => completeReleaseLifecycle(appRoot, operations),
      /CONTRACT_SURFACE_EDITED/u,
    );
    assert.deepEqual(ran, [], 'build and browser QA must not run against an edited contract');
  });
});

// The CLI turns a coded throw into structured JSON; without the code it would reach
// the model as a stack trace.
test('the refusal reaches the model as a coded gate failure', () => {
  const failure = codedWorkflowGateFailure(
    'complete-release',
    new Error(contractSurfaceDriftReport([{ path: CONTRACT, reason: 'edited', baselinePath: '.manus/contract-surface/x' }])),
  );

  assert.equal(failure.code, 'CONTRACT_SURFACE_EDITED');
  assert.equal(failure.status, 'failed');
  assert.match(failure.errors[0], /restore it from/u);
});

test('an app with no recorded baseline is unaffected', async () => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'dajgo-contract-surface-none-'));
  try {
    assert.deepEqual(await contractSurfaceDrift({ appRoot }), []);
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});

// Finalize owns these files. If a compile stage ever rewrites one, adopting its
// output is correct; reporting it would hard-block a run over the compiler's own work.
test('what finalize writes is adopted, not reported', async () => {
  await withApp(async appRoot => {
    const operations = {
      finalize: async root => {
        await writeFile(
          path.join(root, CONTRACT),
          'export const appContractData = { roles: ["admin"], compiled: true };\n',
        );
        return { status: 'browser-qa-required' };
      },
      runBrowserQa: async () => ({ status: 'failed', problems: ['x'], observationPath: 'p' }),
    };

    const result = await completeReleaseLifecycle(appRoot, operations);

    assert.equal(result.status, 'failed');
    assert.deepEqual(await contractSurfaceDrift({ appRoot }), [], 'the compiler wrote it, so it is the new baseline');
  });
});

// An authored plan compiles no runtime module, so protectedFiles is legitimately
// empty. Falling back to the default list froze the model's own shell, and the
// interaction gate's `Inert button in client/src/pages/Home.tsx` then had no file the
// repair phase was allowed to edit: complete-release alternated between
// CONTRACT_SURFACE_EDITED and INTERACTION_FAILED with no legal move.
const withAuthoredApp = async body => {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'dajgo-authored-shell-'));
  try {
    await mkdir(path.join(appRoot, 'client/src/pages'), { recursive: true });
    await mkdir(path.join(appRoot, 'industry'), { recursive: true });
    await mkdir(path.join(appRoot, '.manus'), { recursive: true });
    await writeFile(path.join(appRoot, SHELL), 'export default function Home() { return <button type="button" aria-label="打开导航" />; }\n');
    await writeFile(
      path.join(appRoot, 'industry/page-family-plan.json'),
      JSON.stringify({ authoring: 'ai-authored' }),
    );
    await writeFile(
      path.join(appRoot, '.manus/current-implementation-brief.json'),
      JSON.stringify({
        executionContract: { allowedWrites: [SHELL, 'client/src/pages/families/marketing.tsx'] },
        // No compiled runtime module exists beside the authored shell.
        visualRefinementContract: { required: true, protectedFiles: [] },
      }),
    );
    return await body(appRoot);
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
};

test('an empty protected list freezes nothing, rather than the defaults', async () => {
  await withAuthoredApp(async appRoot => {
    const recorded = await recordContractSurfaceBaseline({ appRoot });

    assert.deepEqual(recorded.files, [], 'the shell the batch wrote is not compiled contract output');
  });
});

test('the repair phase may fix the shell the model authored', async () => {
  await withAuthoredApp(async appRoot => {
    await recordContractSurfaceBaseline({ appRoot });
    await writeFile(path.join(appRoot, SHELL), 'export default function Home() { return <button type="button" aria-label="打开导航" onClick={() => setNavOpen(open => !open)} />; }\n');

    assert.deepEqual(await contractSurfaceDrift({ appRoot }), []);
  });
});

// The gate runs before anything re-records, so a manifest written by an earlier build
// would keep refusing the edit forever.
test('a baseline recorded against a model-owned file stops naming it', async () => {
  await withAuthoredApp(async appRoot => {
    await writeFile(
      path.join(appRoot, '.manus/contract-surface.json'),
      JSON.stringify({
        schemaVersion: 1,
        files: [{ path: SHELL, sha256: 'stale', baselinePath: '.manus/contract-surface/client__src__pages__Home.tsx' }],
      }),
    );

    assert.deepEqual(await contractSurfaceDrift({ appRoot }), []);
  });
});
