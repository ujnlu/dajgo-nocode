import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { scratchDir } from './paths.mjs';

import {
  mergeReviewShards,
  recoverRelationshipCoverage,
  reviewBaseFromAppliedPlan,
  reviewProblems,
  reviewShards,
  settledValidationRequest,
} from '../scripts/fixtures.mjs';

// SKILL.md documents one detour off the deterministic path: `--review`, correct the
// values, `--apply --reviewed`. After a plain `--apply` — the step every run is told to
// take — none of it worked.
//
// `forge fixtures` answers `not-required` once every entity is settled, so `--review`
// returned that and wrote nothing; `--apply --reviewed` then blocked with "no readable
// planning-response.json … run `--review` first", naming the command that had just
// declined; and its own recovery path re-planned into the same refusal. A recorded run
// walked that circle, gave up, and hand-edited `industry/fixture-plan.json` for the rest
// of the session — so every later change to the records skipped `reviewProblems`, which
// is the whole reason the reviewed path exists.
//
// The records are on disk the entire time. `industry/fixture-plan.json` is the applied
// plan, and it is what a review after an apply is about.

const CONTRACT = {
  entities: [
    {
      name: 'Vendor',
      fields: [
        { name: 'canonicalName', label: '标准名称', type: 'text' },
        { name: 'defaultCategory', label: '默认类别', type: 'relation', relationEntity: 'Category' },
      ],
    },
    {
      name: 'Category',
      fields: [{ name: 'name', label: '类别名称', type: 'text' }],
    },
  ],
};

const APPLIED = {
  schemaVersion: 1,
  mode: 'ai-authored-data',
  entities: [
    {
      entity: 'Category',
      identityField: 'name',
      mode: 'initial-data',
      records: [{ name: '类别1号' }, { name: '类别2号' }],
    },
    {
      entity: 'Vendor',
      identityField: 'canonicalName',
      mode: 'initial-data',
      records: [
        { canonicalName: '供应商1号', defaultCategory: '类别1号' },
        { canonicalName: '供应商2号', defaultCategory: '类别2号' },
      ],
    },
  ],
  relationships: [{
    key: 'Vendor.defaultCategory->Category',
    sourceEntity: 'Vendor',
    targetEntity: 'Category',
    sourceField: 'defaultCategory',
    sourceRecordIdField: 'canonicalName',
    targetRecordIdField: 'name',
    coverage: [{ sourceRecordId: '供应商1号', targetRecordId: '类别1号' }],
  }],
};

async function appRoot(plan = APPLIED) {
  const root = await scratchDir('nocode-review-after-apply-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  if (plan) await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify(plan));
  return root;
}

test('the review base is rebuilt from the plan the product is already holding', async () => {
  const base = await reviewBaseFromAppliedPlan(await appRoot());

  // The envelope `--apply --reviewed` reads, not the flat shape the plan is stored in.
  assert.equal(base.mode, 'ai-authored-data');
  assert.deepEqual(base.fixtures.entities, APPLIED.entities);
  // Relationships come with it. Forge keeps the covered ones in the plan it writes, and
  // dropping them here would hand the apply a coverage claim it could not check.
  assert.deepEqual(base.fixtures.relationships, APPLIED.relationships);
});

test('nothing to review is still nothing, rather than an empty envelope', async () => {
  assert.equal(await reviewBaseFromAppliedPlan(await appRoot(null)), null);
  assert.equal(await reviewBaseFromAppliedPlan(await appRoot({ schemaVersion: 1, entities: [] })), null);
});

test('the rebuilt base is reviewable by the same machinery a fresh plan is', async () => {
  const base = await reviewBaseFromAppliedPlan(await appRoot());
  const shards = reviewShards(base, CONTRACT);

  assert.deepEqual(shards.map(shard => shard.entity), ['Category', 'Vendor']);
  // Relation columns are withheld from a shard and re-linked on merge — the property the
  // review pass depends on, and it has to survive the rebuild.
  assert.deepEqual(Object.keys(shards[1].records[0]), ['canonicalName']);
});

test('a review of the rebuilt base re-links the records it renames', async () => {
  const base = await reviewBaseFromAppliedPlan(await appRoot());
  const shards = reviewShards(base, CONTRACT);
  const reviewed = shards.map(shard => (shard.entity === 'Category'
    ? { ...shard, records: [{ name: '生鲜' }, { name: '餐饮' }] }
    : shard));

  const { merged, problems, renamed } = mergeReviewShards(base, reviewed, CONTRACT);
  assert.deepEqual(problems, []);
  assert.ok(renamed > 0, 'renaming two categories should relink the vendors that name them');

  const vendors = merged.fixtures.entities.find(entry => entry.entity === 'Vendor');
  assert.deepEqual(vendors.records.map(record => record.defaultCategory), ['生鲜', '餐饮']);

  const relationships = recoverRelationshipCoverage(merged);
  // 每条真有值的链接都写上，校验逐条核对：只写第一条时另一半记录的关系没人背书。
  assert.deepEqual(relationships[0].coverage, [
    { sourceRecordId: '供应商1号', targetRecordId: '生鲜' },
    { sourceRecordId: '供应商2号', targetRecordId: '餐饮' },
  ]);
});

// The settled path has no forge request to validate against, and `reviewProblems` walks
// the request. Handed nothing it would report a clean pass over a plan it never opened,
// which is the silent version of the block this replaced.
test('a settled product is validated against its own entities, not against nothing', async () => {
  const base = await reviewBaseFromAppliedPlan(await appRoot());
  assert.deepEqual(settledValidationRequest(base).entities, [
    { entity: 'Category', modeRequired: 'initial-data' },
    { entity: 'Vendor', modeRequired: 'initial-data' },
  ]);
  assert.deepEqual(reviewProblems(base, settledValidationRequest(base), CONTRACT), []);
});

test('and the validation bites: a review that repeats an identity is refused', async () => {
  const base = await reviewBaseFromAppliedPlan(await appRoot());
  const broken = {
    ...base,
    fixtures: {
      ...base.fixtures,
      // Duplicated on Vendor rather than on Category: renaming a target entity also
      // invalidates every relation value naming it, and three findings would not say
      // which rule fired.
      entities: base.fixtures.entities.map(entry => (entry.entity === 'Vendor'
        ? {
          ...entry,
          records: [
            { canonicalName: '供应商1号', defaultCategory: '类别1号' },
            { canonicalName: '供应商1号', defaultCategory: '类别2号' },
          ],
        }
        : entry)),
    },
  };
  const problems = reviewProblems(broken, settledValidationRequest(broken), CONTRACT);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /repeats the identity/u);
  // An empty request is what the old path handed it, and it is why this had to change.
  assert.deepEqual(reviewProblems(broken, null, CONTRACT), []);
});
