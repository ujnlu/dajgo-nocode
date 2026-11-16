import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildPackAuthoringHandoff,
  resolveLocalPack,
} from '../packages/shared/scripts/bootstrap-selection.mjs';

const PACK_FILES = ['pack.json', 'app-definition.json', 'visual-recommendation.json'];

async function makeLocalPack(files = PACK_FILES) {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-local-pack-'));
  const dir = path.join(root, 'toc', 'memorial-digital');
  await mkdir(dir, { recursive: true });
  for (const file of files) await writeFile(path.join(dir, file), '{}');
  return { root, dir };
}

test('resolveLocalPack accepts a complete <root>/<audience>/<name> pack', async () => {
  const { root, dir } = await makeLocalPack();
  try {
    const pack = await resolveLocalPack(`toc=${dir}`);
    assert.equal(pack.audience, 'toc');
    assert.equal(pack.packId, 'toc/memorial-digital');
    assert.equal(pack.root, root);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test('resolveLocalPack rejects bad audiences, layouts, and missing files', async () => {
  const { root, dir } = await makeLocalPack(PACK_FILES.slice(0, 2));
  try {
    await assert.rejects(resolveLocalPack(`web=${dir}`), /audience must be|use --local-pack/u);
    await assert.rejects(resolveLocalPack(`tob=${dir}`), /must end with \/tob\//u);
    await assert.rejects(resolveLocalPack(`toc=${dir}`), /missing visual-recommendation\.json/u);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
  assert.equal(await resolveLocalPack(undefined), null);
});

test('pack authoring handoff is a bounded continuation with a replayable retry', () => {
  const handoff = buildPackAuthoringHandoff({
    audience: 'toc',
    resolvedOutputDir: '/work/v2',
    resolvedPromptFile: '/work/v2/requirements/user-prompt.md',
    references: '/skill/packages/shared/indexes',
    industryPacksRoot: '/skill/packages/shared/IndustryPacks',
    databaseTool: 'auto',
    runtime: 'local',
    throughScaffold: true,
    preflight: { blockers: [{ code: 'REQUIREMENT_DOMAIN_GAP', count: 13 }] },
    resolution: { selectedIndustryPacks: { toc: 'toc/professional-landing' }, confidence: 'review-required' },
    inferredProjectName: 'memorial-digital',
    bootstrapScript: '/skill/packages/shared/scripts/bootstrap-selection.mjs',
    nodeExecutable: '/usr/bin/node',
  });
  assert.equal(handoff.status, 'pack-authoring-required');
  assert.equal(handoff.packTarget, '/work/v2/local-packs/toc/memorial-digital');
  assert.equal(handoff.allowedWrites.length, 3);
  assert.deepEqual(
    handoff.allowedWrites.map(file => file.split('/').at(-1)),
    ['pack.json', 'app-definition.json', 'visual-recommendation.json'],
  );
  assert.match(handoff.schemaReference, /toc\/minimal-portfolio$/u);
  assert.equal(handoff.allowedReads.length, 3);
  assert.match(handoff.retryCommand, /--local-pack "toc=\/work\/v2\/local-packs\/toc\/memorial-digital"/u);
  assert.match(handoff.retryCommand, /--prompt-file "\/work\/v2\/requirements\/user-prompt\.md"/u);
  assert.match(handoff.retryCommand, /--output-dir "\/work\/v2\/local-pack-retry"/u);
  assert.match(handoff.retryCommand, /--through-scaffold/u);
  assert.match(handoff.reason, /toc\/professional-landing/u);
});

test('planning repair continuation is bounded and replayable', async () => {
  const { buildPlanningRepairContinuation } = await import(
    '../packages/shared/scripts/bootstrap-selection.mjs'
  );
  const continuation = buildPlanningRepairContinuation({
    audience: 'toc',
    diagnostic: 'FIXTURE_PLAN_INVALID: heterogeneous entities reuse the same tuple: MemorialMemory, MemorialComment',
    briefPath: '/work/v3/.manus/planning-batch-brief.json',
    responsePath: '/work/v3/.manus/planning-batch-response.jsonl',
    attempt: 1,
    nodeExecutable: '/usr/bin/node',
    bootstrapScript: '/skill/scripts/bootstrap-selection.mjs',
  });
  assert.equal(continuation.status, 'planning-repair-required');
  assert.equal(continuation.repairTarget, '/work/v3/.manus/planning-batch-response.jsonl');
  assert.deepEqual(continuation.allowedWrites, ['/work/v3/.manus/planning-batch-response.jsonl']);
  assert.equal(continuation.repairAttemptsRemaining, 2);
  assert.match(continuation.diagnostic, /MemorialMemory, MemorialComment/u);
  assert.match(
    continuation.retryCommand,
    /--apply-planning-batch "\/work\/v3\/\.manus\/planning-batch-brief\.json" --batch-response "\/work\/v3\/\.manus\/planning-batch-response\.jsonl"/u,
  );
  assert.match(continuation.instruction, /never share one identical record tuple/u);
});
