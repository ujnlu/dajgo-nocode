import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile, symlink, unlink } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { forgeFile, scratchDir } from './paths.mjs';
const stages = await import(pathToFileURL(await forgeFile('scripts/stages.mjs')).href);
import { verifyEvidenceIsCurrent } from '../scripts/verify.mjs';
const { recordStatic, reusableStatic } = await import(pathToFileURL(await forgeFile('scripts/gate-baseline.mjs')).href);
const { STATIC_GATES, sealRows } = await import(pathToFileURL(await forgeFile('scripts/lib/machine-evidence.mjs')).href);
import { OWN_GATES, nocodeObservationKey, sealObservation } from '../scripts/lib/observation-evidence.mjs';

const syntheticRows = () => STATIC_GATES.map(gate => ({ gate, status: 'pass', observationSource: 'explicit synthetic unit observation' }));

for (const mutation of ['create', 'change', 'remove']) {
  test(`contract baseline ${mutation} invalidates both cached gates and sealed observations`, async () => {
    const root = await scratchDir('contract-baseline-identity-');
    const { BASELINE, recordBaseline, contractGate } = await import(pathToFileURL(await forgeFile('scripts/contract-integrity.mjs')).href);
    await mkdir(path.join(root, 'industry'));
    await mkdir(path.join(root, '.manus'));
    await writeFile(path.join(root, 'industry/final-app-definition.json'), JSON.stringify({app: {entities: []}}));
    if (mutation !== 'create') await recordBaseline(root);
    const beforeGate = await contractGate(root);
    const sourceResults = syntheticRows().map(row => row.gate === 'contract' ? beforeGate : row);
    const staticKey = await stages.machineStaticVerifyKey(root);
    const inputKey = await nocodeObservationKey(root);
    await recordStatic(root, staticKey, sourceResults, 'machine-static-v1');
    const verdict = {
      results: [...sourceResults, ...OWN_GATES.map(gate => ({gate, status: 'pass', observationSource: 'synthetic unit observation'}))],
      capabilities: {status: 'pass', detail: 'synthetic unit observation'},
      machineEvidence: {version: 2, staticKey, observation: sealRows(sourceResults, STATIC_GATES), sourceResults},
    };
    verdict.observationEvidence = await sealObservation(root, verdict, inputKey);
    assert.equal(await verifyEvidenceIsCurrent(root, verdict), true);
    if (mutation === 'create') await recordBaseline(root);
    else if (mutation === 'remove') await unlink(path.join(root, BASELINE));
    else await writeFile(path.join(root, BASELINE), JSON.stringify({schemaVersion: 1, digest: 'changed', truth: {entities: [{name: 'MissingEntity', fields: []}]}}));
    assert.notEqual((await contractGate(root)).status, beforeGate.status, 'the real gate observes changed truth');
    const currentKey = await stages.machineStaticVerifyKey(root);
    assert.notEqual(currentKey, staticKey, 'changed gate input must change the machine key');
    assert.notEqual(await nocodeObservationKey(root), inputKey);
    assert.equal(await reusableStatic(root, currentKey, 'machine-static-v1'), null);
    assert.equal(await verifyEvidenceIsCurrent(root, verdict), false);
  });
}

test('machine app identity refuses failed reads instead of hashing them as empty', async () => {
  const root = await scratchDir('input-read-error-');
  await symlink(path.join(root, 'missing'), path.join(root, 'client'));
  assert.equal(await stages.machineStaticVerifyKey(root), null);
});

test('a current input key cannot authenticate a one-row observation or cache', async () => {
  const root = await scratchDir('evidence-integrity-');
  const key = await stages.machineStaticVerifyKey(root);
  const results = [{ gate: 'typecheck', status: 'pass' }];
  assert.equal(await verifyEvidenceIsCurrent(root, { machineEvidence: { version: 1, staticKey: key }, results }), false);
  await recordStatic(root, key, results, 'machine-static-v1');
  assert.equal(await reusableStatic(root, key, 'machine-static-v1'), null);
});

test('actual checker content identity includes newly added files and fails closed on unreadable trees', async () => {
  assert.equal(typeof stages.machineChecker, 'function');
  const root = await scratchDir('checker-content-');
  await writeFile(path.join(root, 'untracked.mjs'), 'export const value = 1');
  const first = await stages.machineChecker({ roots: [root] });
  await writeFile(path.join(root, 'untracked.mjs'), 'export const value = 2');
  assert.notEqual(await stages.machineChecker({ roots: [root] }), first);
  assert.equal(await stages.machineChecker({ roots: [path.join(root, 'missing')] }), null);
  await symlink(path.join(root, 'missing'), path.join(root, 'broken-link'));
  assert.equal(await stages.machineChecker({ roots: [root] }), null);
});

