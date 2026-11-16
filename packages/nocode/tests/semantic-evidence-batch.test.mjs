import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { scratchDir } from './paths.mjs';
import path from 'node:path';
import * as evidence from '../scripts/lib/semantic-proof.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

async function fixture(t) {
  const root = await scratchDir('nocode-evidence-batch-');
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'industry'));
  await mkdir(path.join(root, 'tests'));
  await writeFile(path.join(root, 'industry/requirement-coverage.json'), JSON.stringify({
    requirements: ['a', 'b'].map(id => ({ id, source: 'user', text: 'required outcome' })),
  }));
  await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({ app: { entities: [] } }));
  await writeFile(path.join(root, 'tests/outcome.test.mjs'), 'import test from "node:test"; test("outcome", () => {});');
  return root;
}
const rows = () => ['a', 'b'].map(requirementId => ({ requirementId,
  testFile: 'tests/outcome.test.mjs', receipts: ['success-persisted'] }));

test('a manifest executes a shared test once and binds each requirement separately', async t => {
  const root = await fixture(t);
  let calls = 0;
  assert.equal(typeof evidence.recordSemanticEvidenceBatch, 'function');
  const result = await evidence.recordSemanticEvidenceBatch(root, rows(), { runTest: async () => { calls++; } });
  assert.equal(calls, 1);
  assert.equal(result.testsRun, 1);
  assert.equal(result.recorded.length, 2);
  const saved = JSON.parse(await readFile(path.join(root, '.manus/semantic-evidence.json')));
  assert.deepEqual(Object.keys(saved.runtime), ['a', 'b']);
  assert.equal(saved.tests.a.digest, saved.tests.b.digest);
});

test('invalid manifest rows are rejected before any executable is run', async t => {
  const root = await fixture(t);
  let calls = 0;
  await assert.rejects(evidence.recordSemanticEvidenceBatch(root, [...rows(), {
    requirementId: 'unknown', testFile: 'tests/outcome.test.mjs', receipts: ['success-persisted'],
  }], { runTest: async () => { calls++; } }), /unknown user requirement/);
  assert.equal(calls, 0);
});

test('a failed batch publishes no partial receipts', async t => {
  const root = await fixture(t);
  await writeFile(path.join(root, 'tests/other.test.mjs'), 'throw new Error("failed")');
  let calls = 0;
  const manifest = rows(); manifest[1].testFile = 'tests/other.test.mjs';
  await assert.rejects(evidence.recordSemanticEvidenceBatch(root, manifest, { runTest: async () => {
    if (++calls === 2) throw new Error('failed test');
  } }), /failed test/);
  assert.equal(calls, 2);
  await assert.rejects(readFile(path.join(root, '.manus/semantic-evidence.json')), { code: 'ENOENT' });
});

test('evidence cannot bind a test or contract edited while its executable was running', async t => {
  const root = await fixture(t);
  await assert.rejects(evidence.recordSemanticEvidenceBatch(root, rows(), { runTest: async absolute => {
    await writeFile(absolute, '// changed during test');
  } }), /changed while/);
  await assert.rejects(evidence.recordSemanticEvidenceBatch(root, rows(), { runTest: async () => {
    await writeFile(path.join(root, 'industry/final-app-definition.json'), '{"app":{"entities":[{"name":"Changed"}]}}');
  } }), /changed while/);
});

test('default batch runner executes a real failing Node test and records nothing', async t => {
  const root = await fixture(t);
  await writeFile(path.join(root, 'tests/outcome.test.mjs'), 'import test from "node:test"; test("refusal", () => { throw new Error("real failure"); });');
  await assert.rejects(evidence.recordSemanticEvidenceBatch(root, rows()), /Command failed/);
  await assert.rejects(readFile(path.join(root, '.manus/semantic-evidence.json')), { code: 'ENOENT' });
});

test('a suite with only skipped tests cannot produce runtime receipts', async t => {
  const root = await fixture(t);
  await writeFile(path.join(root, 'tests/outcome.test.mjs'), 'import test from "node:test"; test.skip("unverified", () => {});');
  await assert.rejects(evidence.recordSemanticEvidenceBatch(root, rows()), /no passing tests/);
});

test('CLI manifest runs a shared executable once and emits one report', async t => {
  const root = await fixture(t);
  await writeFile(path.join(root, 'tests/outcome.test.mjs'),
    'import test from "node:test"; import {appendFileSync} from "node:fs"; test("verified", () => appendFileSync("executions.txt", "run\\n"));');
  const manifest = path.join(root, 'manifest.json');
  await writeFile(manifest, JSON.stringify(rows()));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'NODE_TEST_CONTEXT'));
  const { stdout } = await promisify(execFile)(process.execPath, [
    fileURLToPath(new URL('../nocode.mjs', import.meta.url)), 'evidence', root, '--manifest', manifest,
  ], { env });
  assert.equal(JSON.parse(stdout).recorded.testsRun, 1);
  assert.equal(await readFile(path.join(root, 'executions.txt'), 'utf8'), 'run\n');
});

test('a failing rerun revokes old receipts, including other bindings of its shared test', async t => {
  const root = await fixture(t);
  await evidence.recordSemanticEvidenceBatch(root, rows(), { runTest: async () => {} });
  await assert.rejects(evidence.recordSemanticEvidenceBatch(root, [rows()[0]], {
    runTest: async () => { throw new Error('backend regression'); },
  }), /backend regression/);
  const stored = JSON.parse(await readFile(path.join(root, '.manus/semantic-evidence.json')));
  assert.deepEqual(stored.runtime, {});
  assert.deepEqual(stored.tests, {});
});

