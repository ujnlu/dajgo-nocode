// `--review` 跑在一个已播种的产品上，写下的审校稿是**已应用计划的镜子**；forge 的 fixtures 门
// 只看那个文件在不在，于是断言「this run wrote the records and the app never received them」，
// 把整份 `verify` 判成 fail。
//
// 实测一份 PT COMEX 交付：`fixtures --apply` ok → `fixtures --review --split` → `verify`
// blocked，红的就是这一条。那一轮为清掉一个文件跑了一次 `--apply --reviewed`，而那次自己回的
// 是 `reviewUnchanged`（一条记录都没改过）——白付一趟。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { scratchDir } from './paths.mjs';
import { withoutFalseUnappliedReview } from '../scripts/verify.mjs';
import { reviewMirrorsAppliedPlan } from '../scripts/fixtures.mjs';

const PLAN = {
  schemaVersion: 1,
  entities: [{ entity: 'Customer', identityField: 'name', mode: 'initial-data', records: [{ name: '首程贸易' }] }],
};
const UNAPPLIED = { what: 'fixtures authored but never applied', detail: '…' };

async function rootWith(review) {
  const root = await scratchDir('false-unapplied-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/fixture-plan.json'), JSON.stringify(PLAN));
  if (review) await writeFile(path.join(root, 'industry/planning-response.json'), JSON.stringify(review));
  return root;
}
// `--review` 在已播种产品上写下的正是这一份：计划原样包成审校稿的形状。
const mirror = { schemaVersion: 1, mode: 'ai-authored-data', fixtures: { entities: PLAN.entities, relationships: [] } };

test('镜子被认出来，那条断言被摘掉，只剩它的门回到 pass', async () => {
  const root = await rootWith(mirror);
  assert.equal(await reviewMirrorsAppliedPlan(root), true);
  const gate = await withoutFalseUnappliedReview(
    { gate: 'fixtures', status: 'fail', problems: [UNAPPLIED] }, root);
  assert.deepEqual(gate.problems, []);
  assert.equal(gate.status, 'pass');
  assert.match(gate.reviewPending, /逐字相同/u);
});

test('同一道门里别的 problem 照旧算数', async () => {
  const root = await rootWith(mirror);
  const other = { what: 'no fixture plan', detail: '…' };
  const gate = await withoutFalseUnappliedReview(
    { gate: 'fixtures', status: 'fail', problems: [UNAPPLIED, other] }, root);
  assert.deepEqual(gate.problems, [other]);
  assert.equal(gate.status, 'fail');
});

// 报告级的条目不该把门抬成 pass —— 和 forge 自己对这道门的读法一致。
test('只剩 notes 时门是 warn，不是 pass', async () => {
  const root = await rootWith(mirror);
  const gate = await withoutFalseUnappliedReview(
    { gate: 'fixtures', status: 'fail', problems: [UNAPPLIED], notes: [{ entity: 'Customer' }] }, root);
  assert.equal(gate.status, 'warn');
});

test('作者改过审校稿之后，断言恢复为真', async () => {
  const edited = JSON.parse(JSON.stringify(mirror));
  edited.fixtures.entities[0].records[0].name = '海通置业';
  const root = await rootWith(edited);
  assert.equal(await reviewMirrorsAppliedPlan(root), false);
  const gate = await withoutFalseUnappliedReview(
    { gate: 'fixtures', status: 'fail', problems: [UNAPPLIED] }, root);
  assert.deepEqual(gate.problems, [UNAPPLIED]);
  assert.equal(gate.status, 'fail');
});

test('没有计划可比、以及别的门，都原样返回', async () => {
  const noPlan = await scratchDir('false-unapplied-noplan-');
  await mkdir(path.join(noPlan, 'industry'), { recursive: true });
  await writeFile(path.join(noPlan, 'industry/planning-response.json'), JSON.stringify(mirror));
  assert.equal(await reviewMirrorsAppliedPlan(noPlan), false);
  const gate = { gate: 'fixtures', status: 'fail', problems: [UNAPPLIED] };
  assert.equal((await withoutFalseUnappliedReview(gate, noPlan)).status, 'fail');
  const other = { gate: 'typecheck', status: 'fail' };
  assert.equal(await withoutFalseUnappliedReview(other, await rootWith(mirror)), other);
});