test('production identity follows the selected external shared asset contents, not a recorded build', async () => {
  const root = await scratchDir('selected-assets-');
  await mkdir(path.join(root, 'indexes'));
  const helper = path.join(root, 'untracked-checker.mjs');
  await writeFile(helper, 'export const value = 1;');
  const moduleUrl = pathToFileURL(await forgeFile('scripts/stages.mjs')).href;
  function current() {
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', `import { machineChecker } from ${JSON.stringify(moduleUrl)}; console.log(await machineChecker());`], { encoding: 'utf8', env: { ...process.env, DAJGO_ASSETS_ROOT: root } });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  }
  const first = current();
  assert.match(first, /^[a-f0-9]{64}$/u);
  await writeFile(helper, 'export const value = 2;');
  assert.notEqual(current(), first);
  await symlink(path.join(root, 'missing'), path.join(root, 'broken'));
  assert.equal(current(), 'null');
});

test('stored gate manifest and content digest reject deletion, duplication, status/detail mutation', async () => {
  const root = await scratchDir('cache-integrity-');
  const rows = syntheticRows();
  for (const mutate of [r => r.slice(1), r => [...r.slice(1), r[1]], r => r.map((v, i) => i ? v : { ...v, status: 'invented' }), r => r.map((v, i) => i ? v : { ...v, detail: 'changed' })]) {
    await recordStatic(root, 'unit-key', rows, 'machine-static-v1');
    const file = path.join(root, '.manus/gate-baseline.json');
    const cache = JSON.parse(await readFile(file, 'utf8'));
    cache['machine-static-v1'].results = mutate(rows);
    await writeFile(file, JSON.stringify(cache));
    assert.equal(await reusableStatic(root, 'unit-key', 'machine-static-v1'), null);
  }
});

test('full nocode observation rejects missing own gates/capabilities and stale requirement input', async () => {
  const workspace = await scratchDir('full-observation-');
  const root = path.join(workspace, 'generated-app');
  await mkdir(root); await mkdir(path.join(workspace, 'forge'));
  const sourceResults = syntheticRows();
  const verdict = {
    results: [...sourceResults, ...OWN_GATES.map(gate => ({ gate, status: 'pass', observationSource: 'explicit synthetic unit observation' }))],
    capabilities: { status: 'pass', detail: 'explicit synthetic unit observation' },
    machineEvidence: { version: 2, staticKey: await stages.machineStaticVerifyKey(root), observation: sealRows(sourceResults, STATIC_GATES), sourceResults },
  };
  verdict.observationEvidence = await sealObservation(root, verdict, await nocodeObservationKey(root));
  assert.equal(await verifyEvidenceIsCurrent(root, verdict), true);
  for (const changed of [
    { ...verdict, results: verdict.results.slice(0, -1) },
    { ...verdict, capabilities: undefined },
    { ...verdict, capabilities: { status: 'pass', unbuilt: [] } },
    { ...verdict, machineEvidence: { ...verdict.machineEvidence, sourceResults: sourceResults.slice(1) } },
  ]) assert.equal(await verifyEvidenceIsCurrent(root, changed), false);
  await writeFile(path.join(workspace, 'forge/brief.json'), '{"domain":{"entities":[{"name":"Item","provenance":"prompt"}]}}');
  assert.equal(await verifyEvidenceIsCurrent(root, verdict), false);
});

test('nocode has a separate observation input key including parent brief provenance', async () => {
  const verification = await import('../scripts/verify.mjs');
  assert.equal(typeof verification.nocodeObservationKey, 'function');
  const workspace = await scratchDir('nocode-input-');
  const root = path.join(workspace, 'generated-app');
  await mkdir(root); await mkdir(path.join(workspace, 'forge'));
  await writeFile(path.join(workspace, 'forge/brief.json'), JSON.stringify({ domain: { entities: [{ name: 'Item', provenance: 'pack-supplement' }] } }));
  const first = await verification.nocodeObservationKey(root);
  await writeFile(path.join(workspace, 'forge/brief.json'), JSON.stringify({ domain: { entities: [{ name: 'Item', provenance: 'prompt' }] } }));
  assert.notEqual(await verification.nocodeObservationKey(root), first);
});
