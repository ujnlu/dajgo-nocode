import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { forgeFile, scratchDir } from './paths.mjs';
const stages = await import(pathToFileURL(await forgeFile('scripts/stages.mjs')).href);
const { runStage, staticVerifyKey } = stages;
const { recordStatic, reusableStatic } = await import(pathToFileURL(await forgeFile('scripts/gate-baseline.mjs')).href);
import { scoreBusiness } from '../scripts/lib/business-score.mjs';
import { recordRunReport, readRunReport } from '../scripts/lib/run-report.mjs';
import * as verification from '../scripts/verify.mjs';
const { STATIC_GATES } = await import(pathToFileURL(await forgeFile('scripts/lib/machine-evidence.mjs')).href);
import { draftDeliveryDecision } from '../scripts/delivery-decision.mjs';

// Explicit synthetic observations of the complete producer manifest, not a partial
// cache standing in for production execution. No real application grade is asserted.
function complete(rows) {
  return STATIC_GATES.map(gate => rows.find(row => row.gate === gate)
    ?? { gate, status: 'pass', observationSource: 'synthetic unit fixture' });
}

async function fixture(rows) {
  rows = complete(rows);
  const root = await scratchDir('machine-evidence-');
  await mkdir(path.join(root, 'client/src'), { recursive: true });
  await writeFile(path.join(root, 'client/src/contract.ts'), 'export const contract = {};');
  const key = await stages.machineStaticVerifyKey(root);
  await recordStatic(root, key, rows, 'machine-static-v1');
  await recordStatic(root, await staticVerifyKey(root), rows);
  return { root, key };
}
const observe = (root, machine = true) => runStage('verify', root, {
  flag: name => name === 'static' || (machine && name === 'machine'),
});

test('nocode performs its own observation over an explicitly sourced complete forge fixture', async () => {
  const { root } = await fixture([{ gate: 'fixtures', status: 'warn', notes: [{ what: 'column no record fills' }] }]);
  const first = await verification.verify(root);
  assert.equal(await verification.verifyEvidenceIsCurrent(root, first), true, JSON.stringify(first));
  await recordRunReport(root, 'verify', first);
  assert.equal(await verification.verifyEvidenceIsCurrent(root, (await readRunReport(root, 'verify')).verdict), true);
  const repeat = await verification.verify(root);
  assert.equal(await verification.verifyEvidenceIsCurrent(root, repeat), true);
  assert.deepEqual(scoreBusiness(repeat), scoreBusiness(first));
});

for (const rows of [
  [{ gate: 'fixtures', status: 'warn', notes: Array.from({ length: 4 }, () => ({ what: 'column no record fills' })) }],
  [{ gate: 'inert', status: 'warn', detail: 'control mismatch' }],
  [{ gate: 'typecheck', status: 'fail', detail: 'compile error' }, { gate: 'build', status: 'blocked', detail: 'cannot build' }],
]) {
  test(`full ${rows[0].gate} observations survive repeated verify and report reuse`, async () => {
    const { root, key } = await fixture(rows);
    const first = await observe(root);
    const again = await observe(root);
    assert.deepEqual(again.results, complete(rows));
    assert.deepEqual(first.results, complete(rows));
    assert.equal(again.machineEvidence?.staticKey, key);
    assert.deepEqual(scoreBusiness(again), scoreBusiness(first));
    assert.deepEqual(scoreBusiness(again), scoreBusiness({ results: rows }));
    await recordRunReport(root, 'verify', again);
    const saved = await readRunReport(root, 'verify');
    assert.deepEqual(scoreBusiness(saved.verdict), scoreBusiness(first));
    assert.equal(await verification.verifyEvidenceIsCurrent(root, saved.verdict, { forgeOnly: true }), true);
    assert.equal(await verification.verifyEvidenceIsCurrent(root, saved.verdict), false, 'forge alone cannot prove nocode observation');
  });
}

