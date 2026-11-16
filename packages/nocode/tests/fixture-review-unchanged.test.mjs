// 评审跑了，但没人动过——而结果和真评审过的一模一样。
//
// 转录里那次运行把 `--review` 和 `--apply --reviewed` 连在一条命令里跑完，中间没有编辑：
// 返回 `ok, reviewed: true`，同样的 13 条「待补充」质量问题再打印一遍，运行接着往下走。
// 它后来自己发现并手工补了值，代价是白跑一轮；下一次运行就是把「此处为示例数据占位」种进
// 数据库，而每道静态门都是绿的——门比对的是契约，不是文案。
//
// 判断而不是拦路：没有基线时答 false。「不知道有没有评审过」和「确定没评审过」不是一回事。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { reviewIsUnchanged, writeReviewBaseline } from '../scripts/fixtures.mjs';
import { scratchDir } from './paths.mjs';

const planWith = value => ({
  schemaVersion: 1,
  mode: 'ai-authored-data',
  fixtures: {
    entities: [{
      entity: 'Resident',
      identityField: 'name',
      records: [{ name: '张桂芬', idCard: value }],
    }],
    relationships: [],
  },
});

test('原封不动地应用一份评审计划，会被说出来', async () => {
  const root = await scratchDir('fixture-review-');
  const plan = planWith('待补充');
  await writeReviewBaseline(root, plan);
  assert.equal(await reviewIsUnchanged(root, plan), true);
});

test('改过一个值就不再是空评审', async () => {
  const root = await scratchDir('fixture-review-');
  await writeReviewBaseline(root, planWith('待补充'));
  assert.equal(await reviewIsUnchanged(root, planWith('440605195201013218')), false);
});

test('relationships 由应用前重算，不进指纹', async () => {
  // `recoverRelationshipCoverage` 在应用前重写这一段，identity 改名会顺带改它。算进指纹的话，
  // 一次纯粹的改名会被读成「评审过了」——正好把这条检查在它最该说话的场合关掉。
  const root = await scratchDir('fixture-review-');
  const plan = planWith('待补充');
  await writeReviewBaseline(root, plan);
  const relinked = { ...plan, fixtures: { ...plan.fixtures, relationships: [{ key: 'X', coverage: [] }] } };
  assert.equal(await reviewIsUnchanged(root, relinked), true);
});

test('没有基线时不说话', async () => {
  // 老的运行根、或者 `.manus/` 写不进去。此时既不该报「空评审」，也不该拦路。
  const root = await scratchDir('fixture-review-');
  assert.equal(await reviewIsUnchanged(root, planWith('待补充')), false);
});

test('基线落在 .manus/ 下，不落在评审者被告知去编辑的那两个位置', async () => {
  // `industry/planning-response.json` 会被成功的 apply 删掉，`industry/fixture-review/` 是
  // 评审分片自己的目录——基线放进任何一个，都会被它要判断的那次编辑连带改写或删掉。
  const root = await scratchDir('fixture-review-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/planning-response.json'), '{}');
  await writeReviewBaseline(root, planWith('待补充'));
  const { readFile } = await import('node:fs/promises');
  const raw = await readFile(path.join(root, '.manus/fixture-review-baseline.json'), 'utf8');
  assert.match(JSON.parse(raw).digest, /^[0-9a-f]{64}$/u);
});

// The collision the reviewed apply used to resolve in silence: a plan edited by hand while
// stale shards are still on disk. `--review`'s own output and references/fixture-review.md
// both say to edit the plan, `--review --split` puts the carrier in the shards, and the
// merge lets the shards win — so the documented path met the split one and lost, twice,
// on a delivered run that then reported `ok` with none of its four corrections seeded.
test('a plan edit the shards would overwrite is named rather than dropped', async () => {
  const { discardedPlanEdits } = await import('../scripts/fixtures.mjs');
  const plan = { fixtures: { entities: [{
    entity: 'Department',
    identityField: 'name',
    records: [{ name: '医疗部', duty: '负责老人日常诊疗' }, { name: '护理部', duty: '负责生活照护' }],
  }] } };
  // What the stale shards still carry: the deterministic base, with no 职责 at all.
  const merged = { fixtures: { entities: [{
    entity: 'Department',
    identityField: 'name',
    records: [{ name: '部门1号', duty: '' }, { name: '护理部', duty: '负责生活照护' }],
  }] } };
  const discarded = discardedPlanEdits(plan, merged);
  assert.equal(discarded.length, 2, 'both overwritten cells of the first record are named');
  assert.match(discarded[0], /Department\[0\]\.name/u);
  assert.match(discarded[0], /医疗部/u, 'the plan value is quoted, so the reader sees what is lost');
  // A record the shards agree with is not a collision, or every apply would block.
  assert.ok(!discarded.some(entry => entry.includes('[1]')));
});

test('an untouched plan merges without a word', async () => {
  const { discardedPlanEdits } = await import('../scripts/fixtures.mjs');
  const records = [{ name: '医疗部', duty: '负责老人日常诊疗' }];
  const same = () => ({ fixtures: { entities: [{ entity: 'Department', identityField: 'name', records }] } });
  assert.deepEqual(discardedPlanEdits(same(), same()), []);
});

test('with the baseline records in hand, a shard edit is not read as a plan edit', async () => {
  const { discardedPlanEdits } = await import('../scripts/fixtures.mjs');
  const baseline = [{ entity: 'JobLevel', records: [{ name: '职级1号', code: 'GBJD-021' }] }];
  const plan = { fixtures: { entities: [{ entity: 'JobLevel', records: [{ name: '职级1号', code: 'GBJD-021' }] }] } };
  const merged = { fixtures: { entities: [{ entity: 'JobLevel', records: [{ name: '助理级', code: 'P1' }] }] } };
  // 底稿等于基线:分片里的两处改动都是评审,一处都不该报。
  assert.deepEqual(discardedPlanEdits(plan, merged, baseline), []);
  // 底稿相对基线改了 code,而分片也改了它:这一格会被分片盖掉,要报;name 仍是评审,不报。
  const edited = { fixtures: { entities: [{ entity: 'JobLevel', records: [{ name: '职级1号', code: 'HAND-EDIT' }] }] } };
  assert.deepEqual(discardedPlanEdits(edited, merged, baseline), ['JobLevel[0].code: plan "HAND-EDIT" → shard "P1"']);
});

test('the review baseline carries the records it was written from', async () => {
  const { writeReviewBaseline } = await import('../scripts/fixtures.mjs');
  const { readFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const { scratchDir } = await import('./paths.mjs');
  const root = await scratchDir('review-baseline');
  const plan = { fixtures: { entities: [{ entity: 'JobLevel', records: [{ name: '职级1号' }] }] } };
  await writeReviewBaseline(root, plan);
  const stored = JSON.parse(await readFile(path.join(root, '.manus/fixture-review-baseline.json'), 'utf8'));
  assert.equal(stored.schemaVersion, 2);
  assert.deepEqual(stored.entities, plan.fixtures.entities);
});
