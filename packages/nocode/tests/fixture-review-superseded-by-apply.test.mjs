// `--review --split` 写下 `industry/planning-response.json`；作者直接改了 `fixture-plan.json`
// 再跑不带 `--reviewed` 的 `--apply`——盘上的计划已应用，那份审校稿却还在，forge 的
// fixtures 门据此把整份 `verify` 判成「fixtures authored but never applied」。实测一份
// 家庭开支追踪就这样被挡了一轮。应用的是盘上的计划，审校稿搬到旁边，改过的值不丢。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { supersedeUnappliedReview, SUPERSEDED_REVIEW } from '../scripts/fixtures.mjs';
import { scratchDir } from './paths.mjs';

test('an unconsumed review file is moved beside the plan, not deleted', async () => {
  const root = await scratchDir('review-supersede');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/planning-response.json'), '{"fixtures":{"entities":[]}}');
  assert.equal(await supersedeUnappliedReview(root), SUPERSEDED_REVIEW);
  await assert.rejects(stat(path.join(root, 'industry/planning-response.json')));
  assert.equal(await readFile(path.join(root, SUPERSEDED_REVIEW), 'utf8'), '{"fixtures":{"entities":[]}}');
  // Nothing on disk: nothing to report.
  assert.equal(await supersedeUnappliedReview(root), null);
});