test('changed gates clear old warnings and current evidence cannot be borrowed for another tree', async () => {
  const { root } = await fixture([{ gate: 'inert', status: 'warn', detail: 'bad control' }]);
  const before = await observe(root);
  await writeFile(path.join(root, 'client/src/contract.ts'), 'export const contract = { changed: true };');
  assert.equal(await verification.verifyEvidenceIsCurrent(root, before), false);
  const rows = complete([{ gate: 'inert', status: 'pass', detail: 'all controls agree' }]);
  await recordStatic(root, await stages.machineStaticVerifyKey(root), rows, 'machine-static-v1');
  const after = await observe(root);
  assert.deepEqual(after.results, rows);
  assert.equal(scoreBusiness(after).findings.length, 0);
  assert.deepEqual(scoreBusiness(await observe(root)), scoreBusiness(after));
});

test('compact, legacy and incomplete observations require refresh; human output can stay compact', async () => {
  const { root } = await fixture([{ gate: 'fixtures', status: 'warn', notes: [{ what: 'column no record fills' }] }]);
  await observe(root, false);
  const compact = await observe(root, false);
  assert.ok(compact.unchangedSinceLastRun);
  assert.equal(await verification.verifyEvidenceIsCurrent(root, compact), false);
  const full = await observe(root);
  assert.equal(await verification.verifyEvidenceIsCurrent(root, { ...full, machineEvidence: undefined }), false);
  assert.equal(await verification.verifyEvidenceIsCurrent(root, { ...full, results: [] }), false);
  assert.equal(await verification.verifyEvidenceIsCurrent(root, { ...full, results: [{ gate: 'fixtures', status: 'warn', unchanged: true }] }), false);
});

test('business judge refuses to score when refreshed producer still supplies compact evidence', async () => {
  const { root } = await fixture([{ gate: 'fixtures', status: 'warn' }]);
  // The current CLI validates the delivery request before it reaches the judge.
  // Supply a valid synthetic server request; do not bypass that independent gate.
  const request = 'Persist warehouse records in the server database.';
  const decision = draftDeliveryDecision(request);
  decision.mode = 'server';
  decision.evidence[0].mode = 'server';
  decision.evidence[0].purpose = 'business-authority';
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), request);
  await writeFile(path.join(root, 'forge/delivery-decision.json'), JSON.stringify(decision));
  const fakeForge = await scratchDir('compact-producer-');
  await writeFile(path.join(fakeForge, 'forge.mjs'),
    `process.stdout.write(JSON.stringify({ status: 'static-ok', results: [], unchangedSinceLastRun: 'warn:fixtures' }));`);
  const child = spawnSync(process.execPath, [fileURLToPath(new URL('../nocode.mjs', import.meta.url)),
    'judge', root, '--business', '--fresh'], {
    encoding: 'utf8', env: { ...process.env, DAJGO_FORGE_ROOT: fakeForge },
  });
  assert.equal(child.status, 1, child.stderr);
  const output = JSON.parse(child.stdout);
  assert.equal(output.verdict, 'unscored', JSON.stringify(output));
  assert.equal(output.score, null);
  assert.equal((await readRunReport(root, 'judge-business')).verdict.score, null);
});

test('machine cache is versioned and rejects legacy and other-checker observations', async () => {
  const { root } = await fixture([{ gate: 'fixtures', status: 'warn' }]);
  const legacyKey = await staticVerifyKey(root);
  const first = await stages.machineStaticVerifyKey(root, { checker: 'checker-A' });
  const second = await stages.machineStaticVerifyKey(root, { checker: 'checker-B' });
  assert.notEqual(first, legacyKey);
  assert.notEqual(first, second);
  assert.equal(await reusableStatic(root, first, 'machine-static-v1'), null);
  await recordStatic(root, first, [{ gate: 'fixtures', status: 'warn' }], 'machine-static-v1');
  assert.equal(await reusableStatic(root, second, 'machine-static-v1'), null);
  assert.equal(await stages.machineStaticVerifyKey(root, { checker: null }), null);
});
