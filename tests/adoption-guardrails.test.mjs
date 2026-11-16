import assert from 'node:assert/strict';
import test from 'node:test';
import { withoutNegatedPlaceholderCopy } from '../packages/shared/scripts/placeholder-copy.mjs';
import {
  browserObservationProblems,
  viewportDeferred,
} from '../packages/shared/scripts/browser-qa-evidence.mjs';
import { browserQaProblems } from '../packages/shared/scripts/manus-app-workflow.mjs';

// Regression guardrails for the dajgo-app-builder archive adoptions
// (SOURCES.md): negated placeholder copy, reasoned viewport deferral, and
// numeric-score demotion.

test('negated empty-state copy is not positive placeholder evidence', () => {
  const truthfulEmptyState = withoutNegatedPlaceholderCopy(
    '<p>系统不会生成示例记录，请上传首份合同后开始。</p>',
  );
  assert.doesNotMatch(truthfulEmptyState, /示例记录/u);

  const english = withoutNegatedPlaceholderCopy(
    '<p>No sample records are generated for private entities.</p>',
  );
  assert.doesNotMatch(english, /sample\s+records/iu);
});

test('literal sample records keep failing by design', () => {
  const literal = withoutNegatedPlaceholderCopy('<td>示例记录 A</td><td>sample record B1</td>');
  assert.match(literal, /示例记录/u);
  assert.match(literal, /sample record B1/u);
});

test('viewport deferral requires user-deferred plus a concrete reason', () => {
  const reason = '桌面运营工作台，用户未要求移动端交付';
  assert.equal(
    viewportDeferred({ mobile: { scopeStatus: 'user-deferred', scopeReason: reason } }, 'mobile'),
    true,
  );
  assert.equal(
    viewportDeferred({ mobile: { scopeStatus: 'user-deferred', scopeReason: ' ' } }, 'mobile'),
    false,
  );
  assert.equal(
    viewportDeferred({ desktop: { scopeStatus: 'user-deferred', scopeReason: reason } }, 'desktop'),
    false,
  );
});

test('a reasoned mobile deferral passes observation checks; malformed stays blocking', () => {
  const passingViewport = {
    completed: true,
    hiddenCriticalControls: [],
    visibleInertControls: [],
    searchBindingFailures: [],
    duplicateSemanticSections: [],
    chartFailures: [],
    controlLayoutFailures: [],
    disclosureFailures: [],
    formProjectionFailures: [],
    primaryTaskFlows: [
      {
        id: 'core-flow',
        status: 'passed',
        steps: ['open the workspace', 'submit the create form'],
        terminalKind: 'state',
        terminalResult: 'the created record renders inside the authoritative list',
        businessActionLabel: '新建记录',
      },
    ],
    verifiedBusinessActionLabels: ['新建记录'],
  };
  const deferred = browserObservationProblems({
    schemaVersion: 2,
    operationMode: 'create',
    desktop: passingViewport,
    mobile: { scopeStatus: 'user-deferred', scopeReason: '桌面运营工作台，用户未要求移动端交付' },
  });
  assert.equal(deferred.filter(problem => problem.startsWith('mobile')).length, 0);

  const malformed = browserObservationProblems({
    schemaVersion: 2,
    operationMode: 'create',
    desktop: passingViewport,
    mobile: { scopeStatus: 'user-deferred' },
  });
  assert.ok(malformed.some(problem => /mobile deferral requires/u.test(problem)));
});

test('release aggregator honors the same deferral predicate', () => {
  const receipt = {
    schemaVersion: 2,
    status: 'passed',
    score: 88,
    failures: [],
    qualityGates: {},
    desktop: {
      completed: true,
      consoleErrors: [],
      horizontalOverflow: false,
      verifiedNavigationViewIds: [],
      verifiedRoutePathsByView: {},
      verifiedBusinessActionLabels: [],
    },
    mobile: { scopeStatus: 'user-deferred', scopeReason: '桌面运营工作台，用户未要求移动端交付' },
    featureStatuses: [{ id: 'core', label: '核心流程', status: 'demo-ready', evidence: ['the create flow persists a record and reappears after reload'] }],
  };
  const problems = browserQaProblems(receipt, {});
  assert.ok(!problems.some(problem => problem.includes('mobile browser QA is incomplete')));
  assert.ok(!problems.some(problem => problem.includes('mobile browser QA has console errors')));
});

test('numeric score is a diagnostic, not an independent release gate', () => {
  const base = {
    schemaVersion: 2,
    status: 'passed',
    failures: [],
    qualityGates: {},
    desktop: { completed: true, consoleErrors: [], horizontalOverflow: false },
    mobile: { scopeStatus: 'user-deferred', scopeReason: '桌面运营工作台，用户未要求移动端交付' },
    featureStatuses: [{ id: 'core', label: '核心流程', status: 'demo-ready', evidence: ['the create flow persists a record and reappears after reload'] }],
  };
  const lowScore = browserQaProblems({ ...base, score: 40 }, {});
  assert.ok(!lowScore.some(problem => /at least 90/u.test(problem)));

  const missingScore = browserQaProblems({ ...base }, {});
  assert.ok(missingScore.some(problem => /score diagnostic is missing/u.test(problem)));
});

// Recorded run: the pending message opened with the JSON shape, so the repair
// hand-wrote a `reuse` decision for a component nothing rendered — which the evidence
// check then rejected. Pending has exactly one common cause; say it first.
test('a pending decision names its cause before its JSON shape', async () => {
  const { mkdtemp, mkdir, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const nodePath = await import('node:path');
  const { verifyComponentAdoption } = await import(
    '../packages/shared/scripts/component-adoption.mjs'
  );

  const root = await mkdtemp(nodePath.join(tmpdir(), 'dajgo-adoption-'));
  await mkdir(nodePath.join(root, 'client/src'), { recursive: true });
  await writeFile(nodePath.join(root, 'client/src/App.tsx'), 'export default function App() { return null; }\n');

  await assert.rejects(
    () =>
      verifyComponentAdoption(root, {
        schemaVersion: 1,
        decisions: [{ name: 'EntityDetail', status: 'pending' }],
      }),
    error => {
      const [first] = error.message.split('\n').filter(line => line.includes('EntityDetail'));
      assert.match(first, /because no product source imports and renders it/u);
      assert.ok(
        first.indexOf('Render EntityDetail') < first.indexOf('"status":"replace"'),
        'the cause and the automatic path come before the JSON shape',
      );
      assert.match(first, /industry\/component-adoption\.json/u);
      return true;
    },
  );
});
