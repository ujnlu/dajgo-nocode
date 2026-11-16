import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  BRIEF_PART_MAX_BYTES,
  IMPLEMENTATION_BRIEF_MAX_BYTES,
  briefSectionBytes,
  implementationBriefOverflow,
  narrowLeaseForBriefOverflow,
} from '../packages/shared/scripts/manus-app-workflow.mjs';
import { narrowViewBatch } from '../packages/shared/scripts/generation-governance.mjs';

// A recorded production failure: next-batch died with IMPLEMENTATION_BRIEF_TOO_LARGE
// and told the operator to "reduce the batch". The batch is machine-leased into
// .manus/current-batch.json and read back as the active lease, so rerunning the same
// command rebuilt the same oversized brief forever and the app could never finish.

async function leasedRoot(batch) {
  const root = await mkdtemp(path.join(tmpdir(), 'dajgo-brief-overflow-'));
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await writeFile(
    path.join(root, '.manus/current-batch.json'),
    `${JSON.stringify(batch, null, 2)}\n`,
  );
  return root;
}

test('a brief inside both caps reports no overflow', () => {
  const problems = implementationBriefOverflow({
    briefBytes: IMPLEMENTATION_BRIEF_MAX_BYTES,
    parts: [{ relativePath: '.manus/brief/contract.json', bytes: BRIEF_PART_MAX_BYTES }],
  });

  assert.deepEqual(problems, []);
});

test('the context budget and the single-read cap are reported separately', () => {
  const problems = implementationBriefOverflow({
    briefBytes: IMPLEMENTATION_BRIEF_MAX_BYTES + 1,
    parts: [
      { relativePath: '.manus/brief/contract.json', bytes: BRIEF_PART_MAX_BYTES + 1 },
      { relativePath: '.manus/brief/visual.json', bytes: 400 },
    ],
  });

  assert.deepEqual(
    problems.map(problem => problem.code),
    ['IMPLEMENTATION_BRIEF_TOO_LARGE', 'IMPLEMENTATION_BRIEF_PART_TOO_LARGE'],
  );
  assert.match(problems[1].message, /contract\.json is \d+ bytes/u);
  // The part that fits is not named; only the one that comes back truncated is.
  assert.equal(problems.some(problem => problem.message.includes('visual.json')), false);
});

test('sections are measured largest first so the cut has evidence behind it', () => {
  const sections = briefSectionBytes({
    views: [{ id: 'view-a', description: 'x'.repeat(500) }],
    app: { name: 'app' },
    roles: {},
  });

  assert.deepEqual(sections.map(section => section.key), ['views', 'app', 'roles']);
  assert.ok(sections[0].bytes > sections[1].bytes);
});

test('an overflowing multi-View lease is narrowed by one View instead of failing', async () => {
  const calls = [];
  const note = await narrowLeaseForBriefOverflow({
    appRoot: '/tmp/app',
    leasedViewIds: ['view-a', 'view-b', 'view-c'],
    overflow: [{ code: 'IMPLEMENTATION_BRIEF_TOO_LARGE', message: 'the brief is 50000 bytes' }],
    brief: { views: [{ id: 'view-a', description: 'x'.repeat(500) }], roles: {} },
    briefBytes: 50000,
    narrow: async args => calls.push(args),
  });

  assert.deepEqual(calls, [{ appRoot: '/tmp/app', viewCount: 2 }]);
  assert.deepEqual(note.requestedViewIds, ['view-a', 'view-b', 'view-c']);
  assert.equal(note.leasedViewCount, 2);
  assert.equal(note.briefBytes, 50000);
  assert.deepEqual(note.overflow, ['the brief is 50000 bytes']);
  assert.equal(note.largestSections[0].key, 'views');
});

test('a single-View lease is the one real dead end, and it names what to cut', async () => {
  await assert.rejects(
    narrowLeaseForBriefOverflow({
      appRoot: '/tmp/app',
      leasedViewIds: ['view-a'],
      overflow: [
        { code: 'IMPLEMENTATION_BRIEF_PART_TOO_LARGE', message: 'contract.json is 20000 bytes' },
      ],
      brief: { views: [{ id: 'view-a', description: 'x'.repeat(500) }], roles: {} },
      briefBytes: 20000,
      narrow: async () => assert.fail('a one-View lease cannot be narrowed'),
    }),
    error => {
      assert.match(error.message, /^IMPLEMENTATION_BRIEF_PART_TOO_LARGE/u);
      assert.match(error.message, /cannot be narrowed further/u);
      assert.match(error.message, /View view-a/u);
      assert.match(error.message, /views \d+B/u);
      return true;
    },
  );
});

test('narrowing rewrites the lease and hands the dropped Views back to the next batch', async () => {
  const root = await leasedRoot({
    schemaVersion: 1,
    batchNumber: 2,
    planningDigest: 'digest-abc',
    viewIds: ['view-a', 'view-b', 'view-c'],
    remainingAfterLease: 4,
  });

  const narrowed = await narrowViewBatch({ appRoot: root, viewCount: 2 });
  const onDisk = JSON.parse(await readFile(path.join(root, '.manus/current-batch.json'), 'utf8'));

  assert.deepEqual(narrowed.viewIds, ['view-a', 'view-b']);
  // Seven Views were pending before and are still pending: 2 leased + 5 remaining.
  assert.equal(narrowed.remainingAfterLease, 5);
  // The lease keeps its identity, so complete-batch still matches it to the plan.
  assert.equal(narrowed.batchNumber, 2);
  assert.equal(narrowed.planningDigest, 'digest-abc');
  assert.deepEqual(onDisk, narrowed);
});

test('narrowing never empties a lease or grows one', async () => {
  const root = await leasedRoot({
    schemaVersion: 1,
    batchNumber: 1,
    planningDigest: 'digest-abc',
    viewIds: ['view-a', 'view-b'],
    remainingAfterLease: 0,
  });

  const floor = await narrowViewBatch({ appRoot: root, viewCount: 0 });
  assert.deepEqual(floor.viewIds, ['view-a']);
  assert.equal(floor.remainingAfterLease, 1);

  const unchanged = await narrowViewBatch({ appRoot: root, viewCount: 9 });
  assert.deepEqual(unchanged.viewIds, ['view-a']);
  assert.equal(unchanged.remainingAfterLease, 1);
});