test('successful single-row reruns retain other valid bindings of unchanged tests', async t => {
  const root = await fixture(t);
  for (const row of rows()) await evidence.recordSemanticEvidence(root, row, { runTest: async () => {} });
  const stored = JSON.parse(await readFile(path.join(root, '.manus/semantic-evidence.json')));
  assert.deepEqual(Object.keys(stored.runtime), ['a', 'b']);
});

// The generated app chooses its runner; evidence has to execute the suite the author
// actually wrote. A hard-coded `node --test` made one delivered run write every assertion
// twice -- once in vitest, which passed locally, once in node:test, to publish receipts.
// Captured from vitest 2.1.9 rather than invented: the reporter nests and indents, and a
// parent `ok` carries no `# SKIP` even when every child under it does.
const VITEST_TAP = [
  'TAP version 13',
  '1..1',
  'ok 1 - probe.test.ts # time=25.46ms {',
  '    1..1',
  '    ok 1 - acceptance # time=20.07ms {',
  '        1..2',
  '        ok 1 - persists the write # time=18.72ms',
  '        ok 2 - is not run # SKIP',
  '    }',
  '}',
].join('\n');
const VITEST_TAP_ALL_SKIPPED = VITEST_TAP.replace(
  'ok 1 - persists the write # time=18.72ms', 'ok 1 - persists the write # SKIP');

async function vitestApp(t, tap) {
  const root = await fixture(t);
  await writeFile(path.join(root, 'package.json'), JSON.stringify({
    name: 'generated-app', type: 'module', scripts: { test: 'vitest run' },
    devDependencies: { vitest: '^2.1.4' },
  }));
  if (tap !== null) {
    await mkdir(path.join(root, 'node_modules/vitest'), { recursive: true });
    await writeFile(path.join(root, 'node_modules/vitest/vitest.mjs'),
      `console.log(${JSON.stringify(tap)});\n`);
  }
  return root;
}

test('a vitest app has its suite run by vitest, and nested TAP with no summary proves a pass', async t => {
  const root = await vitestApp(t, VITEST_TAP);
  const result = await evidence.recordSemanticEvidenceBatch(root, rows());
  assert.equal(result.testsRun, 1);
  assert.equal(result.recorded.length, 2);
});

// The parent rows -- `ok 1 - probe.test.ts {`, `ok 1 - acceptance {` -- stay green while
// every leaf under them is skipped. Counting those would publish receipts for a suite that
// asserted nothing, which is the one thing this check exists to refuse.
test('a vitest suite whose leaves all skip publishes no receipts', async t => {
  const root = await vitestApp(t, VITEST_TAP_ALL_SKIPPED);
  await assert.rejects(evidence.recordSemanticEvidenceBatch(root, rows()), /no passing tests/);
});

test('a declared-but-uninstalled vitest is named instead of failing as a bare command error', async t => {
  const root = await vitestApp(t, null);
  await assert.rejects(evidence.recordSemanticEvidenceBatch(root, rows()),
    /declares vitest and none is installed/);
});

// 回执词表是封闭的七个值，而拒绝它的那句话一个都不说。
//
// 实测：一份 38 阶段流程的最后一条命令答 `NOCODE_SEMANTIC_EVIDENCE_FAILED — semantic
// evidence has no recognized runtime receipt`，既不说被拒的是哪个词，也不说哪七个词会被
// 收。词表在 `semantic-proof.mjs` 的一个模块级常量里，`references/` 一个字都没写过。
//
// 另一半更糟，因为它不出声：认识一个就放行，其余静默丢掉。而每一族要的是一个**集合** ——
// invariant 要 counterexample-refused 加 success-persisted，transaction 要 atomic —— 丢掉
// 的那个会在后面变成一条 `needs-ai`，落在一条测试真跑过、真通过、也真绑上了的需求上。
test('an unrecognized receipt is refused by name, beside the vocabulary that would be taken', async t => {
  const root = await fixture(t);
  let calls = 0;
  const runTest = async () => { calls++; };

  await assert.rejects(evidence.recordSemanticEvidenceBatch(root, [{
    requirementId: 'a', testFile: 'tests/outcome.test.mjs', receipts: ['notified'],
  }], { runTest }), error => {
    assert.match(error.message, /"notified"/u, 'the rejected value is named');
    assert.match(error.message, /counterexample-refused/u, 'so is the vocabulary that would be taken');
    assert.match(error.message, /\ba\b/u, 'and the requirement it was filed against');
    return true;
  });

  // 混在认识的词旁边也一样被拒 —— 这正是旧行为静默丢掉的那一形状。
  await assert.rejects(evidence.recordSemanticEvidenceBatch(root, [{
    requirementId: 'a', testFile: 'tests/outcome.test.mjs', receipts: ['success-persisted', 'notified'],
  }], { runTest }), /"notified"/u);

  assert.equal(calls, 0, 'a manifest row is judged before any executable runs');

  // 七个值本身照旧收。
  const ok = await evidence.recordSemanticEvidenceBatch(root, [{
    requirementId: 'a',
    testFile: 'tests/outcome.test.mjs',
    receipts: ['counterexample-refused', 'success-persisted', 'atomic', 'allowed', 'denied', 'masked', 'projected'],
  }], { runTest });
  assert.equal(ok.recorded[0].receipts.length, 7);
});
